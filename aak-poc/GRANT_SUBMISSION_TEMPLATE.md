# Grant Submission Template — Agent Assurance Kit (AAK)

**Instructions:** Replace every `[BRACKETED]` field with your project-specific details before submitting. Sections marked **(REQUIRED)** are mandatory on most grant portals; sections marked **(OPTIONAL)** can be trimmed to fit word limits.

---

## 1. Applicant & Project Metadata (REQUIRED)

| Field | Value |
|---|---|
| Project name | Agent Assurance Kit (AAK) |
| Project short description | Independent, vendor-neutral transaction execution conformance harness for agent wallets on Avalanche Fuji |
| Primary contact | [Your name] |
| Contact email | [Your email] |
| GitHub / repo URL | `https://github.com/[your-org]/aak-poc` (or link to your fork) |
| Primary chain / testnet | Avalanche Fuji C-Chain (chain ID 43113) |
| Target grant program | [e.g., Avalanche Foundation Grant / RetroBuilder / Ethereum Foundation / Gitcoin] |
| Requested amount | $[amount] (USD or equivalent AVAX) |
| Proposed duration | [e.g., 12 weeks] |
| Entity type | [Individual / DAO / registered company] |
| Legal jurisdiction | [Country] |

---

## 2. Executive Summary (REQUIRED, ~200 words)

AAK is an open-source, independent conformance harness that verifies how agent wallets and MCP-based execution systems actually behave on-chain. It invokes a target system through its public integration surface (initially the Evalanche `send_avax` MCP tool via the official MCP SDK), then independently reconciles the result against a read-only Avalanche Fuji RPC observer. AAK never receives private keys, never signs transactions, and never certifies security — it produces reproducible pass/fail evidence for positive and negative controls (allowed transfers, recipient substitution denial, expired approval, replayed nonce, malformed MCP errors).

**Why it matters:** Agent wallets (Evalanche, Steward, SmartAgentKit, Sigil, agentwallet-sdk) each ship their own policy engines and signers, but developers have no portable, vendor-neutral way to prove that a denied transaction was truly denied and that an allowed transaction landed with the right fields. AAK fills that gap with black-box testing plus independent chain observation.

**Current state:** POC complete. 23 automated tests pass (10 original + 13 integration), strict TypeScript typecheck clean, real `evalanche@1.18.0` MCP integration wired, strict scenario schema validation, deterministic redacted reporting, and a Fuji-only CLI. No mocks in the production execution path.

---

## 3. Problem Statement (REQUIRED, ~300 words)

Agent-based on-chain execution is growing, but assurance is fragmented:

- Every agent wallet defines its own policy language, nonce/expiry semantics, and error codes.
- A "success" string from a wallet tool is not proof that the transaction executed as intended on-chain.
- Denied transactions leave no on-chain receipt, so developers cannot distinguish a policy denial from a transport failure.
- Teams cannot port test scenarios between wallet SDKs; each integration requires bespoke test harnesses.
- Mainnet risk: without a strict testnet-only allowlist and independent observer, a misconfigured agent can broadcast real value.

AAK addresses this by separating **execution** (adapter) from **observation** (read-only RPC), producing evidence that distinguishes policy denial, transport error, broadcast attempt, transaction execution, and receipt reconciliation — all on Fuji testnet only, with no custody.

---

## 4. Proposed Solution / Technical Approach (REQUIRED, ~500 words)

### Architecture

AAK consists of four layers:

1. **Scenario definition** — Portable JSON scenarios specifying operation, arguments, expected network/transaction fields, expected decision (`allow`/`deny`), and safety flags.
2. **Execution adapters** — Thin wrappers that invoke the target system. Production adapter drives `evalanche-mcp@1.18.0` over stdio via the official `@modelcontextprotocol/sdk`. Mock adapters exist only for offline CI conformance tests.
3. **Chain observer** — Read-only Avalanche Fuji JSON-RPC observer (`eth_chainId`, `eth_getTransactionCount` pending, `eth_getBalance`, `eth_getTransactionByHash`, `eth_getTransactionReceipt`). Never signs or sends.
4. **Runner + reporter** — ScenarioRunner executes the adapter, polls for receipt, checks sender/recipient/value/calldata/nonce/receipt status, and emits deterministic, redacted JSON reports.

### Safety controls

