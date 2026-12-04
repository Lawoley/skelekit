/**
 * kit/reports.js — report engine
 *
 * Exports:
 *   createReportEngine(db) → { renderReport, getReportData }
 *   formatMoney(value)      (guards here; final formatting delegates to kit/money.js)
 *   formatBalance(value)
 *   formatRunningBalance(value)
 *   fillMoney(el, text)
 *   formatDate(value)
 *   formatDateDisplay(value)
 *
 * The kit is app-agnostic: every behaviour is driven by the schema object
 * (report definitions, field types, computed rules). No domain words are
 * hard-coded. All data flows through the db data layer only — no fetch,
 * no network, works without internet.
 */

import { formatMoney as moneyFormatMoney, currencySymbol } from './money.js';
import { composePersonName } from './person.js';

function hasSplitNames(entityDef) {
  const names = ((entityDef && entityDef.fields) || []).map(f => (typeof f === 'string' ? f : f.name));
  return names.includes('firstName') && names.includes('lastName');
}

// ---------------------------------------------------------------------------
// Pure formatting helpers (duplicated locally; kit modules stay independent)
// ---------------------------------------------------------------------------

export function formatMoney(value) {
  if (value === undefined || value === null || value === '') return '';
  const n = Number(value);
  if (Number.isNaN(n)) return String(value);
  return moneyFormatMoney(n);
}

/**
 * The one owner of balance wording, shared by every surface (list rows,
 * page headers, statement footers, running-balance cells). A balance below
 * zero is an ADVANCE — money the customer paid ahead, to take goods
 * against — and is never printed as negative money.
 *   formatBalance(v)        → "Outstanding: X" (v ≥ 0) · "Advance: X" (v < 0)
 *   formatRunningBalance(v) → "X" (v ≥ 0) · "X advance" (v < 0, table cells)
 * where X is formatted money (currency symbol + amount, from formatMoney).
 */
export function formatBalance(value) {
  if (value === undefined || value === null || value === '') return '';
  const n = Number(value);
  if (Number.isNaN(n)) return String(value);
  if (n < 0) return `Advance: ${formatMoney(-n)}`;
  return `Outstanding: ${formatMoney(n)}`;
}

export function formatRunningBalance(value) {
  if (value === undefined || value === null || value === '') return '';
  const n = Number(value);
  if (Number.isNaN(n)) return String(value);
  if (n < 0) return `${formatMoney(-n)} advance`;
  return formatMoney(n);
}

export function fillMoney(el, text) {
  text = String(text);
  const sym = currencySymbol();
  const i = text.indexOf(sym);
  if (i === -1) { el.textContent = text; return; }
  el.textContent = '';
  const m = /^[0-9,.]*/.exec(text.slice(i + sym.length));
  const digits = m[0];
  if (i > 0) el.appendChild(document.createTextNode(text.slice(0, i)));
  const money = document.createElement('span');
  money.className = 'money';
  const symEl = document.createElement('span');
  symEl.className = 'money__sym';
  symEl.textContent = sym;
  const dig = document.createElement('span');
  dig.className = 'money__digits';
  dig.textContent = digits;
  money.appendChild(symEl);
  money.appendChild(dig);
  el.appendChild(money);
  const rest = text.slice(i + sym.length + digits.length);
  if (rest) el.appendChild(document.createTextNode(rest));
}

