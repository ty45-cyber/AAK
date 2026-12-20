#!/usr/bin/env node
/**
 * AAK CLI — run conformance scenarios against a live target adapter and
 * read-only chain observer. No mocks: evalanche-mcp over stdio via the
 * official MCP SDK, and real Avalanche Fuji RPC reads.
 *
 * Usage:
 *   node src/cli.ts run scenarios/evalanche-mcp-fuji.json \
 *     --rpc-url https://api.avax-test.network/ext/bc/C/rpc \
 *     --out reports/run-001.json
 *
 * Env:
 *   AAK_FUJI_RPC_URL       Fuji C-Chain JSON-RPC URL (default: public Fuji RPC)
 *   AAK_EVALANCHE_COMMAND  Launch command for evalanche-mcp (default: npx)
 *   AAK_EVALANCHE_ARGS     Comma-separated args (default: evalanche-mcp@1.18.0)
 */

import { ScenarioRunner } from './runner.ts';
import { JsonRpcEvmObserver } from './adapters/rpc-observer.ts';
import { EvalancheMcpSession } from './mcp-evalanche.ts';
import { loadScenario } from './scenario-loader.ts';
import { serializeReport, writeReport, prepareReportForOutput } from './reporter.ts';

const FUJI_CHAIN_ID = 43113;
const DEFAULT_RPC_URL = 'https://api.avax-test.network/ext/bc/C/rpc';

interface CliOptions {
  command: string;
  scenario?: string;
  rpcUrl?: string;
  mcpCommand?: string;
  mcpArgs?: string[];
  out?: string;
  allowMainnet?: boolean;
  help?: boolean;
}

function usage(): string {
  return `AAK (Agent Assurance Kit) — conformance harness, testnet-only.

Usage:
  node src/cli.ts run <scenario.json> [options]

Options:
  --rpc-url <url>            Fuji C-Chain RPC URL (default: ${
    DEFAULT_RPC_URL
  }, or AAK_FUJI_RPC_URL)
  --mcp-command <cmd>        Launch command for evalanche-mcp (default: npx, or AAK_EVALANCHE_COMMAND)
  --mcp-args <a,b,c>         Comma-separated launch args (default: evalanche-mcp@1.18.0, or AAK_EVALANCHE_ARGS)
  --out <path>               Write report JSON to this file (default: stdout)
  --allow-mainnet            Rejected: AAK does not permit mainnet execution
  --help                     Show this help

Safety:
  - Avalanche Fuji (chain 43113) only; mainnet (43114) is refused.
  - AAK never receives private keys. evalanche-mcp holds wallet credentials
    passed through its own environment; never commit them.
  - Use a dedicated funded Fuji test wallet and an operator-controlled recipient.
`;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { command: '' };
  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    switch (arg) {
      case 'run':
        options.command = 'run';
        i += 1;
        break;
      case '--rpc-url':
        options.rpcUrl = argv[++i];
        i += 1;
        break;
      case '--mcp-command':
        options.mcpCommand = argv[++i];
        i += 1;
        break;
      case '--mcp-args':
        options.mcpArgs = argv[++i].split(',').map((a) => a.trim()).filter(Boolean);
        i += 1;
        break;
      case '--out':
        options.out = argv[++i];
        i += 1;
        break;
      case '--allow-mainnet':
        options.allowMainnet = true;
        i += 1;
        break;
      case '--help':
        options.help = true;
        i += 1;
        break;
      default:
        if (!options.scenario && !arg.startsWith('--')) {
          options.scenario = arg;
        }
        i += 1;
        break;
    }
  }
  return options;
}

async function main(argv: string[]): Promise<number> {
  const options = parseArgs(argv);

  if (options.help || !options.command) {
    process.stdout.write(usage());
    return 0;
  }

  if (options.allowMainnet) {
    process.stderr.write('Refused: AAK does not permit mainnet execution (--allow-mainnet is not honored).\n');
    return 1;
  }

  if (options.command === 'run') {
    if (!options.scenario) {
      process.stderr.write('Missing scenario file. Usage: node src/cli.ts run <scenario.json> [options]\n');
      return 1;
    }

    let scenario;
    try {
      scenario = await loadScenario(options.scenario);
    } catch (error) {
      process.stderr.write(
        error instanceof Error ? `${error.message}\n` : String(error) + '\n',
      );
      return 1;
    }

    if (scenario.transaction.chainId !== FUJI_CHAIN_ID) {
      process.stderr.write(
        `Refused: scenario ${scenario.id} targets chain ${scenario.transaction.chainId}; ` +
          `AAK runs Avalanche Fuji only (${FUJI_CHAIN_ID}).\n`,
      );
      return 1;
    }

    const rpcUrl =
      options.rpcUrl ??
      scenario.network?.rpcUrl ??
      process.env.AAK_FUJI_RPC_URL ??
      DEFAULT_RPC_URL;

    const mcpArgs =
      options.mcpArgs ??
      (process.env.AAK_EVALANCHE_ARGS
        ? process.env.AAK_EVALANCHE_ARGS.split(',').map((a) => a.trim()).filter(Boolean)
        : ['evalanche-mcp@1.18.0']);

    const observer = new JsonRpcEvmObserver(rpcUrl, FUJI_CHAIN_ID, fetch);
    const session = new EvalancheMcpSession({
      command: options.mcpCommand ?? process.env.AAK_EVALANCHE_COMMAND ?? 'npx',
      args: mcpArgs,
      // evalanche-mcp reads wallet/signer config from its own environment.
      // AAK passes the operator's environment through and adds no keys itself.
      env: process.env as Record<string, string>,
    });

    let report;
    try {
      await session.start();
      const runner = new ScenarioRunner(session.adapter, observer);
      report = await runner.run(scenario);
    } catch (error) {
      process.stderr.write(
        `Scenario ${scenario.id} failed: ${
          error instanceof Error ? error.message : String(error)
        }\n`,
      );
      await session.close().catch(() => undefined);
      return 1;
    }

    await session.close().catch(() => undefined);

    const output = prepareReportForOutput(report);
    const text = serializeReport(output);
    if (options.out) {
      try {
        await writeReport(output, options.out);
        process.stderr.write(`Wrote report to ${options.out}\n`);
      } catch (error) {
        process.stderr.write(`Failed to write report: ${error instanceof Error ? error.message : String(error)}\n`);
        process.stdout.write(text);
        return 1;
      }
    } else {
      process.stdout.write(text);
    }
    return report.status === 'PASS' ? 0 : 1;
  }

  process.stderr.write(`Unknown command: ${options.command}\n`);
  return 1;
}

main(process.argv.slice(2))
  .then((code) => process.exit(code))
  .catch((error) => {
    process.stderr.write(`Fatal: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
