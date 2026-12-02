/**
 * apps/gbesebook/tests/detail-header.js
 *
 * Phase 30 — the customer page header and actions, rebuilt. The name
 * stands alone as the page header (a quiet text Back above it, nothing
 * beside it); the money gets its own summary band under the name —
 * "Outstanding: ₦…" in red while the customer owes, "Advance: ₦…" in
 * the payment green when the figure is a plus from them; Last activity
 * sits quietly inside the band. Actions are arranged: Add Entries one
 * full-width primary; one even row (Add entry · Statement · Remind on
 * WhatsApp, Remind only while money is owed); Edit/Delete as small
 * text buttons in a quiet management row, Delete in red text. Every
 * action still opens what it opened before.
 *
 * Run: node apps/gbesebook/tests/detail-header.js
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
const view = document.getElementById('view');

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
function btnByText(text, root = document) {
  return $$('button', root).find(b => b.textContent.trim() === text);
}
function tab(viewName) {
  click(document.querySelector(`.tabbar__btn[data-view="${viewName}"]`));
}
const rowFor = name => $$('.sk-list-row').find(r => r.textContent.includes(name));

async function openDetail(name) {
  tab('customers');
  await until(() => rowFor(name), 'row for ' + name);
  click(rowFor(name).querySelector('div'));
  await until(() => document.querySelector('h1.detail-name'), 'detail for ' + name);
}

// ---------------------------------------------------------------------------
// Seed — Ebunoluwa owes ₦550,000 (the screenshot's shape); James is a
// ₦1,000,000 advance; Zara is settled at zero.
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const ebun = await db.Customer.add({ fullName: 'Ebunoluwa Ojo', phone: '08031112222' });
await db.Entry.add({ customer: ebun, kind: 'credit', item: 'Rice', amount: 650000, date: '2026-12-02' });
await db.Entry.add({ customer: ebun, kind: 'payment', item: 'Payment', amount: 100000, date: '2026-12-02' });
const james = await db.Customer.add({ fullName: 'James Abiola', phone: '08030000001' });
await db.Entry.add({ customer: james, kind: 'payment', item: 'Paid ahead', amount: 1000000, date: '2026-12-02' });
const zara = await db.Customer.add({ fullName: 'Zara Zero', phone: '08030000003' });
await db.Entry.add({ customer: zara, kind: 'credit', item: 'Oil', amount: 5000, date: '2026-11-10' });
await db.Entry.add({ customer: zara, kind: 'payment', item: 'Payment', amount: 5000, date: '2026-11-12' });

await import('../app.js');

// ---------------------------------------------------------------------------
// A — Header structure and the summary band (a debtor's page)
// ---------------------------------------------------------------------------

await openDetail('Ebunoluwa Ojo');
const h1s = $$('#view h1');
check('the page has exactly one h1', h1s.length === 1);
const nameHead = document.querySelector('h1.detail-name');
check('the name is the header, standing alone', !!nameHead && nameHead.textContent.trim() === 'Ebunoluwa Ojo');
const backBtn = btnByText('← Back');
check('Back is a small quiet text button', !!backBtn && backBtn.classList.contains('btn-text')
  && !backBtn.classList.contains('btn'));
check('Back and the name share no row — both sit directly in the view',
  !!backBtn && backBtn.parentElement === view && nameHead.parentElement === view
  && (backBtn.compareDocumentPosition(nameHead) & window.Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
const band = document.querySelector('.detail-summary');
check('the summary band sits in the view, under the name',
  !!band && band.parentElement === view
  && (nameHead.compareDocumentPosition(band) & window.Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
const bandMoney = band ? band.querySelector('.money') : null;
check('the figure lives in the band, on its own line — not in the name’s line',
  !!bandMoney && bandMoney.textContent.trim() === 'Outstanding: ₦550,000'
  && !nameHead.contains(bandMoney));
check('an owed figure is red', !!bandMoney && bandMoney.style.color === 'rgb(192, 57, 43)');
check('Last activity is a quiet line inside the band',
  !!band && band.textContent.includes('Last activity: 2026-12-02'));

// ---------------------------------------------------------------------------
// B — The arrangement of the actions
// ---------------------------------------------------------------------------

const addEntries = btnByText('Add Entries');
check('Add Entries is the one full-width primary',
  !!addEntries && addEntries.classList.contains('btn-primary') && addEntries.classList.contains('btn-block'));
const actionsRow = document.querySelector('.detail-actions');
const actionTexts = actionsRow ? [...actionsRow.children].map(c => c.textContent.trim()) : [];
check('one even row: Add entry · Statement · Remind on WhatsApp',
  JSON.stringify(actionTexts) === JSON.stringify(['Add entry', 'Statement', 'Remind on WhatsApp']));
check('Remind is the WhatsApp anchor, as before',
  !!document.querySelector('.detail-actions a.sk-whatsapp-remind'));
const manageRow = document.querySelector('.detail-manage');
const editBtn = btnByText('Edit customer');
const deleteBtn = btnByText('Delete customer');
check('Edit and Delete sit in the quiet management row as text buttons',
  !!manageRow && manageRow.contains(editBtn) && manageRow.contains(deleteBtn)
  && editBtn.classList.contains('btn-text') && deleteBtn.classList.contains('btn-text'));
check('Delete is red text, not a big outlined block',
  deleteBtn.classList.contains('btn-text-danger') && !deleteBtn.classList.contains('btn')
  && !deleteBtn.classList.contains('btn-danger'));
check('no shouting danger block remains anywhere on the page',
  !document.querySelector('#view .btn-danger'));

// ---------------------------------------------------------------------------
// C — Every action still opens what it opened before
// ---------------------------------------------------------------------------

click(btnByText('Add entry'));
await until(() => document.querySelector('#view form'), 'single entry form opens');
check('Add entry opens the entry form', true);
await openDetail('Ebunoluwa Ojo');
click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form'), 'batch form opens');
check('Add Entries opens the batch form', true);
await openDetail('Ebunoluwa Ojo');
click(btnByText('Edit customer'));
await until(() => document.querySelector('#view form'), 'edit form opens');
check('Edit customer opens the edit form with her name in it',
  [...document.querySelectorAll('#view form input')].some(i => i.value === 'Ebunoluwa Ojo'));
await openDetail('Ebunoluwa Ojo');
click(btnByText('Statement'));
await until(() => document.querySelector('#view .report.statement'), 'statement opens');
check('Statement opens the statement document', true);

// ---------------------------------------------------------------------------
// D — The advance page: the figure is a plus from them, so it is green
// ---------------------------------------------------------------------------

await openDetail('James Abiola');
const jamesBand = document.querySelector('.detail-summary');
const jamesMoney = jamesBand ? jamesBand.querySelector('.money') : null;
check('the advance figure reads "Advance: ₦1,000,000" in the band',
  !!jamesMoney && jamesMoney.textContent.trim() === 'Advance: ₦1,000,000');
check('a plus from them renders green on this page',
  !!jamesMoney && jamesMoney.style.color === 'rgb(0, 166, 81)');
check('no Remind on an advance page, and the row shares evenly without it',
  !document.querySelector('.sk-whatsapp-remind')
  && document.querySelector('.detail-actions').children.length === 2);

// ---------------------------------------------------------------------------
// E — A settled page: no Remind either
// ---------------------------------------------------------------------------

await openDetail('Zara Zero');
check('no Remind at zero', !document.querySelector('.sk-whatsapp-remind'));
check('the settled figure still reads plainly in the band',
  document.querySelector('.detail-summary .money').textContent.trim() === 'Outstanding: ₦0');

console.log(failures === 0 ? `PASS: ${assertions} assertions` : `FAIL: ${failures} of ${assertions} assertions failed`);
process.exit(failures === 0 ? 0 : 1);
