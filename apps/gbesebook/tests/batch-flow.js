/**
 * apps/gbesebook/tests/batch-flow.js
 *
 * Phase 15 — batch entry flow + single-form amount derivation.
 * Boots the REAL GbeseBook UI (apps/gbesebook/app.js) in jsdom over
 * fake-indexeddb and drives it with clicks and typing:
 *   - "Add Entries" on a customer: two item rows + an empty extra row +
 *     a part-payment save as 2 credit entries (amount = quantity ×
 *     unitPrice) + 1 payment entry, and the balance nets correctly.
 *   - An incomplete row is refused with a row-named message and
 *     creates nothing; an empty save is refused too.
 *   - The single entry form derives Amount from Quantity × Unit Price
 *     and hides Item/Quantity/Unit Price for payments.
 *
 * Run in Node (from the repo root):
 *   node apps/gbesebook/tests/batch-flow.js
 * (dev deps must be installed:  npm i -D fake-indexeddb jsdom)
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// ---------------------------------------------------------------------------
// Dependencies
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// DOM + globals (the app module expects a browser environment)
// ---------------------------------------------------------------------------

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
// Dexie may look for IndexedDB on the window object too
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
// Tiny assertion + driving helpers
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
const today = () => new Date().toISOString().slice(0, 10);
const viewText = () => document.getElementById('view').textContent;

// ---------------------------------------------------------------------------
// Seed one customer, then boot the real app
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const custId = await db.Customer.add({ fullName: 'Adaeze Obi', phone: '0803 000 0000' });
check('seed customer created', Number.isInteger(custId));

await import('../app.js');

// ---------------------------------------------------------------------------
// A — batch flow: two items + empty row + part-payment
// ---------------------------------------------------------------------------

await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Adaeze Obi')),
  'customers list renders the seeded customer');
const row = $$('.sk-list-row').find(r => r.textContent.includes('Adaeze Obi'));
click(row.querySelector('div')); // inner tap target opens the detail view

await until(() => btnByText('Add Entries') && viewText().includes('Balance:'),
  'customer detail view renders');
check('detail shows zero balance', viewText().includes('Balance: ₦0'));
check('Add Entries button present', !!btnByText('Add Entries'));

click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form'), 'batch form opens');
const batchForm = document.querySelector('#view form');
check('batch heading names the customer',
  batchForm.parentElement.textContent.includes('Add Entries — Adaeze Obi'));

const rowsHolder = batchForm.querySelector('.sk-batch-rows');
check('batch starts with one item row', rowsHolder.children.length === 1);
const dateInput = batchForm.querySelector('input[type="date"]');
check('batch date pre-filled with today', dateInput.value === today());

function rowInputs(root) { return root.querySelectorAll('input'); }
function rowTotal(root) { return root.querySelector('span.money').textContent; }
function summaryValue(label) {
  const line = $$('div', batchForm).find(d =>
    d.childNodes.length > 0 && d.childNodes[0].nodeType === 3 &&
    d.childNodes[0].textContent.startsWith(label));
  return line ? line.querySelector('span.money').textContent : null;
}

// Row 1: 3 × Bags of Rice @ 50,000
let inputs = rowInputs(rowsHolder.children[0]);
type(inputs[0], 'Bags of Rice');
type(inputs[1], '3');
type(inputs[2], '50000');
check('row 1 line total is ₦150,000', rowTotal(rowsHolder.children[0]) === '₦150,000');
check('summary goods total is ₦150,000', summaryValue('Total for goods: ') === '₦150,000');

// Row 2 via Add Another Item: 2 × Cartons of Oil @ 30,000
click(btnByText('+ Add Item', batchForm));
check('second row added', rowsHolder.children.length === 2);
inputs = rowInputs(rowsHolder.children[1]);
type(inputs[0], 'Cartons of Oil');
type(inputs[1], '2');
type(inputs[2], '30000');
check('summary goods total is ₦210,000', summaryValue('Total for goods: ') === '₦210,000');

// Row 3: added but left completely empty — must be ignored
click(btnByText('+ Add Item', batchForm));
check('third (empty) row added', rowsHolder.children.length === 3);

// Paid Now: 60,000
const paidInput = $$('label', batchForm)
  .find(l => l.childNodes[0] && l.childNodes[0].textContent === 'Paid Now')
  .querySelector('input');
type(paidInput, '60000');
check('summary paid now is ₦60,000', summaryValue('Paid Now: ') === '₦60,000');
check('summary added to owed is ₦150,000', summaryValue("Added to What's Owed: ") === '₦150,000');

submitForm(batchForm);
await until(() => !document.querySelector('#view form') && viewText().includes('Balance: ₦150,000'),
  'save returns to the detail view with the net balance');
check('balance after batch save is ₦150,000', viewText().includes('Balance: ₦150,000'));
check('detail list shows the quantity format',
  viewText().includes('3 × Bags of Rice @ ₦50,000'));

let entries = await db.Entry.list({ customer: custId });
check('batch created exactly 3 entries', entries.length === 3);
const rice = entries.find(e => e.item === 'Bags of Rice');
check('rice entry is a credit of 3 × 50000 = 150000',
  !!rice && rice.kind === 'credit' && rice.quantity === 3 &&
  rice.unitPrice === 50000 && rice.amount === 150000 && rice.date === today());
const oil = entries.find(e => e.item === 'Cartons of Oil');
check('oil entry is a credit of 2 × 30000 = 60000',
  !!oil && oil.kind === 'credit' && oil.quantity === 2 &&
  oil.unitPrice === 30000 && oil.amount === 60000);
const pay = entries.find(e => e.kind === 'payment');
check('payment entry is 60000 with no item or quantity',
  !!pay && pay.amount === 60000 && pay.item === undefined && pay.quantity === undefined);
const enriched = await db.Customer.withComputed(await db.Customer.get(custId));
check('computed balance nets to 150000', enriched.balance === 150000);

// ---------------------------------------------------------------------------
// B — incomplete row is refused and creates nothing
// ---------------------------------------------------------------------------

click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form'), 'batch form reopens');
const form2 = document.querySelector('#view form');
const form2Rows = form2.querySelector('.sk-batch-rows');
type(rowInputs(form2Rows.children[0])[0], 'Sugar'); // item only — no qty/price
submitForm(form2);
await until(() => {
  const box = form2.querySelector('.sk-error-summary');
  return box && box.style.display !== 'none' && box.textContent.includes('Row 1');
}, 'row-named refusal appears');
check('incomplete row refused with a Row 1 message', true);
entries = await db.Entry.list({ customer: custId });
check('refused batch created nothing', entries.length === 3);
click(btnByText('Cancel', form2));
await until(() => !document.querySelector('#view form'), 'cancel closes the batch form');
check('cancel returns without changes', viewText().includes('Balance: ₦150,000'));

// ---------------------------------------------------------------------------
// C — empty save is refused
// ---------------------------------------------------------------------------

click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form'), 'batch form opens a third time');
const form3 = document.querySelector('#view form');
submitForm(form3);
await until(() => {
  const box = form3.querySelector('.sk-error-summary');
  return box && box.style.display !== 'none' && box.textContent.includes('at least one item');
}, 'empty-save refusal appears');
check('empty save refused', true);
entries = await db.Entry.list({ customer: custId });
check('empty save created nothing', entries.length === 3);
click(btnByText('Cancel', form3));

// ---------------------------------------------------------------------------
// D — single entry form: derivation + payment hides quantity fields
// ---------------------------------------------------------------------------

const entriesTab = document.querySelector('.tabbar__btn[data-view="entries"]');
click(entriesTab);
await until(() => btnByText('Add entry'), 'entries view renders');
click(btnByText('Add entry'));
await until(() => document.querySelector('#view form'), 'single entry form opens');
const singleForm = document.querySelector('#view form');

const custPicker = singleForm.querySelector('[data-field="customer"] .sk-ref-picker');
click(custPicker.querySelector('.sk-ref-picker-button'));
await until(() => custPicker.querySelector('.sk-ref-picker-option'), 'customer options load');
click([...custPicker.querySelectorAll('.sk-ref-picker-option')].find(b => b.dataset.id === String(custId)));
check('customer picker holds the chosen customer', custPicker.value === String(custId));
const kindSelect = singleForm.querySelector('[data-field="kind"] select');
change(kindSelect, 'credit');

const qtyWrap = singleForm.querySelector('[data-field="quantity"]');
const priceWrap = singleForm.querySelector('[data-field="unitPrice"]');
const itemWrap = singleForm.querySelector('[data-field="item"]');
const qtyInput = qtyWrap.querySelector('input');
const priceInput = priceWrap.querySelector('input');
const amountInput = singleForm.querySelector('[data-field="amount"] input');
check('quantity field visible for credit', qtyWrap.style.display !== 'none');
type(qtyInput, '4');
check('amount not derived from quantity alone', amountInput.value === '');
type(priceInput, '250');
check('amount derived as 4 × 250 = 1000', amountInput.value === '1000');
type(qtyInput, '5');
check('amount follows quantity change: 5 × 250 = 1250', amountInput.value === '1250');

change(kindSelect, 'payment');
check('payment hides item', itemWrap.style.display === 'none');
check('payment hides quantity', qtyWrap.style.display === 'none');
check('payment hides unit price', priceWrap.style.display === 'none');
change(kindSelect, 'credit');
check('credit shows quantity again', qtyWrap.style.display !== 'none');

// ---------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------

console.log(`batch-flow: ${assertions} assertions, ${failures} failed`);
if (failures === 0) console.log('PASS');
process.exit(failures === 0 ? 0 : 1);
