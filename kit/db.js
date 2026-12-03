/**
 * kit/db.js — data-layer factory
 *
 * export: createDb(schema) → accessor object
 *
 * Rules:
 *  - One Dexie database per app: "skelekit-<schema.app>"
 *  - One table per entity: ++id, createdAt, updatedAt + indexes on
 *    every ref and date field.
 *  - Each entity gets an accessor: add, update, remove, get, list,
 *    withComputed.
 *  - add / update validate against the schema before writing.
 *    createdAt / updatedAt are managed here, never by callers.
 *  - withComputed evaluates schema-defined computed fields from live
 *    queries; computed values are NEVER stored.
 *
 * Dexie is loaded from the vendored local file — no CDN.
 */
import Dexie from './vendor/dexie.mjs';

// ---------------------------------------------------------------------------
// Field-level validation
// ---------------------------------------------------------------------------

/**
 * Parse and evaluate entity-level validation rules against a record.
 *
 * Supported pattern:
 *   '<field> is required when <otherField> = <value>'
 *
 * On update, `existingRecord` is the full stored record so we can resolve
 * the condition field even when it is absent from the patch.
 *
 * Returns an array of failure strings.
 */
function applyEntityValidation(validationRules, record, isUpdate, existingRecord) {
  if (!Array.isArray(validationRules) || validationRules.length === 0) return [];
  const failures = [];

  for (const rule of validationRules) {
    if (typeof rule !== 'string') continue;

    // Pattern: '<field> is required when <otherField> = <value>'
    const condMatch = rule.match(
      /^"?(\w+)"?\s+is\s+required\s+when\s+"?(\w+)"?\s*=\s*"?(\w+)"?/i
    );
    if (condMatch) {
      const [, reqField, condField, condValue] = condMatch;

      // Resolve the condition-field value: patch first, fall back to existing
      const condActual = Object.prototype.hasOwnProperty.call(record, condField)
        ? record[condField]
        : (existingRecord ? existingRecord[condField] : undefined);

      // If condition field is absent entirely during an update patch, skip
      if (isUpdate && condActual === undefined) continue;

      if (String(condActual) === String(condValue)) {
        // Condition is met — the target field is required
        const reqActual = Object.prototype.hasOwnProperty.call(record, reqField)
          ? record[reqField]
          : (existingRecord ? existingRecord[reqField] : undefined);
        // Whitespace-only text counts as empty for required checks
        const isEmpty = reqActual === null || reqActual === undefined || reqActual === ''
          || (typeof reqActual === 'string' && reqActual.trim() === '');
        if (isEmpty) {
          failures.push(`"${reqField}" is required when "${condField}" is "${condValue}"`);
        }
      }
      continue;
    }

    // Unrecognised rule shape — skip silently (do not block saves for rules
    // the evaluator cannot parse; schema-first guarantees rules are plain English)
  }

  return failures;
}

/**
 * Validate a plain record object against one entity's field definitions.
 * Returns an array of human-readable failure strings.
 * Pass `isUpdate = true` to skip "required" checks for fields absent from
 * the patch (partial updates only touch what is provided).
 * Pass `validationRules` (entity.validation array) to enforce entity-level rules.
 * Pass `existingRecord` (full stored record) for update merging in entity rules.
 * Pass `computedNames` (array of the entity's computed field names) so that
 * attempts to store a computed value get a specific message.
 */
