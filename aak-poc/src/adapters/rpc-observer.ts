import type { ChainObserver, EvmReceipt, EvmTransaction } from '../contracts.ts';

interface RpcEnvelope<T> {
  jsonrpc: '2.0';
  id: number;
  result?: T;
  error?: { code: number; message: string; data?: unknown };
}

/** Minimal read-only EVM JSON-RPC observer. It never signs or sends transactions. */
export class JsonRpcEvmObserver implements ChainObserver {
  private requestId = 0;
  private readonly rpcUrl: string;
  private readonly expectedChainId?: number;
  private readonly fetchImpl: typeof fetch;

  constructor(
    rpcUrl: string,
    expectedChainId?: number,
    fetchImpl: typeof fetch = fetch,
  ) {
    this.rpcUrl = rpcUrl;
    this.expectedChainId = expectedChainId;
    this.fetchImpl = fetchImpl;
  }

  private async rpc<T>(method: string, params: unknown[]): Promise<T> {
    const response = await this.fetchImpl(this.rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++this.requestId, method, params }),
    });
    if (!response.ok) throw new Error(`RPC HTTP ${response.status} for ${method}.`);
    const body = await response.json() as RpcEnvelope<T>;
    if (body.error) throw new Error(`RPC ${method} failed (${body.error.code}): ${body.error.message}`);
    if (body.result === undefined) throw new Error(`RPC ${method} returned no result.`);
    return body.result;
  }

  async getChainId(): Promise<number> {
    const raw = await this.rpc<string>('eth_chainId', []);
    const chainId = Number(BigInt(raw));
    if (!Number.isSafeInteger(chainId)) throw new Error(`Invalid chain id returned by RPC: ${raw}`);
    if (this.expectedChainId !== undefined && chainId !== this.expectedChainId) {
      throw new Error(`Wrong RPC network: expected ${this.expectedChainId}, received ${chainId}.`);
    }
    return chainId;
  }

  async getTransactionCount(address: `0x${string}`, blockTag: 'latest' | 'pending' = 'pending'): Promise<bigint> {
    return BigInt(await this.rpc<string>('eth_getTransactionCount', [address, blockTag]));
  }

  async getBalance(address: `0x${string}`): Promise<bigint> {
    return BigInt(await this.rpc<string>('eth_getBalance', [address, 'latest']));
  }

  async getTransaction(hash: `0x${string}`): Promise<EvmTransaction | null> {
    const tx = await this.rpc<null | {
      hash: `0x${string}`; from: `0x${string}`; to: `0x${string}` | null;
      value: string; input?: `0x${string}`; data?: `0x${string}`; nonce: string;
    }>('eth_getTransactionByHash', [hash]);
    if (!tx) return null;
    return {
      hash: tx.hash,
      from: tx.from,
      to: tx.to,
      value: BigInt(tx.value),
      input: tx.input ?? tx.data ?? '0x',
      nonce: BigInt(tx.nonce),
    };
  }

  async getReceipt(hash: `0x${string}`): Promise<EvmReceipt | null> {
    const receipt = await this.rpc<null | {
      transactionHash: `0x${string}`; status?: string; blockNumber?: string | null;
    }>('eth_getTransactionReceipt', [hash]);
    if (!receipt) return null;
    const status = receipt.status === '0x1' ? 'success' : receipt.status === '0x0' ? 'reverted' : 'unknown';
    return {
      transactionHash: receipt.transactionHash,
      status,
      blockNumber: receipt.blockNumber ? BigInt(receipt.blockNumber) : null,
    };
  }
}
