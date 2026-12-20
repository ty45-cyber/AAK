# Product positioning update — 19 December 2026

## What the competitive audit changed

The initial idea, "agent assurance/security kit for Avalanche", was too broad. Current public alternatives already cover meaningful parts of the stack:

- Evalanche v1.18.0 has an external verifier / remote signer, structured intents, transaction-field binding, calldata decoding, nonce persistence, policy controls, audit logging and a live execution smoke checklist.
- Steward describes a governed credential proxy, approval and policy-bound execution authorization for agents and wallets.
- SmartAgentKit describes policy-enforced smart accounts with onchain spending and session constraints.
- The `agentwallet-sdk` repository/package documents policy, receipt and bridge tests across multiple EVM chains.
- Sigil describes an agent policy gateway and MCP proxy.

This means AAK must not implement a competing signing layer, wallet, spending-policy engine or generic red-team suite.

## Revised wedge

**AAK is an independent, vendor-neutral transaction execution conformance harness.** It invokes the target through its public integration surface and separately observes the chain outcome.

Its differentiator to validate is:

1. Black-box testing from the same interface an agent or developer actually uses (initially MCP).
2. Independent transaction and receipt reconciliation from a separate read-only RPC observer.
3. A portable scenario specification and result format across multiple wallet / agent adapters.
4. Negative and positive controls in one reproducible CI workflow.
5. Evidence that distinguishes policy denial, transport failure, broadcast attempt, transaction execution and receipt reconciliation.

This is an integration assurance tool, not a security certification product.

## Competitive evidence

- Evalanche source and docs: https://github.com/iJaack/evalanche
- Steward: https://github.com/Steward-Fi/steward
- SmartAgentKit: https://github.com/smartagentkit/smartagentkit
- agentwallet-sdk: https://www.npmjs.com/package/agentwallet-sdk
- Sigil: https://docs.sigilcore.com/introduction

## What remains unproven

- Whether third-party Avalanche teams will adopt an independent conformance harness.
- Whether the portable scenario format adds enough value over each SDK's own tests.
- Whether AAK can distinguish a true pre-broadcast denial from an RPC/provider inconsistency for every adapter.
- Whether maintainers will expose a safe test-only hook for expiry and replay scenarios.

These should be resolved through interviews and pilot integration before committing to a six-week build or presenting AAK as a proven market gap.