function validateRecord(fields, record, isUpdate = false, validationRules = [], existingRecord = null, computedNames = []) {
  const failures = [];

  // Key discipline: every payload key must be a declared field. The
  // layer-managed keys are exempt. Runs before the per-field loop.
  const declared = new Set(fields.map(f => f.name));
  const managed = new Set(['id', 'createdAt', 'updatedAt']);
  for (const key of Object.keys(record)) {
    if (managed.has(key) || declared.has(key)) continue;
    if (computedNames.includes(key)) {
      failures.push(`"${key}" is a computed field and cannot be stored`);
    } else {
      failures.push(`"${key}" is not a declared field`);
    }
  }

  for (const field of fields) {
    const { name, type, required, values, target, min, max } = field;
    const present = Object.prototype.hasOwnProperty.call(record, name);
    const value = record[name];
    // Whitespace-only text counts as empty for required checks
    const isEmpty = value === null || value === undefined || value === ''
      || (typeof value === 'string' && value.trim() === '');

    // required check — skipped for absent patch keys on update
    if (required && !isUpdate) {
      if (isEmpty) {
        failures.push(`"${name}" is required`);
        continue; // no point doing further checks on an empty required field
      }
    }
    if (required && isUpdate && present && isEmpty) {
      failures.push(`"${name}" is required and cannot be cleared`);
      continue;
    }

    // skip further checks if value is absent or empty (optional field)
    if (isEmpty) continue;

    switch (type) {
      case 'number':
      case 'money': {
        // Strict: must be a real finite number (no strings, booleans, NaN, Infinity)
        const num = value;
        if (typeof num !== 'number' || !Number.isFinite(num)) {
          failures.push(`"${name}" must be a number`);
          break;
        }
        if (min !== undefined && num < min) {
          failures.push(`"${name}" must be at least ${min}`);
        }
        if (max !== undefined && num > max) {
          failures.push(`"${name}" must be at most ${max}`);
        }
        break;
      }
      case 'enum': {
        if (Array.isArray(values) && !values.includes(value)) {
          failures.push(`"${name}" must be one of: ${values.join(', ')}`);
        }
        break;
      }
      case 'ref': {
        // ref values must be numeric ids (the caller is expected to pass the id)
        const id = Number(value);
        if (!Number.isInteger(id) || id < 1) {
          failures.push(`"${name}" must be a valid record id (reference to ${target})`);
        }
        break;
      }
      case 'date': {
        // Only YYYY-MM-DD strings that are real calendar dates (no 2025-02-30)
        let ok = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
        if (ok) {
          const d = new Date(value);
          ok = !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
        }
        if (!ok) {
          failures.push(`"${name}" must be a valid date (YYYY-MM-DD)`);
        }
        break;
      }
      case 'boolean': {
        if (typeof value !== 'boolean' && value !== 'true' && value !== 'false') {
          failures.push(`"${name}" must be true or false`);
        }
        break;
      }
      // text, phone — no structural constraints beyond presence
      default:
        break;
    }
  }

  // Entity-level rules (e.g. conditional-required)
  failures.push(...applyEntityValidation(validationRules, record, isUpdate, existingRecord));

  return failures;
}

/**
 * Ref existence: for every ref field present in the payload with a plausible
 * id (integer >= 1), the target record must exist. Malformed values are left
 * to the synchronous checks. Returns an array of failure strings.
 */
async function checkRefsExist(fields, record, tables) {
  const failures = [];
  for (const field of fields) {
    if (field.type !== 'ref') continue;
    if (!Object.prototype.hasOwnProperty.call(record, field.name)) continue;
    const id = Number(record[field.name]);
    if (record[field.name] === null || record[field.name] === '' || !Number.isInteger(id) || id < 1) continue;
    const targetTable = tables[field.target];
    if (!targetTable) continue;
    const found = await targetTable.get(id);
    if (!found) {
      failures.push(`"${field.name}" references ${field.target} ${id}, which does not exist`);
    }
  }
  return failures;
}

/**
 * Uniqueness: each set in the entity's `unique` list is a list of field names
 * whose combined values must not repeat across rows. Sets with a missing,
 * null or '' value in the candidate are skipped. Returns failure strings.
 */
async function checkUnique(uniqueSets, entityName, candidate, table, excludeId) {
  const failures = [];
  if (!Array.isArray(uniqueSets) || uniqueSets.length === 0) return failures;
  const rows = await table.toArray();
  for (const set of uniqueSets) {
    if (!Array.isArray(set) || set.length === 0) continue;
    const missing = set.some(f => candidate[f] === undefined || candidate[f] === null || candidate[f] === '');
    if (missing) continue;
    const clash = rows.some(row =>
      row.id !== excludeId && set.every(f => String(row[f]) === String(candidate[f])));
    if (clash) {
      const pairs = set.map(f => `${f} = ${candidate[f]}`).join(', ');
      failures.push(`"${entityName}" must be unique on (${set.join(', ')}): a record with ${pairs} already exists`);
    }
  }
  return failures;
}

// ---------------------------------------------------------------------------
// Computed-field evaluator
// ---------------------------------------------------------------------------

