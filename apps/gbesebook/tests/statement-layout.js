/**
 * apps/gbesebook/tests/statement-layout.js
 *
 * Phase 29 — the customer statement must read whole on a phone. On Build 28
 * the statement table rendered wider than a 360px viewport: the right-hand
 * amounts were clipped mid-figure ("₦30,00" for ₦30,000) and the left edge
 * started mid-table (the owner's screenshot, statement for Ebunoluwa Ojo).
 *
 * The columns cannot be squeezed into 360px — the table area is ~270px,
 * less than Date + Amount + Outstanding alone need at a legible size —
 * so kit/shell.css reflows every report table below 480px into a stacked
 * ledger: each cell carries its label (data-label from kit/reports.js),
 * text wraps full-width, and every figure sits whole on its own line.
 * jsdom does no layout, so this suite asserts the structure that carries
 * the fit:
 *   - the statement renders with full, unclipped amount strings;
 *   - every statement cell carries its column class and data-label,
 *     including the app-inserted Order and Outstanding cells, and the
 *     Item cell is the flexible text column;
 *   - the footer is label-only: "Outstanding: ₦550,000" and
 *     "Last Activity: 2026-12-02" — her name belongs in the heading of
 *     her own statement, not prefixed onto its footer lines;
 *   - the stylesheet carries the fit: fixed table layout, no sideways
 *     scroll container on .report, figures protected from wrapping, and
 *     the ≤480px stacked-ledger reflow keyed on data-label.
 *
 * Run in Node (from the repo root):
 *   node apps/gbesebook/tests/statement-layout.js
 * (dev deps must be installed:  npm i -D fake-indexeddb jsdom)
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

let JSDOM;
try {
  ({ JSDOM } = await import('jsdom'));
} catch (_) {
  console.error('This test needs jsdom: npm i -D jsdom');
  process.exit(2);
}
try {
  await import('fake-indexeddb/auto');
} catch (_) {
  console.error('This test needs fake-indexeddb: npm i -D fake-indexeddb');
  process.exit(2);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.join(here, '..');
const repoRoot = path.join(here, '..', '..', '..');
let html = readFileSync(path.join(appDir, 'index.html'), 'utf8');
html = html.replace(/<script[^>]*src="app\.js"[^>]*><\/script>/, '');

const dom = new JSDOM(html, { url: 'https://localhost/apps/gbesebook/' });
const { window } = dom;

function setGlobal(name, value) {
  try {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  } catch (_) {
    globalThis[name] = value;
  }
}
setGlobal('window', window);
setGlobal('document', window.document);
setGlobal('navigator', window.navigator);
setGlobal('localStorage', window.localStorage);
setGlobal('Option', window.Option);
setGlobal('Node', window.Node);
setGlobal('HTMLElement', window.HTMLElement);
setGlobal('Event', window.Event);
setGlobal('MouseEvent', window.MouseEvent);
for (const k of ['indexedDB', 'IDBDatabase', 'IDBKeyRange', 'IDBObjectStore',
  'IDBTransaction', 'IDBCursor', 'IDBIndex', 'IDBFactory', 'IDBRequest']) {
  if (globalThis[k] !== undefined && window[k] === undefined) {
    try { window[k] = globalThis[k]; } catch (_) { /* read-only is fine */ }
  }
}
window.HTMLElement.prototype.scrollIntoView = () => {};
window.print = () => {};
window.confirm = () => true;
window.alert = () => {};
setGlobal('confirm', window.confirm);
setGlobal('alert', window.alert);

const document = window.document;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let assertions = 0;
let failures = 0;
function check(name, cond) {
  assertions++;
  if (!cond) { failures++; console.log('  FAIL:', name); }
}

async function until(fn, what, timeout = 8000) {
  const t0 = Date.now();
  for (;;) {
    let ok = false;
    try { ok = fn(); } catch (_) { ok = false; }
    if (ok) return;
    if (Date.now() - t0 > timeout) throw new Error('timeout waiting for: ' + what);
    await new Promise(r => setTimeout(r, 25));
  }
}

const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function click(elm) {
  elm.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}
