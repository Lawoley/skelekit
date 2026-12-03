/**
 * kit/drive.js — Google Drive backup client (one file per app, by exact name).
 *
 * export: createDrive({ clientId, fileName, fetchFn, requestToken })
 *         → { configured, prepare, backupToDrive, restoreFromDrive, token, silentToken }
 * backupToDrive(payload, { silent: true }) never opens a sign-in window: when
 * Google cannot hand over a token without the owner it returns
 * { status: 'needs-signin' } and nothing is uploaded.
 * Nothing browser-specific runs at import time; Google Identity Services is
 * loaded lazily by loadGis(), and the token client is created once per drive
 * instance by prepare() so a tap never pays the init cost.
 */

const GIS_URL = 'https://accounts.google.com/gsi/client';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const BLOCKED = 'Your browser blocked the Google sign-in window. Allow popups for this site, then try again.';
const SIGNIN_FAILED = 'Google sign-in did not finish. Check your connection and try again.';
const NOT_CONFIRMED = 'Drive did not confirm the backup. Please try again.';
const NO_CONNECTION = 'No connection — your book is unchanged.';

let gisLoading = null;

function loadGis() {
  if (globalThis.google && globalThis.google.accounts && globalThis.google.accounts.oauth2) {
    return Promise.resolve();
  }
  if (!gisLoading) {
    gisLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = GIS_URL;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { gisLoading = null; reject(new Error(NO_CONNECTION)); };
      document.head.append(s);
    });
  }
  return gisLoading;
}

export function createDrive({ clientId, fileName, fetchFn = null, requestToken = null }) {
  let client = null;
  let preparing = null;
  let pending = null; // { resolve, reject } of the sign-in in flight
  let pendingSilent = false; // the in-flight request must never surface an error or window
  let cached = null; // { value, expiresAt } from the last token Google issued

  function configured() {
    return typeof clientId === 'string' && clientId !== '';
  }

  function settle(kind, value) {
    const p = pending;
    pending = null;
    if (pendingSilent && kind === 'reject') { kind = 'resolve'; value = null; }
    pendingSilent = false;
    if (p) p[kind](value);
  }

  function prepare() {
    if (requestToken) return Promise.resolve();
    if (client) return Promise.resolve();
    if (!preparing) {
      preparing = (async () => {
        await loadGis();
        try {
          client = globalThis.google.accounts.oauth2.initTokenClient({
            client_id: clientId,
            scope: SCOPE,
            callback: (resp) => {
              if (resp && resp.access_token && !resp.error) {
                const ttl = Number(resp.expires_in) > 0 ? Number(resp.expires_in) : 3600;
                cached = { value: resp.access_token, expiresAt: Date.now() + (ttl - 60) * 1000 };
                settle('resolve', resp.access_token);
              }
              else if (resp && resp.error === 'popup_closed') settle('resolve', null);
              else settle('reject', new Error(SIGNIN_FAILED));
            },
            error_callback: (err) => {
              const type = err && err.type;
              if (type === 'popup_closed') settle('resolve', null);
              else if (type === 'popup_failed_to_open') settle('reject', new Error(BLOCKED));
              else settle('reject', new Error(SIGNIN_FAILED));
            },
          });
        } catch (_) {
          throw new Error(SIGNIN_FAILED);
        }
      })();
      preparing.catch(() => { preparing = null; });
    }
    return preparing;
  }

  async function token() {
    if (requestToken) return requestToken();
    await prepare();
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
      pendingSilent = false;
      try {
        client.requestAccessToken();
      } catch (_) {
        settle('reject', new Error(SIGNIN_FAILED));
      }
    });
  }

  // A token without the owner: the still-valid one from this session, else
  // Google's silent grant (prompt 'none'). Resolves null when it needs the
  // owner. Never opens a window.
  async function silentToken() {
    if (requestToken) return requestToken({ silent: true });
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    try { await prepare(); } catch (_) { return null; }
    return new Promise((resolve) => {
      const timer = setTimeout(() => { if (pending && pending.resolve === done) settle('resolve', null); }, 8000);
      const done = (v) => { clearTimeout(timer); resolve(v); };
      pending = { resolve: done, reject: () => done(null) };
      pendingSilent = true;
      try {
        client.requestAccessToken({ prompt: 'none' });
      } catch (_) {
        settle('resolve', null);
      }
    });
  }

  async function call(url, options) {
    const f = fetchFn || globalThis.fetch;
    let res;
    try {
      res = await f(url, options);
    } catch (_) {
      throw new Error(NO_CONNECTION);
    }
    if (!res || !res.ok) throw new Error(NO_CONNECTION);
    return res;
  }

  async function findFile(tok) {
    let pageToken = null;
    do {
      const params = new URLSearchParams({
        q: `name = '${fileName.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' and trashed = false`,
        spaces: 'drive',
        fields: 'files(id,name,modifiedTime),nextPageToken',
        orderBy: 'modifiedTime desc',
        pageSize: '100',
      });
      if (pageToken) params.set('pageToken', pageToken);
      const res = await call('https://www.googleapis.com/drive/v3/files?' + params.toString(), {
        headers: { Authorization: 'Bearer ' + tok },
      });
      let body;
      try { body = await res.json(); } catch (_) { throw new Error(NO_CONNECTION); }
      const files = (body && Array.isArray(body.files)) ? body.files : [];
      const hit = files.find((f) => f && f.name === fileName);
      if (hit) return hit;
      pageToken = (body && body.nextPageToken) || null;
    } while (pageToken);
    return null;
  }

  async function verify(tok, id, status) {
    const res = await call('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id)
      + '?fields=id,name,modifiedTime', { headers: { Authorization: 'Bearer ' + tok } });
    let meta;
    try { meta = await res.json(); } catch (_) { throw new Error(NOT_CONFIRMED); }
    if (!meta || meta.name !== fileName) throw new Error(NOT_CONFIRMED);
    return { status, id: meta.id || id, modifiedTime: meta.modifiedTime };
  }

  async function backupToDrive(payload, { silent = false } = {}) {
    const tok = silent ? await silentToken() : await token();
    if (tok === null) return { status: silent ? 'needs-signin' : 'cancelled' };
    const found = await findFile(tok);
    if (found) {
      await call('https://www.googleapis.com/upload/drive/v3/files/' + encodeURIComponent(found.id) + '?uploadType=media', {
        method: 'PATCH',
        headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return verify(tok, found.id, 'updated');
    }
    const boundary = 'skbackup' + Date.now().toString(36);
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`
      + JSON.stringify({ name: fileName, mimeType: 'application/json' })
      + `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n`
      + JSON.stringify(payload)
      + `\r\n--${boundary}--`;
    const res = await call('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + tok,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });
    let id;
    try { const j = await res.json(); if (j && j.id) id = j.id; } catch (_) { /* handled below */ }
    if (!id) throw new Error(NOT_CONFIRMED);
    return verify(tok, id, 'created');
  }

  async function restoreFromDrive() {
    const tok = await token();
    if (tok === null) return { status: 'cancelled' };
    const found = await findFile(tok);
    if (!found) return { status: 'absent' };
    const res = await call('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(found.id) + '?alt=media', {
      headers: { Authorization: 'Bearer ' + tok },
    });
    let payload;
    try { payload = await res.json(); } catch (_) { throw new Error(NO_CONNECTION); }
    return { status: 'ok', payload, id: found.id, modifiedTime: found.modifiedTime };
  }

  return { configured, prepare, backupToDrive, restoreFromDrive, token, silentToken };
}