export function formatDate(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toISOString().slice(0, 10);
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Human date for the reader: "1 Dec 2026". Display only — comparisons and
 * filters keep using formatDate() (ISO). Uses UTC parts so it agrees with
 * formatDate() on which calendar day a value falls on.
 */
export function formatDateDisplay(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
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

/** Human label for a field name: camelCase → Title Case words, e.g. fullName → "Full Name", admissionNo → "Admission No" */
function humanLabel(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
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

function firstEnumFieldOf(entityDef) {
  return (entityDef && entityDef.fields || []).find(f => f.type === 'enum');
}

function firstMoneyFieldOf(entityDef) {
  const moneyFields = ((entityDef && entityDef.fields) || []).filter(f => f.type === 'money');
  // Totals sum the principal 'amount' field when one exists; a unit price
  // is a component of an amount, never the total itself.
  return moneyFields.find(f => f.name === 'amount') || moneyFields[0];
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

    // Pattern: '<dateField> = today'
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

    // Pattern: '<refField> = selected <anything>'
    m = filterText.match(/^(\w+)\s*=\s*selected\b/i);
    if (m && fieldNames.has(m[1])) {
      const refName = m[1];
      const refField = fields.find(f => f.name === refName);
      if (refField && refField.type === 'ref' && recordId != null) {
        return rows.filter(r => String(r[refName]) === String(recordId));
      }
    }

    return rows;
  }

  // -------------------------------------------------------------------------
  // Order
  // -------------------------------------------------------------------------

  function applyOrder(orderText, sourceEntity, rows) {
    if (!orderText) return rows;

    if (/^oldest unpaid/i.test(orderText)) {
      return [...rows].sort((a, b) => {
        const av = a.owingSince ? new Date(a.owingSince).getTime() : Infinity;
        const bv = b.owingSince ? new Date(b.owingSince).getTime() : Infinity;
        return av - bv;
      });
    }

    let m = orderText.match(/^(\w+),\s*oldest first$/i);
    if (m) {
      const f = m[1];
      return [...rows].sort((a, b) => {
        const av = a[f] ? new Date(a[f]).getTime() : Infinity;
        const bv = b[f] ? new Date(b[f]).getTime() : Infinity;
        return av - bv;
      });
    }

    m = orderText.match(/^(\w+),\s*highest first$/i);
    if (m) {
      const f = m[1];
      return [...rows].sort((a, b) => {
        const av = Number(a[f]);
        const bv = Number(b[f]);
        if (Number.isNaN(av) && Number.isNaN(bv)) return 0;
        if (Number.isNaN(av)) return 1;
        if (Number.isNaN(bv)) return -1;
        return bv - av;
      });
    }

    return rows;
  }

  // -------------------------------------------------------------------------
  // Defaulter enrichment
  // -------------------------------------------------------------------------

  async function computeOwingEnrichment(schema, entityMap, sourceEntity, rows) {
    const comp = (sourceEntity.computed || []).find(c => /minus sum/i.test(c.rule || ''));
    if (!comp) return null;

    const disc = parseBalanceDiscriminator(comp.rule);
    if (!disc) return null;

    const fromEntityName = comp.from;
    const fromEntity = entityMap[fromEntityName];
    if (!fromEntity) return null;

    const refBack = (fromEntity.fields || []).find(
      f => f.type === 'ref' && f.target === sourceEntity.name
    );
    if (!refBack) return null;

    const dateField = (fromEntity.fields || []).find(f => f.type === 'date');
    if (!dateField) return null;

    // Summed field and payment-side discriminator value come from the rule:
    //   "sum of <E>.<amount> where ... <E>.<kind> = <credit>, minus sum of ... <E>.<kind> = <payment>"
    const sumMatch = comp.rule.match(/sum of \w+\.(\w+)/i);
    const minusClause = comp.rule.split(/,\s*minus\b/i)[1] || '';
    const payMatch = minusClause.match(/\.(\w+)\s*=\s*(?!this\b)(\w+)/);
    if (!sumMatch || !payMatch || payMatch[1] !== disc.field) return null;
    const amountName = sumMatch[1];
    const paymentValue = payMatch[2];

    const fromRows = await db[fromEntityName].list();

    for (const row of rows) {
      // FIFO ageing: replay the host's entries oldest-first (ties by id).
      // A credit-side entry opens a lot; a payment-side entry pays off the
      // OLDEST open lots first. The debt is as old as the oldest lot that
      // still has something remaining, so repaid credits do not age the debt.
      const linked = fromRows
        .filter(r => String(r[refBack.name]) === String(row.id))
        .filter(r => r[dateField.name])
        .sort((x, y) => {
          const dx = String(x[dateField.name]), dy = String(y[dateField.name]);
          if (dx !== dy) return dx < dy ? -1 : 1;
          return x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
        });
      const lots = [];
      for (const e of linked) {
        const amt = Number(e[amountName]) || 0;
        const kind = String(e[disc.field]);
        if (kind === String(disc.value)) {
          lots.push({ date: e[dateField.name], remaining: amt });
        } else if (kind === paymentValue) {
          let pay = amt;
          while (pay > 0 && lots.length > 0) {
            const take = Math.min(pay, lots[0].remaining);
            lots[0].remaining -= take;
            pay -= take;
            if (lots[0].remaining <= 0) lots.shift();
          }
        }
      }
      const oldest = lots.find(l => l.remaining > 0);
      if (oldest) {
        row.owingSince = formatDate(oldest.date);
        row.daysOwing = daysSince(row.owingSince);
      }
    }

    return { discriminator: disc, added: ['owingSince', 'daysOwing'] };
  }

  // -------------------------------------------------------------------------
  // Columns
  // -------------------------------------------------------------------------

  function buildColumns(sourceEntity, report, enrichInfo, entityMap) {
    const columns = [];
    for (const field of sourceEntity.fields || []) {
      if (field.system) continue; // system fields are app-stamped, never printed as columns
      const target = field.type === 'ref' && entityMap ? entityMap[field.target] : null;
      const label = target ? (target.title || target.name) : humanLabel(field.name);
      columns.push({ label, field: field.name, type: field.type, kind: 'stored' });
    }
    for (const comp of sourceEntity.computed || []) {
      // Skip parameter-dependent computed fields (rule mentions 'chosen')
      if (/\bchosen\b/i.test(comp.rule || '')) continue;
      columns.push({ label: humanLabel(comp.name), field: comp.name, type: 'computed', kind: 'computed' });
    }
    const showsText = (report.shows || '') + ' ' + (report.order || '');
    if (enrichInfo) {
      if (/days since/i.test(showsText)) {
        columns.push({ label: humanLabel('daysOwing'), field: 'daysOwing', type: 'number', kind: 'extra' });
      }
      if (/oldest unpaid/i.test(showsText)) {
        columns.push({ label: humanLabel('owingSince'), field: 'owingSince', type: 'date', kind: 'extra' });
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
    if (col.type === 'date' || v instanceof Date) return formatDateDisplay(v);
    if (col.type === 'money') return formatMoney(v);
    if (col.type === 'computed' && typeof v === 'number' && looksLikeMoney(col.field)) return formatMoney(v);
    if (col.type === 'computed' && v instanceof Date) return formatDateDisplay(v);
    return String(v);
  }

  // -------------------------------------------------------------------------
  // Footer lines (shared)
  // -------------------------------------------------------------------------

  async function buildFooterLines(schema, entityMap, sourceEntity, report, rows, recordId) {
    const footerLines = []; // { label, value } strings
    const title = sourceEntity.title || sourceEntity.name;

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
        footerLines.push({ label: humanLabel(value), value: formatMoney(total) });
      }
    } else if (enumField && rows.length > 0) {
      const counts = {};
      for (const value of enumField.values || []) counts[value] = 0;
      for (const row of rows) {
        const key = row[enumField.name];
        if (key in counts) counts[key]++;
      }
      for (const [value, n] of Object.entries(counts)) {
        if (n === 0 && !rows.some(r => r[enumField.name] === value)) continue;
        footerLines.push({ label: humanLabel(value), value: String(n) });
      }
    }

    footerLines.push({ label: pluralize(title), value: String(rows.length) });

    if (recordId != null) {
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
            // Label-only: this footer closes a document that is already
            // the record's own (its heading names the record), so lines
            // read "Outstanding: X" / "Last Activity: …", never
            // "<Name> Balance: …".
            let label = humanLabel(comp.name);
            let display;
            if (typeof v === 'number' && /balance/i.test(comp.name)) {
              // The balance helper owns this wording whole — split its
              // "Outstanding: X" / "Advance: X" into label and value.
              const wording = formatBalance(v);
              const split = wording.indexOf(': ');
              label = wording.slice(0, split);
              display = wording.slice(split + 2);
            }
            else if (typeof v === 'number' && looksLikeMoney(comp.name)) display = formatMoney(v);
            else if (v instanceof Date) display = formatDateDisplay(v);
            else display = String(v);
            footerLines.push({ label, value: display });
          }
        }
      }
    }

    return footerLines;
  }

  // -------------------------------------------------------------------------
  // Core pipeline — shared by renderReport and getReportData
  // -------------------------------------------------------------------------

  async function _computeReportData(schema, reportName, params) {
    const report = (schema.reports || []).find(r => r.name === reportName);
    if (!report) throw new Error(`report "${reportName}" not found in schema`);

    const entityMap = buildEntityMap(schema);
    const sourceName = report.source;
    const sourceEntity = entityMap[sourceName];
    if (!sourceEntity) throw new Error(`source entity "${sourceName}" not found in schema`);

    const recordId = params.recordId ?? params.customerId ?? null;

    // 1. Load + enrich with computed fields
    let rows = await db[sourceName].list();
    rows = await Promise.all(rows.map(r => db[sourceName].withComputed(r)));

    // 2. Defaulter enrichment
    const wantsOwing = /oldest unpaid|days since/i.test(report.shows || '') ||
                       /oldest unpaid/i.test(report.order || '');
    let enrichInfo = null;
    if (wantsOwing && /^balance/i.test((report.filter || ''))) {
      enrichInfo = await computeOwingEnrichment(schema, entityMap, sourceEntity, rows);
    }

    // 3. Filter
    rows = applyFilter(report.filter, sourceEntity, entityMap, rows, params, recordId);

    // 4. Order
    rows = applyOrder(report.order, sourceEntity, rows);

    // 5. Columns
    const columns = buildColumns(sourceEntity, report, enrichInfo, entityMap);

    // 6. Resolve ref display labels
    const refFields = (sourceEntity.fields || []).filter(f => f.type === 'ref');
    const refDisplay = {};
    for (const rf of refFields) {
      refDisplay[rf.name] = new Map();
      const targetEntity = entityMap[rf.target];
      const splitTarget = hasSplitNames(targetEntity);
      const labelField = firstTextFieldOf(targetEntity);
      const targetRows = await db[rf.target].list();
      for (const t of targetRows) {
        if (splitTarget) {
          refDisplay[rf.name].set(t.id, composePersonName(t) || `#${t.id}`);
          continue;
        }
        refDisplay[rf.name].set(t.id, labelField ? (t[labelField.name] || `#${t.id}`) : `#${t.id}`);
      }
    }

    // 7. Footer lines
    const totals = await buildFooterLines(schema, entityMap, sourceEntity, report, rows, recordId);

    return { report, sourceEntity, rows, columns, refDisplay, totals };
  }

  // -------------------------------------------------------------------------
  // renderReport  — DOM rendering, unchanged output contract
  // -------------------------------------------------------------------------

  /**
   * @param {object} schema
   * @param {string} reportName
   * @param {object} [params] — { date, recordId, customerId }
   * @returns {Promise<HTMLElement>} element with class "report"
   */
  async function renderReport(schema, reportName, params = {}) {
    const { report, rows, columns, refDisplay, totals } =
      await _computeReportData(schema, reportName, params);

    const el = document.createElement('div');
    el.className = 'report';
    if (columns.length > 6) el.classList.add('report--wide');

    const h2 = document.createElement('h2');
    h2.textContent = report.title || reportName;
    el.appendChild(h2);

    // Table
    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const col of columns) {
      const th = document.createElement('th');
      th.textContent = col.label;
      th.className = `col-${col.type}`;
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
        td.className = `col-${col.type}`;
        if (td.textContent === '—' || td.textContent === '') td.classList.add('is-empty');
        td.dataset.label = col.label;
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    el.appendChild(table);

    // Totals footer
    if (totals.length > 0) {
      const footer = document.createElement('div');
      footer.className = 'report-totals';
      footer.style.cssText = 'margin-top:12px;font-weight:600;';
      const ul = document.createElement('ul');
      ul.style.cssText = 'list-style:none;padding:0;margin:0;';
      for (const { label, value } of totals) {
        const li = document.createElement('li');
        li.appendChild(document.createTextNode(`${label}: `));
        const valSpan = document.createElement('span');
        fillMoney(valSpan, value);
        li.appendChild(valSpan);
        ul.appendChild(li);
      }
      footer.appendChild(ul);
      el.appendChild(footer);
    }

    return el;
  }

  // -------------------------------------------------------------------------
  // getReportData  — pure data export, no DOM
  // -------------------------------------------------------------------------

  /**
   * Return the same data renderReport would render, as plain objects.
   *
   * @param {object} schema
   * @param {string} reportName
   * @param {object} [params] — { date, recordId, customerId }
   * @returns {Promise<{
   *   title: string,
   *   columns: Array<{label:string, field:string, type:string, kind:string}>,
   *   rows: Array<object>,        // enriched plain records (computed fields resolved)
   *   totals: Array<{label:string, value:string}>
   * }>}
   */
  async function getReportData(schema, reportName, params = {}) {
    const { report, rows, columns, totals } =
      await _computeReportData(schema, reportName, params);

    return {
      title: report.title || reportName,
      columns,
      rows,
      totals,
    };
  }

  return { renderReport, getReportData };
}
