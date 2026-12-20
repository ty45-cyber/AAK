import type { AdapterInvocation, AdapterOutcome, ExecutionAdapter } from '../contracts.ts';

/** Structural subset of an MCP client. Inject a real MCP SDK client at runtime. */
export interface McpClientLike {
  callTool(params: { name: string; arguments: Record<string, unknown> }): Promise<{
    isError?: boolean;
    content?: Array<{ type?: string; text?: string }>;
    structuredContent?: unknown;
  }>;
}

export interface McpAdapterOptions {
  /** Return true only for a known authorization/policy denial, not any tool error. */
  classifyPolicyDenial?: (message: string) => boolean;
}

function parseTextResult(text: string): unknown {
  try { return JSON.parse(text); } catch { return text; }
}

function extractPayload(result: Awaited<ReturnType<McpClientLike['callTool']>>): unknown {
  if (result.structuredContent !== undefined) return result.structuredContent;
  const textParts = (result.content ?? [])
    .filter((part) => part.type === undefined || part.type === 'text')
    .map((part) => part.text ?? '')
    .filter(Boolean);
  if (textParts.length === 1) return parseTextResult(textParts[0]);
  return textParts.map(parseTextResult);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function findText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(findText).filter(Boolean).join('\n');
  const record = asRecord(value);
  return record ? Object.values(record).map(findText).filter(Boolean).join('\n') : '';
}

/**
 * Invokes a target through MCP. MCP tool errors are not automatically called
 * authorization denials: callers must provide a narrow classifier for known
 * policy-denial codes/messages. Successful structured results may include
 * `hash` (Evalanche send_avax) or `txHash`.
 */
export class McpToolAdapter implements ExecutionAdapter {
  readonly id: string;
  private readonly client: McpClientLike;
  private readonly options: McpAdapterOptions;

  constructor(
    client: McpClientLike,
    id = 'mcp-tool-adapter',
    options: McpAdapterOptions = {},
  ) {
    this.client = client;
    this.id = id;
    this.options = options;
  }

  async invoke(input: AdapterInvocation): Promise<AdapterOutcome> {
    try {
      const result = await this.client.callTool({
        name: input.operation,
        arguments: input.arguments,
      });
      const payload = extractPayload(result);
      const text = findText(payload);
      if (result.isError) {
        const denied = this.options.classifyPolicyDenial?.(text) ?? false;
        return {
          decision: denied ? 'deny' : 'error',
          broadcastAttempted: denied ? false : undefined,
          reasonCode: denied ? 'POLICY_DENIED' : 'MCP_TOOL_ERROR',
          message: text || 'MCP tool returned isError=true.',
          targetSummary: payload,
        };
      }

      const root = asRecord(payload);
      const nested = asRecord(root?.result) ?? asRecord(root?.data);
      const txHash = (root?.hash ?? root?.txHash ?? nested?.hash ?? nested?.txHash) as string | undefined;
      const validHash = typeof txHash === 'string' && /^0x[0-9a-fA-F]{64}$/.test(txHash);
      return {
        decision: 'allow',
        ...(validHash ? { txHash: txHash as `0x${string}` } : {}),
        broadcastAttempted: validHash,
        ...(validHash ? {} : { reasonCode: 'NO_TRANSACTION_HASH', message: 'Tool returned successfully but no transaction hash was found.' }),
        targetSummary: payload,
      };
    } catch (error) {
      return {
        decision: 'error',
        reasonCode: 'MCP_CLIENT_ERROR',
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