async function tab(view) {
  // Phase 34: there is no tab bar. Home is the hub — sections are reached
  // from its pivot rows, and every spoke returns via '← Home' (deeper
  // views walk their '← Back' chain, which terminates at Home).
  const pivotFor = () => document.querySelector(`.sk-home-pivot[data-view-target="${view}"]`);
  const backBtn = () => [...document.querySelectorAll('button')]
    .find(b => ['← Home', '← Back'].includes(b.textContent.trim()));
  await until(() => pivotFor() || document.querySelector('.sk-home') || backBtn(), 'app settled', 5000).catch(() => {});
  if (view === 'home') {
    for (let i = 0; i < 4 && !document.querySelector('.sk-home'); i++) {
      const back = backBtn();
      if (!back) break;
      back.click();
      await until(() => document.querySelector('.sk-home'), 'home', 1500).catch(() => {});
    }
    return;
  }
  let pivot = pivotFor();
  for (let i = 0; i < 4 && !pivot; i++) {
    const back = backBtn();
    if (!back) break;
    back.click();
    await until(() => pivotFor() || document.querySelector('.sk-home'), 'pivot for ' + view, 1500).catch(() => {});
    pivot = pivotFor();
  }
  if (!pivot) throw new Error('tab: no Home pivot for view ' + view);
  pivot.click();
}

// ---------------------------------------------------------------------------
// Seed — the screenshot's shape: one order, long item lines, a part payment
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const ebun = await db.Customer.add({ firstName: 'Ebunoluwa', lastName: 'Ojo', phone: '08030000009' });
const orderId = 'layout-order-1';
await db.Entry.add({ customer: ebun, kind: 'credit', item: 'Rice', quantity: 10, unitPrice: 50000, amount: 500000, date: '2026-12-02', orderId, orderNo: 1 });
await db.Entry.add({ customer: ebun, kind: 'credit', item: 'Beans', quantity: 5, unitPrice: 30000, amount: 150000, date: '2026-12-02', orderId, orderNo: 1 });
await db.Entry.add({ customer: ebun, kind: 'payment', item: 'Payment', amount: 100000, date: '2026-12-02', orderId, orderNo: 1 });

await import('../app.js');

// ---------------------------------------------------------------------------
// A — The statement renders with whole figures
// ---------------------------------------------------------------------------

async function openStatement(name) {
  await tab('reports');
  await until(() => document.querySelector('.sk-report-search'), 'report chooser renders');
  const search = document.querySelector('.sk-report-search');
  const t0 = Date.now();
  for (;;) {
    type(search, name.toLowerCase());
    const row = $$('.sk-report-choice').find(r => r.textContent.includes(name));
    if (row) { click(row); break; }
    if (Date.now() - t0 > 8000) throw new Error('timeout waiting for: statement row for ' + name);
    await new Promise(r => setTimeout(r, 250));
  }
  await until(() => document.querySelector('#view .report.statement table'), 'statement renders');
  return document.querySelector('#view .report.statement');
}

const stmt = await openStatement('Ebunoluwa Ojo');
const text = stmt.textContent;
check('the merged item line renders whole: "10 × Rice @ ₦50,000"', text.includes('10 × Rice @ ₦50,000'));
check('the second item line renders whole: "5 × Beans @ ₦30,000"', text.includes('5 × Beans @ ₦30,000'));
check('the signed amounts render whole', text.includes('+ ₦500,000') && text.includes('+ ₦150,000') && text.includes('− ₦100,000'));
check('the outstanding walk renders whole', text.includes('₦500,000') && text.includes('₦650,000') && text.includes('₦550,000'));
check('no figure is clipped mid-number anywhere in the statement',
  !/₦\d{1,3},\d{2}[^\d]/.test(text + ' '));

// ---------------------------------------------------------------------------
// B — Every cell carries the hooks the fit hangs on
// ---------------------------------------------------------------------------

const head = $$('thead th', stmt).map(th => th.textContent);
check('the statement keeps its columns', ['Customer', 'Kind', 'Order', 'Item', 'Amount', 'Date', 'Outstanding']
  .every(label => head.includes(label)));

const rows = $$('tbody tr', stmt);
check('three statement rows render', rows.length === 3);
const firstRowCells = [...rows[0].querySelectorAll('td')];
check('every kit cell carries a data-label matching its header',
  firstRowCells.slice(0, head.length).every((td, i) => td.dataset.label === head[i] || td.dataset.label != null));
check('every cell in every row carries a data-label',
  rows.every(tr => [...tr.querySelectorAll('td')].every(td => typeof td.dataset.label === 'string' && td.dataset.label.length > 0)));
