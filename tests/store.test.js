import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addPayment,
  createEmptyState,
  deleteDayEntries,
  deletePayment,
  getAllTimeTotals,
  getMonthlyTotals,
  groupMilkByDay,
  LEGACY_STORE_KEY,
  loadState,
  normalizeState,
  saveDayEntries,
  STORE_KEY,
  updatePayment,
  updateSettings,
  upsertMilkEntry,
} from '../src/store.js';

function makeMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('migrates legacy v1 storage automatically to v2', () => {
  const v1 = {
    milk: [
      { id: 1, date: '2026-12-01', session: 'Morning', qty: 1.5 },
      { id: 2, date: '2026-12-01', session: 'Evening', qty: 0.5 },
    ],
    payments: [{ id: 3, date: '2026-12-05', amount: 100, note: 'UPI' }],
  };
  const storage = makeMemoryStorage({ [LEGACY_STORE_KEY]: JSON.stringify(v1) });
  const loaded = loadState(storage);

  assert.equal(loaded.milk.length, 2);
  assert.equal(loaded.milk[0].rate, 50);
  assert.equal(loaded.payments[0].amount, 100);
  assert.ok(storage.getItem(STORE_KEY), 'v2 key should be persisted after migration');
});

test('upsertMilkEntry inserts and updates existing session without duplicating', () => {
  let state = createEmptyState();
  const first = upsertMilkEntry(state, { date: '2026-12-10', session: 'Morning', qty: 1 });
  assert.equal(first.updated, false);
  state = first.state;

  const second = upsertMilkEntry(state, { date: '2026-12-10', session: 'Morning', qty: 1.25 });
  assert.equal(second.updated, true);
  assert.equal(second.state.milk.length, 1);
  assert.equal(second.state.milk[0].qty, 1.25);
});

test('saveDayEntries and deleteDayEntries manage both sessions', () => {
  let state = createEmptyState();
  state = saveDayEntries(state, {
    date: '2026-12-11',
    morningQty: 1,
    eveningQty: 0.5,
    rate: 55,
  });
  assert.equal(state.milk.length, 2);

  const grouped = groupMilkByDay(state.milk, 'asc', 50);
  assert.equal(grouped[0].totalQty, 1.5);
  assert.equal(grouped[0].totalAmount, 82.5);

  state = deleteDayEntries(state, '2026-12-11');
  assert.equal(state.milk.length, 0);
});

test('payment CRUD and monthly / all-time balance calculation', () => {
  let state = createEmptyState();
  state = upsertMilkEntry(state, { date: '2026-11-30', session: 'Morning', qty: 2 }).state; // 100
  state = upsertMilkEntry(state, { date: '2026-12-01', session: 'Morning', qty: 1 }).state; // 50
  const added = addPayment(state, { date: '2026-12-02', amount: 80, note: 'Cash' });
  state = added.state;

  const dec = getMonthlyTotals(state, '2026-12');
  assert.equal(dec.litres, 1);
  assert.equal(dec.bill, 50);
  assert.equal(dec.paid, 80);
  assert.equal(dec.balance, -30);

  const all = getAllTimeTotals(state);
  assert.equal(all.bill, 150);
  assert.equal(all.paid, 80);
  assert.equal(all.balance, 70);

  state = updatePayment(state, { id: added.payment.id, date: '2026-12-02', amount: 150, note: 'UPI' });
  assert.equal(getAllTimeTotals(state).balance, 0);

  state = deletePayment(state, added.payment.id);
  assert.equal(state.payments.length, 0);
});

test('updateSettings updates rate and optionally recalculates current month', () => {
  let state = createEmptyState();
  state = upsertMilkEntry(state, { date: '2026-11-20', session: 'Morning', qty: 1 }).state;
  state = upsertMilkEntry(state, { date: '2026-12-18', session: 'Morning', qty: 1 }).state;

  state = updateSettings(state, { rate: 60, currency: '₹', applyToExistingMonth: '2026-12' });
  const novEntry = state.milk.find((m) => m.date === '2026-11-20');
  const decEntry = state.milk.find((m) => m.date === '2026-12-18');
  assert.equal(novEntry.rate, 50);
  assert.equal(decEntry.rate, 60);
});

test('normalizeState filters invalid entries and prevents malformed payloads', () => {
  const cleaned = normalizeState({
    settings: { rate: -10, currency: '' },
    milk: [
      { date: '2026-02-30', session: 'Morning', qty: 1 }, // invalid calendar date
      { date: '2026-12-01', session: 'Afternoon', qty: 1 }, // invalid session
      { date: '2026-12-01', session: 'Evening', qty: -2 }, // negative qty
      { date: '2026-12-01', session: 'Morning', qty: 1.5 }, // valid
    ],
    payments: [
      { date: '2026-12-01', amount: 0 },
      { date: '2026-12-01', amount: 250, note: '  Cash  ' },
    ],
  });

  assert.equal(cleaned.settings.rate, 50);
  assert.equal(cleaned.milk.length, 1);
  assert.equal(cleaned.payments.length, 1);
  assert.equal(cleaned.payments[0].note, 'Cash');
});
