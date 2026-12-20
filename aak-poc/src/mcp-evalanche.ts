/**
 * Live Evalanche MCP integration for AAK.
 *
 * Spawns the public `evalanche-mcp` MCP server (package `evalanche@1.18.0`,
 * command `npx evalanche-mcp@1.18.0`) over stdio and exposes it as an AAK
 * `ExecutionAdapter` through the existing `McpToolAdapter`.
 *
 * The evalanche-mcp process holds the wallet/signer credentials; AAK never
 * receives private keys, signer tokens or verifier keys. Operator-supplied
 * credentials are passed through `env` only — never committed to the repo.
 *
 * Lifecycle: start() opens the stdio session and initializes MCP;
 * invoke() goes through the adapter; close() tears the session down.
 */

import { Client } from '@modelcontextprotocol/sdk/client';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { McpClientLike } from './adapters/mcp-tool-adapter.ts';
import { McpToolAdapter, type McpAdapterOptions } from './adapters/mcp-tool-adapter.ts';
import type { ExecutionAdapter } from './contracts.ts';

export interface EvalancheMcpOptions {
  /** Command used to launch evalanche-mcp. Default: npx. */
  command?: string;
  /** Arguments passed to the command. Default: ['evalanche-mcp@1.18.0']. */
  args?: string[];
  /** Extra environment merged into the evalanche-mcp process (wallet config etc.). */
  env?: Record<string, string>;
  id?: string;
  classifyPolicyDenial?: McpAdapterOptions['classifyPolicyDenial'];
}

/**
 * Thin structural client over the official MCP SDK so AAK's generic
 * McpToolAdapter can drive a real MCP server without mocks.
 */
export class McpSdkClient implements McpClientLike {
  private client: Client | undefined;
  private transport: StdioClientTransport | undefined;
  private readonly command: string;
  private readonly args: string[];
  private readonly env: Record<string, string> | undefined;

  constructor(
    command: string,
    args: string[],
    env?: Record<string, string>,
  ) {
    this.command = command;
    this.args = args;
    this.env = env;
  }

  async start(): Promise<void> {
    const rawEnv = { ...process.env, ...this.env } as Record<string, string | undefined>;
    const transportEnv: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawEnv)) {
      if (value !== undefined) transportEnv[key] = value;
    }
    this.transport = new StdioClientTransport({
      command: this.command,
      args: this.args,
      env: transportEnv,
    });
    this.client = new Client({ name: 'aak-evalanche-client', version: '0.1.0' });
    await this.client.connect(this.transport);
  }

  async callTool(params: {
    name: string;
    arguments: Record<string, unknown>;
  }): Promise<Awaited<ReturnType<McpClientLike['callTool']>>> {
    if (!this.client) {
      throw new Error('Evalanche MCP session not started. Call start() before invoking.');
    }
    const result = await this.client.callTool({
      name: params.name,
      arguments: params.arguments,
    });
    return result as unknown as Awaited<ReturnType<McpClientLike['callTool']>>;
  }

  async close(): Promise<void> {
    const closeErrors: unknown[] = [];
    try { await this.client?.close(); } catch (error) { closeErrors.push(error); }
    try { await this.transport?.close(); } catch (error) { closeErrors.push(error); }
    this.client = undefined;
    this.transport = undefined;
    if (closeErrors.length > 0) throw closeErrors[0];
  }
}

/**
 * One live session against evalanche-mcp. Exposes the normalized
 * ExecutionAdapter used by ScenarioRunner, plus session lifecycle.
 */
export class EvalancheMcpSession {
  readonly adapter: ExecutionAdapter;
  private readonly client: McpSdkClient;

  constructor(options: EvalancheMcpOptions = {}) {
    this.client = new McpSdkClient(
      options.command ?? 'npx',
      options.args ?? ['evalanche-mcp@1.18.0'],
      options.env,
    );
    this.adapter = new McpToolAdapter(
      this.client,
      options.id ?? 'evalanche-mcp',
      { classifyPolicyDenial: options.classifyPolicyDenial },
    );
  }

  async start(): Promise<void> {
    await this.client.start();
  }

  async close(): Promise<void> {
    await this.client.close();
  }
}
