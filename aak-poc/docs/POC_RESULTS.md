# POC test results

## Execution environment

- Node.js: v22.16.0
- Test runner: Node built-in test runner
- TypeScript execution: Node experimental type stripping
- External network in automated tests: not used
- External wallet: not used
- Private keys: not used
- Blockchain transactions: none

## Results

| Test | Result | What it proves |
|---|---|---|
| Valid action | PASS | Runner checks allow decision, tx fields, receipt and nonce advancement against the deterministic fixture. |
| Recipient substitution | PASS | Fixture denies the altered recipient; runner observes no tx hash and no mock chain-state change. |
| Expired approval | PASS | Fixture denies an expired approval timestamp. |
| Replay | PASS | Fixture accepts a nonce once and rejects its repeated use. |
| MCP success normalization | PASS | Adapter extracts an Evalanche-style `{ hash, status }` response. |
| MCP error classification | PASS | Generic MCP failure is not misclassified as a policy denial. |
| Fuji RPC observer parsing | PASS | Read-only observer correctly parses chain ID, nonce, balance, transaction and receipt from a mocked RPC endpoint. |
| Wrong network | PASS | Observer refuses an unexpected chain ID. |
| Mainnet safety gate | PASS | Default runner blocks chain 43114 before invoking an adapter. |
| Invalid scenario input | PASS | Invalid EVM addresses/non-positive values are rejected before invocation. |

**Total: 10 tests passed.**

## What has not yet been proven

- No live Evalanche process was started.
- No actual Fuji transaction was broadcast.
- No maintainer-approved signer-level expiry/replay integration exists yet.
- No external developer has piloted the harness.
- Source files passed a strict `tsc --noEmit` check using the globally installed TypeScript 5.8.3. Full test-file typechecking and a pinned local build remain pending because `@types/node` is not installed in this environment.

The offline tests validate AAK's orchestration and adapter behavior only. They do not validate Evalanche or any other external product. A separate attempt to call the public Fuji RPC from this build environment could not resolve its hostname, so no live Fuji read or transaction was completed.
