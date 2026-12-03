/**
 * kit/restore-entry.js — the "already have a backup" route on the first-run
 * setup screen.
 *
 * export: renderRestoreEntry({ label, driveClientId, downloadName, backup,
 *                              onRestored }) → HTMLElement | null
 *
 * A quiet secondary action that starts the Drive restore directly: sign in,
 * find this app's backup file, restore it (profile included) over the empty
 * state. When no backup is found it says so plainly and the setup screen
 * stays in place. Returns null when Drive is not configured, so nothing
 * inert is drawn. The app supplies only the label, client id, file name and
 * the callback; the flow is the same one Settings uses.
 */

import { createDrive } from './drive.js';
import { checkBackupPayload } from './backup.js';

export function renderRestoreEntry({
  label, driveClientId = '', downloadName, backup, onRestored = null,
}) {
  if (typeof driveClientId !== 'string' || driveClientId === '') return null;

  const wrap = document.createElement('div');
  wrap.className = 'sk-restore-entry';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn-text sk-restore-entry__btn';
  btn.textContent = label;
  const status = document.createElement('p');
  status.className = 'sk-restore-entry__status';
  status.setAttribute('role', 'status');
  wrap.appendChild(btn);

  const drive = createDrive({ clientId: driveClientId, fileName: downloadName });
  drive.prepare().catch(() => {});

  btn.addEventListener('click', async () => {
    btn.disabled = true;
    status.textContent = 'Looking in your Drive…';
    if (!status.isConnected) wrap.appendChild(status);
    try {
      const r = await drive.restoreFromDrive();
      if (r.status === 'ok') {
        try {
          checkBackupPayload(r.payload);
          await backup.importData(r.payload);
        } catch (_) {
          status.textContent = 'That backup could not be restored. Nothing was changed.';
          return;
        }
        status.textContent = '';
        if (onRestored) await onRestored();
        return;
      }
      status.textContent = r.status === 'absent'
        ? 'No backup found in this Drive yet. You can set up a new profile below.'
        : 'Google sign-in was closed, so nothing was restored.';
    } catch (err) {
      status.textContent = err && err.message ? err.message : String(err);
    } finally {
      btn.disabled = false;
    }
  });
  return wrap;
}