- Fuji-only chain allowlist (43113); mainnet (43114) refused before adapter invocation.
- Scenario schema validation via `zod`: valid EVM addresses, positive integer values, no production-network flag, no private keys handed to AAK, operator confirmation of test-wallet/recipient control.
- Evidence redaction of credential-like strings/keys; public tx hashes and addresses preserved.
- Generic MCP errors are classified as `error`, never as policy denials, unless a narrow operator-configured matcher confirms policy rejection.

### Evalanche integration

Per the public `iJaack/evalanche` v1.18.0 surface: `npx evalanche-mcp@1.18.0` exposes `send_avax` with `to` and human-readable `value`; the handler returns `{ hash, status }`. AAK connects through `McpClientLike`, normalizes the result, and independently verifies the transaction/receipt on Fuji. Replay and expiry conformance require a separate maintainer-approved signer-level adapter (documented as out of AAK scope).

---

## 5. Current Progress / POC Results (REQUIRED, ~200 words)

| Item | Status |
|---|---|
| Repository | `aak-poc` (TypeScript, Node 22+, ESM, type stripping) |
| Test suite | 23 tests passing, 0 failing |
| Typecheck | `tsc --noEmit` clean |
| Real deps wired | `@modelcontextprotocol/sdk@^1.32.3`, `evalanche@1.18.0`, `zod` |
| Offline conformance | Mock agent + mock chain observer: valid transfer, recipient substitution, expired approval, replay, MCP normalization, mainnet block, invalid input |
| Live-ready path | CLI: `node src/cli.ts run <scenario.json> --rpc-url <fuji-rpc> --out report.json` |
| Reports | Deterministic sorted-key JSON with credential redaction |

### Baseline tests (all passing)

1. Valid action: confirms decision, transaction fields, and receipt
2. Recipient substitution: denied with no chain-state change
3. Expired approval: denied before broadcast
4. Replay: first use allowed, repeated nonce rejected
5. MCP adapter extracts Evalanche-style `{hash, status}`
6. MCP tool error not misclassified as denial
7. Mainnet scenario blocked by default Fuji-only allowlist
8. Invalid address/value rejected before adapter invocation

### New integration tests (all passing)

9. EvalancheMcpSession constructs adapter with expected id
10. McpSdkClient rejects invocation before `start()`
11. McpSdkClient implements `McpClientLike` structural interface
12. Deterministic report serialization with sorted keys
13. Credential redaction keeps public tx hash
14. Redaction in assertion details
15. Loads and validates a conforming scenario file
16. Rejects production-networks-allowed flag
17. Rejects private keys provided to AAK
18. Rejects missing operator confirmation
19. Rejects invalid EVM address
20. Loads all scenarios from a directory sorted by name
21. Redacts credential strings and credential-named keys

---

## 6. Roadmap & Milestones (REQUIRED)

| Milestone | Deliverable | Timeline | Grant funds used for |
|---|---|---|---|
| M1: Hardened POC | Pinned local TypeScript toolchain, CI workflow, `@types/node` installed, 23-test green suite | Weeks 1–2 | Engineering |
| M2: Live Fuji smoke | End-to-end CLI run against funded Fuji test wallet + evalanche-mcp; receipt reconciliation report | Weeks 3–4 | Engineering + test AVAX |
| M3: Scenario catalog | Reusable scenario library (allow/deny/expired/replay/policy-negative) + schema validator docs | Weeks 5–6 | Engineering |
| M4: Reporting & evidence | Deterministic report serialization, redaction utility, CI action, report storage format | Weeks 7–8 | Engineering |
| M5: Signer-level test surface | Maintainer-approved adapter hook for expiry/replay conformance (per Evalanche GAPS.md) | Weeks 9–10 | Engineering |
| M6: Pilot & docs | External developer pilot feedback, README/integration docs, threat model review | Weeks 11–12 | Community + docs |

**Total:** ~[X] weeks.

---

## 7. Deliverables (REQUIRED)

1. Open-source AAK repository (MIT/Apache-2) with contracts, runner, adapters, observer, scenario loader, reporter, CLI.
2. CI pipeline running the 23-test conformance suite on every PR.
3. Documented Evalanche MCP integration guide (Fuji-only, operator-controlled credentials).
4. Scenario library with positive and negative controls.
5. Deterministic, redacted evidence reports.
6. Threat model and safety documentation (no custody, Fuji-only, no mainnet).

---

