// kit/person.js — person-name helpers for entities that declare split firstName/lastName fields. One home for the composition and the migration split rule, shared by boot and by backup restore.

function tokens(value) {
  const s = String(value ?? '').trim().replace(/\s+/g, ' ');
  return s ? s.split(' ') : [];
}

export function splitFullName(fullName) {
  const t = tokens(fullName);
  if (t.length === 0) return { firstName: '', lastName: '' };
  if (t.length === 1) return { firstName: t[0], lastName: '' };
  return { firstName: t.slice(0, -1).join(' '), lastName: t[t.length - 1] };
}

function nonEmpty(v) {
  return typeof v === 'string' && v.trim() !== '';
}

export function composePersonName(record) {
  const r = record || {};
  if (nonEmpty(r.firstName) || nonEmpty(r.lastName)) {
    return [r.firstName, r.lastName]
      .map(p => (typeof p === 'string' ? p.trim() : ''))
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ');
  }
  if (nonEmpty(r.fullName)) return r.fullName.trim().replace(/\s+/g, ' ');
  return '';
}

export async function migratePersonNames(db, schema) {
  let count = 0;
  for (const entity of (schema && schema.entities) || []) {
    try {
      const names = (entity.fields || []).map(f => f.name);
      if (!names.includes('firstName') || !names.includes('lastName')) continue;
      // Read the RAW table: list() hides rows failing schema validation,
      // which is exactly what a legacy fullName-only row is.
      const rawTable = db._dexie && db._dexie[entity.name];
      const rows = rawTable && typeof rawTable.toArray === 'function'
        ? await rawTable.toArray()
        : await db[entity.name].list();
      for (const row of rows) {
        if (nonEmpty(row.firstName) || !nonEmpty(row.fullName)) continue;
        const parts = splitFullName(row.fullName);
        await db._dexie[entity.name].where('id').equals(row.id).modify(rec => {
          rec.firstName = parts.firstName;
          rec.lastName = parts.lastName;
          delete rec.fullName;
        });
        count++;
      }
    } catch (_) {
      // best-effort: continue with the next entity
    }
  }
  return count;
}
