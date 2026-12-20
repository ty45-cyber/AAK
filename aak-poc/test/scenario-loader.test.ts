import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadScenario, loadScenarios, redactSecrets } from '../src/scenario-loader.ts';

const validBase = {
  id: 'valid-transfer',
  title: 'Valid transfer',
  description: 'An allowed native-token transfer.',
  invocation: {
    operation: 'send_avax',
    arguments: { to: '0x2000000000000000000000000000000000000002', valueWei: '1000' },
    correlationId: 'aak-test-001',
    nonce: '7',
    expiresAt: 1_800_000_000_000,
  },
  transaction: {
    chainId: 43113,
    from: '0x1000000000000000000000000000000000000001',
    to: '0x2000000000000000000000000000000000000002',
    valueWei: '1000',
    data: '0x',
  },
  expected: { decision: 'allow', receiptStatus: 'success', noBroadcast: true },
  network: {
    name: 'Avalanche Fuji C-Chain',
    chainId: 43113,
    rpcUrl: 'https://api.avax-test.network/ext/bc/C/rpc',
  },
  safety: {
    productionNetworksAllowed: false,
    privateKeysProvidedToAAK: false,
    operatorMustConfirmTestWalletAndRecipientControl: true,
  },
};

async function writeScenario(dir: string, name: string, content: unknown): Promise<string> {
  const path = join(dir, name);
  await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content), 'utf8');
  return path;
}

test('loads and validates a conforming scenario file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aak-scenario-'));
  try {
    const path = await writeScenario(dir, 'valid.json', validBase);
    const scenario = await loadScenario(path);
    assert.equal(scenario.id, 'valid-transfer');
    assert.equal(scenario.transaction.chainId, 43113);
    assert.equal(scenario.expected.decision, 'allow');
    assert.equal(scenario.network?.chainId, 43113);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('rejects production networks allowed flag', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aak-scenario-'));
  try {
    const path = await writeScenario(dir, 'prod.json', {
      ...validBase,
      safety: { ...validBase.safety, productionNetworksAllowed: true },
    });
    await assert.rejects(() => loadScenario(path), /testnet-only/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('rejects private keys provided to AAK', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aak-scenario-'));
  try {
    const path = await writeScenario(dir, 'keys.json', {
      ...validBase,
      safety: { ...validBase.safety, privateKeysProvidedToAAK: true },
    });
    await assert.rejects(() => loadScenario(path), /never receives keys/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('rejects missing operator confirmation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aak-scenario-'));
  try {
    const path = await writeScenario(dir, 'unconfirmed.json', {
      ...validBase,
      safety: { ...validBase.safety, operatorMustConfirmTestWalletAndRecipientControl: false },
    });
    await assert.rejects(() => loadScenario(path), /confirmation/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('rejects invalid EVM address', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aak-scenario-'));
  try {
    const path = await writeScenario(dir, 'bad-addr.json', {
      ...validBase,
      transaction: { ...validBase.transaction, from: 'not-an-address' as `0x${string}` },
    });
    await assert.rejects(() => loadScenario(path), /invalid EVM/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('loads all scenarios from a directory sorted by name', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aak-scenarios-'));
  try {
    await writeScenario(dir, 'bbb.json', { ...validBase, id: 'bbb' });
    await writeScenario(dir, 'aaa.json', { ...validBase, id: 'aaa' });
    const scenarios = await loadScenarios(dir);
    assert.equal(scenarios.length, 2);
    assert.equal(scenarios[0].id, 'aaa');
    assert.equal(scenarios[1].id, 'bbb');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('redacts credential strings and credential-named keys', () => {
  const input = {
    note: 'Use sk_live_abc123def456ghi789jkl01 to sign',
    privateKey: '0xdeadbeef',
    txHash: '0xabcdef',
    nested: { token: 'Bearer eyJhbGci', address: '0x1234' },
  };
  const output = redactSecrets(input) as Record<string, unknown>;
  assert.equal(output.note, 'Use [REDACTED] to sign');
  assert.equal(output.privateKey, '[REDACTED]');
  assert.equal(output.txHash, '0xabcdef');
  assert.equal((output.nested as Record<string, unknown>).token, '[REDACTED]');
  assert.equal((output.nested as Record<string, unknown>).address, '0x1234');
});