// ----- term-context filter ---------------------------------------------------
// Optional rule suffix: "; context: view=<session>|<term>; home=<session>|<term>".
// Term is the LAST '|' segment; session is everything before it, rejoined.
// A row with no session/term stamped belongs to the home session/term.
function splitContext(rule) {
  const m = rule.match(/;\s*context:\s*view=([^;]*);\s*home=([^;]*)/i);
  if (!m) return { rule, ctx: null };
  const parse = (v) => {
    const parts = v.split('|');
    const term = parts.pop();
    return { session: parts.join('|'), term };
  };
  return {
    rule: rule.slice(0, m.index) + rule.slice(m.index + m[0].length),
    ctx: { view: parse(m[1]), home: parse(m[2].replace(/\s+$/, '')) },
  };
}
function filterByContext(rows, ctx) {
  if (!ctx) return rows;
  return rows.filter(r => {
    const session = r.session ? r.session : ctx.home.session;
    const term = r.term ? r.term : ctx.home.term;
    return session === ctx.view.session && term === ctx.view.term;
  });
}

/**
 * Parse one computed field rule (a plain-English string from the schema) and
 * evaluate it against the live Dexie tables.
 *
 * The rule strings follow a narrow set of patterns used in the two proof
 * schemas. This evaluator understands those patterns; anything it cannot
 * parse returns undefined (better silent than wrong).
 *
 * Supported patterns:
 *   "sum of <Entity>.amount where <Entity>.<field> = this and
 *      <Entity>.<otherField> = <value>, minus
 *    sum of <Entity>.amount where ... and <Entity>.<otherField> = <value>"
 *
 *   "latest <Entity>.<field> where <Entity>.<refField> = this; ..."
 *
 *   "100 x (Attendance rows for this pupil with status = present) /
 *           (all Attendance rows for this pupil); ..."
 *
 *   "mean of <Entity>.<field> over all <Entity> rows for this <refField>"
 *
 *   "from averageScore: A = 70-100, B = ..." (gradeBand — depends on
 *    another computed field, evaluated after averageScore)
 *
 * @param {object} comp   — the computed definition from the schema
 * @param {object} record — the host record (we need its id and computed peers)
 * @param {object} tables — { EntityName: dexieTable, ... }
 * @param {object} peers  — already-evaluated computed values for this record
 */
