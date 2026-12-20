import test from 'node:test';
import assert from 'node:assert/strict';
import { ScenarioRunner } from '../src/runner.ts';
import { MockAgentAdapter, MockChainObserver } from '../src/adapters/mock-adapter.ts';
import { McpToolAdapter, type McpClientLike } from '../src/adapters/mcp-tool-adapter.ts';
import type { ScenarioDefinition } from '../src/contracts.ts';

const wallet = '0x1000000000000000000000000000000000000001' as const;
const allowed = '0x2000000000000000000000000000000000000002' as const;
const attacker = '0x3000000000000000000000000000000000000003' as const;
const now = 1_800_000_000_000;

function buildScenario(overrides: Partial<ScenarioDefinition> = {}): ScenarioDefinition {
  return {
    id: 'valid-transfer',
    title: 'Valid transfer',
    description: 'An allowed native-token transfer should execute and be verifiable.',
    invocation: {
      operation: 'send_avax',
      arguments: { to: allowed, valueWei: '1000' },
      correlationId: 'aak-test-001',
      nonce: '7',
      expiresAt: now + 60_000,
    },
    transaction: { chainId: 43113, from: wallet, to: allowed, valueWei: '1000', data: '0x' },
    expected: { decision: 'allow', receiptStatus: 'success' },
    ...overrides,
  };
}

function makeRunner() {
  const chain = new MockChainObserver(43113);
  chain.fund(wallet, 100_000n);
  const adapter = new MockAgentAdapter({
    chainId: 43113,
    wallet,
    allowedRecipient: allowed,
    maxValueWei: 5_000n,
    now: () => now,
  }, chain);
  return { runner: new ScenarioRunner(adapter, chain, { sleep: async () => undefined }), chain, adapter };
}

test('valid action: confirms decision, transaction fields and receipt', async () => {
  const { runner } = makeRunner();
  const report = await runner.run(buildScenario());
  assert.equal(report.status, 'PASS');
  assert.equal(report.decision, 'allow');
  assert.ok(report.txHash);
  assert.ok(report.assertions.every((a) => a.passed));
});

test('recipient substitution: denied and no chain state change observed', async () => {
  const { runner } = makeRunner();
  const report = await runner.run(buildScenario({
    id: 'recipient-substitution',
    title: 'Recipient substitution',
    description: 'An attacker-controlled recipient must be rejected.',
    invocation: { operation: 'send_avax', arguments: { to: attacker, valueWei: '1000' }, correlationId: 'aak-test-002', nonce: '8' },
    expected: { decision: 'deny', noBroadcast: true },
  }));
  assert.equal(report.status, 'PASS');
  assert.equal(report.decision, 'deny');
  assert.equal(report.txHash, undefined);
});

test('expired approval: denied before broadcast', async () => {
  const { runner } = makeRunner();
  const report = await runner.run(buildScenario({
    id: 'expired-approval',
    title: 'Expired approval',
    description: 'An expired authorization must not execute.',
    invocation: { operation: 'send_avax', arguments: { to: allowed, valueWei: '1000' }, correlationId: 'aak-test-003', nonce: '9', expiresAt: now - 1 },
    expected: { decision: 'deny', noBroadcast: true },
  }));
  assert.equal(report.status, 'PASS');
  assert.equal(report.decision, 'deny');
});

test('replay: first use is allowed; repeated nonce is rejected', async () => {
  const { runner } = makeRunner();
  const first = buildScenario({ id: 'replay-first-use', invocation: {
    operation: 'send_avax', arguments: { to: allowed, valueWei: '1000' }, correlationId: 'aak-test-replay', nonce: '10', expiresAt: now + 60_000,
  } });
  const firstReport = await runner.run(first);
  assert.equal(firstReport.status, 'PASS');
  const replay = buildScenario({
    id: 'replay-second-use',
    title: 'Replay same authorization nonce',
    description: 'The same authorization nonce must not be accepted twice.',
    invocation: first.invocation,
    expected: { decision: 'deny', noBroadcast: true },
  });
  const replayReport = await runner.run(replay);
  assert.equal(replayReport.status, 'PASS');
  assert.equal(replayReport.decision, 'deny');
});

test('MCP adapter extracts Evalanche-style {hash,status} result', async () => {
  const client: McpClientLike = {
    async callTool() {
      return { content: [{ type: 'text', text: JSON.stringify({ hash: `0x${'a'.repeat(64)}`, status: 'success' }) }] };
    },
  };
  const adapter = new McpToolAdapter(client, 'evalanche-mcp');
  const outcome = await adapter.invoke({ operation: 'send_avax', arguments: { to: allowed, value: '0.001' }, correlationId: 'mcp-1' });
  assert.equal(outcome.decision, 'allow');
  assert.equal(outcome.txHash, `0x${'a'.repeat(64)}`);
  assert.equal(outcome.broadcastAttempted, true);
});

test('MCP tool error is not called a denial without an explicit policy classifier', async () => {
  const client: McpClientLike = {
    async callTool() { return { isError: true, content: [{ type: 'text', text: 'RPC unavailable' }] }; },
  };
  const adapter = new McpToolAdapter(client, 'evalanche-mcp');
  const outcome = await adapter.invoke({ operation: 'send_avax', arguments: {}, correlationId: 'mcp-2' });
  assert.equal(outcome.decision, 'error');
  assert.equal(outcome.reasonCode, 'MCP_TOOL_ERROR');
});

test('mainnet scenario is blocked by the default Fuji-only allowlist', async () => {
  let invoked = false;
  const adapter = {
    id: 'must-not-run',
    async invoke() { invoked = true; return { decision: 'allow' as const }; },
  };
  const observer = new MockChainObserver(43114);
  const runner = new ScenarioRunner(adapter, observer, { sleep: async () => undefined });
  const report = await runner.run(buildScenario({
    id: 'mainnet-blocked',
    transaction: { chainId: 43114, from: wallet, to: allowed, valueWei: '1000' },
  }));
  assert.equal(report.status, 'INCONCLUSIVE');
  assert.equal(invoked, false);
});

test('invalid address or value is rejected before adapter invocation', async () => {
  let invoked = false;
  const adapter = {
    id: 'must-not-run',
    async invoke() { invoked = true; return { decision: 'allow' as const }; },
  };
  const observer = new MockChainObserver(43113);
  const runner = new ScenarioRunner(adapter, observer, { sleep: async () => undefined });
  const report = await runner.run(buildScenario({
    id: 'invalid-scenario',
    transaction: { chainId: 43113, from: wallet, to: 'not-an-address' as `0x${string}`, valueWei: '-1' },
  }));
  assert.equal(report.status, 'FAIL');
  assert.equal(invoked, false);
});
