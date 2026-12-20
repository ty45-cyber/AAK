# Agent Assurance Kit (AAK) — Technical POC

**Status:** POC / adapter contract v0.1  
**Target:** Avalanche Fuji C-Chain (chain ID 43113)  
**Current scope:** Native EVM transfer conformance only  
**No custody:** AAK never receives private keys or signs transactions.

## What this POC proves

The harness separates two responsibilities:

1. `ExecutionAdapter` invokes an existing agent, wallet or MCP tool.
2. `ChainObserver` independently reads the EVM chain to verify the transaction and receipt.

The test suite covers:

- allowed transaction + receipt verification;
- unauthorized recipient denial + no-broadcast corroboration;
- expired approval rejection;
- replayed nonce rejection;
- MCP result normalization for Evalanche-style `{ hash, status }` responses;
- distinction between policy denials and generic MCP/network errors.

The first four cases use a deterministic in-memory target and chain observer. They prove the AAK runner and adapter contract, **not** the behavior of an external wallet or Evalanche deployment.

## Requirements

- Node.js 22.16 or newer.
- No third-party runtime dependencies for the offline POC tests.

## Run tests

```bash
npm test
```

The test command uses Node's experimental TypeScript type stripping. A production release should compile with a pinned TypeScript toolchain instead.

## Project layout

```text
src/
  contracts.ts                     # Stable adapter and observer ports
  runner.ts                        # Scenario runner and assertions
  adapters/
    mcp-tool-adapter.ts            # Injected MCP client adapter
    rpc-observer.ts                # Read-only JSON-RPC observer
    mock-adapter.ts                # Offline deterministic target fixture
scenarios/
  evalanche-mcp-fuji.example.json  # Example only; replace addresses
 test/
  runner.test.ts                   # Offline conformance tests
docs/
  ADAPTER_CONTRACT.md
  EVALANCHE_INTEGRATION.md
  THREAT_MODEL.md
```

## Run the tests

Expected output: ten passing Node test cases.

## Evalanche integration

See [`docs/EVALANCHE_INTEGRATION.md`](docs/EVALANCHE_INTEGRATION.md). Evalanche v1.18.0's public MCP server exposes `send_avax`; its handler returns a transaction hash and receipt status. AAK can call that tool through an injected MCP client and independently verify the result through the Fuji RPC observer.

Important: the MCP `send_avax` surface does not expose verifier approval nonce/expiry fields. Replay and expired-approval tests require a separate, maintainer-approved signer-level adapter. The example config is not a ready-to-run production configuration.

## Critical safety rules

- Use a dedicated test wallet funded only with test AVAX.
- Use only Avalanche Fuji; never use mainnet for the POC.
- Use a recipient address controlled by the test operator.
- Never commit mnemonics, private keys, signer tokens or verifier keys.
- Do not treat RPC failures as successful denials.
- Do not treat a passing test suite as a security certification.

## Next engineering gates

1. Add strict runtime schema validation for scenario files.
2. Wire a real MCP SDK client and a pinned Evalanche package version.
3. Verify live Fuji transaction and receipt independently.
4. Add a maintainer-approved signer test surface for expiry and replay.
5. Add evidence redaction, deterministic report serialization and CI action.
6. Obtain independent developer pilot feedback before expanding the product.
