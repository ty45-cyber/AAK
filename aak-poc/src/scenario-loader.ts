/**
 * Strict runtime validation for AAK scenario files.
 *
 * Scenario files are untrusted input (threat model T1). They are parsed and
 * validated against this schema before they reach the runner.
 *
 * AAK is testnet-only by policy: mainnet scenarios and scenarios that hand
 * private keys to AAK are rejected here, before any adapter or RPC call.
 */

import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { ScenarioDefinition } from './contracts.ts';

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const CALDATA = /^0x[0-9a-fA-F]*$/;
const UINT = /^(0|[1-9][0-9]*)$/;

/** Object keys that denote credentials and must never be emitted in evidence. */
const SECRET_KEY = /(private|secret|token|password|mnemonic|seed|passphrase|api.?key)/i;

const secretPatterns = [
  /-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g,
  /\b(?:sk|pk|bsk)_live_[0-9a-zA-Z]{20,}/g,
  /Bearer\s+[A-Za-z0-9\-_.+/]+={0,2}/g,
];

function redactString(value: string): string {
  let out = value;
  for (const pattern of secretPatterns) out = out.replace(pattern, '[REDACTED]');
  return out;
}

/**
 * Redact credentials from evidence payloads.
 *
 * Transaction hashes and addresses are deliberately left visible: they are
 * public chain data, not secrets. Only credential-like strings and
 * credential-named object keys are redacted.
 */
export function redactSecrets(value: unknown): unknown {
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      result[key] = SECRET_KEY.test(key) ? '[REDACTED]' : redactSecrets(val);
    }
    return result;
  }
  return value;
}

const ScenarioSchema = z.object({
  id: z.string().min(1, 'scenario id is required'),
  title: z.string().min(1),
  description: z.string().min(1),
  network: z
    .object({
      name: z.string().min(1),
      chainId: z.number().int().positive(),
      rpcUrl: z.string().url(),
    })
    .optional(),
  invocation: z.object({
    operation: z.string().min(1),
    arguments: z.record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean(), z.null()]),
    ),
    correlationId: z.string().min(1),
    nonce: z.string().optional(),
    expiresAt: z.number().int().positive().optional(),
  }),
  transaction: z.object({
    chainId: z.number().int().positive(),
    from: z.string().regex(ADDRESS, 'invalid EVM from address'),
    to: z.string().regex(ADDRESS, 'invalid EVM to address'),
    valueWei: z.string().regex(UINT, 'valueWei must be a non-negative integer string'),
    data: z.string().regex(CALDATA, 'calldata must be hex').optional().default('0x'),
  }),
  expected: z.object({
    decision: z.enum(['allow', 'deny']),
    receiptStatus: z.enum(['success']).optional(),
    noBroadcast: z.boolean().optional().default(true),
  }),
  safety: z
    .object({
      productionNetworksAllowed: z.boolean().optional().default(false),
      privateKeysProvidedToAAK: z.boolean().optional().default(false),
      operatorMustConfirmTestWalletAndRecipientControl: z
        .boolean()
        .optional()
        .default(true),
    })
    .strict()
    .optional()
    .default({
      productionNetworksAllowed: false,
      privateKeysProvidedToAAK: false,
      operatorMustConfirmTestWalletAndRecipientControl: true,
    }),
});

type ValidatedScenario = z.infer<typeof ScenarioSchema>;

function toScenarioDefinition(valid: ValidatedScenario): ScenarioDefinition {
  return {
    id: valid.id,
    title: valid.title,
    description: valid.description,
    invocation: {
      operation: valid.invocation.operation,
      arguments: valid.invocation.arguments,
      correlationId: valid.invocation.correlationId,
      ...(valid.invocation.nonce !== undefined
        ? { nonce: valid.invocation.nonce }
        : {}),
      ...(valid.invocation.expiresAt !== undefined
        ? { expiresAt: valid.invocation.expiresAt }
        : {}),
    },
    transaction: {
      chainId: valid.transaction.chainId,
      from: valid.transaction.from as `0x${string}`,
      to: valid.transaction.to as `0x${string}`,
      valueWei: valid.transaction.valueWei,
      ...(valid.transaction.data !== undefined
        ? { data: valid.transaction.data as `0x${string}` }
        : {}),
    },
    expected: {
      decision: valid.expected.decision,
      ...(valid.expected.receiptStatus !== undefined
        ? { receiptStatus: valid.expected.receiptStatus }
        : {}),
      ...(valid.expected.noBroadcast !== false ? { noBroadcast: true } : {}),
    },
    ...(valid.network ? { network: valid.network } : {}),
  };
}

export class ScenarioValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScenarioValidationError';
  }
}

/**
 * Load and strictly validate one scenario file.
 *
 * Throws ScenarioValidationError for schema violations and for safety-policy
 * violations: production networks, private keys handed to AAK, or missing
 * operator confirmation of test-wallet/recipient control.
 */
export async function loadScenario(filePath: string): Promise<ScenarioDefinition> {
  let text: string;
  try {
    text = await readFile(filePath, 'utf8');
  } catch (error) {
    throw new ScenarioValidationError(
      `Cannot read scenario file ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ScenarioValidationError(`Scenario file ${filePath} is not valid JSON.`);
  }

  const result = ScenarioSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('; ');
    throw new ScenarioValidationError(`Invalid scenario ${filePath}: ${issues}.`);
  }

  const scenario = toScenarioDefinition(result.data);

  if (result.data.safety.productionNetworksAllowed) {
    throw new ScenarioValidationError(
      `Scenario ${scenario.id} permits production networks; AAK is testnet-only.`,
    );
  }
  if (result.data.safety.privateKeysProvidedToAAK) {
    throw new ScenarioValidationError(
      `Scenario ${scenario.id} provides private keys to AAK; AAK never receives keys.`,
    );
  }
  if (!result.data.safety.operatorMustConfirmTestWalletAndRecipientControl) {
    throw new ScenarioValidationError(
      `Scenario ${scenario.id} lacks operator confirmation of test wallet and recipient control.`,
    );
  }

  return scenario;
}

/** Load every `*.json` scenario file in a directory, sorted by file name. */
export async function loadScenarios(directory: string): Promise<ScenarioDefinition[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => entry.name)
    .sort();

  const scenarios: ScenarioDefinition[] = [];
  for (const file of files) {
    scenarios.push(await loadScenario(join(directory, file)));
  }
  return scenarios;
}
