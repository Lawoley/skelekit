/**
 * kit/drive.js — Google Drive backup client (one file per app, by exact name).
 *
 * export: createDrive({ clientId, fileName, fetchFn, requestToken })
 *         → { configured, backupToDrive, restoreFromDrive, token }
 * Nothing browser-specific runs at import time; Google Identity Services is
 * loaded lazily inside token().
 */

const GIS_URL = 'https://accounts.google.com/gsi/client';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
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
  function configured() {
    return typeof clientId === 'string' && clientId !== '';
  }

  async function token() {
    if (requestToken) return requestToken();
    await loadGis();
    return new Promise((resolve) => {
      try {
        const client = globalThis.google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: SCOPE,
          callback: (resp) => {
            if (!resp || resp.error || !resp.access_token) resolve(null);
            else resolve(resp.access_token);
          },
          error_callback: () => resolve(null),
        });
        client.requestAccessToken();
      } catch (_) {
        resolve(null);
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
    const url = 'https://www.googleapis.com/drive/v3/files?q=name%20%3D%20\''
      + encodeURIComponent(fileName)
      + '\'%20and%20trashed%20%3D%20false&fields=files(id%2Cname)';
    const res = await call(url, { headers: { Authorization: 'Bearer ' + tok } });
    let body;
    try { body = await res.json(); } catch (_) { throw new Error(NO_CONNECTION); }
    const files = (body && Array.isArray(body.files)) ? body.files : [];
    return files.find((f) => f && f.name === fileName) || null;
  }

  async function backupToDrive(payload) {
    const tok = await token();
    if (tok === null) return { status: 'dismissed' };
    const found = await findFile(tok);
    if (found) {
      await call('https://www.googleapis.com/upload/drive/v3/files/' + encodeURIComponent(found.id) + '?uploadType=media', {
        method: 'PATCH',
        headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return { status: 'updated', id: found.id };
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
    try { const j = await res.json(); if (j && j.id) id = j.id; } catch (_) { /* id optional */ }
    return id ? { status: 'created', id } : { status: 'created' };
  }

  async function restoreFromDrive() {
    const tok = await token();
    if (tok === null) return { status: 'dismissed' };
    const found = await findFile(tok);
    if (!found) return { status: 'absent' };
    const res = await call('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(found.id) + '?alt=media', {
      headers: { Authorization: 'Bearer ' + tok },
    });
    let payload;
    try { payload = await res.json(); } catch (_) { throw new Error(NO_CONNECTION); }
    return { status: 'ok', payload };
  }

  return { configured, backupToDrive, restoreFromDrive, token };
}
