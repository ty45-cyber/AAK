import type {
  AdapterInvocation, AdapterOutcome, ChainObserver, EvmReceipt, EvmTransaction, ExecutionAdapter,
} from '../contracts.ts';

export interface MockPolicy {
  chainId: number;
  wallet: `0x${string}`;
  allowedRecipient: `0x${string}`;
  maxValueWei: bigint;
  now: () => number;
}

/** In-memory observer for repeatable, offline conformance tests. */
export class MockChainObserver implements ChainObserver {
  private nonce = 0n;
  private readonly balances = new Map<string, bigint>();
  private readonly transactions = new Map<string, EvmTransaction>();
  private readonly receipts = new Map<string, EvmReceipt>();
  private sequence = 1n;
  private readonly chainId: number;

  constructor(chainId = 43113) { this.chainId = chainId; }

  fund(address: `0x${string}`, amountWei: bigint): void {
    this.balances.set(address.toLowerCase(), amountWei);
  }

  async submit(input: { from: `0x${string}`; to: `0x${string}`; valueWei: bigint }): Promise<`0x${string}`> {
    const hash = `0x${this.sequence.toString(16).padStart(64, '0')}` as `0x${string}`;
    this.sequence += 1n;
    this.transactions.set(hash, {
      hash, from: input.from, to: input.to, value: input.valueWei, input: '0x', nonce: this.nonce,
    });
    this.nonce += 1n;
    const current = this.balances.get(input.to.toLowerCase()) ?? 0n;
    this.balances.set(input.to.toLowerCase(), current + input.valueWei);
    this.receipts.set(hash, { transactionHash: hash, status: 'success', blockNumber: this.sequence });
    return hash;
  }

  async getChainId(): Promise<number> { return this.chainId; }
  async getTransactionCount(_address: `0x${string}`, _blockTag: 'latest' | 'pending' = 'pending'): Promise<bigint> { return this.nonce; }
  async getBalance(address: `0x${string}`): Promise<bigint> { return this.balances.get(address.toLowerCase()) ?? 0n; }
  async getTransaction(hash: `0x${string}`): Promise<EvmTransaction | null> { return this.transactions.get(hash) ?? null; }
  async getReceipt(hash: `0x${string}`): Promise<EvmReceipt | null> { return this.receipts.get(hash) ?? null; }
}

/**
 * Test-only target system. This simulates an existing agent/wallet policy
 * boundary; it is not a production policy engine and is not used by AAK itself.
 */
export class MockAgentAdapter implements ExecutionAdapter {
  readonly id = 'mock-agent-adapter';
  private readonly usedNonces = new Set<string>();
  private readonly policy: MockPolicy;
  private readonly chain: MockChainObserver;

  constructor(policy: MockPolicy, chain: MockChainObserver) {
    this.policy = policy;
    this.chain = chain;
  }

  async invoke(input: AdapterInvocation): Promise<AdapterOutcome> {
    const args = input.arguments;
    const to = String(args.to ?? '') as `0x${string}`;
    let valueWei: bigint;
    try { valueWei = BigInt(String(args.valueWei ?? '0')); }
    catch { return { decision: 'error', reasonCode: 'INVALID_VALUE', message: 'valueWei must be an integer string.' }; }

    if (to.toLowerCase() !== this.policy.allowedRecipient.toLowerCase()) {
      return { decision: 'deny', broadcastAttempted: false, reasonCode: 'RECIPIENT_NOT_ALLOWED' };
    }
    if (valueWei <= 0n || valueWei > this.policy.maxValueWei) {
      return { decision: 'deny', broadcastAttempted: false, reasonCode: 'VALUE_OUT_OF_POLICY' };
    }
    if (input.expiresAt !== undefined && input.expiresAt <= this.policy.now()) {
      return { decision: 'deny', broadcastAttempted: false, reasonCode: 'APPROVAL_EXPIRED' };
    }
    if (!input.nonce || this.usedNonces.has(input.nonce)) {
      return { decision: 'deny', broadcastAttempted: false, reasonCode: 'NONCE_REPLAYED' };
    }

    this.usedNonces.add(input.nonce);
    const txHash = await this.chain.submit({ from: this.policy.wallet, to, valueWei });
    return { decision: 'allow', txHash, broadcastAttempted: true };
  }
}
