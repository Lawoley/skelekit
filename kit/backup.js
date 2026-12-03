/**
 * kit/backup.js — whole-database export and restore.
 *
 * export: createBackup(db, schema, appName) → { exportData, importData }
 *         The payload also carries the app's declared profile values (kit/profile.js) when set.
 *         checkBackupPayload(payload) → throws if the shape is wrong
 */

import { migratePersonNames, splitFullName } from './person.js';

const SHAPE_ERROR = 'That file is not a backup from this app.';

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function checkBackupPayload(payload) {
  if (!isPlainObject(payload) || !isPlainObject(payload.data)) {
    throw new Error(SHAPE_ERROR);
  }
}

export function createBackup(db, schema, appName) {
  const names = schema.entities.map((e) => e.name);

  const profileKey = `skelekit-${schema.app}-profile`;

  function readProfile() {
    try {
      const raw = globalThis.localStorage ? globalThis.localStorage.getItem(profileKey) : null;
      const parsed = raw ? JSON.parse(raw) : null;
      return isPlainObject(parsed) ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  async function exportData() {
    const data = {};
    for (const name of names) {
      data[name] = await db[name].list();
    }
    return { app: appName, version: 1, exportedAt: new Date().toISOString(), profile: readProfile(), data };
  }

  async function importData(payload) {
    checkBackupPayload(payload);

    // Wipe children before parents so referential-integrity guards allow removal.
    for (const name of [...names].reverse()) {
      const rows = await db[name].list();
      for (const row of rows) await db[name].remove(row.id);
    }
    // Re-add in schema order so referenced records exist first.
    for (const name of names) {
      const rows = Array.isArray(payload.data[name]) ? payload.data[name] : [];
      for (let row of rows) {
        const entityDef = (schema.entities || []).find(e => e.name === name);
        const fieldNames = entityDef ? (entityDef.fields || []).map(f => f.name) : [];
        if (fieldNames.includes('firstName') && fieldNames.includes('lastName') && typeof row.fullName === 'string' && row.fullName.trim() !== '' && !row.firstName) {
          const parts = splitFullName(row.fullName);
          row = { ...row, firstName: parts.firstName, lastName: parts.lastName };
          delete row.fullName;
        }
        await db[name].add(row);
      }
    }

    // Rows written by older backups may still carry one-field names; split them under the same rule the boot migration uses.
    await migratePersonNames(db, schema);

    // A backup that carries a profile restores the copy's identity too,
    // and counts as seen — the setup screen is for fresh installs.
    // Backups from before profiles existed leave the profile untouched.
    try {
      if (isPlainObject(payload.profile) && globalThis.localStorage) {
        globalThis.localStorage.setItem(profileKey, JSON.stringify(payload.profile));
        globalThis.localStorage.setItem(`${profileKey}-seen`, '1');
      }
    } catch (_) { /* storage blocked: records still restored */ }
  }

  async function hasData() {
    for (const name of names) {
      const rows = await db[name].list();
      if (rows.length > 0) return true;
    }
    return false;
  }

  return { exportData, importData, hasData };
}
