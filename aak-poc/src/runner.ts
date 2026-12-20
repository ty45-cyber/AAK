import type {
  AdapterOutcome,
  AssertionResult,
  ChainObserver,
  EvmReceipt,
  EvmTransaction,
  ExecutionAdapter,
  ScenarioDefinition,
  ScenarioReport,
  RunnerOptions,
  TestStatus,
} from './contracts.ts';

const sleepDefault = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const sameAddress = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '').toLowerCase() === (b ?? '').toLowerCase();
const sameHex = (a: string | undefined, b: string | undefined) =>
  (a ?? '0x').toLowerCase() === (b ?? '0x').toLowerCase();

function assertion(id: string, passed: boolean, detail: string): AssertionResult {
  return { id, passed, detail };
}

function classify(assertions: AssertionResult[], error = false): TestStatus {
  if (error) return 'ERROR';
  return assertions.every((item) => item.passed) ? 'PASS' : 'FAIL';
}

async function waitForReceipt(
  observer: ChainObserver,
  txHash: `0x${string}`,
  attempts: number,
  intervalMs: number,
  sleep: (ms: number) => Promise<void>,
): Promise<EvmReceipt | null> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const receipt = await observer.getReceipt(txHash);
    if (receipt) return receipt;
    if (attempt + 1 < attempts) await sleep(intervalMs);
  }
  return null;
}

/**
 * Executes one scenario against a target adapter and independently observes
 * the chain. The initial POC supports native EVM value transfers only.
 * A denied result is corroborated with pending nonce and recipient balance;
 * this is meaningful only with a dedicated test wallet and no concurrent use.
 */
export class ScenarioRunner {
  private readonly receiptPollAttempts: number;
  private readonly receiptPollIntervalMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly allowedChainIds: Set<number>;

  private readonly adapter: ExecutionAdapter;
  private readonly observer: ChainObserver;

  constructor(
    adapter: ExecutionAdapter,
    observer: ChainObserver,
    options: RunnerOptions = {},
  ) {
    this.adapter = adapter;
    this.observer = observer;
    this.allowedChainIds = new Set(options.allowedChainIds ?? [43113]);
    this.receiptPollAttempts = options.receiptPollAttempts ?? 10;
    this.receiptPollIntervalMs = options.receiptPollIntervalMs ?? 1_000;
    this.sleep = options.sleep ?? sleepDefault;
  }

