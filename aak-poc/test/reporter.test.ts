import test from 'node:test';
import assert from 'node:assert/strict';
import { serializeReport, prepareReportForOutput } from '../src/reporter.ts';
import type { ScenarioReport } from '../src/contracts.ts';

const report: ScenarioReport = {
  scenarioId: 'valid-transfer',
  status: 'PASS',
  adapterId: 'evalanche-mcp',
  chainId: 43113,
  startedAt: '2026-12-19T00:00:00.000Z',
  finishedAt: '2026-12-19T00:01:00.000Z',
  txHash: '0xabcdef',
  decision: 'allow',
  assertions: [
    { id: 'authorization.decision', passed: true, detail: 'Expected allow; adapter reported allow.' },
    { id: 'broadcast.transaction-hash-present', passed: true, detail: 'Target returned 0xabcdef.' },
  ],
  notes: ['sk_live_abc123def456ghi789jkl01 was used', 'txHash 0xabcdef is public'],
};

test('serializes reports deterministically with sorted keys', () => {
  const first = serializeReport(report);
  const second = serializeReport(report);
  assert.equal(first, second);
  assert.ok(first.startsWith('{'));
  const parsed = JSON.parse(first);
  // top-level keys are sorted
  assert.deepEqual(Object.keys(parsed), Object.keys(parsed).slice().sort());
});

test('redacts credential notes but keeps public tx hash', () => {
  const prepared = prepareReportForOutput(report);
  assert.ok(prepared.notes[0].includes('[REDACTED]'));
  assert.ok(!prepared.notes[0].includes('sk_live_secret123'));
  assert.equal(prepared.txHash, '0xabcdef');
  assert.ok(prepared.notes[1].includes('0xabcdef'));
});

test('redacts assertion details', () => {
  const leaky: ScenarioReport = {
    ...report,
    assertions: [{ ...report.assertions[0], detail: 'token Bearer eyJhbGci leaked' }],
  };
  const prepared = prepareReportForOutput(leaky);
  assert.ok(prepared.assertions[0].detail.includes('[REDACTED]'));
  assert.ok(!prepared.assertions[0].detail.includes('eyJhbGci'));
});