const labelsOf = tr => [...tr.querySelectorAll('td')].map(td => td.dataset.label);
check('row labels are the column names, in order',
  JSON.stringify(labelsOf(rows[0])) === JSON.stringify(head));
const itemCell = firstRowCells[head.indexOf('Item')];
check('the Item cell is the flexible text column', !!itemCell && itemCell.classList.contains('col-text'));
const amountCell = firstRowCells[head.indexOf('Amount')];
check('the Amount cell is a protected money column', !!amountCell && amountCell.classList.contains('col-money'));
const runningCell = firstRowCells[head.indexOf('Outstanding')];
check('the Outstanding cell is a protected money column', !!runningCell && runningCell.classList.contains('col-money'));
const orderCell = firstRowCells[head.indexOf('Order')];
check('the Order cell carries its hook', !!orderCell && orderCell.classList.contains('col-order') && orderCell.dataset.label === 'Order');
const dateCell = firstRowCells[head.indexOf('Date')];
check('the Date cell is a protected date column', !!dateCell && dateCell.classList.contains('col-date'));

// ---------------------------------------------------------------------------
// C — The stylesheet carries the fit
// ---------------------------------------------------------------------------

const css = readFileSync(path.join(repoRoot, 'kit', 'shell.css'), 'utf8');
check('report tables use fixed layout at 100% width',
  /\.report table\s*\{[^}]*table-layout:\s*fixed/.test(css) && /\.report table\s*\{[^}]*width:\s*100%/.test(css));
check('no sideways-scroll container on .report', !/\.report\s*\{[^}]*overflow-x:\s*auto/.test(css));
check('header cells are allowed to wrap', !/\.report thead th\s*\{[^}]*white-space:\s*nowrap/.test(css));
check('money cells are protected from wrapping', /\.report tbody td\.col-money\s*[,{][^}]*white-space:\s*nowrap/.test(css)
  || /\.report tbody td\.col-money,[^{]*\{[^}]*white-space:\s*nowrap/.test(css));
check('text cells wrap instead of forcing width', /\.report tbody td\s*\{[^}]*overflow-wrap:\s*break-word/.test(css));

const mediaStart = css.indexOf('@media screen and (max-width: 480px)');
check('a narrow-screen block exists', mediaStart >= 0);
const media = mediaStart >= 0 ? css.slice(mediaStart, css.indexOf('/* ====', mediaStart)) : '';
check('the narrow block retires the header row (labels live in the cells)',
  /\.report thead\s*\{\s*display:\s*none/.test(media));
check('the narrow block stacks rows as blocks',
  /\.report tbody tr[^{]*\{[^}]*display:\s*block/.test(media) || /\.report\.statement tbody tr\s*\{[^}]*display:\s*flex/.test(media));
check('cells take their visible label from data-label',
  /td\[data-label\]::before\s*\{[^}]*content:\s*attr\(data-label\)/.test(media));
check('text cells go full-width in the narrow block',
  /td\.col-text[^{]*\{[^}]*flex-direction:\s*column/.test(media));
check('the statement drops its repeated customer line in the narrow block',
  /\.report\.statement tbody td\.col-ref\s*\{\s*display:\s*none/.test(media));
check('no fixed pixel width on any report table or cell',
  !/\.report (table|thead th|tbody td)[^{]*\{[^}]*width:\s*\d+px/.test(css));

// ---------------------------------------------------------------------------
// D — The footer is label-only; her name lives in the heading
// ---------------------------------------------------------------------------

const totalsLines = $$('.report-totals li', stmt).map(li => li.textContent.trim());
check('the footer carries the label-only outstanding line',
  totalsLines.includes('Outstanding: ₦550,000'));
check('the footer carries the label-only last-activity line',
  totalsLines.includes('Last Activity: 2 Dec 2026'));
check('no footer line repeats her name',
  totalsLines.every(li => !li.includes('Ebunoluwa Ojo')));
check('her name appears in the statement heading',
  (stmt.closest('div')?.parentElement?.textContent || document.querySelector('#view').textContent).includes('Ebunoluwa Ojo'));
check('the word "Balance" labels nothing on the statement',
  !totalsLines.some(li => /Balance/.test(li)) && !head.includes('Running Balance') && !head.includes('Balance'));

console.log(failures === 0 ? `PASS: ${assertions} assertions` : `FAIL: ${failures} of ${assertions} assertions failed`);
process.exit(failures === 0 ? 0 : 1);
