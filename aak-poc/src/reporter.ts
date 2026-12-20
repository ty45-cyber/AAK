/**
 * Deterministic report serialization and evidence redaction for AAK.
 *
 * Reports are serialized with sorted keys so identical runs produce
 * byte-identical output (useful for diffing and CI evidence comparison).
 * Credential-like content in notes and assertion details is redacted before
 * output; transaction hashes and addresses are public chain data and are kept.
 */

import { writeFile } from 'node:fs/promises';
import type { AssertionResult, ScenarioReport } from './contracts.ts';
import { redactSecrets } from './scenario-loader.ts';

function orderKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(orderKeys);
  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      result[key] = orderKeys((value as Record<string, unknown>)[key]);
    }
    return result;
  }
  return value;
}

/**
 * Return a copy of the report with credential-like evidence redacted.
 */
export function prepareReportForOutput(report: ScenarioReport): ScenarioReport {
  return {
    ...report,
    assertions: report.assertions.map((assertion): AssertionResult => ({
      ...assertion,
      detail: redactSecrets(assertion.detail) as string,
    })),
    notes: report.notes.map((note) => redactSecrets(note) as string),
  };
}

/** Serialize a report deterministically: sorted keys, two-space indent. */
export function serializeReport(report: ScenarioReport): string {
  return JSON.stringify(orderKeys(prepareReportForOutput(report)), null, 2) + '\n';
}

/** Write a serialized report to disk. Creates/overwrites the output file. */
export async function writeReport(report: ScenarioReport, outputPath: string): Promise<void> {
  await writeFile(outputPath, serializeReport(report), 'utf8');
}
