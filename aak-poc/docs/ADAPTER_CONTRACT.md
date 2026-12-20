# AAK Adapter Contract v0.1

## Purpose

AAK is an independent conformance harness. It invokes an existing agent or wallet system through an adapter, then observes the public EVM chain through a separate read-only observer. AAK does not hold keys, sign transactions, enforce spending policy, or certify that a system is secure.

## Execution adapter

An `ExecutionAdapter` implements:

```ts
interface ExecutionAdapter {
  readonly id: string;
  invoke(input: AdapterInvocation): Promise<AdapterOutcome>;
}
```

The adapter maps an AAK scenario to the target interface (SDK method, HTTP endpoint, MCP tool, or test-only signer API). It returns a normalized decision and, when applicable, the transaction hash returned by the target.

### Required behavior

- Never return a synthetic transaction hash.
- Never convert arbitrary transport errors into policy denials.
- Classify a denial only when a stable target error code or explicitly configured narrow matcher confirms policy rejection.
- Redact credentials, bearer tokens, mnemonic phrases, private keys and personal data from evidence.
- Report the target's actual outcome, including unknown/inconclusive states.

## Chain observer

A `ChainObserver` is read-only. It reads:

- `eth_chainId`
- pending sender nonce (`eth_getTransactionCount` with `pending`)
- recipient balance (`eth_getBalance`)
- transaction (`eth_getTransactionByHash`)
- receipt (`eth_getTransactionReceipt`)

The runner defaults to a Fuji-only chain allowlist (`43113`) and refuses mainnet (`43114`) before invoking an adapter. The POC only asserts simple native EVM transfers. Contract calls, ERC-20 transfer logs, account-abstraction UserOperations, bridge receipts and cross-chain settlement require additional domain-specific observers.

## Scenario semantics

A scenario describes:

- operation/tool name and arguments;
- expected network and transaction fields;
- expected authorization decision;
- expected receipt status for allowed writes;
- whether a denied request must produce no broadcast.

## No-broadcast assertion

For a denied request, AAK checks that the adapter classified a policy denial, no transaction hash was returned, the adapter did not report a broadcast attempt, the pending sender nonce did not advance, and the recipient balance did not change.

These checks are corroborative rather than cryptographic proof that no transaction ever entered any mempool. They require a dedicated test wallet with no concurrent use. A provider can also be incomplete or delayed. AAK should report INCONCLUSIVE whenever the evidence does not support a reliable assertion.

## Receipt verification

For an allowed request, AAK independently fetches the transaction and receipt and checks sender, recipient, value, calldata, receipt hash, success status and pending nonce advancement. It does not rely solely on a success string returned by the target tool.