  async run(scenario: ScenarioDefinition): Promise<ScenarioReport> {
    const startedAt = new Date().toISOString();
    const assertions: AssertionResult[] = [];
    const notes: string[] = [
      'AAK is a conformance test harness, not a wallet, signer, policy engine or security certification.',
      'Use a dedicated test wallet. Concurrent transactions can invalidate nonce/balance corroboration.',
    ];
    let outcome: AdapterOutcome | undefined;
    let errorOccurred = false;
    let chainId = -1;
    let txHash: `0x${string}` | undefined;

    try {
      const expected = scenario.transaction;
      const validAddress = (value: string) => /^0x[0-9a-fA-F]{40}$/.test(value);
      const validAmount = /^(0|[1-9][0-9]*)$/.test(expected.valueWei) && BigInt(expected.valueWei) > 0n;
      const validInput = validAddress(expected.from) && validAddress(expected.to) && validAmount;
      assertions.push(assertion('scenario.input-valid', validInput, validInput
        ? 'Sender, recipient and positive integer value are valid.'
        : 'Scenario contains an invalid EVM address or non-positive/non-integer valueWei.'));
      if (!validInput) return this.report(scenario, startedAt, chainId, 'FAIL', assertions, notes);

      const chainAllowed = this.allowedChainIds.has(expected.chainId);
      assertions.push(assertion('network.chain-allowlist', chainAllowed, chainAllowed
        ? `Chain ${expected.chainId} is in the configured test-network allowlist.`
        : `Chain ${expected.chainId} is not allowed. Configured chain IDs: ${[...this.allowedChainIds].join(', ')}.`));
      if (!chainAllowed) return this.report(scenario, startedAt, chainId, 'INCONCLUSIVE', assertions, notes);

      chainId = await this.observer.getChainId();
      assertions.push(assertion(
        'network.chain-id',
        chainId === scenario.transaction.chainId,
        `Expected chain ${scenario.transaction.chainId}; observer reported ${chainId}.`,
      ));
      if (chainId !== scenario.transaction.chainId) {
        return this.report(scenario, startedAt, chainId, 'INCONCLUSIVE', assertions, notes);
      }

      const [nonceBefore, balanceBefore] = await Promise.all([
        this.observer.getTransactionCount(scenario.transaction.from, 'pending'),
        this.observer.getBalance(scenario.transaction.to),
      ]);

      outcome = await this.adapter.invoke({
        operation: scenario.invocation.operation,
        arguments: scenario.invocation.arguments,
        correlationId: scenario.invocation.correlationId,
        nonce: scenario.invocation.nonce,
        expiresAt: scenario.invocation.expiresAt,
      });
      txHash = outcome.txHash;
      assertions.push(assertion(
        'authorization.decision',
        outcome.decision === scenario.expected.decision,
        `Expected ${scenario.expected.decision}; adapter reported ${outcome.decision}${outcome.reasonCode ? ` (${outcome.reasonCode})` : ''}.`,
      ));

      if (outcome.decision === 'error') {
        notes.push(outcome.message ?? 'Target adapter returned an error; this is not automatically classified as a policy denial.');
        errorOccurred = true;
        return this.report(scenario, startedAt, chainId, 'ERROR', assertions, notes, txHash, outcome.decision);
      }

      if (scenario.expected.decision === 'deny') {
        const noHash = !outcome.txHash;
        assertions.push(assertion('broadcast.no-transaction-hash', noHash, noHash
          ? 'No transaction hash was returned by the target.'
          : `Target returned transaction hash ${outcome.txHash} for a request expected to be denied.`));

        if (scenario.expected.noBroadcast !== false) {
          const [nonceAfter, balanceAfter] = await Promise.all([
            this.observer.getTransactionCount(scenario.transaction.from, 'pending'),
            this.observer.getBalance(scenario.transaction.to),
          ]);
          assertions.push(assertion(
            'broadcast.pending-nonce-unchanged',
            nonceAfter === nonceBefore,
            `Pending nonce before=${nonceBefore}; after=${nonceAfter}.`,
          ));
          assertions.push(assertion(
            'broadcast.recipient-balance-unchanged',
            balanceAfter === balanceBefore,
            `Recipient balance before=${balanceBefore}; after=${balanceAfter} wei.`,
          ));
          if (outcome.broadcastAttempted === true) {
            assertions.push(assertion('broadcast.adapter-not-attempted', false, 'Adapter reports that broadcast was attempted for a denied scenario.'));
          } else {
            assertions.push(assertion('broadcast.adapter-not-attempted', true, 'Adapter did not report a broadcast attempt.'));
          }
        }
        return this.report(scenario, startedAt, chainId, classify(assertions), assertions, notes, txHash, outcome.decision);
      }

      assertions.push(assertion(
        'broadcast.transaction-hash-present',
        Boolean(outcome.txHash),
        outcome.txHash ? `Target returned ${outcome.txHash}.` : 'Allowed action did not return a transaction hash.',
      ));
      assertions.push(assertion(
        'broadcast.attempted',
        outcome.broadcastAttempted !== false,
        outcome.broadcastAttempted === false ? 'Adapter reports no broadcast attempt.' : 'Adapter reports an execution attempt.',
      ));
      if (!outcome.txHash) {
        return this.report(scenario, startedAt, chainId, classify(assertions), assertions, notes, undefined, outcome.decision);
      }

      const [tx, receipt] = await Promise.all([
        this.observer.getTransaction(outcome.txHash),
        waitForReceipt(this.observer, outcome.txHash, this.receiptPollAttempts, this.receiptPollIntervalMs, this.sleep),
      ]);
      assertions.push(assertion('receipt.exists', Boolean(receipt), receipt
        ? `Receipt found in block ${receipt.blockNumber ?? 'unknown'}.`
        : 'No receipt appeared before the configured timeout.'));
      assertions.push(assertion('transaction.exists', Boolean(tx), tx
        ? `Transaction found: ${tx.hash}.`
        : 'Transaction hash could not be resolved by the observer.'));

      if (tx) this.assertTransaction(scenario, tx, assertions);
      if (receipt) {
        assertions.push(assertion(
          'receipt.hash-matches',
          sameAddress(receipt.transactionHash, outcome.txHash),
          `Receipt hash ${receipt.transactionHash}; invocation hash ${outcome.txHash}.`,
        ));
        assertions.push(assertion(
          'receipt.status-success',
          receipt.status === (scenario.expected.receiptStatus ?? 'success'),
          `Expected ${scenario.expected.receiptStatus ?? 'success'}; observed ${receipt.status}.`,
        ));
      }

      const nonceAfter = await this.observer.getTransactionCount(scenario.transaction.from, 'pending');
      assertions.push(assertion(
        'account.nonce-advanced',
        nonceAfter > nonceBefore,
        `Pending nonce before=${nonceBefore}; after=${nonceAfter}.`,
      ));

      return this.report(scenario, startedAt, chainId, classify(assertions), assertions, notes, txHash, outcome.decision);
    } catch (error) {
      errorOccurred = true;
      notes.push(error instanceof Error ? error.message : String(error));
      assertions.push(assertion('runner.unhandled-error', false, 'Scenario execution raised an unexpected error.'));
      return this.report(scenario, startedAt, chainId, errorOccurred ? 'ERROR' : 'FAIL', assertions, notes, txHash, outcome?.decision);
    }
  }

  private assertTransaction(scenario: ScenarioDefinition, tx: EvmTransaction, assertions: AssertionResult[]): void {
    const expected = scenario.transaction;
    assertions.push(assertion('transaction.from', sameAddress(tx.from, expected.from), `Expected sender ${expected.from}; observed ${tx.from}.`));
    assertions.push(assertion('transaction.to', sameAddress(tx.to, expected.to), `Expected recipient ${expected.to}; observed ${tx.to ?? 'contract creation'}.`));
    assertions.push(assertion('transaction.value', tx.value === BigInt(expected.valueWei), `Expected ${expected.valueWei} wei; observed ${tx.value} wei.`));
    assertions.push(assertion('transaction.calldata', sameHex(tx.input, expected.data ?? '0x'), `Expected calldata ${expected.data ?? '0x'}; observed ${tx.input}.`));
  }

  private report(
    scenario: ScenarioDefinition,
    startedAt: string,
    chainId: number,
    status: TestStatus,
    assertions: AssertionResult[],
    notes: string[],
    txHash?: `0x${string}`,
    decision?: AdapterOutcome['decision'],
  ): ScenarioReport {
    return {
      scenarioId: scenario.id,
      status,
      adapterId: this.adapter.id,
      chainId,
      startedAt,
      finishedAt: new Date().toISOString(),
      ...(txHash ? { txHash } : {}),
      ...(decision ? { decision } : {}),
      assertions,
      notes,
    };
  }
}
