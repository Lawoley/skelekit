/**
 * kit/printdoc.js — the one print standard for every printed document.
 *
 * Every document an app prints is assembled from these parts, in this order:
 *   1. letterhead   the owner's identity from the profile (name, picture, lines)
 *   2. title        what the document is
 *   3. details      a labelled block naming the context the document belongs to
 *   4. table(s)     defined borders, a coloured header row
 *   5. totals       a totals row (tfoot) or a totals block, never loose text
 *   6. footer       app name and the date the document was generated
 * Page layout (margins, full text width, portrait/landscape) lives in
 * shell.css under "PRINT STANDARD". Nothing here is app-specific: the app
 * name, profile and wording arrive as arguments.
 *
 * On screen the details block and the footer are hidden (the in-app views keep
 * their own look); in print they show. Tables carry their classes everywhere
 * and are styled only inside @media print.
 */

import { formatDateDisplay } from './reports.js';

function node(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function todayISO() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Title + details block. `details` is a list of [label, value]; empty values are omitted. */
export function printHead(profile, title, details = [], { letterheadOnScreen = false } = {}) {
  const box = node('div', 'sk-pd-head');
  const lh = profile.renderLetterhead();
  if (!letterheadOnScreen) lh.classList.add('sk-letterhead--printonly');
  box.appendChild(lh);
  box.appendChild(node('div', 'sk-print-title', title));
  const real = details.filter(([, v]) => v != null && String(v).trim() !== '');
  if (real.length) {
    const dl = node('dl', 'sk-pd-details');
    for (const [k, v] of real) {
      const row = node('div', 'sk-pd-details__row');
      row.append(node('dt', null, k), node('dd', null, String(v)));
      dl.appendChild(row);
    }
    box.appendChild(dl);
  }
  return box;
}

/**
 * A bordered table. `rows` are arrays of strings. `footer` (optional) is one
 * totals row rendered as <tfoot>. `numeric` lists the column indexes that hold
 * figures (right-aligned, never wrapped).
 */
export function printTable(heads, rows, { footer = null, numeric = [], caption = null } = {}) {
  const t = node('table', 'sk-pd-table');
  if (caption) t.appendChild(node('caption', null, caption));
  const thead = node('thead');
  const hr = node('tr');
  heads.forEach((h, i) => {
    const th = node('th', numeric.includes(i) ? 'sk-pd-num' : null, h);
    hr.appendChild(th);
  });
  thead.appendChild(hr);
  t.appendChild(thead);
  const tb = node('tbody');
  for (const r of rows) {
    const tr = node('tr');
    r.forEach((c, i) => {
      const td = node('td', numeric.includes(i) ? 'sk-pd-num' : null, c);
      td.dataset.label = heads[i] || '';
      tr.appendChild(td);
    });
    tb.appendChild(tr);
  }
  t.appendChild(tb);
  if (footer) {
    const tf = node('tfoot');
    const tr = node('tr', 'sk-pd-total');
    footer.forEach((c, i) => {
      const td = node('td', numeric.includes(i) ? 'sk-pd-num' : null, c);
      td.dataset.label = heads[i] || '';
      tr.appendChild(td);
    });
    tf.appendChild(tr);
    t.appendChild(tf);
  }
  return t;
}

/**
 * A grid table: the one table shape for wide, figure-heavy documents (a class
 * broadsheet, a student's subject table). The same element serves the screen and
 * the page. On screen it scrolls sideways inside its own frame with the first
 * column held in view; in print it spreads to the text width and its header row
 * repeats. `heads` are column names; `rows` are arrays of cell strings (an
 * absent figure arrives as a dash, never a zero); `numeric` lists the right-aligned
 * columns; `footer` is a list of rows, each cell a string or { text, span }.
 */
export function gridTable(heads, rows, { footer = [], numeric = [], label = null } = {}) {
  const wrap = node('div', 'sk-gt-scroll');
  if (label) { wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', label); wrap.tabIndex = 0; }
  const t = node('table', 'sk-pd-table sk-gt');
  const thead = node('thead');
  const hr = node('tr');
  heads.forEach((h, i) => {
    const th = node('th', numeric.includes(i) ? 'sk-pd-num' : null, h);
    th.scope = 'col';
    hr.appendChild(th);
  });
  thead.appendChild(hr);
  t.appendChild(thead);
  const tb = node('tbody');
  for (const r of rows) {
    const tr = node('tr');
    r.forEach((c, i) => tr.appendChild(node('td', numeric.includes(i) ? 'sk-pd-num' : null, c)));
    tb.appendChild(tr);
  }
  t.appendChild(tb);
  if (footer.length) {
    const tf = node('tfoot');
    for (const fr of footer) {
      const tr = node('tr', 'sk-pd-total');
      let col = 0;
      for (const c of fr) {
        const text = c && typeof c === 'object' ? c.text : c;
        const span = c && typeof c === 'object' && c.span ? c.span : 1;
        const td = node('td', span === 1 && numeric.includes(col) ? 'sk-pd-num' : null, text);
        if (span > 1) td.colSpan = span;
        tr.appendChild(td);
        col += span;
      }
      tf.appendChild(tr);
    }
    t.appendChild(tf);
  }
  wrap.appendChild(t);
  return wrap;
}

/** A totals block: a row of label/figure cells with a defined border. pairs: [label, value]. */
export function printTotals(pairs) {
  const box = node('div', 'sk-pd-totals');
  for (const [k, v] of pairs) {
    const cell = node('div', 'sk-pd-totals__cell');
    if (k) cell.appendChild(node('span', 'sk-pd-totals__label', k));
    cell.appendChild(node('span', 'sk-pd-totals__value', v));
    box.appendChild(cell);
  }
  return box;
}

/** The closing line: app name and the date the document was generated. */
export function printFoot(appName) {
  return node('div', 'sk-pd-foot', `${appName} · Generated ${formatDateDisplay(todayISO())}`);
}

/** Assemble head + body nodes + footer into one document element. */
export function buildPrintDoc(profile, appName, title, details, bodyNodes, opts = {}) {
  const doc = node('div', 'sk-pd');
  doc.appendChild(printHead(profile, title, details, opts));
  for (const n of bodyNodes) if (n) doc.appendChild(n);
  doc.appendChild(printFoot(appName));
  return doc;
}

/** Insert body nodes into a built document, ahead of its footer. */
export function pdAdd(doc, ...nodes) {
  const foot = doc.querySelector(':scope > .sk-pd-foot');
  for (const n of nodes) if (n) doc.insertBefore(n, foot);
}
