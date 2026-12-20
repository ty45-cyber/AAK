import test from 'node:test';
import assert from 'node:assert/strict';
import { EvalancheMcpSession, McpSdkClient } from '../src/mcp-evalanche.ts';
import type { McpClientLike } from '../src/adapters/mcp-tool-adapter.ts';

test('EvalancheMcpSession constructs an adapter with the expected id', () => {
  const session = new EvalancheMcpSession({ id: 'evalanche-mcp' });
  assert.equal(session.adapter.id, 'evalanche-mcp');
});

test('McpSdkClient rejects invocation before start()', async () => {
  const client = new McpSdkClient('npx', ['evalanche-mcp@1.18.0']);
  await assert.rejects(
    () => client.callTool({ name: 'send_avax', arguments: {} }),
    /Evalanche MCP session not started/,
  );
});

test('McpSdkClient implements the McpClientLike structural interface', () => {
  const client = new McpSdkClient('npx', ['evalanche-mcp@1.18.0']) as unknown as McpClientLike;
  assert.equal(typeof client.callTool, 'function');
});
