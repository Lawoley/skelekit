/**
 * kit/autobackup.js — scheduled automatic backup to the owner's Drive.
 *
 * Honest limits: a web app cannot run while it is closed. The backup runs
 * only while the app is open — on every open, and while it sits open when the
 * owner's set time arrives. If today's backup has not run and the time has
 * passed, it tries the Drive backup without any sign-in window; where Google
 * needs the owner, it shows a "Back up now" prompt on Home instead. The
 * last-backup stamp is set only after the upload is confirmed (file id and
 * metadata read-back, see kit/drive.js), and nothing here says a backup
 * happened unless that confirmation came back.
 *
 * export: AUTO_BACKUP_COPY, DEFAULT_TIME
 * export: readAutoSettings(schema), writeAutoSettings(schema, settings)
 * export: isDue(settings, now, stampIso)
 * export: createAutoBackup({ schema, backup, drive, now, schedule, unschedule,
 *                            checkEveryMs }) →
 *           { start, stop, tick, getSettings, setSettings, backUpNow,
 *             noteBackedUp, onChange, state, renderPrompt }
 *
 * The settings live on this device only (like the theme) and never ride the
 * backup file.
 */

import { readLastBackup, stampLastBackup, formatLastBackup } from './settings.js';

export const DEFAULT_TIME = '18:00'; // close of day

export const AUTO_BACKUP_COPY = 'Automatic backup runs only while this app is open. '
  + 'If the app is open at the set time, or the next time you open it after that, it backs up to your Google Drive once for the day. '
  + 'If Google needs you to sign in, a Back up now button appears on Home instead. '
  + 'A closed app cannot back up by itself.';

function key(schema) { return `skelekit-${schema.app}-auto-backup`; }

function validTime(t) {
  return typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}

export function readAutoSettings(schema) {
  let parsed = null;
  try {
    const raw = globalThis.localStorage ? globalThis.localStorage.getItem(key(schema)) : null;
    parsed = raw ? JSON.parse(raw) : null;
  } catch (_) { parsed = null; }
  return {
    enabled: !!(parsed && parsed.enabled === true),
    time: parsed && validTime(parsed.time) ? parsed.time : DEFAULT_TIME,
  };
}

export function writeAutoSettings(schema, settings) {
  const clean = {
    enabled: settings.enabled === true,
    time: validTime(settings.time) ? settings.time : DEFAULT_TIME,
  };
  try {
    if (globalThis.localStorage) globalThis.localStorage.setItem(key(schema), JSON.stringify(clean));
  } catch (_) { /* storage blocked: the setting lasts until the app closes */ }
  return clean;
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** True when the owner's time today has arrived and no backup is stamped today. */
export function isDue(settings, now, stampIso) {
  if (!settings || !settings.enabled) return false;
  if (stampIso) {
    const stamped = new Date(stampIso);
    if (!Number.isNaN(stamped.getTime()) && sameDay(stamped, now)) return false;
  }
  const [h, m] = settings.time.split(':').map(Number);
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0);
  return now.getTime() >= at.getTime();
}

const RETRY_MS = 10 * 60 * 1000;

