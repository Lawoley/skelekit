/**
 * kit/theme.js — the device's theme preference: 'light', 'dark' or 'device'
 * (follow the system). It is a DEVICE preference, not book data: it lives in
 * localStorage under its own key and is NEVER part of the backup payload.
 *
 * export: createTheme(schema) → { get, set, apply }
 */

const MODES = ['light', 'dark', 'device'];

function storage() {
  try { return globalThis.localStorage || null; } catch (_) { return null; }
}

export function createTheme(schema) {
  const key = `skelekit-${(schema && schema.app) || 'app'}-theme`;

  function get() {
    let raw = null;
    try {
      const s = storage();
      raw = s ? s.getItem(key) : null;
    } catch (_) { raw = null; }
    return MODES.includes(raw) ? raw : 'device';
  }

  function apply() {
    const mode = get();
    if (mode === 'device') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', mode);
    return mode;
  }

  function set(mode) {
    const next = MODES.includes(mode) ? mode : 'device';
    try {
      const s = storage();
      if (s) s.setItem(key, next);
    } catch (_) { /* storage unavailable: preference lasts for this session only */ }
    apply();
    return next;
  }

  return { get, set, apply };
}
