import { monthOf, round2 } from './format.js';

export const LEGACY_STORE_KEY = 'myMilkTracker_v1';
export const STORE_KEY = 'myMilkTracker_v2';
export const DEFAULT_RATE = 50;
export const DEFAULT_CURRENCY = '₹';
export const DEFAULT_PRESETS = [0, 0.5, 1, 1.5, 2];

const VALID_SESSIONS = new Set(['Morning', 'Evening']);

/**
 * Creates a fresh default state object.
 * @returns {object}
 */
export function createEmptyState() {
  return {
    version: 2,
    settings: {
      rate: DEFAULT_RATE,
      currency: DEFAULT_CURRENCY,
      presets: [...DEFAULT_PRESETS],
    },
    milk: [],
    payments: [],
  };
}

/**
 * Validates a YYYY-MM-DD date string.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/**
 * Normalizes and validates raw parsed store data (supports v1 and v2 payloads).
 * @param {unknown} raw
 * @returns {object}
 */
export function normalizeState(raw) {
  const base = createEmptyState();
  if (!raw || typeof raw !== 'object') return base;

  const settings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const parsedRate = Number(settings.rate);
  if (Number.isFinite(parsedRate) && parsedRate > 0) {
    base.settings.rate = round2(parsedRate);
  }
  if (typeof settings.currency === 'string' && settings.currency.trim()) {
    base.settings.currency = settings.currency.trim().slice(0, 4);
  }
  if (Array.isArray(settings.presets)) {
    const cleanPresets = [...new Set(
      settings.presets
        .map((n) => round2(Number(n)))
        .filter((n) => Number.isFinite(n) && n >= 0 && n <= 100),
    )].sort((a, b) => a - b);
    if (cleanPresets.length) {
      base.settings.presets = cleanPresets.slice(0, 6);
    }
  }

  let seq = 1;
  const nextId = () => Date.now() + seq++;

  if (Array.isArray(raw.milk)) {
    const dedup = new Map();
    for (const item of raw.milk) {
      if (!item || typeof item !== 'object') continue;
      if (!isValidISODate(item.date) || !VALID_SESSIONS.has(item.session)) continue;
      const qty = Number(item.qty);
      if (!Number.isFinite(qty) || qty < 0) continue;
      const itemRate = Number(item.rate);
      const rate = Number.isFinite(itemRate) && itemRate > 0 ? round2(itemRate) : base.settings.rate;
      const id = Number.isFinite(Number(item.id)) ? Number(item.id) : nextId();
      dedup.set(`${item.date}::${item.session}`, {
        id,
        date: item.date,
        session: item.session,
        qty: round2(qty),
        rate,
      });
    }
    base.milk = [...dedup.values()];
  }

  if (Array.isArray(raw.payments)) {
    for (const item of raw.payments) {
      if (!item || typeof item !== 'object') continue;
      if (!isValidISODate(item.date)) continue;
      const amount = Number(item.amount);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      const id = Number.isFinite(Number(item.id)) ? Number(item.id) : nextId();
      base.payments.push({
        id,
        date: item.date,
        amount: round2(amount),
        note: typeof item.note === 'string' ? item.note.trim().slice(0, 100) : '',
      });
    }
  }

  return base;
}

/**
 * Loads state from Storage, migrating from legacy v1 key if present.
 * @param {Storage} storage
 * @returns {object}
 */
export function loadState(storage) {
  try {
    const v2Raw = storage.getItem(STORE_KEY);
    if (v2Raw) {
      return normalizeState(JSON.parse(v2Raw));
    }
    const v1Raw = storage.getItem(LEGACY_STORE_KEY);
    if (v1Raw) {
      const migrated = normalizeState(JSON.parse(v1Raw));
      saveState(storage, migrated);
      return migrated;
    }
  } catch {
    // Corrupted storage falls back to clean empty state rather than crashing app boot.
  }
  return createEmptyState();
}