## 8. Budget Request (REQUIRED)

| Category | Amount (USD) | Notes |
|---|---|---|
| Engineering (core dev) | $[amount] | ~[X] weeks @ $[rate]/week |
| Engineering (signer-level hook) | $[amount] | Contingent on maintainer approval |
| Test AVAX (Fuji) | $[amount] | Funded test wallet for live smoke tests |
| Audit / security review | $[amount] | Optional third-party review of runner + observer |
| Documentation & pilot | $[amount] | Integration guides, pilot coordination |
| Contingency (10%) | $[amount] | |
| **Total requested** | **$[total]** | |

---

## 9. Team (REQUIRED)

| Role | Name | Relevant experience |
|---|---|---|
| Project lead | [Name] | [TypeScript, EVM, agent wallet integrations] |
| Smart contract / EVM reviewer | [Name] | [Solidity, Avalanche, JSON-RPC] |
| Security reviewer | [Name] | [Threat modeling, wallet security] |

Links: [GitHub profiles / LinkedIn / prior grants]

---

## 10. Safety & Security Model (REQUIRED)

- **No custody:** AAK never receives private keys, signer tokens, verifier keys, or mnemonics. evalanche-mcp holds operator credentials in its own environment.
- **Testnet only:** Default chain allowlist is Fuji (43113). Mainnet (43114) is refused before any adapter invocation. `--allow-mainnet` is not honored.
- **No synthetic evidence:** Adapters never invent transaction hashes; the observer independently resolves tx/receipt from RPC.
- **Error ≠ denial:** Generic MCP/transport errors are classified as `error`, not policy denials, unless a narrow operator classifier confirms policy rejection.
- **Operator responsibility:** Live runs require a dedicated funded Fuji test wallet and an operator-controlled recipient. Concurrent wallet use invalidates nonce/balance corroboration.

---

## 11. Open Source & Community (OPTIONAL)

- License: [MIT / Apache-2.0]
- Repo: [URL]
- Issues: [URL]
- Community call cadence: [e.g., biweekly]
- Target adopters: Agent wallet teams, Avalanche subnet developers, auditor teams needing black-box execution evidence.

---

## 12. Evaluation & Success Metrics (OPTIONAL)

- [ ] Test suite green (23+ tests) on every CI run
- [ ] Live Fuji smoke: allowed transfer verified against RPC with matching sender/recipient/value/calldata/receipt status
- [ ] Negative controls: denied recipient produces no tx hash, unchanged pending nonce, unchanged recipient balance
- [ ] External developer pilot: one third-party team runs AAK against their adapter and files feedback
- [ ] Report determinism: identical inputs produce byte-identical redacted reports

---

## 13. Risks & Mitigations (OPTIONAL)

| Risk | Mitigation |
|---|---|
| evalanche-mcp requires maintainer-approved signer hook for expiry/replay | Documented as out of AAK scope; AAK reports INCONCLUSIVE when evidence is insufficient |
| RPC provider inconsistency / delay | Runner returns error/inconclusive, never a false pass |
| Credential leakage in evidence | Redaction utility; secrets never committed; `.env` gitignored |
| Mainnet broadcast | Fuji-only allowlist; refusal before adapter invocation |
| Low third-party adoption | Pilot program; vendor-neutral portable scenario format |

---

## 14. References (OPTIONAL)

- AAK README: `aak-poc/README.md`
- Evalanche integration design: `aak-poc/EVALANCHE_INTEGRATION.md` (top-level)
- POC results: `aak-poc/POC_RESULTS.md` (top-level)
- Threat model: `aak-poc/docs/THREAT_MODEL.md`
- Adapter contract: `aak-poc/docs/ADAPTER_CONTRACT.md`
- Evalanche public repo: https://github.com/iJaack/evalanche (release v1.18.0)

---

## Submission Checklist

- [ ] All `[BRACKETED]` fields replaced
- [ ] Repo link is public and the `aak-poc` build/tests pass (`npm test`, `npm run typecheck`)
- [ ] No private keys, mnemonics, or signer tokens in the repo
- [ ] Budget totals match the grant program's caps
- [ ] Timeline aligns with the grant program's funding period

---

**Tip:** If the grant portal has a strict word count, prioritize sections 1–3 and 6–8 (metadata, executive summary, problem, roadmap, deliverables, budget). Attach this full template as a supplementary PDF where allowed.
