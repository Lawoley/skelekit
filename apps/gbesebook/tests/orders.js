/**
 * apps/gbesebook/tests/orders.js
 *
 * Phase 25 — orders: one purchase, one card, one ID.
 * Boots the REAL GbeseBook UI in jsdom over fake-indexeddb:
 *   - Entries saved before orders existed (no orderId) render as single
 *     cards, exactly as before — no "Order #" anywhere.
 *   - One batch save (Rice 5 × ₦25,000 + Beans 5 × ₦50,000 + Paid Now
 *     ₦200,000) renders as ONE card headed "Order #1" with both item
 *     lines, the Paid line and the goods total.
 *   - Colour restraint: only the kind word carries colour; the item
 *     detail (single card and grouped line alike) carries none.
 *   - Phase 26: grouped cards carry no Delete buttons and start
 *     collapsed (header, total and Paid summary visible; item lines
 *     hidden until the header is tapped); a line opens its entry, and
 *     the entry's own form carries the Delete; single cards keep their
 *     Delete button.
 *   - Deleting one line of a grouped order (from inside its entry)
 *     leaves the other line and the balance correct.
 *   - A single-entry-form save is stamped as the next order (Order #2)
 *     and renders as its own order card.
 *   - The statement prints an Order column ("Order #N" per line) and
 *     its running balance still ends at the computed balance.
 *
 * Run in Node (from the repo root):
 *   node apps/gbesebook/tests/orders.js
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
function btnByText(text, root = document) {
  return $$('button', root).find(b => b.textContent.trim() === text);
}
function click(elm) {
  elm.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}
function change(input, value) {
  input.value = value;
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
}
function submitForm(form) {
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
}
function tab(view) {
  click(document.querySelector(`.tabbar__btn[data-view="${view}"]`));
}
const viewText = () => document.getElementById('view').textContent;

// ---------------------------------------------------------------------------
// Seed — one customer with two legacy entries (no orderId, pre-Phase-25)
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const custId = await db.Customer.add({ fullName: 'Ebunoluwa Ojo', phone: '0807 000 0000' });
await db.Entry.add({ customer: custId, kind: 'credit', item: 'Rice', amount: 20000, date: '2026-11-20' });
await db.Entry.add({ customer: custId, kind: 'payment', amount: 5000, date: '2026-11-21' });

await import('../app.js');

// ---------------------------------------------------------------------------
// A — legacy entries render as single cards, and colour is restrained
// ---------------------------------------------------------------------------

tab('entries');
await until(() => $$('.sk-list-row').length === 2, 'legacy entries render');
check('legacy entries render as single cards, not order groups',
  $$('.sk-list-row.sk-list-group').length === 0);
check('no Order reference appears for legacy entries', !viewText().includes('Order #'));
const legacyCredit = $$('.sk-list-row').find(r => r.textContent.includes('Rice'));
const kindEl = legacyCredit.querySelector('.sk-entry-kind');
check('the kind word carries the credit colour',
  !!kindEl && kindEl.style.color === 'rgb(192, 57, 43)');
const detailEl = legacyCredit.querySelector('.sk-entry-detail');
check('the item detail carries no colour',
  !!detailEl && detailEl.style.color === '' && detailEl.textContent === 'Rice');
check('single cards keep their Delete button', !!legacyCredit.querySelector('.sk-row-delete'));

// ---------------------------------------------------------------------------
// B — one batch save becomes Order #1, one card
// ---------------------------------------------------------------------------

tab('customers');
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Ebunoluwa Ojo')),
  'customers list renders');
click($$('.sk-list-row').find(r => r.textContent.includes('Ebunoluwa Ojo')).querySelector('div'));
await until(() => btnByText('Add Entries'), 'customer detail renders');

click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form'), 'batch form opens');
const batchForm = document.querySelector('#view form');
const rowsHolder = batchForm.querySelector('.sk-batch-rows');
let inputs = rowsHolder.children[0].querySelectorAll('input');
type(inputs[0], 'Rice'); type(inputs[1], '5'); type(inputs[2], '25000');
click(btnByText('+ Add Item', batchForm));
inputs = rowsHolder.children[1].querySelectorAll('input');
type(inputs[0], 'Beans'); type(inputs[1], '5'); type(inputs[2], '50000');
const paidInput = $$('label', batchForm)
  .find(l => l.childNodes[0] && l.childNodes[0].textContent === 'Paid Now')
  .querySelector('input');
type(paidInput, '200000');
submitForm(batchForm);
await until(() => !document.querySelector('#view form')
  && $$('.sk-list-row.sk-list-group').length === 1, 'the save renders as one order card');
const card = $$('.sk-list-row.sk-list-group')[0];
const cardText = card.textContent;
check('the batch save is headed Order #1 (legacy entries do not count)', cardText.includes('Order #1'));
check('the card lists the Rice line with its total', cardText.includes('5 × Rice @ ₦25,000 — ₦125,000'));
check('the card lists the Beans line with its total', cardText.includes('5 × Beans @ ₦50,000 — ₦250,000'));
check('the card shows the Paid line', cardText.includes('Paid — ₦200,000'));
check('the card totals the goods at ₦375,000', cardText.includes('Total for goods: ₦375,000'));
check('the legacy singles are still listed beside the order card',
  $$('.sk-list-row').length === 3);
const beansLine = $$('.sk-order-line-text', card).find(t => t.textContent.includes('Beans'));
check('a grouped item line carries no colour', !!beansLine && beansLine.style.color === '');
let stored = await db.Entry.list({ customer: custId });
const orderEntries = stored.filter(e => e.orderId);
check('the three saved entries share one orderId and orderNo 1',
  orderEntries.length === 3 && new Set(orderEntries.map(e => e.orderId)).size === 1
  && orderEntries.every(e => e.orderNo === 1));

check('the grouped card carries no Delete buttons at all', $$('button', card).length === 0);
const linesEl = card.querySelector('.sk-order-lines');
check('the order starts collapsed: its lines container is hidden',
  !!linesEl && linesEl.style.display === 'none');
check('the item lines live inside the hidden container',
  !!linesEl && !!linesEl.querySelector('.sk-order-line-text'));
check('the summary stays outside the hidden container: total and Paid visible at rest',
  !linesEl.contains(card.querySelector('.sk-order-total'))
  && !linesEl.contains(card.querySelector('.sk-order-paid')));
click(card.querySelector('.sk-order-head'));
check('tapping the header opens the card: lines visible',
  linesEl.style.display !== 'none');
click(card.querySelector('.sk-order-head'));
check('tapping the header again collapses the card',
  linesEl.style.display === 'none');
const paidCount = (t) => t.split('Paid').length - 1;
check('"Paid" appears exactly once on the collapsed card', paidCount(card.textContent) === 1);
click(card.querySelector('.sk-order-head'));
check('"Paid" still appears exactly once on the expanded card', paidCount(card.textContent) === 1);
check('the expanded contents hold the Rice and Beans lines',
  linesEl.textContent.includes('Rice') && linesEl.textContent.includes('Beans'));
check('the expanded contents hold no payment line', !linesEl.textContent.includes('Paid'));
click(card.querySelector('.sk-order-head'));

// ---------------------------------------------------------------------------
// C — deleting one line of the order leaves the rest and the balance right
// ---------------------------------------------------------------------------

// Open the card, tap the Beans line to open its entry, delete from inside.
click(card.querySelector('.sk-order-head'));
const beansLineEl = $$('.sk-order-line', card).find(l => l.textContent.includes('Beans'));
click(beansLineEl.querySelector('.sk-order-line-text'));
await until(() => document.querySelector('#view form') && btnByText('Delete entry'),
  'the entry opens with a Delete entry button inside');
click(btnByText('Delete entry'));
await until(() => {
  const g = $$('.sk-list-row.sk-list-group')[0];
  return g && !g.textContent.includes('Beans') && g.textContent.includes('Rice');
}, 'back on the list, the Beans line is gone and the order card remains');
check('the order card keeps the Rice line and the Paid line',
  $$('.sk-list-row.sk-list-group')[0].textContent.includes('Paid — ₦200,000'));
stored = await db.Entry.list({ customer: custId });
check('two entries remain in the order after the line delete',
  stored.filter(e => e.orderId).length === 2);
const afterDelete = await db.Customer.withComputed(await db.Customer.get(custId));
check('balance after the line delete is -60000 (advance)',
  afterDelete.balance === -60000);

// ---------------------------------------------------------------------------
// D — the single-entry form stamps the next order (Order #2)
// ---------------------------------------------------------------------------

tab('customers');
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Ebunoluwa Ojo')),
  'customers list returns');
click($$('.sk-list-row').find(r => r.textContent.includes('Ebunoluwa Ojo')).querySelector('div'));
await until(() => btnByText('Add entry'), 'customer detail renders');

click(btnByText('Add entry'));
await until(() => document.querySelector('#view form'), 'single entry form opens');
const singleForm = document.querySelector('#view form');
change(singleForm.querySelector('[data-field="kind"] select'), 'credit');
type(singleForm.querySelector('[data-field="item"] input'), 'Sugar');
type(singleForm.querySelector('[data-field="quantity"] input'), '2');
type(singleForm.querySelector('[data-field="unitPrice"] input'), '1000');
submitForm(singleForm);
await until(() => $$('.sk-list-row.sk-list-group')
  .some(g => g.textContent.includes('Order #2')), 'the single save renders as Order #2');
const sugarCard = $$('.sk-list-row.sk-list-group').find(g => g.textContent.includes('Order #2'));
check('Order #2 holds the single-form line', sugarCard.textContent.includes('2 × Sugar @ ₦1,000 — ₦2,000'));
stored = await db.Entry.list({ customer: custId });
const sugar = stored.find(e => e.item === 'Sugar');
check('the single-form entry is stamped orderNo 2 with its own orderId',
  !!sugar && sugar.orderNo === 2 && !!sugar.orderId
  && sugar.orderId !== orderEntries[0].orderId);

// ---------------------------------------------------------------------------
// E — the statement prints the order reference and still walks the balance
// ---------------------------------------------------------------------------

tab('customers');
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Ebunoluwa Ojo')),
  'customers list returns');
click($$('.sk-list-row').find(r => r.textContent.includes('Ebunoluwa Ojo')).querySelector('div'));
await until(() => btnByText('Statement'), 'customer detail renders again');
click(btnByText('Statement'));
await until(() => document.querySelector('#view .report.statement table'), 'statement renders');
const stmt = document.querySelector('#view .report.statement');
const headCells = $$('thead th', stmt).map(th => th.textContent);
check('the statement has an Order column', headCells.includes('Order'));
const orderIdx = headCells.indexOf('Order');
const bodyRows = $$('tbody tr', stmt);
const orderCellOf = (needle) => {
  const tr = bodyRows.find(r => r.textContent.includes(needle));
  return tr ? tr.querySelectorAll('td')[orderIdx].textContent : null;
};
check('the batch Rice line is matched to Order #1', orderCellOf('5 × Rice') === 'Order #1');
check('the Sugar line is matched to Order #2', orderCellOf('Sugar') === 'Order #2');
check('a legacy line carries no order reference', orderCellOf('2026-11-20') === '—'
  || orderCellOf('Rice') === '—');
const lastRow = bodyRows[bodyRows.length - 1];
const lastCells = lastRow.querySelectorAll('td');
const finalRunning = lastCells[lastCells.length - 1].textContent;
const settled = await db.Customer.withComputed(await db.Customer.get(custId));
check('the computed balance is -58000', settled.balance === -58000);
check('the running balance ends at the computed balance, in words',
  finalRunning === '₦58,000 advance');

// ---------------------------------------------------------------------------
// F — the summary Paid line opens its payment entry; deleting it clears Paid
// ---------------------------------------------------------------------------

tab('entries');
await until(() => $$('.sk-list-row.sk-list-group').some(g => g.textContent.includes('Order #1')),
  'the Entries view shows the Order #1 card');
const order1 = $$('.sk-list-row.sk-list-group').find(g => g.textContent.includes('Order #1'));
click(order1.querySelector('.sk-order-paid'));
await until(() => document.querySelector('#view form') && btnByText('Delete entry'),
  'tapping the Paid line opens the payment entry with a Delete entry button');
check('the tap opened the payment entry (a form), not just toggled the card',
  !!document.querySelector('#view form'));
const amountInput = document.querySelector('#view form [data-field="amount"] input');
if (amountInput) check('the opened entry is the ₦200,000 payment', String(amountInput.value) === '200000');
click(btnByText('Delete entry'));
await until(() => !document.querySelector('#view form')
  && $$('.sk-list-row.sk-list-group').some(g => g.textContent.includes('Order #1')),
  'back on the list, the Order #1 card renders');
const order1After = $$('.sk-list-row.sk-list-group').find(g => g.textContent.includes('Order #1'));
check('the Order #1 card no longer contains "Paid"', !order1After.textContent.includes('Paid'));
// Credits: legacy Rice 20,000 + batch Rice 125,000 + Sugar 2,000 = 147,000.
// Payments: legacy only, 5,000 (the 200,000 batch payment is now deleted).
// Balance = 147,000 - 5,000 = 142,000.
const afterPaidDelete = await db.Customer.withComputed(await db.Customer.get(custId));
check('balance after deleting the payment is 142000', afterPaidDelete.balance === 142000);

// ---------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------

console.log(`orders: ${assertions} assertions, ${failures} failed`);
if (failures === 0) console.log('PASS');
process.exit(failures === 0 ? 0 : 1);