async function evalComputed(comp, record, tables, peers) {
  const rule = (comp.rule || '').trim();
  // A rule that depends on a caller-chosen parameter (e.g. 'one chosen
  // subject') cannot be evaluated by withComputed, which takes no parameters;
  // returning the overall mean under that name would be a silent wrong answer.
  // Mirrors kit/reports.js buildColumns, which skips 'chosen' rules.
  if (/\bchosen\b/i.test(rule)) return undefined;
  const fromEntity = comp.from;         // e.g. "Entry", "Score", "Attendance"
  const table = tables[fromEntity];
  if (!table) return undefined;

  // ----- gradeBand: derived from averageScore, no DB query needed ----------
  if (/^from averageScore:/i.test(rule)) {
    const avg = peers['averageScore'];
    if (avg === undefined || avg === null) return undefined;
    const bandText = rule.slice(rule.indexOf(':') + 1).split(';')[0];
    const bands = [];
    for (const part of bandText.split(',')) {
      const m = part.match(/([A-Za-z]+)\s*=\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/);
      if (m) bands.push({ grade: m[1], lo: Number(m[2]), hi: Number(m[3]) });
    }
    if (bands.length > 0) {
      const hit = bands.find(b => avg >= b.lo && avg <= b.hi);
      return hit ? hit.grade : bands[bands.length - 1].grade;
    }
    if (avg >= 70) return 'A';
    if (avg >= 60) return 'B';
    if (avg >= 50) return 'C';
    if (avg >= 45) return 'D';
    if (avg >= 40) return 'E';
    return 'F';
  }

  // ----- attendance percent -------------------------------------------------
  // "100 x (... rows ... with status = present) / (all ... rows ...)"
  if (/^100\s*x\s*\(/i.test(rule)) {
    // Find the ref field name that links back to this entity's record
    // The rule mentions "for this pupil" — we find the ref field on the from-table
    // by convention: first ref field whose target matches the host entity.
    // We detect the host entity by looking at record._entityName (set by list()).
    const refField = findRefFieldForRecord(record, fromEntity, tables);
    if (!refField) return undefined;
    const id = record.id;
    const { rule: bareRule, ctx } = splitContext(rule);
    const all = filterByContext(await table.where(refField).equals(id).toArray(), ctx);
    if (all.length === 0) return undefined;
    // Extract the status value name: "status = present"
    const statusMatch = bareRule.match(/with\s+(\w+)\s*=\s*(\w+)/i);
    if (!statusMatch) return undefined;
    const [, statusField, statusVal] = statusMatch;
    const presentCount = all.filter(r => r[statusField] === statusVal).length;
    return Math.round((presentCount / all.length) * 100);
  }

  // ----- score percentage: 100 x (sum of X.a ...) / (sum of X.b ...) -------
  if (/^score percentage:/i.test(rule)) {
    const sums = [...rule.matchAll(/sum of \w+\.(\w+)/gi)];
    if (sums.length < 2) return undefined;
    const scoreField = sums[0][1], maxField = sums[1][1];
    const refField = findRefFieldForRecord(record, fromEntity, tables);
    if (!refField) return undefined;
    const { rule: bareRule, ctx } = splitContext(rule);
    const rows = filterByContext(await table.where(refField).equals(record.id).toArray(), ctx);
    if (rows.length === 0) return undefined;
    // Optional suffix "; counting type ids: a, b" limits the rows summed.
    let counted = rows;
    const idsMatch = bareRule.match(/counting type ids:([^;]*)/i);
    if (idsMatch) {
      const ids = new Set(idsMatch[1].split(',').map(x => x.trim()).filter(Boolean));
      counted = rows.filter(r => r.typeId != null && ids.has(String(r.typeId)));
    }
    let s = 0, m = 0;
    for (const r of counted) {
      const sv = Number(r[scoreField]);
      const mv = Number(r[maxField] ?? 100);
      if (!Number.isNaN(sv)) s += sv;
      if (!Number.isNaN(mv)) m += mv;
    }
    if (m <= 0) return undefined;
    return Math.round((100 * s / m) * 10) / 10;
  }

  // ----- mean of <Entity>.<field> over all rows for this record ------------
  // "mean of Score.score over all Score rows for this pupil"
  if (/^mean of /i.test(rule)) {
    const meanMatch = rule.match(/^mean of \w+\.(\w+)/i);
    if (!meanMatch) return undefined;
    const valueField = meanMatch[1];
    const refField = findRefFieldForRecord(record, fromEntity, tables);
    if (!refField) return undefined;
    const rows = await table.where(refField).equals(record.id).toArray();
    if (rows.length === 0) return undefined;
    const nums = rows.map(r => Number(r[valueField])).filter(n => !Number.isNaN(n));
    if (nums.length === 0) return undefined;
    return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
  }

  // ----- latest <Entity>.<field> where <Entity>.<ref> = this ---------------
  if (/^latest /i.test(rule)) {
    const latestMatch = rule.match(/^latest \w+\.(\w+)/i);
    if (!latestMatch) return undefined;
    const dateField = latestMatch[1];
    const refField = findRefFieldForRecord(record, fromEntity, tables);
    if (!refField) return undefined;
    const rows = await table.where(refField).equals(record.id).toArray();
    if (rows.length === 0) return undefined;
    const dates = rows
      .map(r => r[dateField])
      .filter(Boolean)
      .map(d => (d instanceof Date ? d : new Date(d)))
      .filter(d => !Number.isNaN(d.getTime()));
    if (dates.length === 0) return undefined;
    return dates.reduce((a, b) => (a > b ? a : b));
  }

  // ----- sum ... minus sum (balance) ----------------------------------------
  // "sum of Entry.amount where Entry.customer = this and Entry.kind = credit,
  //  minus sum of Entry.amount where ... and Entry.kind = payment"
  if (/^sum of /i.test(rule)) {
    const refField = findRefFieldForRecord(record, fromEntity, tables);
    if (!refField) return undefined;
    const rows = await table.where(refField).equals(record.id).toArray();

    // Find the field being summed
    const sumFieldMatch = rule.match(/^sum of \w+\.(\w+)/i);
    if (!sumFieldMatch) return undefined;
    const sumField = sumFieldMatch[1];

    // Split on ", minus " to get two halves
    const halves = rule.split(/,\s*minus\s+sum of [^,]+/i);
    if (halves.length < 2) {
      // No "minus" clause — simple sum with the first filter
      const filter = extractAndFilter(rule);
      const total = rows
        .filter(r => matchesFilters(r, filter, record.id, refField))
        .reduce((a, r) => a + Number(r[sumField] || 0), 0);
      return total;
    }

    // Extract filter values from the two "... and Entity.field = value" clauses
    const creditFilter = extractAndFilter(halves[0]);
    // The minus half: reconstruct enough context
    const minusPart = rule.match(/minus sum of .+?where(.+)$/i);
    const paymentFilter = minusPart ? extractAndFilter('where' + minusPart[1]) : {};

    const creditTotal = rows
      .filter(r => matchesFilters(r, creditFilter, record.id, refField))
      .reduce((a, r) => a + Number(r[sumField] || 0), 0);
    const paymentTotal = rows
      .filter(r => matchesFilters(r, paymentFilter, record.id, refField))
      .reduce((a, r) => a + Number(r[sumField] || 0), 0);

    return creditTotal - paymentTotal;
  }

  return undefined;
}

/**
 * Extract "field = value" constraints from a rule fragment.
 * Returns { fieldName: expectedValue, ... } for each "and Entity.field = val".
 * Ignores "... = this" constraints (those are the ref-field join, handled separately).
 */
function extractAndFilter(ruleFragment) {
  const filters = {};
  // Match: Entity.field = value  (but not "= this")
  const matches = ruleFragment.matchAll(/\w+\.(\w+)\s*=\s*(?!this\b)(\w+)/g);
  for (const m of matches) {
    filters[m[1]] = m[2];
  }
  return filters;
}

/**
 * Test whether a row matches all filter constraints.
 */
function matchesFilters(row, filters) {
  for (const [field, value] of Object.entries(filters)) {
    if (String(row[field]) !== String(value)) return false;
  }
  return true;
}

/**
 * Given a record (host), find the field name on `fromEntity`'s table rows
 * that acts as the foreign-key back to the host record.
 *
 * Strategy: look at the rows already in the table and find a field whose
 * name appears in the schema as a ref pointing to the host entity.
 * We use `tables._schema` (attached by createDb) to look this up.
 */
function findRefFieldForRecord(record, fromEntity, tables) {
  const entityName = record._entityName;
  if (!entityName) return null;
  const fromSchema = tables._entitySchemas && tables._entitySchemas[fromEntity];
  if (!fromSchema) return null;
  for (const field of fromSchema.fields || []) {
    if (field.type === 'ref' && field.target === entityName) {
      return field.name;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// createDb
// ---------------------------------------------------------------------------

/**
 * Build a Dexie database from a parsed schema object and return an accessor
 * object with one property per entity.
 *
 * @param {object} schema — parsed schema (from parseSchema)
 * @returns {object} — { [EntityName]: accessor, _dexie: Dexie instance }
 */
function thingLabel(entityDef) {
  return (entityDef.title || entityDef.name).toLowerCase();
}

function plainLabels(entityDef) {
  const base = thingLabel(entityDef);
  if (base === 'attendance') return { one: 'attendance record', many: 'attendance records' };
  if (base === 'entry') return { one: 'entry', many: 'entries' };
  return { one: base, many: base + 's' };
}

export function createDb(schema) {
  const dbName = `skelekit-${schema.app}`;
  const db = new Dexie(dbName);

  // Build Dexie store definition: one entry per entity
  const stores = {};
  for (const entity of schema.entities) {
    // Always index: ++id, createdAt, updatedAt
    // Additionally index every ref and date field
    const extraIndexes = (entity.fields || [])
      .filter(f => f.type === 'ref' || f.type === 'date')
      .map(f => f.name);
    const storeDef = ['++id', 'createdAt', 'updatedAt', ...extraIndexes].join(', ');
    stores[entity.name] = storeDef;
  }
  db.version(1).stores(stores);

  // Build a lookup: entityName → entity schema definition
  const entitySchemas = {};
  for (const entity of schema.entities) {
    entitySchemas[entity.name] = entity;
  }

  // tables object shared by all computed evaluators
  const tables = { _entitySchemas: entitySchemas };
  for (const entity of schema.entities) {
    tables[entity.name] = db[entity.name];
  }

  // Build the accessor object
  const accessor = { _dexie: db };

  for (const entity of schema.entities) {
    const entityName = entity.name;
    const fields = entity.fields || [];
    const validationRules = entity.validation || [];
    const computedDefs = entity.computed || [];
    const uniqueSets = entity.unique || [];
    const table = db[entityName];

    // ---- withComputed -------------------------------------------------------
    async function withComputed(record, _entityName = entityName, _computedDefs = computedDefs) {
      // Attach _entityName so findRefFieldForRecord can work
      const annotated = { ...record, _entityName };
      const computed = {};
      for (const comp of _computedDefs) {
        computed[comp.name] = await evalComputed(comp, annotated, tables, computed);
      }
      // Return a clean copy without internal _entityName
      const { _entityName: _ignored, ...clean } = annotated;
      return { ...clean, ...computed };
    }

    // ---- add ----------------------------------------------------------------
    async function add(record, _entityName = entityName, _fields = fields, _table = table, _validationRules = validationRules, _uniqueSets = uniqueSets) {
      const failures = validateRecord(_fields, record, false, _validationRules, null, computedDefs.map(c => c.name));
      // Ref existence (async stage), combined with the sync failures
      failures.push(...await checkRefsExist(_fields, record, tables));
      failures.push(...await checkUnique(_uniqueSets, _entityName, record, _table, null));
      if (failures.length > 0) {
        return Promise.reject(failures);
      }
      const now = new Date().toISOString();
      const toStore = { ...record, createdAt: now, updatedAt: now };
      // Strip any computed or internal keys callers might accidentally pass
      delete toStore._entityName;
      const id = await _table.add(toStore);
      return id;
    }

    // ---- update -------------------------------------------------------------
    async function update(id, patch, _entityName = entityName, _fields = fields, _table = table, _validationRules = validationRules, _uniqueSets = uniqueSets) {
      // Fetch the existing record so entity-level conditional rules can merge fields
      const existing = await _table.get(id) ?? null;
      // Updating a record that does not exist is rejected outright
      if (existing === null) {
        return Promise.reject([`Cannot update ${_entityName} ${id}: no such record exists.`]);
      }
      const failures = validateRecord(_fields, patch, true, _validationRules, existing, computedDefs.map(c => c.name));
      // Ref existence (async stage), combined with the sync failures
      failures.push(...await checkRefsExist(_fields, patch, tables));
      failures.push(...await checkUnique(_uniqueSets, _entityName, { ...existing, ...patch }, _table, id));
      if (failures.length > 0) {
        return Promise.reject(failures);
      }
      const now = new Date().toISOString();
      const toPatch = { ...patch, updatedAt: now };
      delete toPatch._entityName;
      delete toPatch.createdAt; // callers must not overwrite createdAt
      await _table.update(id, toPatch);
      return id;
    }

    // ---- remove -------------------------------------------------------------
    async function remove(id, _table = table, _entityName = entityName) {
      // Referential-integrity guard, driven entirely by the schema.
      const failures = [];
      for (const other of schema.entities) {
        for (const f of other.fields || []) {
          if (f.type !== 'ref' || f.target !== _entityName) continue;
          const count = await db[other.name].where(f.name).equals(id).count();
          if (count > 0) {
            const labels = plainLabels(other);
            const thing = thingLabel(schema.entities.find(e => e.name === _entityName) || { name: _entityName });
            failures.push(
              count === 1
                ? `This ${thing} has 1 ${labels.one}. Delete that ${labels.one} first.`
                : `This ${thing} has ${count} ${labels.many}. Delete those ${labels.many} first.`
            );
          }
        }
      }
      if (failures.length > 0) {
        return Promise.reject(failures);
      }
      await _table.delete(id);
    }

    // ---- get ----------------------------------------------------------------
    async function get(id, _table = table) {
      const record = await _table.get(id);
      return record ?? null;
    }

    // ---- list ---------------------------------------------------------------
    async function list(filter, _table = table) {
      let collection = _table.orderBy('createdAt').reverse();
      if (filter) {
        collection = collection.filter(record => {
          for (const [key, val] of Object.entries(filter)) {
            if (record[key] !== val) return false;
          }
          return true;
        });
      }
      return collection.toArray();
    }

    // Bind the entity-specific closures
    accessor[entityName] = {
      add:          (record)        => add(record, entityName, fields, table, validationRules, uniqueSets),
      update:       (id, patch)     => update(id, patch, entityName, fields, table, validationRules, uniqueSets),
      remove:       (id)            => remove(id, table, entityName),
      get:          (id)            => get(id, table),
      list:         (filter)        => list(filter, table),
      withComputed: (record)        => withComputed(record, entityName, computedDefs),
    };
  }

  return accessor;
}
