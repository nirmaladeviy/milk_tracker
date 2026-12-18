/**
 * Accessible UI helpers: dialog light-dismiss fallback, form validation ARIA sync,
 * polite toast notifications, and keyboard-accessible tabs.
 */

/**
 * Enables click-outside light-dismiss fallback on `<dialog closedby="any">`
 * for browsers without native `closedBy` support (e.g. Safari).
 */
export function initDialogLightDismissFallback() {
  if ('closedBy' in HTMLDialogElement.prototype) return;

  const isOutside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = isOutside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e, dialog)) {
        dialog.close();
      }
      pressedOutside = false;
    });
  }
}

/**
 * Wires close buttons (`data-close-dialog="dialogId"`) and resets `returnValue` on close.
 */
export function initDialogCloseButtons() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-close-dialog]');
    if (!btn) return;
    const dialog = document.getElementById(btn.dataset.closeDialog);
    if (dialog?.open) dialog.close();
  });

  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
    });
  }
}

/**
 * Opens the native confirmation modal and resolves to true only if confirmed.
 * @param {{ title: string, message: string, confirmLabel?: string }} options
 * @returns {Promise<boolean>}
 */
export function showConfirmDialog({ title, message, confirmLabel = 'Delete' }) {
  const dialog = document.getElementById('confirmDialog');
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmMessage').textContent = message;
  document.getElementById('confirmActionBtn').textContent = confirmLabel;

  return new Promise((resolve) => {
    const onClose = () => {
      const confirmed = dialog.returnValue === 'confirm';
      dialog.returnValue = '';
      dialog.removeEventListener('close', onClose);
      resolve(confirmed);
    };
    dialog.addEventListener('close', onClose);
    dialog.showModal();
  });
}

/**
 * Synchronizes `aria-invalid` and `aria-describedby` with `:user-invalid`
 * (plus `.user-invalid-fallback` for older browsers).
 */
export function initAccessibleValidation() {
  const supportsUserInvalid = CSS.supports('selector(:user-invalid)');
  const dirtyMap = new WeakMap();
  const flagged = new WeakSet();

  const linkError = (el, shown) => {
    const errorId = el.dataset.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const syncControl = (el) => {
    if (!el?.matches?.('input, select, textarea')) return;
    let invalid = false;

    if (supportsUserInvalid) {
      invalid = el.matches(':user-invalid');
    } else {
      const state = dirtyMap.get(el);
      if (state?.hasInteracted && state?.hasBlurred) {
        invalid = !el.validity.valid;
        el.classList.toggle('user-invalid-fallback', invalid);
        el.classList.toggle('user-valid-fallback', !invalid);
      }
    }

    if (invalid) {
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
    }
  };

  document.querySelectorAll('input, select, textarea').forEach((el) => {
    if (!el.hasAttribute('aria-invalid')) el.setAttribute('aria-invalid', 'false');
  });

  document.addEventListener(
    'blur',
    (e) => {
      const el = e.target;
      if (!el?.matches?.('input, select, textarea')) return;
      if (!supportsUserInvalid) {
        const state = dirtyMap.get(el) || { hasInteracted: false, hasBlurred: false };
        state.hasBlurred = true;
        dirtyMap.set(el, state);
      }
      syncControl(el);
    },
    true,
  );

  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el?.matches?.('input, select, textarea')) return;
    if (!supportsUserInvalid) {
      const state = dirtyMap.get(el) || { hasInteracted: false, hasBlurred: false };
      state.hasInteracted = true;
      dirtyMap.set(el, state);
    }
    if (el.hasAttribute('aria-invalid')) syncControl(el);
  });

  document.addEventListener(
    'invalid',
    (e) => {
      const el = e.target;
      if (!supportsUserInvalid) {
        dirtyMap.set(el, { hasInteracted: true, hasBlurred: true });
      }
      syncControl(el);
    },
    true,
  );

  document.addEventListener(
    'reset',
    (e) => {
      const form = e.target;
      setTimeout(() => {
        for (const el of form.elements || []) {
          dirtyMap.delete(el);
          el.classList?.remove('user-invalid-fallback', 'user-valid-fallback');
          syncControl(el);
        }
      });
    },
    true,
  );
}

/**
 * Validates a `novalidate` form, triggers native `:user-invalid` UI on failure,
 * and moves focus to the first invalid control.
 * @param {HTMLFormElement} form
 * @returns {boolean}
 */
export function validateForm(form) {
  const valid = form.checkValidity();
  if (!valid) {
    const firstInvalid = form.querySelector(':invalid');
    for (const el of form.elements) {
      if (el.willValidate && !el.validity.valid) {
        el.dispatchEvent(new Event('invalid', { cancelable: true }));
      }
    }
    firstInvalid?.focus();
  }
  return valid;
}

/**
 * Creates a polite toast controller backed by `#toast`.
 * @returns {(message: string) => void}
 */
export function createToastNotifier() {
  const toastEl = document.getElementById('toast');
  let timerId = null;

  return (message) => {
    clearTimeout(timerId);
    toastEl.textContent = message;
    toastEl.hidden = false;
    timerId = setTimeout(() => {
      toastEl.hidden = true;
    }, 3000);
  };
}

/**
 * Initializes accessible horizontal tablist with arrow-key roving focus.
 * @param {(tabName: string) => void} [onTabChange]
 * @returns {(tabName: string) => void}
 */
export function initTabs(onTabChange) {
  const tablist = document.querySelector('[role="tablist"]');
  const tabs = [...tablist.querySelectorAll('[role="tab"]')];
  const panels = [...document.querySelectorAll('[role="tabpanel"]')];

  const selectTab = (targetTab, { focus = false } = {}) => {
    const name = targetTab.dataset.tab;
    for (const tab of tabs) {
      const selected = tab === targetTab;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    for (const panel of panels) {
      panel.hidden = panel.dataset.panel !== name;
    }
    targetTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (focus) targetTab.focus();
    onTabChange?.(name);
  };

  tablist.addEventListener('click', (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (tab) selectTab(tab);
  });

  tablist.addEventListener('keydown', (e) => {
    const currentIndex = tabs.indexOf(document.activeElement);
    if (currentIndex < 0) return;

    let nextIndex = null;
    if (e.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = tabs.length - 1;

    if (nextIndex !== null) {
      e.preventDefault();
      selectTab(tabs[nextIndex], { focus: true });
    }
  });

  return (tabName) => {
    const match = tabs.find((t) => t.dataset.tab === tabName);
    if (match) selectTab(match);
  };
}