/**
 * Persists state to Storage.
 * @param {Storage} storage
 * @param {object} state
 */
export function saveState(storage, state) {
  storage.setItem(STORE_KEY, JSON.stringify(state));
}

/**
 * Inserts or updates a milk entry for (date, session).
 * @param {object} state
 * @param {{ date: string, session: 'Morning' | 'Evening', qty: number, rate?: number }} entry
 * @returns {{ state: object, updated: boolean, entry: object }}
 */
export function upsertMilkEntry(state, { date, session, qty, rate }) {
  if (!isValidISODate(date)) throw new Error('Please choose a valid date.');
  if (!VALID_SESSIONS.has(session)) throw new Error('Session must be Morning or Evening.');
  const numQty = Number(qty);
  if (!Number.isFinite(numQty) || numQty < 0) {
    throw new Error('Enter a quantity of 0 litres or more.');
  }
  const effectiveRate = Number.isFinite(Number(rate)) && Number(rate) > 0
    ? round2(Number(rate))
    : state.settings.rate;

  const cleanQty = round2(numQty);
  const existingIndex = state.milk.findIndex((x) => x.date === date && x.session === session);
  const milk = [...state.milk];

  if (existingIndex >= 0) {
    const updatedEntry = { ...milk[existingIndex], qty: cleanQty, rate: effectiveRate };
    milk[existingIndex] = updatedEntry;
    return { state: { ...state, milk }, updated: true, entry: updatedEntry };
  }

  const createdEntry = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    date,
    session,
    qty: cleanQty,
    rate: effectiveRate,
  };
  milk.push(createdEntry);
  return { state: { ...state, milk }, updated: false, entry: createdEntry };
}

/**
 * Updates both Morning and Evening entries for a given date.
 * @param {object} state
 * @param {{ date: string, morningQty: number, eveningQty: number, rate?: number }} payload
 * @returns {object}
 */
export function saveDayEntries(state, { date, morningQty, eveningQty, rate }) {
  const afterMorning = upsertMilkEntry(state, {
    date,
    session: 'Morning',
    qty: morningQty,
    rate,
  }).state;
  return upsertMilkEntry(afterMorning, {
    date,
    session: 'Evening',
    qty: eveningQty,
    rate,
  }).state;
}

/**
 * Deletes all milk entries for a given date.
 * @param {object} state
 * @param {string} date
 * @returns {object}
 */
export function deleteDayEntries(state, date) {
  return {
    ...state,
    milk: state.milk.filter((x) => x.date !== date),
  };
}

/**
 * Adds a new payment record.
 * @param {object} state
 * @param {{ date: string, amount: number, note?: string }} payload
 * @returns {{ state: object, payment: object }}
 */
export function addPayment(state, { date, amount, note = '' }) {
  if (!isValidISODate(date)) throw new Error('Please choose a valid payment date.');
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    throw new Error('Enter an amount greater than zero.');
  }
  const payment = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    date,
    amount: round2(numAmount),
    note: String(note ?? '').trim().slice(0, 100),
  };
  return {
    state: { ...state, payments: [...state.payments, payment] },
    payment,
  };
}

/**
 * Updates an existing payment record by id.
 * @param {object} state
 * @param {{ id: number, date: string, amount: number, note?: string }} payload
 * @returns {object}
 */
export function updatePayment(state, { id, date, amount, note = '' }) {
  if (!isValidISODate(date)) throw new Error('Please choose a valid payment date.');
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    throw new Error('Enter an amount greater than zero.');
  }
  const payments = state.payments.map((p) => (
    p.id === id
      ? { ...p, date, amount: round2(numAmount), note: String(note ?? '').trim().slice(0, 100) }
      : p
  ));
  return { ...state, payments };
}

/**
 * Deletes a payment record by id.
 * @param {object} state
 * @param {number} id
 * @returns {object}
 */
export function deletePayment(state, id) {
  return {
    ...state,
    payments: state.payments.filter((p) => p.id !== id),
  };
}

