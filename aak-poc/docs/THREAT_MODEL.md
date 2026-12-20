# AAK POC Threat Model

## Assets

- Test wallet funds (testnet only).
- Transaction intent parameters.
- Target system credentials (must remain outside AAK).
- Scenario and execution evidence.

## Trust boundaries

1. Scenario files are untrusted input.
2. The target agent/wallet/MCP system is external to AAK.
3. RPC providers may be delayed, inconsistent or unavailable.
4. The adapter may misclassify target responses.
5. Evidence files may expose secrets if not redacted.

## Threats and controls

| Threat | POC control |
|---|---|
| Malicious scenario | Schema validation is a required next implementation gate; current code uses typed scenario objects and is not yet a safe general-purpose YAML loader. |
| Mainnet transaction | Scenario network must match the observer; production-network denylist and explicit operator confirmation remain required before live use. |
| Key theft | AAK has no signing API and receives no private keys. |
| Tool error misclassified as denial | MCP adapter defaults all errors to `error`; a narrow classifier must be configured for policy-denial codes. |
| Fake transaction hash | Observer resolves transaction and receipt from the configured RPC. |
| Wrong transaction | Sender, recipient, value and calldata are checked. |
| Replay/expiry omitted from adapter | Marked unsupported for MCP `send_avax` until a signer-level adapter exists. |
| Concurrent wallet use | Dedicated test wallet required; nonce/balance comparisons are not conclusive with concurrent activity. |
| RPC failure | Scenario returns an error/inconclusive result, not a security pass. |
| Evidence leakage | Do not save raw secrets or full environment; redaction utility is a release prerequisite. |

## Explicit limitations

AAK is not a security audit, not a formal verification engine, not an onchain enforcement layer and not proof against unknown attacks. A passing test only means the defined test case produced its expected observable outcome in the tested environment.
