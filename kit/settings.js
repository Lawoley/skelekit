/**
 * kit/settings.js — the Settings view: how this copy behaves. Identity lives
 * in Profile; behaviour lives here — currency (only when the app declares
 * one), theme, and Backup & Restore, whose ONE home is this view.
 *
 * export: createSettings({ schema, profile, backup, theme, downloadName,
 *                          onRestored, onCurrencyChanged, lock, driveClientId,
 *                          appDisplayName, hasRecords, lock }) → div.sk-settings
 *   lock (optional, a kit/lock.js instance) adds the App Lock section.
 *   autoBackup (optional, a kit/autobackup.js instance) adds the Automatic
 *   backup setting under Backup & Restore when Drive is configured.
 */

import { CURRENCIES, setCurrency } from './money.js';
import { checkBackupPayload } from './backup.js';
import { createDrive } from './drive.js';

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

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function stampKey(schema) {
  return `skelekit-${schema.app}-last-backup`;
}

export function readLastBackup(schema) {
  try {
    const v = globalThis.localStorage ? globalThis.localStorage.getItem(stampKey(schema)) : null;
    return v || null;
  } catch (_) {
    return null;
  }
}

export function stampLastBackup(schema, when = null) {
  const iso = (when instanceof Date ? when : new Date()).toISOString();
  try {
    if (globalThis.localStorage) globalThis.localStorage.setItem(stampKey(schema), iso);
  } catch (_) { /* storage blocked: the backup itself still happened */ }
  return iso;
}

