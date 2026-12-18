/**
 * Pure formatting and calendar date helpers for My Milk Tracker.
 */

const HTML_ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Escapes unsafe HTML characters in a string.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

/**
 * Returns local calendar date as YYYY-MM-DD.
 * @param {Date} [date]
 * @returns {string}
 */
export function todayISO(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns local YYYY-MM string for a Date.
 * @param {Date} [date]
 * @returns {string}
 */
export function monthNow(date = new Date()) {
  return todayISO(date).slice(0, 7);
}

/**
 * Extracts YYYY-MM from a YYYY-MM-DD date string.
 * @param {string} dateStr
 * @returns {string}
 */
export function monthOf(dateStr) {
  return String(dateStr ?? '').slice(0, 7);
}

/**
 * Shifts a YYYY-MM month string by `delta` months.
 * @param {string} monthStr
 * @param {number} delta
 * @returns {string}
 */
export function shiftMonth(monthStr, delta) {
  const [y, m] = monthStr.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return monthNow();
  const shifted = new Date(y, m - 1 + delta, 1);
  return monthNow(shifted);
}

/**
 * Returns human-readable month label (e.g., "December 2026").
 * @param {string} monthStr
 * @returns {string}
 */
export function formatMonthLabel(monthStr) {
  const [y, m] = monthStr.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return monthStr;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

/**
 * Returns day-of-week index (0=Sun..6=Sat) for day 1 and total days in YYYY-MM.
 * @param {string} monthStr
 * @returns {{ firstWeekday: number, daysCount: number }}
 */
export function getMonthCalendarMeta(monthStr) {
  const [y, m] = monthStr.split('-').map(Number);
  const firstWeekday = new Date(y, m - 1, 1).getDay();
  const daysCount = new Date(y, m, 0).getDate();
  return { firstWeekday, daysCount };
}

/**
 * Rounds a decimal number to 2 fractional digits to avoid IEEE-754 drift.
 * @param {number} value
 * @returns {number}
 */
export function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/**
 * Formats a currency amount using Indian locale grouping by default.
 * @param {number} amount
 * @param {string} [symbol]
 * @returns {string}
 */
export function formatMoney(amount, symbol = '₹') {
  const num = Number(amount || 0);
  const sign = num < 0 ? '-' : '';
  const absFormatted = Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${sign}${symbol}${absFormatted}`;
}

/**
 * Formats milk quantity in litres to 2 decimals.
 * @param {number} litres
 * @returns {string}
 */
export function formatLitres(litres) {
  return `${Number(litres || 0).toFixed(2)} L`;
}
