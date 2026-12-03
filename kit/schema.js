/**
 * kit/schema.js — schema loader and validator
 *
 * Provides two exports:
 *   parseSchema(markdownText)  → schema object (throws on bad YAML)
 *   validateSchema(schema)     → array of problem strings (empty = valid)
 *
 * The YAML parser is hand-written and covers exactly the syntax used in
 * schemas/*.schema.md: nested block lists, block maps, and inline
 * { key: value, ... } maps. It has no network dependencies.
 */

// ---------------------------------------------------------------------------
// Minimal YAML parser
// ---------------------------------------------------------------------------

/**
 * Parse a YAML string that conforms to the schema-file dialect:
 *   - top-level scalar mappings
 *   - block sequences (  - item)
 *   - block mappings (  key: value)
 *   - inline flow maps ({ key: value, key2: value2 })
 *   - inline flow sequences ([a, b, c])
 *   - scalar values: unquoted, single-quoted, double-quoted strings,
 *     integers, floats, booleans (true/false), null/~
 * Comments (#) are stripped. Blank lines are ignored.
 */
function parseYaml(text) {
  const lines = text.split('\n');
  let pos = 0;

  // ---- helpers -------------------------------------------------------------

  function peek() {
    return pos < lines.length ? lines[pos] : null;
  }

  function currentIndent() {
    const line = peek();
    if (line === null) return -1;
    const stripped = line.replace(/#.*$/, '').trimEnd();
    if (stripped.trim() === '') return -1; // blank / comment-only line
    return stripped.length - stripped.trimStart().length;
  }

  function advance() {
    return lines[pos++];
  }

  // Skip blank lines and comment-only lines, return next meaningful indent.
  function skipBlanks() {
    while (pos < lines.length) {
      const raw = lines[pos];
      const stripped = raw.replace(/#.*$/, '').trimEnd();
      if (stripped.trim() !== '') break;
      pos++;
    }
  }

  // ---- inline value parser (handles flow maps, flow seqs, scalars) ---------

  function parseInlineValue(str) {
    const s = str.trim();
    if (s.startsWith('{')) return parseFlowMap(s);
    if (s.startsWith('[')) return parseFlowSeq(s);
    return parseScalar(s);
  }

  function parseFlowMap(s) {
    // Strip outer braces
    if (!s.startsWith('{') || !s.endsWith('}')) {
      throw new Error(`Malformed inline map: ${s}`);
    }
    const inner = s.slice(1, -1).trim();
    const result = {};
    if (inner === '') return result;

    // Split on commas that are not inside nested brackets/braces/quotes
    const pairs = splitRespectingNesting(inner, ',');
    for (const pair of pairs) {
      const colonIdx = pair.indexOf(':');
      if (colonIdx === -1) throw new Error(`Malformed key-value pair in map: ${pair}`);
      const key = pair.slice(0, colonIdx).trim();
      const val = pair.slice(colonIdx + 1).trim();
      result[key] = parseInlineValue(val);
    }
    return result;
  }

  function parseFlowSeq(s) {
    if (!s.startsWith('[') || !s.endsWith(']')) {
      throw new Error(`Malformed inline sequence: ${s}`);
    }
    const inner = s.slice(1, -1).trim();
    if (inner === '') return [];
    return splitRespectingNesting(inner, ',').map(item => parseInlineValue(item.trim()));
  }

  /**
   * Split `str` by `sep`, but only at nesting depth 0
   * (depth tracked by {}, [], and quote pairs).
   */
  function splitRespectingNesting(str, sep) {
    const parts = [];
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let start = 0;

    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === "'" && !inDouble) { inSingle = !inSingle; continue; }
      if (ch === '"' && !inSingle) { inDouble = !inDouble; continue; }
      if (inSingle || inDouble) continue;
      if (ch === '{' || ch === '[') { depth++; continue; }
      if (ch === '}' || ch === ']') { depth--; continue; }
      if (ch === sep && depth === 0) {
        parts.push(str.slice(start, i));
        start = i + 1;
      }
    }
    parts.push(str.slice(start));
    return parts;
  }

  function parseScalar(s) {
    if (s === '' || s === 'null' || s === '~') return null;
    if (s === 'true') return true;
    if (s === 'false') return false;
    // Quoted strings
    if ((s.startsWith('"') && s.endsWith('"')) ||
        (s.startsWith("'") && s.endsWith("'"))) {
      return s.slice(1, -1);
    }
    // Integer
    if (/^-?\d+$/.test(s)) return parseInt(s, 10);
    // Float
    if (/^-?\d+\.\d+$/.test(s)) return parseFloat(s);
    // Everything else is a plain string
    return s;
  }

  // ---- block-level parser --------------------------------------------------

  /**
   * Parse a block of YAML lines at or deeper than `minIndent`.
   * Returns a map (object) for block-mapping context, or the first value
   * for a bare scalar.
   * `context` is 'map' or 'seq'.
   */
  function parseBlock(minIndent) {
    skipBlanks();
    if (pos >= lines.length) return null;

    const firstIndent = currentIndent();
    if (firstIndent < minIndent) return null;

    // Decide: is this a sequence or a mapping?
    const firstRaw = lines[pos].replace(/#.*$/, '').trimEnd();
    const firstContent = firstRaw.trimStart();

    if (firstContent.startsWith('- ') || firstContent === '-') {
      return parseBlockSeq(firstIndent);
    } else {
      return parseBlockMap(firstIndent);
    }
  }

  function parseBlockSeq(seqIndent) {
    const result = [];
    while (true) {
      skipBlanks();
      if (pos >= lines.length) break;
      const ind = currentIndent();
      if (ind < seqIndent) break; // dedented past our level

      const raw = lines[pos].replace(/#.*$/, '').trimEnd();
      const content = raw.trimStart();

      if (!content.startsWith('-')) break;

      advance(); // consume the '- ...' line

      // Everything after the dash
      const afterDash = content.slice(1).trimStart();

      let item;
      if (afterDash === '') {
        // The value is on the next lines (block map or block seq as list item)
        item = parseBlock(seqIndent + 1);
      } else if (afterDash.startsWith('{')) {
        // Inline flow map
        item = parseFlowMap(afterDash);
      } else if (afterDash.startsWith('[')) {
        item = parseFlowSeq(afterDash);
      } else {
        // Could be "key: value" (block map starting on same line) or plain scalar
        const colonIdx = afterDash.indexOf(':');
        if (colonIdx !== -1) {
          const keyPart = afterDash.slice(0, colonIdx).trim();
          const valPart = afterDash.slice(colonIdx + 1).trimStart();
          // Build up the map starting with this key
          item = {};
          item[keyPart] = valPart === '' ? parseBlock(seqIndent + 1) : parseInlineValue(valPart);
          // Now consume any sibling keys at a deeper indent than seqIndent
          const siblingIndent = seqIndent + 2; // typical 2-space indent inside list item
          while (true) {
            skipBlanks();
            if (pos >= lines.length) break;
            const nextInd = currentIndent();
            if (nextInd < siblingIndent) break;
            const nextRaw = lines[pos].replace(/#.*$/, '').trimEnd();
            const nextContent = nextRaw.trimStart();
            // Must be a "key: ..." line (not a list item)
            if (nextContent.startsWith('-')) break;
            const ci = nextContent.indexOf(':');
            if (ci === -1) break;
            advance();
            const nk = nextContent.slice(0, ci).trim();
            const nv = nextContent.slice(ci + 1).trimStart();
            if (nv === '') {
              item[nk] = parseBlock(nextInd + 1);
            } else {
              item[nk] = parseInlineValue(nv);
            }
          }
        } else {
          // Plain scalar list item
          item = parseScalar(afterDash);
        }
      }
      result.push(item);
    }
    return result;
  }

  function parseBlockMap(mapIndent) {
    const result = {};
    while (true) {
      skipBlanks();
      if (pos >= lines.length) break;
      const ind = currentIndent();
      if (ind < mapIndent) break;

      const raw = lines[pos].replace(/#.*$/, '').trimEnd();
      const content = raw.trimStart();

      if (content.startsWith('-')) break; // sequence, not map

      const colonIdx = content.indexOf(':');
      if (colonIdx === -1) break;

      advance();
      const key = content.slice(0, colonIdx).trim();
      const valStr = content.slice(colonIdx + 1).trimStart();

      let value;
      if (valStr === '') {
        // Value is on the next line(s) — could be block map or block seq
        value = parseBlock(ind + 1);
        if (value === null) value = null;
      } else {
        value = parseInlineValue(valStr);
      }
      result[key] = value;
    }
    return result;
  }

  // ---- entry point ---------------------------------------------------------
  skipBlanks();
  const result = parseBlock(0);
  return result;
}

// ---------------------------------------------------------------------------
// parseSchema
// ---------------------------------------------------------------------------

/**
 * Extract the single fenced YAML block from a schema Markdown file and
 * return it as a JavaScript object.
 *
 * Throws an Error if:
 *   - there is no fenced YAML block in the file
 *   - the YAML block is malformed / unparseable
 */
export function parseSchema(markdownText) {
  // Count ALL fenced yaml blocks (global match): exactly one is allowed.
  const blocks = [...markdownText.matchAll(/```yaml\r?\n([\s\S]*?)```/g)];
  const match = blocks[0];
  if (!match) {
    throw new Error(
      'parseSchema: no fenced YAML block found in schema file. ' +
      'The file must contain exactly one ```yaml ... ``` block.'
    );
  }

  // More than one block is ambiguous; refuse rather than silently using the first.
  if (blocks.length > 1) {
    throw new Error(
      'parseSchema: schema file contains more than one fenced YAML block — exactly one is allowed.'
    );
  }

  const yamlText = match[1];

  let schema;
  try {
    schema = parseYaml(yamlText);
  } catch (err) {
    throw new Error(
      `parseSchema: YAML block is malformed — ${err.message}`
    );
  }

  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    throw new Error(
      'parseSchema: YAML block did not parse to a mapping object. ' +
      'The top level must be a YAML mapping (key: value pairs).'
    );
  }

  return schema;
}

// ---------------------------------------------------------------------------
// validateSchema
// ---------------------------------------------------------------------------

/** All legal field types. */
const VALID_TYPES = new Set([
  'text', 'phone', 'email', 'number', 'money', 'date', 'boolean', 'enum', 'ref'
]);

/** Allowed keys on a field object (anything else is a likely typo). */
const FIELD_KEYS = new Set(['name', 'type', 'required', 'values', 'target', 'min', 'max', 'default', 'showOptional', 'system']);

/** Allowed keys on an entity object. */
const ENTITY_KEYS = new Set(['name', 'title', 'fields', 'computed', 'validation', 'unique']);

/**
 * Validate a parsed schema object.
 * Returns an array of human-readable problem strings.
 * An empty array means the schema is valid.
 */
export function validateSchema(schema) {
  const problems = [];

  if (!schema || typeof schema !== 'object') {
    problems.push('schema is not an object');
    return problems;
  }

  // App name is required: createDb names the database skelekit-<app>.
  // Checked before the early return below so it is always reported.
  if (typeof schema.app !== 'string' || !schema.app.trim()) {
    problems.push('schema is missing an "app" name');
  }

  const entities = schema.entities;
  if (!Array.isArray(entities) || entities.length === 0) {
    problems.push('schema must have at least one entity under "entities"');
    return problems; // further checks are meaningless without entities
  }

  // Collect declared entity names for ref/computed checks
  const entityNames = new Set();
  const seenEntityNames = new Set();
  for (const entity of entities) {
    if (entity && entity.name) entityNames.add(entity.name);
  }

  for (const entity of entities) {
    // --- entity must have a name ---
    if (!entity || typeof entity !== 'object') {
      problems.push('an entity entry is not an object');
      continue;
    }
    if (!entity.name || typeof entity.name !== 'string' || !entity.name.trim()) {
      problems.push('an entity is missing a name');
      continue;
    }

    const eName = entity.name;

    // Duplicate entity names would silently overwrite each other in createDb.
    if (seenEntityNames.has(eName)) {
      problems.push(`duplicate entity name "${eName}"`);
    } else {
      seenEntityNames.add(eName);
    }

    // Unknown entity keys (checked even if fields are missing/invalid).
    for (const key of Object.keys(entity)) {
      if (!ENTITY_KEYS.has(key)) {
        problems.push(`entity "${eName}": unknown key "${key}"`);
      }
    }

    // --- entity must have at least one field ---
    const seenFieldNames = new Set();
    if (!Array.isArray(entity.fields) || entity.fields.length === 0) {
      problems.push(`entity "${eName}" must have at least one field`);
    } else {
      for (const field of entity.fields) {
        if (!field || typeof field !== 'object') {
          problems.push(`entity "${eName}": a field entry is not an object`);
          continue;
        }

        // Field must have a name
        if (!field.name || typeof field.name !== 'string' || !field.name.trim()) {
          problems.push(`entity "${eName}": a field is missing a name`);
          continue;
        }
        const fName = field.name;

        // Unknown field keys (a misspelling would silently lose a rule).
        for (const key of Object.keys(field)) {
          if (!FIELD_KEYS.has(key)) {
            problems.push(`entity "${eName}", field "${fName}": unknown key "${key}"`);
          }
        }

        // No duplicate field names
        if (seenFieldNames.has(fName)) {
          problems.push(`entity "${eName}": duplicate field name "${fName}"`);
        } else {
          seenFieldNames.add(fName);
        }

        // Field must have a valid type
        if (!field.type || typeof field.type !== 'string') {
          problems.push(
            `entity "${eName}", field "${fName}": missing type`
          );
        } else if (!VALID_TYPES.has(field.type)) {
          problems.push(
            `entity "${eName}", field "${fName}": unknown type "${field.type}". ` +
            `Valid types: ${[...VALID_TYPES].join(', ')}`
          );
        }

        // enum fields must have a non-empty values array
        if (field.type === 'enum') {
          if (!Array.isArray(field.values) || field.values.length === 0) {
            problems.push(
              `entity "${eName}", field "${fName}": enum field must have a non-empty "values" list`
            );
          }
        }

        // ref fields must have a target that is a declared entity
        if (field.type === 'ref') {
          if (!field.target || typeof field.target !== 'string') {
            problems.push(
              `entity "${eName}", field "${fName}": ref field must have a "target"`
            );
          } else if (!entityNames.has(field.target)) {
            problems.push(
              `entity "${eName}", field "${fName}": ref target "${field.target}" is not a declared entity`
            );
          }
        }
      }
    }

    // --- unique: list of field-name lists over this entity's fields ---
    if (entity.unique !== undefined) {
      if (!Array.isArray(entity.unique)) {
        problems.push(`entity "${eName}": "unique" must be a list of field-name lists`);
      } else {
        const hasFields = Array.isArray(entity.fields) && entity.fields.length > 0;
        for (const entry of entity.unique) {
          if (!Array.isArray(entry) || entry.length === 0) {
            problems.push(
              `entity "${eName}": unique entry ${JSON.stringify(entry)} must be a non-empty list of field names`
            );
            continue;
          }
          if (!hasFields) continue;
          for (const fieldName of entry) {
            if (typeof fieldName !== 'string' || !seenFieldNames.has(fieldName)) {
              problems.push(`entity "${eName}": unique entry names undeclared field "${fieldName}"`);
            }
          }
        }
      }
    }

    // --- computed fields: "from" must name a declared entity ---
    if (Array.isArray(entity.computed)) {
      for (const comp of entity.computed) {
        if (!comp || typeof comp !== 'object') {
          problems.push(`entity "${eName}": a computed entry is not an object`);
          continue;
        }
        if (!comp.name) {
          problems.push(`entity "${eName}": a computed field is missing a name`);
        }
        if (comp.from && !entityNames.has(comp.from)) {
          problems.push(
            `entity "${eName}", computed "${comp.name || '(unnamed)'}": ` +
            `"from" references unknown entity "${comp.from}"`
          );
        }
      }
    }
  }

  return problems;
}
