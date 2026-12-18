import { getMonthlyTotals } from './store.js';

/**
 * Neutralizes spreadsheet formula prefixes (=, +, -, @, tab, CR) and quotes CSV cells.
 * @param {unknown} value
 * @returns {string}
 */
export function sanitizeCsvCell(value) {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Builds a UTF-8 BOM CSV report for a selected YYYY-MM month.
 * @param {object} state
 * @param {string} monthStr
 * @returns {string}
 */
export function buildMonthlyCsv(state, monthStr) {
  const totals = getMonthlyTotals(state, monthStr);
  const fallbackRate = state.settings.rate;
  const currency = state.settings.currency === '₹' ? 'INR' : state.settings.currency;

  const lines = [
    ['MY MILK TRACKER REPORT', monthStr],
    [],
    ['MILK ENTRIES'],
    ['Date', 'Session', 'Quantity (L)', `Rate (${currency}/L)`, `Amount (${currency})`],
  ];

  for (const entry of totals.milk) {
    const rate = entry.rate || fallbackRate;
    lines.push([
      entry.date,
      entry.session,
      entry.qty.toFixed(2),
      rate.toFixed(2),
      (entry.qty * rate).toFixed(2),
    ]);
  }

  lines.push([], ['PAYMENTS'], ['Date', `Amount (${currency})`, 'Notes']);
  for (const pay of totals.pays) {
    lines.push([pay.date, pay.amount.toFixed(2), pay.note || '']);
  }

  lines.push(
    [],
    ['MONTHLY SUMMARY'],
    ['Total litres', totals.litres.toFixed(2)],
    [`Milk bill (${currency})`, totals.bill.toFixed(2)],
    [`Paid (${currency})`, totals.paid.toFixed(2)],
    [`Balance (${currency})`, totals.balance.toFixed(2)],
  );

  const csvBody = lines.map((row) => row.map(sanitizeCsvCell).join(',')).join('\r\n');
  return `\ufeff${csvBody}`;
}