export function formatLastBackup(iso) {
  const d = new Date(iso);
  const h = d.getHours();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}, ${h12}:${mm} ${h < 12 ? 'am' : 'pm'}`;
}

function isToday(iso) {
  const d = new Date(iso);
  const n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}

export function createSettings({
  schema, profile, backup, theme, downloadName,
  onRestored = null, onCurrencyChanged = null,
  driveClientId = '', appDisplayName = '', hasRecords = null, lock = null,
  autoBackup = null,
}) {
  const root = el('div', { class: 'sk-settings' });

  // a. Currency — only when the app declares a select field in its profile.
  const fields = (schema && schema.profile && schema.profile.fields) || [];
  const currencyField = fields.find((f) => f.type === 'select' && f.settings === true);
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

  // b2. App Lock — only when the app passes a lock.
  if (lock) {
    const lockSection = el('section', { class: 'sk-lock-section' });
    root.append(lockSection);

    const pinInput = (placeholder) => el('input', {
      type: 'password', inputmode: 'numeric', maxlength: '4', placeholder,
      class: 'sk-input', 'aria-label': placeholder, autocomplete: 'off',
    });
    // A PIN input under a visible label, in the kit's .sk-field pattern.
    const pinField = (input, text) => el('div', { class: 'sk-field' }, el('label', { text }), input);
    const isPin = (v) => /^\d{4}$/.test(v);
    // The plain error for a new PIN pair, or '' when it is good.
    const pairError = (a, b) => {
      if (!isPin(a) || !isPin(b)) return 'Enter a 4-digit PIN.';
      if (a !== b) return 'Those PINs do not match.';
      return '';
    };

    function renderLock(message = '') {
      lockSection.innerHTML = '';
      const status = el('p', { class: 'sk-lock-status', text: message });
      lockSection.append(
        el('h2', { text: 'App Lock' }),
        el('p', { text: 'Lock this app with a 4-digit PIN. It keeps casual hands out of your book on a shared phone.' }));

      if (!lock.isSet()) {
        const a = pinInput('New PIN');
        const b = pinInput('PIN again');
        const set = el('button', { type: 'button', class: 'btn btn-block', text: 'Set PIN' });
        set.addEventListener('click', () => {
          const err = pairError(a.value, b.value);
          if (err) { status.textContent = err; return; }
          const bad = lock.setPin(a.value);
          if (bad) { status.textContent = bad; return; }
          renderLock('PIN set. This app will ask for it when it opens.');
        });
        lockSection.append(pinField(a, 'New PIN'), pinField(b, 'PIN again'), set, status);
        return;
      }

      const cur = pinInput('Current PIN');
      const n1 = pinInput('New PIN');
      const n2 = pinInput('New PIN again');
      const change = el('button', { type: 'button', class: 'btn', text: 'Change PIN' });
      const off = el('button', { type: 'button', class: 'btn', text: 'Turn Off App Lock' });
      change.addEventListener('click', () => {
        // The lock checks the current PIN first, so a wrong one is always named.
        const err = pairError(n1.value, n2.value);
        const r = lock.changePin(cur.value, err ? '' : n1.value);
        if (!r.ok) {
          status.textContent = r.error === 'Current PIN is incorrect.' ? r.error : err;
          return;
        }
        cur.value = ''; n1.value = ''; n2.value = '';
        status.textContent = 'PIN changed.';
      });
      off.addEventListener('click', () => {
        const r = lock.removePin(cur.value);
        if (!r.ok) { status.textContent = r.error; return; }
        renderLock('App Lock is off.');
      });
      lockSection.append(pinField(cur, 'Current PIN'), pinField(n1, 'New PIN'), pinField(n2, 'New PIN again'),
        el('div', { class: 'sk-btn-stack' }, change, off), status);
    }
    renderLock();
  }

  // c. Backup & Restore
  const lastLine = el('p', { class: 'sk-last-backup' });
  const backupSection = el('section', null);
  let notYetLine = null;

  function removeNotYet() {
    if (notYetLine) { notYetLine.remove(); notYetLine = null; }
  }

  function refreshStamp() {
    const stamp = readLastBackup(schema);
    lastLine.textContent = stamp ? `Last backed up: ${formatLastBackup(stamp)}.` : 'Not backed up yet.';
    if (stamp && isToday(stamp)) removeNotYet();
  }

  async function showNotYet() {
    if (typeof hasRecords !== 'function') return;
    let has = false;
    try { has = await hasRecords(); } catch (_) { has = false; }
    const stamp = readLastBackup(schema);
    if (has && stamp && !isToday(stamp) && !notYetLine) {
      notYetLine = el('p', { class: 'sk-not-backed-up', text: 'Not backed up yet today.' });
      lastLine.after(notYetLine);
    }
  }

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
      stampLastBackup(schema);
      refreshStamp();
      if (autoBackup) autoBackup.noteBackedUp();
    } catch (_) { /* ignore failure */ }
  });

  // The one restore path, shared by the file and Drive restores.
  async function restorePayload(payload) {
    try {
      checkBackupPayload(payload);
    } catch (_) {
      window.alert('That backup could not be restored. Your records were not changed.');
      return false;
    }
    if (!window.confirm('Restoring a backup will replace all the records currently in this app. Continue?')) {
      return false;
    }
    try {
      await backup.importData(payload);
    } catch (_) {
      window.alert('That backup could not be restored. Your records may be incomplete; try restoring again.');
      return false;
    }
    return true;
  }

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
    const done = await restorePayload(payload);
    fileInput.value = '';
    if (done && onRestored) onRestored();
  });

  const driveOn = typeof driveClientId === 'string' && driveClientId !== '';
  const driveBackupBtn = el('button', {
    type: 'button', class: 'btn', text: 'Back up to Google Drive', disabled: driveOn ? false : 'disabled',
  });
  const driveRestoreBtn = el('button', {
    type: 'button', class: 'btn', text: 'Restore from Google Drive', disabled: driveOn ? false : 'disabled',
  });
  const driveStatus = el('p', { class: 'sk-drive-status' });
  const restoreStatus = el('p', { class: 'sk-restore-status' });

  // One drive instance per settings view; prepare() warms the token client so
  // the first tap never pays the init cost.
  const drive = driveOn ? createDrive({ clientId: driveClientId, fileName: downloadName }) : null;
  if (drive) drive.prepare().catch(() => {});

  const DRIVE_BACKUP_LABEL = 'Back up to Google Drive';
  const DRIVE_RESTORE_LABEL = 'Restore from Google Drive';
  function setDriveBusy(busy, activeBtn, label) {
    driveBackupBtn.disabled = busy;
    driveRestoreBtn.disabled = busy;
    driveBackupBtn.textContent = DRIVE_BACKUP_LABEL;
    driveRestoreBtn.textContent = DRIVE_RESTORE_LABEL;
    if (busy && activeBtn) activeBtn.textContent = label;
  }

  driveBackupBtn.addEventListener('click', async () => {
    if (!driveOn) return;
    setDriveBusy(true, driveBackupBtn, 'Connecting to Google Drive…');
    driveStatus.textContent = 'Connecting to Google Drive…';
    restoreStatus.textContent = '';
    try {
      const payload = await backup.exportData();
      const r = await drive.backupToDrive(payload);
      if (r.status === 'created' || r.status === 'updated') {
        stampLastBackup(schema);
        refreshStamp();
        removeNotYet();
        if (autoBackup) autoBackup.noteBackedUp();
        driveStatus.textContent = 'Backed up to Google Drive.';
      } else if (r.status === 'cancelled') {
        driveStatus.textContent = 'Google sign-in was closed, so nothing was backed up.';
      } else {
        driveStatus.textContent = '';
      }
    } catch (err) {
      driveStatus.textContent = err && err.message ? err.message : String(err);
    } finally {
      setDriveBusy(false);
    }
  });

  driveRestoreBtn.addEventListener('click', async () => {
    if (!driveOn) return;
    setDriveBusy(true, driveRestoreBtn, 'Looking in your Drive…');
    driveStatus.textContent = 'Looking in your Drive…';
    restoreStatus.textContent = '';
    try {
      const r = await drive.restoreFromDrive();
      driveStatus.textContent = '';
      if (r.status === 'ok') {
        const done = await restorePayload(r.payload);
        if (done && onRestored) onRestored();
      } else if (r.status === 'absent') {
        restoreStatus.textContent = 'No backup found in this Drive yet.';
      } else if (r.status === 'cancelled') {
        restoreStatus.textContent = 'Google sign-in was closed, so nothing was restored.';
      }
    } catch (err) {
      driveStatus.textContent = '';
      restoreStatus.textContent = err && err.message ? err.message : String(err);
    } finally {
      setDriveBusy(false);
    }
  });

  refreshStamp();
  const backupChildren = [
    el('h2', { text: 'Backup & Restore' }),
    el('p', { text: 'Your book lives in this browser on this phone only. Use Backup to keep a copy.' }),
    el('p', { text: 'Close of day is the best time to back up.' }),
    lastLine,
    el('div', { class: 'sk-backup-group sk-backup-group--drive' },
      el('h3', { class: 'sk-backup-subhead', text: 'Google Drive' }),
      el('div', { class: 'sk-btn-stack' }, driveBackupBtn, driveRestoreBtn),
      driveStatus),
    el('div', { class: 'sk-backup-group sk-backup-group--local' },
      el('h3', { class: 'sk-backup-subhead', text: 'On this device' }),
      el('div', { class: 'sk-btn-stack' },
        download,
        el('label', { class: 'btn sk-restore-label' }, 'Restore Backup', fileInput))),
    restoreStatus,
  ];
  if (driveOn && autoBackup && autoBackup.available()) {
    const cur = autoBackup.getSettings();
    const toggle = el('input', { type: 'checkbox', id: 'sk-auto-backup-on', class: 'sk-auto-backup__check' });
    toggle.checked = cur.enabled;
    const timeIn = el('input', { type: 'time', id: 'sk-auto-backup-time', class: 'sk-auto-backup__time', value: cur.time, step: '60' });
    timeIn.disabled = !cur.enabled;
    toggle.addEventListener('change', () => {
      timeIn.disabled = !toggle.checked;
      autoBackup.setSettings({ enabled: toggle.checked });
    });
    timeIn.addEventListener('change', () => {
      if (timeIn.value) autoBackup.setSettings({ time: timeIn.value });
    });
    backupChildren.push(el('div', { class: 'sk-auto-backup' },
      el('h3', { text: 'Automatic backup' }),
      el('label', { class: 'sk-auto-backup__row', for: 'sk-auto-backup-on' }, toggle, ' Back up automatically'),
      el('label', { class: 'sk-auto-backup__row', for: 'sk-auto-backup-time' }, 'Time of day ', timeIn),
      el('p', { class: 'sk-auto-backup__copy', text: autoBackup.copy })));
  }
  if (!driveOn) backupChildren.push(el('p', { class: 'sk-drive-setup', text: 'Drive backup is being set up.' }));
  backupSection.append(...backupChildren);
  root.append(backupSection);
  showNotYet();

  return root;
}