/**
 * Updates app settings (milk rate, currency symbol, quick presets).
 * @param {object} state
 * @param {{ rate: number, currency?: string, applyToExistingMonth?: string }} payload
 * @returns {object}
 */
export function updateSettings(state, { rate, currency, applyToExistingMonth }) {
  const numRate = Number(rate);
  if (!Number.isFinite(numRate) || numRate <= 0) {
    throw new Error('Milk rate must be greater than zero.');
  }
  const cleanRate = round2(numRate);
  const cleanCurrency = typeof currency === 'string' && currency.trim()
    ? currency.trim().slice(0, 4)
    : state.settings.currency;

  const milk = applyToExistingMonth
    ? state.milk.map((entry) => (
      monthOf(entry.date) === applyToExistingMonth ? { ...entry, rate: cleanRate } : entry
    ))
    : state.milk;

  return {
    ...state,
    milk,
    settings: {
      ...state.settings,
      rate: cleanRate,
      currency: cleanCurrency,
    },
  };
}

/**
 * Computes totals for a list of milk entries and payments.
 * @param {Array} milkEntries
 * @param {Array} paymentEntries
 * @param {number} fallbackRate
 */
function summarizeRecords(milkEntries, paymentEntries, fallbackRate) {
  const litres = round2(milkEntries.reduce((sum, x) => sum + Number(x.qty || 0), 0));
  const bill = round2(
    milkEntries.reduce((sum, x) => {
      const r = Number.isFinite(Number(x.rate)) && Number(x.rate) > 0 ? Number(x.rate) : fallbackRate;
      return sum + Number(x.qty || 0) * r;
    }, 0),
  );
  const paid = round2(paymentEntries.reduce((sum, x) => sum + Number(x.amount || 0), 0));
  return {
    milk: milkEntries,
    pays: paymentEntries,
    litres,
    bill,
    paid,
    balance: round2(bill - paid),
  };
}

/**
 * Computes totals for a given YYYY-MM month.
 * @param {object} state
 * @param {string} monthStr
 */
export function getMonthlyTotals(state, monthStr) {
  const milk = state.milk
    .filter((x) => monthOf(x.date) === monthStr)
    .sort((a, b) => a.date.localeCompare(b.date) || a.session.localeCompare(b.session));
  const pays = state.payments
    .filter((x) => monthOf(x.date) === monthStr)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  return summarizeRecords(milk, pays, state.settings.rate);
}

/**
 * Computes cumulative all-time totals across every month.
 * @param {object} state
 */
export function getAllTimeTotals(state) {
  return summarizeRecords(state.milk, state.payments, state.settings.rate);
}

/**
 * Groups milk entries by date with Morning/Evening paired per day.
 * @param {Array} milkEntries
 * @param {'asc' | 'desc'} [order]
 * @returns {Array<{ date: string, morning: object | null, evening: object | null, totalQty: number, totalAmount: number }>}
 */
export function groupMilkByDay(milkEntries, order = 'desc', fallbackRate = DEFAULT_RATE) {
  const byDate = new Map();
  for (const entry of milkEntries) {
    if (!byDate.has(entry.date)) {
      byDate.set(entry.date, { date: entry.date, morning: null, evening: null });
    }
    const row = byDate.get(entry.date);
    if (entry.session === 'Morning') row.morning = entry;
    if (entry.session === 'Evening') row.evening = entry;
  }

  const rows = [...byDate.values()].map((row) => {
    const mQty = row.morning?.qty || 0;
    const eQty = row.evening?.qty || 0;
    const mRate = row.morning?.rate || fallbackRate;
    const eRate = row.evening?.rate || fallbackRate;
    return {
      ...row,
      totalQty: round2(mQty + eQty),
      totalAmount: round2(mQty * mRate + eQty * eRate),
    };
  });

  rows.sort((a, b) => (order === 'asc' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)));
  return rows;
}
