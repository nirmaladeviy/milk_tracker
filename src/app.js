import {
  escapeHtml,
  formatLitres,
  formatMoney,
  formatMonthLabel,
  getMonthCalendarMeta,
  monthNow,
  round2,
  shiftMonth,
  todayISO,
} from './format.js';
import {
  addPayment,
  deleteDayEntries,
  deletePayment,
  getAllTimeTotals,
  getMonthlyTotals,
  groupMilkByDay,
  loadState,
  saveDayEntries,
  saveState,
  updatePayment,
  updateSettings,
  upsertMilkEntry,
} from './store.js';
import { buildMonthlyCsv } from './csv.js';
import {
  createToastNotifier,
  initAccessibleValidation,
  initDialogCloseButtons,
  initDialogLightDismissFallback,
  showConfirmDialog,
  validateForm,
} from './ui-utils.js';

const $ = (id) => document.getElementById(id);

let state = loadState(window.localStorage);
let currentView = 'dashboard';
let deferredInstallPrompt = null;
const notify = createToastNotifier();

function commit(nextState, toastMessage) {
  state = nextState;
  saveState(window.localStorage, state);
  render();
  if (toastMessage) notify(toastMessage);
}

function openView(viewName) {
  currentView = viewName;
  const isDashboard = viewName === 'dashboard';

  $('view-dashboard').hidden = !isDashboard;
  $('view-workspace').hidden = isDashboard;
  $('backHomeBtn').hidden = isDashboard;

  for (const panel of document.querySelectorAll('.subview-panel')) {
    panel.hidden = panel.id !== `subview-${viewName}`;
  }

  for (const btn of document.querySelectorAll('.subtab-btn')) {
    const active = btn.dataset.openView === viewName;
    if (active) {
      btn.setAttribute('aria-current', 'page');
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else {
      btn.removeAttribute('aria-current');
    }
  }

  window.scrollTo({ top: 0, behavior: 'auto' });
}

function renderPresets() {
  const container = $('milkPresets');
  const currentQty = $('quantity').value === '' ? null : Number($('quantity').value);
  container.innerHTML = state.settings.presets
    .map((val) => {
      const pressed = currentQty !== null && round2(currentQty) === val;
      const label = val === 0 ? '0 L (Skip)' : `${val} L`;
      return `<button type="button" class="chip" data-qty-preset="${val}" aria-pressed="${pressed}">${label}</button>`;
    })
    .join('');
}

function updateMilkPreview() {
  const qty = Number($('quantity').value);
  const validQty = $('quantity').value !== '' && Number.isFinite(qty) && qty >= 0 ? qty : 0;
  const rate = state.settings.rate;
  const sym = state.settings.currency;
  $('milkRateInfo').textContent = `Rate: ${formatMoney(rate, sym)} / L`;
  $('milkAmountPreview').textContent = `Amount: ${formatMoney(round2(validQty * rate), sym)}`;
  renderPresets();
}

function updateExportDialogSummary() {
  const monthStr = $('exportMonthInput').value || monthNow();
  const totals = getMonthlyTotals(state, monthStr);
  const sym = state.settings.currency;
  $('exportDialogSummary').textContent = `${formatLitres(totals.litres)} · Bill ${formatMoney(totals.bill, sym)} · Paid ${formatMoney(totals.paid, sym)}`;
}

function renderMilkTable(rows, emptyMessage) {
  if (!rows.length) return `<div class="empty">${escapeHtml(emptyMessage)}</div>`;
  const sym = state.settings.currency;
  const body = rows
    .map(
      (row) => `
      <tr>
        <td>${escapeHtml(row.date)}</td>
        <td>${row.morning ? row.morning.qty.toFixed(2) : '0.00'}</td>
        <td>${row.evening ? row.evening.qty.toFixed(2) : '0.00'}</td>
        <td><strong>${row.totalQty.toFixed(2)}</strong></td>
        <td>${escapeHtml(formatMoney(row.totalAmount, sym))}</td>
        <td>
          <div class="row-actions">
            <button type="button" class="secondary icon-btn" aria-label="Edit ${escapeHtml(row.date)}" title="Edit day" data-edit-day="${escapeHtml(row.date)}">✏️</button>
            <button type="button" class="danger icon-btn" aria-label="Delete ${escapeHtml(row.date)}" title="Delete day" data-delete-day="${escapeHtml(row.date)}">🗑️</button>
          </div>
        </td>
      </tr>`,
    )
    .join('');

  return `
    <div class="tablewrap">
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Morning (L)</th>
            <th>Evening (L)</th>
            <th>Total (L)</th>
            <th>Amount</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>`;
}

function renderPaymentTable(payments, emptyMessage) {
  if (!payments.length) return `<div class="empty">${escapeHtml(emptyMessage)}</div>`;
  const sym = state.settings.currency;
  const body = payments
    .map(
      (p) => `
      <tr>
        <td>${escapeHtml(p.date)}</td>
        <td><strong>${escapeHtml(formatMoney(p.amount, sym))}</strong></td>
        <td>${escapeHtml(p.note || '—')}</td>
        <td>
          <div class="row-actions">
            <button type="button" class="secondary icon-btn" aria-label="Edit payment on ${escapeHtml(p.date)}" title="Edit payment" data-edit-payment="${p.id}">✏️</button>
            <button type="button" class="danger icon-btn" aria-label="Delete payment on ${escapeHtml(p.date)}" title="Delete payment" data-delete-payment="${p.id}">🗑️</button>
          </div>
        </td>
      </tr>`,
    )
    .join('');

  return `
    <div class="tablewrap">
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Amount</th>
            <th>Notes</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>`;
}

function renderCalendar(monthStr, dailyRows) {
  const container = $('monthCalendar');
  const { firstWeekday, daysCount } = getMonthCalendarMeta(monthStr);
  const byDate = new Map(dailyRows.map((r) => [r.date, r]));
  const today = todayISO();
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const cells = weekdays.map((d) => `<div class="cal-dow">${d}</div>`);
  for (let i = 0; i < firstWeekday; i++) {
    cells.push('<div class="cal-empty" aria-hidden="true"></div>');
  }

  for (let day = 1; day <= daysCount; day++) {
    const iso = `${monthStr}-${String(day).padStart(2, '0')}`;
    const entry = byDate.get(iso);
    const hasEntry = Boolean(entry);
    const qty = entry ? entry.totalQty : 0;
    const classes = ['cal-cell'];
    if (hasEntry && qty > 0) classes.push('has-milk');
    else if (hasEntry && qty === 0) classes.push('is-zero');
    if (iso === today) classes.push('is-today');

    cells.push(`
      <button type="button" class="${classes.join(' ')}" data-edit-day="${iso}" aria-label="${iso}: ${qty.toFixed(2)} litres">
        <span class="cal-day-num">${day}</span>
        <span class="cal-qty">${hasEntry ? `${qty.toFixed(1)}L` : '·'}</span>
      </button>`);
  }

  container.innerHTML = `<div class="calendar-grid" aria-label="${escapeHtml(formatMonthLabel(monthStr))} milk calendar">${cells.join('')}</div>`;
}

function render() {
  const sym = state.settings.currency;
  const rate = state.settings.rate;
  const curMonth = monthNow();
  const curTotals = getMonthlyTotals(state, curMonth);
  const allTotals = getAllTimeTotals(state);

  document.querySelectorAll('[data-currency], [data-currency-svg]').forEach((el) => {
    el.textContent = sym;
  });

  // Dashboard bottle live indicators
  $('dashMonthLitres').textContent = formatLitres(curTotals.litres);
  $('dashMonthBill').textContent = formatMoney(curTotals.bill, sym);
  $('dashMonthBalance').textContent =
    curTotals.balance < 0
      ? `${formatMoney(Math.abs(curTotals.balance), sym)} credit`
      : `${formatMoney(curTotals.balance, sym)} due`;
  $('dashRatePill').textContent = `${formatMoney(rate, sym)} / Litre`;

  // Summary cards
  $('monthLitres').textContent = formatLitres(curTotals.litres);
  $('monthBill').textContent = formatMoney(curTotals.bill, sym);
  $('monthPaid').textContent = formatMoney(curTotals.paid, sym);
  $('monthBalance').textContent = formatMoney(curTotals.balance, sym);

  const showOverall = allTotals.balance !== curTotals.balance || state.milk.length > curTotals.milk.length;
  $('overallStrip').hidden = !showOverall;
  if (showOverall) {
    $('overallBalanceValue').textContent = formatMoney(allTotals.balance, sym);
    $('overallBalanceHint').textContent = `Total billed ${formatMoney(allTotals.bill, sym)} · Paid ${formatMoney(allTotals.paid, sym)}`;
  }

  const allDaysDesc = groupMilkByDay(state.milk, 'desc', rate);
  const recentDays = allDaysDesc.slice(0, 10);
  $('recentMilkCount').textContent = `${allDaysDesc.length} ${allDaysDesc.length === 1 ? 'day' : 'days'}`;
  $('recentMilk').innerHTML = renderMilkTable(recentDays, 'No milk entries yet.');

  const allPaymentsDesc = [...state.payments].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  $('recentPaymentCount').textContent = `${allPaymentsDesc.length} ${allPaymentsDesc.length === 1 ? 'payment' : 'payments'}`;
  $('recentPayments').innerHTML = renderPaymentTable(allPaymentsDesc.slice(0, 10), 'No payments recorded yet.');

  const reportMonth = $('reportMonth').value || curMonth;
  const reportTotals = getMonthlyTotals(state, reportMonth);

  const reportDaysAsc = groupMilkByDay(reportTotals.milk, 'asc', rate);
  renderCalendar(reportMonth, reportDaysAsc);
  $('monthMilkRows').innerHTML = renderMilkTable(reportDaysAsc, 'No entries for this month.');
  $('monthPaymentRows').innerHTML = renderPaymentTable(reportTotals.pays, 'No payments for this month.');

  updateMilkPreview();
  if ($('exportDialog').open) updateExportDialogSummary();
}

function openExportModal() {
  $('exportMonthInput').value = $('reportMonth').value || monthNow();
  updateExportDialogSummary();
  $('exportDialog').showModal();
}

function openEditDayModal(date) {
  $('editDayForm').reset();
  const morning = state.milk.find((x) => x.date === date && x.session === 'Morning');
  const evening = state.milk.find((x) => x.date === date && x.session === 'Evening');

  $('editDayDate').value = date;
  $('editDayDateLabel').textContent = `Date: ${date}`;
  $('editMorningQty').value = String(morning ? morning.qty : 0);
  $('editEveningQty').value = String(evening ? evening.qty : 0);
  $('editDayRate').value = String(morning?.rate || evening?.rate || state.settings.rate);
  $('editDayDialog').showModal();
}

function openEditPaymentModal(paymentId) {
  const payment = state.payments.find((p) => p.id === paymentId);
  if (!payment) return;

  $('editPaymentForm').reset();
  $('editPaymentId').value = String(payment.id);
  $('editPaymentDate').value = payment.date;
  $('editPaymentAmount').value = String(payment.amount);
  $('editPaymentNote').value = payment.note || '';
  $('editPaymentDialog').showModal();
}

function openSettingsModal() {
  $('settingsForm').reset();
  $('settingRate').value = String(state.settings.rate);
  $('settingCurrency').value = state.settings.currency;
  $('applyRateThisMonth').checked = false;
  $('settingsDialog').showModal();
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function exportCsvForMonth(monthStr) {
  const csv = buildMonthlyCsv(state, monthStr);
  downloadFile(`Milk-Report-${monthStr}.csv`, csv, 'text/csv;charset=utf-8;');
  notify(`Exported Milk-Report-${monthStr}.csv`);
}

function initOfflineAndInstall() {
  const updateOnlineStatus = () => {
    $('offlineBadge').hidden = navigator.onLine;
  };
  window.addEventListener('online', updateOnlineStatus);
  window.addEventListener('offline', updateOnlineStatus);
  updateOnlineStatus();

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    $('installBtn').hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    $('installBtn').hidden = true;
    notify('App installed on your device.');
  });

  $('installBtn').addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') {
      deferredInstallPrompt = null;
      $('installBtn').hidden = true;
    }
  });

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (isIOS && !isStandalone) {
    $('iosInstallHint').hidden = false;
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

function bindEvents() {
  initDialogLightDismissFallback();
  initDialogCloseButtons();
  initAccessibleValidation();

  $('milkDate').value = todayISO();
  $('paymentDate').value = todayISO();
  $('reportMonth').value = monthNow();

  if (new Date().getHours() >= 14) {
    $('sessionEvening').checked = true;
  }

  $('backHomeBtn').addEventListener('click', () => openView('dashboard'));
  $('dashRateBtn').addEventListener('click', openSettingsModal);
  $('openSettingsBtn').addEventListener('click', openSettingsModal);
  $('dashExportTile').addEventListener('click', openExportModal);

  $('exportMonthInput').addEventListener('change', updateExportDialogSummary);
  $('exportDialogForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const monthStr = $('exportMonthInput').value || monthNow();
    $('exportDialog').close();
    exportCsvForMonth(monthStr);
  });

  $('quantity').addEventListener('input', updateMilkPreview);

  $('milkPresets').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-qty-preset]');
    if (!btn) return;
    $('quantity').value = btn.dataset.qtyPreset;
    $('quantity').dispatchEvent(new Event('input', { bubbles: true }));
    $('quantity').focus();
  });

  document.querySelectorAll('[data-note-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('paymentNote').value = btn.dataset.notePreset;
      $('paymentNote').focus();
    });
  });

  $('milkForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!validateForm(form)) return;

    const date = $('milkDate').value;
    const session = form.elements.session.value;
    const qty = Number($('quantity').value);

    const { state: nextState, updated } = upsertMilkEntry(state, { date, session, qty });
    form.reset();
    $('milkDate').value = date;
    form.elements.session.value = session;
    commit(
      nextState,
      updated
        ? `Updated ${session.toLowerCase()} entry for ${date}.`
        : `Saved ${qty.toFixed(2)} L (${session}) for ${date}.`,
    );
  });

  $('paymentForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!validateForm(form)) return;

    const date = $('paymentDate').value;
    const amount = Number($('paymentAmount').value);
    const note = $('paymentNote').value;

    const { state: nextState } = addPayment(state, { date, amount, note });
    form.reset();
    $('paymentDate').value = date;
    commit(nextState, `Saved payment of ${formatMoney(amount, state.settings.currency)}.`);
  });

  $('reportMonth').addEventListener('change', render);
  $('prevMonthBtn').addEventListener('click', () => {
    $('reportMonth').value = shiftMonth($('reportMonth').value || monthNow(), -1);
    render();
  });
  $('nextMonthBtn').addEventListener('click', () => {
    $('reportMonth').value = shiftMonth($('reportMonth').value || monthNow(), 1);
    render();
  });

  $('editDayForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!validateForm(e.currentTarget)) return;

    const date = $('editDayDate').value;
    const morningQty = Number($('editMorningQty').value);
    const eveningQty = Number($('editEveningQty').value);
    const rate = Number($('editDayRate').value);

    const nextState = saveDayEntries(state, { date, morningQty, eveningQty, rate });
    $('editDayDialog').close();
    commit(nextState, `Updated milk entries for ${date}.`);
  });

  $('editPaymentForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!validateForm(e.currentTarget)) return;

    const id = Number($('editPaymentId').value);
    const date = $('editPaymentDate').value;
    const amount = Number($('editPaymentAmount').value);
    const note = $('editPaymentNote').value;

    const nextState = updatePayment(state, { id, date, amount, note });
    $('editPaymentDialog').close();
    commit(nextState, 'Payment updated.');
  });

  $('settingsForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!validateForm(e.currentTarget)) return;

    const rate = Number($('settingRate').value);
    const currency = $('settingCurrency').value;
    const applyToExistingMonth = $('applyRateThisMonth').checked ? monthNow() : undefined;

    const nextState = updateSettings(state, { rate, currency, applyToExistingMonth });
    $('settingsDialog').close();
    commit(nextState, 'Settings saved.');
  });

  document.addEventListener('click', async (e) => {
    const viewTrigger = e.target.closest('[data-open-view]');
    if (viewTrigger) {
      openView(viewTrigger.dataset.openView);
      return;
    }

    const editDayBtn = e.target.closest('[data-edit-day]');
    if (editDayBtn) {
      openEditDayModal(editDayBtn.dataset.editDay);
      return;
    }

    const deleteDayBtn = e.target.closest('[data-delete-day]');
    if (deleteDayBtn) {
      const date = deleteDayBtn.dataset.deleteDay;
      const ok = await showConfirmDialog({
        title: 'Delete day entries?',
        message: `Remove both morning and evening milk entries for ${date}?`,
        confirmLabel: 'Delete day',
      });
      if (ok) commit(deleteDayEntries(state, date), `Deleted entries for ${date}.`);
      return;
    }

    const editPayBtn = e.target.closest('[data-edit-payment]');
    if (editPayBtn) {
      openEditPaymentModal(Number(editPayBtn.dataset.editPayment));
      return;
    }

    const deletePayBtn = e.target.closest('[data-delete-payment]');
    if (deletePayBtn) {
      const id = Number(deletePayBtn.dataset.deletePayment);
      const payment = state.payments.find((p) => p.id === id);
      const label = payment ? `${formatMoney(payment.amount, state.settings.currency)} on ${payment.date}` : 'this payment';
      const ok = await showConfirmDialog({
        title: 'Delete payment?',
        message: `Remove payment of ${label}?`,
        confirmLabel: 'Delete payment',
      });
      if (ok) commit(deletePayment(state, id), 'Payment deleted.');
    }
  });

  $('exportBtn').addEventListener('click', () => {
    exportCsvForMonth($('reportMonth').value || monthNow());
  });
}

bindEvents();
initOfflineAndInstall();
openView(currentView);
render();
