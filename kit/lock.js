/**
 * kit/lock.js — an optional per-app PIN lock. Device-local, like the theme:
 * it lives in localStorage under its own key and never rides the backup file.
 * It keeps casual hands out of the book on a shared phone; it is not
 * bank-grade security.
 *
 * export: createLock({ app, db, schema }) → { isSet, setPin, tryUnlock,
 *                                            changePin, removePin, eraseBook }
 *         renderLockScreen({ lock, appName, displayName, onUnlock, onErased })
 *           → div.sk-lock-screen
 */

const PIN_ERROR = 'Enter a 4-digit PIN.';
const MAX_FAILS = 5;
const WAIT_MS = 30000;

function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

function hashPin(salt, pin) {
  const first = cyrb53(`${salt}:${pin}`);
  const second = cyrb53(`${pin}:${salt}:${first}`, 7);
  return first.toString(16) + second.toString(16);
}

function newSalt() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function validPin(pin) {
  return typeof pin === 'string' && /^\d{4}$/.test(pin);
}

export function createLock({ app, db = null, schema = null }) {
  const key = `skelekit-${app}-lock`;

  function read() {
    try {
      const raw = globalThis.localStorage ? globalThis.localStorage.getItem(key) : null;
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object' && typeof parsed.hash === 'string') return parsed;
    } catch (_) { /* unreadable: treat as not set */ }
    return null;
  }

  function write(state) {
    try {
      if (globalThis.localStorage) globalThis.localStorage.setItem(key, JSON.stringify(state));
    } catch (_) { /* storage blocked */ }
  }

  function matches(state, pin) {
    return !!state && hashPin(state.salt, String(pin)) === state.hash;
  }

  function store(pin) {
    const salt = newSalt();
    write({ salt, hash: hashPin(salt, pin), fails: 0, waitUntil: 0 });
  }

  function isSet() {
    return read() !== null;
  }

  // Seconds left on an active wait (0 when none); never touches the counters.
  function waitSeconds() {
    const state = read();
    if (!state || !state.waitUntil) return 0;
    const ms = state.waitUntil - Date.now();
    return ms > 0 ? Math.ceil(ms / 1000) : 0;
  }

  function setPin(pin) {
    if (!validPin(pin)) return PIN_ERROR;
    store(pin);
    return undefined;
  }

  function tryUnlock(pin) {
    const state = read();
    if (!state) return { ok: true };
    const now = Date.now();
    if (state.waitUntil && state.waitUntil > now) {
      return { ok: false, reason: 'wait', seconds: Math.ceil((state.waitUntil - now) / 1000) };
    }
    if (matches(state, pin)) {
      write({ ...state, fails: 0, waitUntil: 0 });
      return { ok: true };
    }
    const fails = (state.fails || 0) + 1;
    if (fails >= MAX_FAILS) {
      write({ ...state, fails: 0, waitUntil: now + WAIT_MS });
      return { ok: false, reason: 'wait', seconds: WAIT_MS / 1000 };
    }
    write({ ...state, fails, waitUntil: 0 });
    return { ok: false, reason: 'wrong' };
  }

  function changePin(currentPin, newPin) {
    if (!matches(read(), currentPin)) return { ok: false, error: 'Current PIN is incorrect.' };
    if (!validPin(newPin)) return { ok: false, error: PIN_ERROR };
    store(newPin);
    return { ok: true };
  }

  function removePin(currentPin) {
    if (!matches(read(), currentPin)) return { ok: false, error: 'Current PIN is incorrect.' };
    try {
      if (globalThis.localStorage) globalThis.localStorage.removeItem(key);
    } catch (_) { /* storage blocked */ }
    return { ok: true };
  }

  async function eraseBook() {
    if (db && schema) {
      const names = schema.entities.map((e) => e.name);
      for (const name of [...names].reverse()) {
        const rows = await db[name].list();
        for (const row of rows) await db[name].remove(row.id);
      }
    }
    try {
      if (globalThis.localStorage) {
        globalThis.localStorage.removeItem(`skelekit-${app}-profile`);
        globalThis.localStorage.removeItem(`skelekit-${app}-profile-seen`);
        globalThis.localStorage.removeItem(key);
      }
    } catch (_) { /* storage blocked */ }
    return true;
  }

  return { isSet, waitSeconds, setPin, tryUnlock, changePin, removePin, eraseBook };
}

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

const KNOWN_NAMES = { gbesebook: 'GbeseBook', classregister: 'ClassRegister' };

function presentName(slug) {
  const raw = String(slug || '').trim();
  const known = KNOWN_NAMES[raw.toLowerCase()];
  if (known) return known;
  return raw.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function renderLockScreen({ lock, appName, displayName, onUnlock, onErased }) {
  const heading = displayName || presentName(appName);
  const root = el('div', { class: 'sk-lock-screen' });
  let timer = null;

  function stopTimer() {
    if (timer !== null) { clearInterval(timer); timer = null; }
  }

  function showPinEntry() {
    stopTimer();
    root.innerHTML = '';
    const input = el('input', {
      type: 'password', inputmode: 'numeric', maxlength: '4', placeholder: 'PIN',
      class: 'sk-input sk-lock-pin', 'aria-label': 'PIN', autocomplete: 'off',
    });
    const unlock = el('button', { type: 'button', class: 'btn btn-primary', text: 'Unlock' });
    const error = el('p', { class: 'sk-lock-error' });
    const forgot = el('button', { type: 'button', class: 'btn-text', text: 'Forgot PIN?' });

    function showWait(seconds) {
      error.textContent = `Too many tries. Wait ${seconds} seconds.`;
      unlock.disabled = true;
      stopTimer();
      let left = seconds;
      timer = setInterval(() => {
        left -= 1;
        if (left <= 0) {
          stopTimer();
          error.textContent = '';
          unlock.disabled = false;
        } else {
          error.textContent = `Too many tries. Wait ${left} seconds.`;
        }
      }, 1000);
    }

    function attempt() {
      if (unlock.disabled) return;
      const r = lock.tryUnlock(input.value);
      if (r.ok) {
        stopTimer();
        onUnlock();
      } else if (r.reason === 'wait') {
        input.value = '';
        showWait(r.seconds);
      } else {
        error.textContent = 'Incorrect PIN';
        input.value = '';
      }
    }

    unlock.addEventListener('click', attempt);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') attempt(); });
    forgot.addEventListener('click', showForgot);

    root.append(el('h1', { text: heading }), input, unlock, error, forgot);

    // A wait already running (reopened during the countdown) shows at once.
    const left = lock.waitSeconds();
    if (left > 0) showWait(left);
  }

  function showForgot() {
    stopTimer();
    root.innerHTML = '';
    const erase = el('button', { type: 'button', class: 'btn btn-danger', text: 'Erase this browser\'s copy' });
    const back = el('button', { type: 'button', class: 'btn-text', text: 'Back' });
    erase.addEventListener('click', async () => {
      if (!window.confirm('Erase this browser\'s copy of the book? This cannot be undone.')) return;
      await lock.eraseBook();
      onErased();
    });
    back.addEventListener('click', showPinEntry);
    root.append(
      el('h1', { text: heading }),
      el('p', { text: 'If you forget your PIN, the only way back is to erase this browser\'s copy of the book and restore from a backup. If you have no backup, the book in this browser cannot be recovered.' }),
      erase,
      back);
  }

  showPinEntry();
  return root;
}
