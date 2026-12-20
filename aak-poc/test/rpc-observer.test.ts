import test from 'node:test';
import assert from 'node:assert/strict';
import { JsonRpcEvmObserver } from '../src/adapters/rpc-observer.ts';

function makeFetch(handler: (method: string, params: unknown[]) => unknown): typeof fetch {
  return async (_input: URL | RequestInfo, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { method: string; params: unknown[]; id: number };
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: handler(body.method, body.params) }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
}

test('read-only observer parses Fuji chain id, transaction and receipt', async () => {
  const fetchImpl = makeFetch((method) => {
    if (method === 'eth_chainId') return '0xa869';
    if (method === 'eth_getTransactionCount') return '0x2';
    if (method === 'eth_getBalance') return '0xde0b6b3a7640000';
    if (method === 'eth_getTransactionByHash') return {
      hash: `0x${'a'.repeat(64)}`,
      from: '0x1000000000000000000000000000000000000001',
      to: '0x2000000000000000000000000000000000000002',
      value: '0x3e8', input: '0x', nonce: '0x1',
    };
    if (method === 'eth_getTransactionReceipt') return {
      transactionHash: `0x${'a'.repeat(64)}`, status: '0x1', blockNumber: '0x10',
    };
    throw new Error(`Unexpected RPC method ${method}`);
  });
  const observer = new JsonRpcEvmObserver('https://fuji.example/rpc', 43113, fetchImpl);
  assert.equal(await observer.getChainId(), 43113);
  assert.equal(await observer.getTransactionCount('0x1000000000000000000000000000000000000001'), 2n);
  assert.equal(await observer.getBalance('0x2000000000000000000000000000000000000002'), 1_000_000_000_000_000_000n);
  const hash = `0x${'a'.repeat(64)}` as `0x${string}`;
  const tx = await observer.getTransaction(hash);
  assert.equal(tx?.value, 1000n);
  assert.equal(tx?.nonce, 1n);
  const receipt = await observer.getReceipt(hash);
  assert.equal(receipt?.status, 'success');
  assert.equal(receipt?.blockNumber, 16n);
});

test('observer rejects an unexpected network before proceeding', async () => {
  const fetchImpl = makeFetch((method) => method === 'eth_chainId' ? '0xa86a' : null);
  const observer = new JsonRpcEvmObserver('https://mainnet.example/rpc', 43113, fetchImpl);
  await assert.rejects(() => observer.getChainId(), /Wrong RPC network/);
});
