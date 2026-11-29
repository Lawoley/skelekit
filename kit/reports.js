/**
 * kit/reports.js — report engine
 *
 * export: createReportEngine(db) → { renderReport }
 * export: formatMoney(value), formatDate(value) — pure helpers
 *
 * The kit is app-agnostic: every behaviour is driven by the schema object
 * (report definitions, field types, computed rules). No domain words are
 * hard-coded. All data flows through the db data layer only — no fetch,
 * no network, works in airplane mode.
 */

// ---------------------------------------------------------------------------
// Pure formatting helpers (duplicated locally; kit modules stay independent)
// ---------------------------------------------------------------------------

export function formatMoney(value) {
  if (value === undefined || value === null || value === '') return '';
  const n = Number(value);
  if (Number.isNaN(n)) return String(value);
  return '₦' + n.toLocaleString('en-NG');
}

export function formatDate(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toISOString().slice(0, 10);
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

/** Whole days from a date to today. */
function daysSince(dateStr) {
  const then = new Date(dateStr);
  if (Number.isNaN(then.getTime())) return null;
  const now = new Date(todayISO());
  return Math.floor((now - then) / 86400000);
}

/** Does a field name look money-like? (heuristic for display formatting) */
function looksLikeMoney(name) {
  return /balance|amount|total|paid|credit|payment|sum|owing/i.test(name);
}

/** Tiny pluralizer for entity-title row counts. */
function pluralize(title) {
  if (!title) return 'Records';
  if (/y$/i.test(title)) return title.slice(0, -1) + 'ies';
  if (/(s|x|z|ch|sh)$/i.test(title)) return title + 'es';
  return title + 's';
}

// ---------------------------------------------------------------------------
// Schema navigation helpers
// ---------------------------------------------------------------------------

function buildEntityMap(schema) {
  const map = {};
  for (const e of schema.entities || []) map[e.name] = e;
  return map;
}

function firstTextFieldOf(entityDef) {
  return (entityDef && entityDef.fields || []).find(f => f.type === 'text');
}

/** First enum field of an entity, or null. */
function firstEnumFieldOf(entityDef) {
  return (entityDef && entityDef.fields || []).find(f => f.type === 'enum');
}

/** First money field of an entity, or null. */
function firstMoneyFieldOf(entityDef) {
  return (entityDef && entityDef.fields || []).find(f => f.type === 'money');
}

/**
 * Parse a balance-style computed rule and return the discriminator
 * (field, positiveValue) from the FIRST sum clause:
 *   "sum of <E>.<f> where <E>.<ref> = this and <E>.<kind> = <value>, minus ..."
 * Returns null when unparseable.
 */
function parseBalanceDiscriminator(ruleText) {
  if (!ruleText) return null;
  const firstClause = ruleText.split(/,\s*minus\b/i)[0];
  const m = firstClause.match(/\.(\w+)\s*=\s*(?!this\b)(\w+)/);
  if (!m) return null;
  return { field: m[1], value: m[2] };
}

// ---------------------------------------------------------------------------
// createReportEngine
// ---------------------------------------------------------------------------

export function createReportEngine(db) {

  /**
   * Render one report.
   *
   * @param {object} schema
   * @param {string} reportName
   * @param {object} [params] — { date, recordId, customerId }
   * @returns {Promise<HTMLElement>} element with class "report"
   */
  async function renderReport(schema, reportName, params = {}) {
    const report = (schema.reports || []).find(r => r.name === reportName);
    if (!report) throw new Error(`renderReport: unknown report "${reportName}"`);

    const entityMap = buildEntityMap(schema);
    const sourceName = report.source;
    const sourceEntity = entityMap[sourceName];
    if (!sourceEntity) throw new Error(`renderReport: source entity "${sourceName}" not found in schema`);

    const recordId = params.recordId ?? params.customerId ?? null;

    // ---- 1. Load rows through the data layer, enrich with computed fields ----
    let rows = await db[sourceName].list();
    rows = await Promise.all(rows.map(r => db[sourceName].withComputed(r)));

    // ---- 2. Defaulter enrichment (computed-balance reports) ----------------
    const wantsOwing = /oldest unpaid|days since/i.test(report.shows || '') ||
                       /oldest unpaid/i.test(report.order || '');
    let enrichInfo = null;
    if (wantsOwing && /^balance/i.test((report.filter || ''))) {
      enrichInfo = await computeOwingEnrichment(schema, entityMap, sourceEntity, rows);
    }

    // ---- 3. Filter -----------------------------------------------------------
    rows = applyFilter(report.filter, sourceEntity, entityMap, rows, params, recordId);

    // ---- 4. Order ------------------------------------------------------------
    rows = applyOrder(report.order, sourceEntity, rows);

    // ---- 5. Build the element ------------------------------------------------
    const el = document.createElement('div');
    el.className = 'report';

    const h2 = document.createElement('h2');
    h2.textContent = report.title || reportName;
    el.appendChild(h2);

    // ---- 6. Resolve ref values for display ------------------------------------
    // Map: row id → displayed value per ref field
    const refFields = (sourceEntity.fields || []).filter(f => f.type === 'ref');
    const refDisplay = {}; // fieldName → Map(id → label)
    for (const rf of refFields) {
      refDisplay[rf.name] = new Map();
      const targetEntity = entityMap[rf.target];
      const labelField = firstTextFieldOf(targetEntity);
      const targetRows = await db[rf.target].list();
      for (const t of targetRows) {
        refDisplay[rf.name].set(t.id, labelField ? (t[labelField.name] || `#${t.id}`) : `#${t.id}`);
      }
    }

    // ---- 7. Table -------------------------------------------------------------
    const columns = buildColumns(sourceEntity, report, enrichInfo);

    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const col of columns) {
      const th = document.createElement('th');
      th.textContent = col.label;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    if (rows.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = columns.length;
      td.textContent = 'No records.';
      tr.appendChild(td);
      tbody.appendChild(tr);
    }
    for (const row of rows) {
      const tr = document.createElement('tr');
      for (const col of columns) {
        const td = document.createElement('td');
        td.textContent = renderCellValue(col, row, refDisplay);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    el.appendChild(table);

    // ---- 8. Totals footer -------------------------------------------------------
    const footer = await buildFooter(schema, entityMap, sourceEntity, report, rows, recordId, refDisplay);
    if (footer) el.appendChild(footer);

    return el;
  }

  // -------------------------------------------------------------------------
  // Filter
  // -------------------------------------------------------------------------

  function applyFilter(filterText, sourceEntity, entityMap, rows, params, recordId) {
    if (!filterText) return rows;
    const fields = sourceEntity.fields || [];
    const fieldNames = new Set(fields.map(f => f.name));
    const computedNames = new Set((sourceEntity.computed || []).map(c => c.name));

    // Pattern: '<computedField> > 0'
    let m = filterText.match(/^(\w+)\s*>\s*(\d+)$/);
    if (m && computedNames.has(m[1])) {
      const compName = m[1];
      const threshold = Number(m[2]);
      return rows.filter(r => {
        const v = Number(r[compName]);
        return !Number.isNaN(v) && v > threshold;
      });
    }

    // Pattern: '<dateField> = today'  (any date field name)
    m = filterText.match(/^(\w+)\s*=\s*today$/i);
    if (m) {
      const dateField = m[1];
      const today = todayISO();
      return rows.filter(r => formatDate(r[dateField]) === today);
    }

    // Pattern: '<dateField> = selected date'
    m = filterText.match(/^(\w+)\s*=\s*selected date$/i);
    if (m && params.date) {
      const dateField = m[1];
      return rows.filter(r => formatDate(r[dateField]) === formatDate(params.date));
    }

    // Pattern: '<refField> = selected <anything>' — ref field equals recordId
    m = filterText.match(/^(\w+)\s*=\s*selected\b/i);
    if (m && fieldNames.has(m[1])) {
      const refName = m[1];
      const refField = fields.find(f => f.name === refName);
      if (refField && refField.type === 'ref' && recordId != null) {
        return rows.filter(r => String(r[refName]) === String(recordId));
      }
    }

    // Unknown filter pattern — return all rows (never fail the whole report)
    return rows;
  }

  // -------------------------------------------------------------------------
  // Order
  // -------------------------------------------------------------------------

  function applyOrder(orderText, sourceEntity, rows) {
    if (!orderText) return rows;

    // 'oldest unpaid entry first' → sort ascending by owingSince
    if (/^oldest unpaid/i.test(orderText)) {
      return [...rows].sort((a, b) => {
        const av = a.owingSince ? new Date(a.owingSince).getTime() : Infinity;
        const bv = b.owingSince ? new Date(b.owingSince).getTime() : Infinity;
        return av - bv;
      });
    }

    // '<field>, oldest first' → ascending
    let m = orderText.match(/^(\w+),\s*oldest first$/i);
    if (m) {
      const f = m[1];
      return [...rows].sort((a, b) => {
        const av = a[f] ? new Date(a[f]).getTime() : Infinity;
        const bv = b[f] ? new Date(b[f]).getTime() : Infinity;
        return av - bv;
      });
    }

    // '<field>, highest first' → descending (stored or computed)
    m = orderText.match(/^(\w+),\s*highest first$/i);
    if (m) {
      const f = m[1];
      return [...rows].sort((a, b) => {
        const av = Number(a[f]);
        const bv = Number(b[f]);
        if (Number.isNaN(av) && Number.isNaN(bv)) return 0;
        if (Number.isNaN(av)) return 1;  // undefined last
        if (Number.isNaN(bv)) return -1;
        return bv - av;
      });
    }

    return rows;
  }

  // -------------------------------------------------------------------------
  // Defaulter enrichment
  // -------------------------------------------------------------------------

  /**
   * When a report filters on a computed balance > 0, enrich each row with
   * owingSince (oldest linked record with the discriminator value) and
   * daysOwing. Returns metadata about the enrichment, or null.
   */
  async function computeOwingEnrichment(schema, entityMap, sourceEntity, rows) {
    // Find the balance-style computed field: rule contains 'minus sum'
    const comp = (sourceEntity.computed || []).find(c => /minus sum/i.test(c.rule || ''));
    if (!comp) return null;

    const disc = parseBalanceDiscriminator(comp.rule);
    if (!disc) return null;

    const fromEntityName = comp.from;
    const fromEntity = entityMap[fromEntityName];
    if (!fromEntity) return null;

    // Find the ref field on the from-entity pointing back at the source entity
    const refBack = (fromEntity.fields || []).find(
      f => f.type === 'ref' && f.target === sourceEntity.name
    );
    if (!refBack) return null;

    // Date field on the from-entity
    const dateField = (fromEntity.fields || []).find(f => f.type === 'date');
    if (!dateField) return null;

    const fromRows = await db[fromEntityName].list();

    for (const row of rows) {
      // Oldest linked record whose discriminator equals the positive value
      const linked = fromRows
        .filter(r => String(r[refBack.name]) === String(row.id))
        .filter(r => String(r[disc.field]) === String(disc.value))
        .map(r => r[dateField.name])
        .filter(Boolean)
        .sort(); // ISO date strings sort chronologically
      if (linked.length > 0) {
        row.owingSince = formatDate(linked[0]);
        row.daysOwing = daysSince(row.owingSince);
      }
    }

    return { discriminator: disc, added: ['owingSince', 'daysOwing'] };
  }

  // -------------------------------------------------------------------------
  // Columns
  // -------------------------------------------------------------------------

  function buildColumns(sourceEntity, report, enrichInfo) {
    const columns = [];
    for (const field of sourceEntity.fields || []) {
      columns.push({ label: field.name, field: field.name, type: field.type, kind: 'stored' });
    }
    for (const comp of sourceEntity.computed || []) {
      // Skip parameter-dependent computed fields (rule mentions 'chosen') unless
      // the caller supplied the needed parameter.
      if (/\bchosen\b/i.test(comp.rule || '')) continue;
      columns.push({ label: comp.name, field: comp.name, type: 'computed', kind: 'computed' });
    }
    // Extra owing columns only when the report's 'shows' mentions them
    const showsText = (report.shows || '') + ' ' + (report.order || '');
    if (enrichInfo) {
      if (/days since/i.test(showsText)) {
        columns.push({ label: 'daysOwing', field: 'daysOwing', type: 'number', kind: 'extra' });
      }
      if (/oldest unpaid/i.test(showsText)) {
        columns.push({ label: 'owingSince', field: 'owingSince', type: 'date', kind: 'extra' });
      }
    }
    return columns;
  }

  function renderCellValue(col, row, refDisplay) {
    let v = row[col.field];

    if (v === undefined || v === null) return '—';

    if (col.kind === 'stored' && col.type === 'ref') {
      const map = refDisplay[col.field];
      if (map && map.has(v)) return map.get(v);
      return `#${v}`;
    }
    if (col.type === 'date' || v instanceof Date) {
      return formatDate(v);
    }
    if (col.type === 'money') {
      return formatMoney(v);
    }
    if (col.type === 'computed' && typeof v === 'number' && looksLikeMoney(col.field)) {
      return formatMoney(v);
    }
    if (col.type === 'computed' && v instanceof Date) {
      return formatDate(v);
    }
    return String(v);
  }

  // -------------------------------------------------------------------------
  // Footer
  // -------------------------------------------------------------------------

  async function buildFooter(schema, entityMap, sourceEntity, report, rows, recordId, refDisplay) {
    const footerLines = [];
    const title = sourceEntity.title || sourceEntity.name;

    // --- money totals grouped by first enum field ---
    const enumField = firstEnumFieldOf(sourceEntity);
    const moneyField = firstMoneyFieldOf(sourceEntity);

    if (enumField && moneyField && rows.length > 0) {
      const groups = {};
      for (const value of enumField.values || []) groups[value] = 0;
      for (const row of rows) {
        const key = row[enumField.name];
        if (key in groups) groups[key] += Number(row[moneyField.name] || 0);
      }
      for (const [value, total] of Object.entries(groups)) {
        if (total === 0 && !rows.some(r => r[enumField.name] === value)) continue;
        footerLines.push(`${value}: ${formatMoney(total)}`);
      }
    } else if (enumField && rows.length > 0) {
      // No money field — show counts per enum value
      const counts = {};
      for (const value of enumField.values || []) counts[value] = 0;
      for (const row of rows) {
        const key = row[enumField.name];
        if (key in counts) counts[key]++;
      }
      for (const [value, n] of Object.entries(counts)) {
        if (n === 0 && !rows.some(r => r[enumField.name] === value)) continue;
        footerLines.push(`${value}: ${n}`);
      }
    }

    // --- row count ---
    footerLines.push(`${pluralize(title)}: ${rows.length}`);

    // --- single-record context: host record's computed fields ---
    if (recordId != null) {
      // Find the ref field on the source entity that could point at the host
      const refFields = (sourceEntity.fields || []).filter(f => f.type === 'ref');
      const filterRefMatch = (report.filter || '').match(/^(\w+)\s*=\s*selected\b/i);
      const refField = filterRefMatch
        ? refFields.find(f => f.name === filterRefMatch[1])
        : refFields[0];

      if (refField) {
        const hostEntity = entityMap[refField.target];
        const host = await db[refField.target].get(recordId);
        if (host && hostEntity && (hostEntity.computed || []).length > 0) {
          const enrichedHost = await db[refField.target].withComputed(host);
          for (const comp of hostEntity.computed || []) {
            const v = enrichedHost[comp.name];
            if (v === undefined || v === null) continue;
            const label = firstTextFieldOf(hostEntity);
            const hostLabel = label ? (host[label.name] || `#${recordId}`) : `#${recordId}`;
            if (typeof v === 'number' && looksLikeMoney(comp.name)) {
              footerLines.push(`${hostLabel} ${comp.name}: ${formatMoney(v)}`);
            } else if (v instanceof Date) {
              footerLines.push(`${hostLabel} ${comp.name}: ${formatDate(v)}`);
            } else {
              footerLines.push(`${hostLabel} ${comp.name}: ${v}`);
            }
          }
        }
      }
    }

    if (footerLines.length === 0) return null;

    const footer = document.createElement('div');
    footer.className = 'report-totals';
    footer.style.cssText = 'margin-top:12px;font-weight:600;';

    const ul = document.createElement('ul');
    ul.style.cssText = 'list-style:none;padding:0;margin:0;';
    for (const line of footerLines) {
      const li = document.createElement('li');
      li.textContent = line;
      ul.appendChild(li);
    }
    footer.appendChild(ul);
    return footer;
  }

  return { renderReport };
}
