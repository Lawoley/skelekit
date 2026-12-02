/**
 * kit/settings.js — the Settings view: how this copy behaves. Identity lives
 * in Profile; behaviour lives here — currency (only when the app declares
 * one), theme, and Backup & Restore, whose ONE home is this view.
 *
 * export: createSettings({ schema, profile, backup, theme, downloadName,
 *                          onRestored, onCurrencyChanged }) → div.sk-settings
 */

import { CURRENCIES, setCurrency } from './money.js';
import { checkBackupPayload } from './backup.js';

function el(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v);
    }
  }
  for (const kid of kids) {
    if (kid === null || kid === undefined) continue;
    node.append(kid);
  }
  return node;
}

export function createSettings({
  schema, profile, backup, theme, downloadName,
  onRestored = null, onCurrencyChanged = null,
}) {
  const root = el('div', { class: 'sk-settings' });

  // a. Currency — only when the app declares a select field in its profile.
  const fields = (schema && schema.profile && schema.profile.fields) || [];
  const currencyField = fields.find((f) => f.type === 'select');
  if (currencyField) {
    const current = profile.load()[currencyField.name] || 'NGN';
    const select = el('select', { class: 'sk-control', 'aria-label': currencyField.label });
    for (const c of CURRENCIES) {
      const opt = el('option', { value: c.code, text: `${c.code} (${c.symbol})` });
      if (c.code === current) opt.selected = true;
      select.append(opt);
    }
    select.addEventListener('change', () => {
      profile.save({ ...profile.load(), [currencyField.name]: select.value });
      setCurrency(select.value);
      if (onCurrencyChanged) onCurrencyChanged(select.value);
    });
    root.append(el('section', null, el('h2', { text: currencyField.label }), select));
  }

  // b. Theme
  const themeSection = el('section', null, el('h2', { text: 'Theme' }));
  const themeRows = [
    ['light', 'Light'], ['dark', 'Dark'], ['device', 'Follow device'],
  ].map(([mode, label]) => el('button', {
    type: 'button', class: 'sk-theme-row', 'data-mode': mode,
  }, el('span', { text: label })));

  function markThemeRows() {
    const now = theme.get();
    for (const row of themeRows) {
      const on = row.getAttribute('data-mode') === now;
      row.classList.toggle('sk-theme-row--current', on);
      const old = row.querySelector('.sk-theme-mark');
      if (old) old.remove();
      if (on) row.append(el('span', { class: 'sk-theme-mark', text: '✓' }));
    }
  }
  for (const row of themeRows) {
    row.addEventListener('click', () => {
      theme.set(row.getAttribute('data-mode'));
      markThemeRows();
    });
    themeSection.append(row);
  }
  markThemeRows();
  root.append(themeSection);

  // c. Backup & Restore
  const download = el('button', { type: 'button', class: 'btn', text: 'Download Backup' });
  download.addEventListener('click', async () => {
    try {
      const payload = await backup.exportData();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = el('a', { href: url, download: downloadName });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (_) { /* ignore failure */ }
  });

  const fileInput = el('input', {
    type: 'file', accept: 'application/json,.json', class: 'sk-backup-file',
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    let payload;
    try {
      payload = JSON.parse(await file.text());
    } catch (_) {
      window.alert('That file could not be read as a backup.');
      fileInput.value = '';
      return;
    }
    try {
      checkBackupPayload(payload);
    } catch (_) {
      window.alert('That backup could not be restored. Your records were not changed.');
      fileInput.value = '';
      return;
    }
    if (!window.confirm('Restoring a backup will replace all the records currently in this app. Continue?')) {
      fileInput.value = '';
      return;
    }
    try {
      await backup.importData(payload);
    } catch (_) {
      window.alert('That backup could not be restored. Your records may be incomplete; try restoring again.');
      fileInput.value = '';
      return;
    }
    fileInput.value = '';
    if (onRestored) onRestored();
  });

  root.append(el('section', null,
    el('h2', { text: 'Backup & Restore' }),
    el('p', { text: 'Your book lives on this phone only. Use Backup to keep a copy.' }),
    download,
    el('label', { class: 'sk-restore-label' }, 'Restore Backup', fileInput)));

  return root;
}