export function createAutoBackup({
  schema, backup, drive = null,
  now = () => new Date(),
  schedule = (fn, ms) => { const h = setInterval(fn, ms); if (h && typeof h.unref === 'function') h.unref(); return h; },
  unschedule = (h) => clearInterval(h),
  checkEveryMs = 30 * 1000,
}) {
  const available = !!(drive && drive.configured());
  // 'idle' | 'running' | 'needs-signin' | 'failed' | 'done'
  const state = { status: 'idle', message: '', at: null };
  const listeners = new Set();
  let handle = null;
  let busy = false;
  let lastAttemptAt = 0;

  function set(status, message = '', at = null) {
    state.status = status; state.message = message; state.at = at;
    for (const fn of [...listeners]) { try { fn(state); } catch (_) { /* a view that left */ } }
  }

  function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  function getSettings() { return readAutoSettings(schema); }

  function setSettings(next) {
    const saved = writeAutoSettings(schema, { ...getSettings(), ...next });
    if (!saved.enabled) set('idle');
    else tick({ force: true });
    for (const fn of [...listeners]) { try { fn(state); } catch (_) { /* gone */ } }
    return saved;
  }

  async function stampAfterConfirm(r) {
    if (r && (r.status === 'created' || r.status === 'updated') && r.id) {
      const when = now();
      stampLastBackup(schema, when);
      return when;
    }
    return null;
  }

  // Attempt today's backup without the owner. Never opens a sign-in window.
  async function tick({ force = false } = {}) {
    if (!available) return 'unavailable';
    const settings = getSettings();
    if (!settings.enabled) return 'off';
    if (busy) return 'running';
    const n = now();
    if (!isDue(settings, n, readLastBackup(schema))) {
      if (state.status === 'needs-signin' || state.status === 'failed') set('idle');
      return sameDay(n, new Date(readLastBackup(schema) || 0)) ? 'done-today' : 'not-due';
    }
    if (!force && (state.status === 'needs-signin' || state.status === 'failed')
        && n.getTime() - lastAttemptAt < RETRY_MS) return state.status;
    let has = false;
    try { has = await backup.hasData(); } catch (_) { has = false; }
    // An empty book never overwrites a Drive copy that may hold records.
    if (!has) return 'empty';
    busy = true;
    lastAttemptAt = n.getTime();
    set('running');
    try {
      const payload = await backup.exportData();
      const r = await drive.backupToDrive(payload, { silent: true });
      if (r.status === 'needs-signin') {
        set('needs-signin', 'Today\u2019s backup has not run. Google needs you to sign in.');
        return 'needs-signin';
      }
      const when = await stampAfterConfirm(r);
      if (when) {
        set('done', `Backed up automatically at ${formatLastBackup(when.toISOString())}.`, when);
        return 'backed-up';
      }
      set('failed', 'Today\u2019s backup has not run. Drive did not confirm it.');
      return 'failed';
    } catch (err) {
      set('failed', `Today\u2019s backup has not run. ${err && err.message ? err.message : ''}`.trim());
      return 'failed';
    } finally {
      busy = false;
    }
  }

  // The owner's tap: the interactive route, with a sign-in window if needed.
  async function backUpNow() {
    if (!available || busy) return 'running';
    busy = true;
    set('running');
    try {
      const payload = await backup.exportData();
      const r = await drive.backupToDrive(payload);
      const when = await stampAfterConfirm(r);
      if (when) { set('done', `Backed up at ${formatLastBackup(when.toISOString())}.`, when); return 'backed-up'; }
      if (r.status === 'cancelled') {
        set('needs-signin', 'Google sign-in was closed, so nothing was backed up.');
        return 'cancelled';
      }
      set('failed', 'Today\u2019s backup has not run. Drive did not confirm it.');
      return 'failed';
    } catch (err) {
      set('failed', `Today\u2019s backup has not run. ${err && err.message ? err.message : ''}`.trim());
      return 'failed';
    } finally {
      busy = false;
    }
  }

  // Another route (Settings, a download) stamped a backup: re-read the day.
  function noteBackedUp() {
    if (state.status === 'needs-signin' || state.status === 'failed') set('idle');
  }

  function start() {
    if (!available || handle !== null) return;
    tick();
    handle = schedule(() => { tick(); }, checkEveryMs);
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', onVisible);
    }
  }
  function onVisible() {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') tick();
  }
  function stop() {
    if (handle !== null) { unschedule(handle); handle = null; }
    if (typeof document !== 'undefined' && document.removeEventListener) {
      document.removeEventListener('visibilitychange', onVisible);
    }
  }

  // The Home prompt: shown only when today's backup is due and did not run,
  // or briefly as a confirmed note after an automatic backup. Empty otherwise.
  function renderPrompt() {
    const box = document.createElement('div');
    box.className = 'sk-backup-prompt-slot';
    function paint() {
      box.textContent = '';
      if (state.status === 'needs-signin' || state.status === 'failed') {
        const card = document.createElement('div');
        card.className = 'sk-backup-prompt';
        card.setAttribute('role', 'status');
        const msg = document.createElement('p');
        msg.className = 'sk-backup-prompt__text';
        msg.textContent = state.message;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-primary sk-backup-prompt__btn';
        btn.textContent = 'Back up now';
        btn.addEventListener('click', () => { backUpNow(); });
        card.append(msg, btn);
        box.appendChild(card);
      } else if (state.status === 'running') {
        const p = document.createElement('p');
        p.className = 'sk-backup-prompt__note';
        p.textContent = 'Backing up to Google Drive\u2026';
        box.appendChild(p);
      } else if (state.status === 'done' && state.message) {
        const p = document.createElement('p');
        p.className = 'sk-backup-prompt__note';
        p.textContent = state.message;
        box.appendChild(p);
      }
    }
    paint();
    let seen = false;
    const off = onChange(() => {
      if (box.isConnected) seen = true;
      else if (seen) { off(); return; }
      paint();
    });
    return box;
  }

  return {
    start, stop, tick, getSettings, setSettings, backUpNow, noteBackedUp, onChange, state, renderPrompt,
    available: () => available,
    copy: AUTO_BACKUP_COPY,
  };
}
