# Evalanche integration spike

## Verified public integration surface

Research against the public `iJaack/evalanche` repository on 19 December 2026 found:

- The repository README identifies release `v1.18.0` and package `evalanche@1.18.0`.
- Evalanche ships an MCP server (`npx evalanche-mcp`).
- The MCP tool catalogue includes `send_avax` with `to` and human-readable `value` arguments.
- In the current source, the `send_avax` handler calls `agent.send(...)` and returns `{ hash: txResult.hash, status: txResult.receipt.status }`.
- The source has a remote signer with verifier-approved structured intents, transaction-field matching, calldata decoding, policy checks, nonce persistence and audit logging.
- The repository has a live-smoke checklist that calls for small funded execution checks and reconciliation. The current gaps document distinguishes automated public reads from funded execution certification.

Primary source links:

- https://github.com/iJaack/evalanche
- https://github.com/iJaack/evalanche/blob/main/src/mcp/server.ts
- https://github.com/iJaack/evalanche/blob/main/src/signer/intent.ts
- https://github.com/iJaack/evalanche/blob/main/src/signer/server.ts
- https://github.com/iJaack/evalanche/blob/main/GAPS.md
- https://github.com/iJaack/evalanche/blob/main/docs/live-smoke-checklist.md

## Integration design

1. Start Evalanche MCP in a controlled local environment with a dedicated Fuji-only test wallet.
2. Connect through an MCP client (AAK accepts the structural `McpClientLike` interface).
3. Call `tools/list` and confirm the exact live tool schema before using it.
4. Invoke `send_avax` through MCP with a tiny test transfer to an operator-controlled recipient.
5. Normalize the MCP result. The current source returns `hash` and `status` for this tool.
6. Independently query Fuji RPC for the transaction and receipt and compare sender, recipient, value, calldata and receipt status.
7. Run a policy-negative recipient case against the configured target policy and confirm no transaction hash, unchanged pending nonce and unchanged recipient balance.

## Scope restrictions

- Do not use mainnet or valuable assets.
- Do not put Evalanche wallet keys, verifier keys or signer bearer tokens into AAK.
- AAK must not alter the target signer's allowlist, spending policy or verifier configuration.
- Do not classify generic RPC failures, timeouts or malformed MCP results as policy denials.
- The `send_avax` MCP tool alone does not expose signer approval nonce/expiry fields. Expired-approval and replay conformance require a separate signer-level test adapter or a maintainer-provided test harness. Do not claim those cases are covered by the `send_avax` MCP adapter.
- A successful single transfer does not certify the full Evalanche product, wallet or signer.

## Pilot ask

Request a maintainer-approved integration environment and a stable, test-only way to trigger:

- allowed native transfer;
- recipient or amount policy denial;
- expired verifier approval;
- repeated approval nonce;
- transaction receipt reconciliation.

AAK remains read-only with respect to target configuration. The pilot should use disposable test credentials and operator-controlled recipient addresses.
