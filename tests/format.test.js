import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  formatLitres,
  formatMoney,
  getMonthCalendarMeta,
  round2,
  shiftMonth,
  todayISO,
} from '../src/format.js';

test('todayISO formats local YYYY-MM-DD', () => {
  const dt = new Date(2026, 11, 5); // Dec 5, 2026
  assert.equal(todayISO(dt), '2026-12-05');
});

test('shiftMonth handles year rollovers cleanly', () => {
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
});

test('getMonthCalendarMeta computes leap year February accurately', () => {
  const feb2024 = getMonthCalendarMeta('2024-02');
  assert.equal(feb2024.daysCount, 29);
  const feb2026 = getMonthCalendarMeta('2026-02');
  assert.equal(feb2026.daysCount, 28);
});

test('formatMoney, formatLitres, round2, and escapeHtml', () => {
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(formatMoney(1250.5), '₹1,250.5');
  assert.equal(formatMoney(-40), '-₹40');
  assert.equal(formatLitres(1.5), '1.50 L');
  assert.equal(escapeHtml('<script>"x"</script>'), '&lt;script&gt;&quot;x&quot;&lt;/script&gt;');
});
