import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMonthlyCsv, sanitizeCsvCell } from '../src/csv.js';
import { addPayment, createEmptyState, upsertMilkEntry } from '../src/store.js';

test('sanitizeCsvCell neutralizes spreadsheet formula prefixes', () => {
  assert.equal(sanitizeCsvCell('=SUM(A1)'), '"\'=SUM(A1)"');
  assert.equal(sanitizeCsvCell('+cmd'), '"\'+cmd"');
  assert.equal(sanitizeCsvCell('-100'), '"\'-100"');
  assert.equal(sanitizeCsvCell('@evil'), '"\'@evil"');
  assert.equal(sanitizeCsvCell('UPI "fast"'), '"UPI ""fast"""');
});

test('buildMonthlyCsv includes BOM, entries, payments, and summary', () => {
  let state = createEmptyState();
  state = upsertMilkEntry(state, { date: '2026-12-01', session: 'Morning', qty: 1.5 }).state;
  state = addPayment(state, { date: '2026-12-05', amount: 50, note: 'Cash' }).state;

  const csv = buildMonthlyCsv(state, '2026-12');
  assert.ok(csv.startsWith('\ufeff"MY MILK TRACKER REPORT","2026-12"'));
  assert.ok(csv.includes('"2026-12-01","Morning","1.50","50.00","75.00"'));
  assert.ok(csv.includes('"2026-12-05","50.00","Cash"'));
  assert.ok(csv.includes('"Balance (INR)","25.00"'));
});
