/**
 * apps/gbesebook/tests/form-polish.js
 *
 * On-blur inline validation (kit form + batch form) and forgiving number
 * entry (commas stripped) in both forms.
 *
 * Run: node apps/gbesebook/tests/form-polish.js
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
const rowTitles = () => $$('.sk-list-row .sk-row-title').map(t => t.textContent.trim());

const { db } = await import('../generated/db.js');
const custId = await db.Customer.add({ firstName: 'Form', lastName: 'Tester', phone: '0803 000 1111' });

// Phase 38: a row tap expands in place; the detail page opens from the
// expansion's Open row.
async function openRow(row) {
  click(row.querySelector('div'));
  await until(() => row.querySelector('.sk-row-open'), 'row expansion');
  click(row.querySelector('.sk-row-open'));
}

await import('../app.js');
// Phase 32: the app boots to Home now — settle there, then open the list.
await until(() => document.querySelector('.sk-home'), 'home on boot');
await tab('customers');
await until(() => rowTitles().length === 1, 'customers list renders');

// --- Blur validation (kit form)
click(btnByText('Add Customer'));
await until(() => document.querySelector('#view form'), 'add customer form');
{
  const form = document.querySelector('#view form');
  type(form.querySelector('[data-field="firstName"] input'), 'Test');
  type(form.querySelector('[data-field="lastName"] input'), 'Person');
  const wrap = form.querySelector('[data-field="phone"]');
  const phone = wrap.querySelector('input');
  phone.dispatchEvent(new window.Event('blur'));
  const err = wrap.querySelector('.sk-field-error');
  check('blur on empty phone shows an error before submit', !!err);
  check('error text is "Phone" is required', !!err && err.textContent.trim() === '"Phone" is required');
  type(phone, '0803 111 2222');
  check('typing a valid phone clears the error', !wrap.querySelector('.sk-field-error'));
}

// --- Notes carries (optional); required fields stay unmarked (Phase 24)
{
  const form = document.querySelector('#view form');
  const notesLabel = form.querySelector('[data-field="notes"] label');
  check('Notes label reads Notes with the (optional) suffix',
    !!notesLabel && notesLabel.textContent.includes('Notes')
    && notesLabel.textContent.includes('(optional)'));
  const suffix = notesLabel ? notesLabel.querySelector('span') : null;
  check('the (optional) suffix is a muted span inside the label',
    !!suffix && suffix.textContent.includes('(optional)'));
  const nameLabel = form.querySelector('[data-field="firstName"] label');
  const phoneLabel = form.querySelector('[data-field="phone"] label');
  check('required fields stay unmarked',
    !!nameLabel && !nameLabel.textContent.includes('(optional)')
    && !!phoneLabel && !phoneLabel.textContent.includes('(optional)'));
}

// --- Forgiving numbers: the invoice form creates AND edits (Phase 32:
// one form both ways, so its forgiving parser is exercised on both paths)
async function openDetail() {
  await tab('customers');
  await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Form Tester')), 'row');
  await openRow($$('.sk-list-row').find(r => r.textContent.includes('Form Tester')));
  await until(() => btnByText('Add Entries'), 'detail');
}
await openDetail();
click(btnByText('Add Entries'));
await until(() => document.querySelector('.sk-batch-rows > div'), 'batch form');
{
  const row = document.querySelector('.sk-batch-rows > div');
  const [item, qty, price] = $$('input', row);
  type(item, 'Rice');
  type(qty, '1');
  type(price, '5,000');
  click(btnByText('Save Entries'));
  for (let i = 0; i < 200 && (await db.Entry.list()).length < 1; i++) await new Promise(r => setTimeout(r, 25));
  const rows = await db.Entry.list();
  check('stored amount is the number 5000', rows[0].amount === 5000 && typeof rows[0].amount === 'number');
}
await openDetail();
click($$('.sk-order-line-text')[0]);
await until(() => document.querySelector('#view .sk-batch-rows'), 'order edit form');
{
  const form = document.querySelector('#view form');
  const custPicker = form.querySelector('.sk-ref-picker');
  check('Customer picker shows the entry’s customer', String(custPicker.value) === String(custId));
  await until(() => custPicker.querySelector('.sk-ref-picker-button').textContent.includes('Form Tester'), 'picker shows the customer name');
  check('picker button shows the customer name', custPicker.querySelector('.sk-ref-picker-button').textContent.includes('Form Tester'));
  check('the customer picker is locked in edit mode',
    custPicker.querySelector('.sk-ref-picker-button').disabled === true);
  const editRow = form.querySelector('.sk-batch-rows > div');
  const [eItem, eQty, ePrice] = $$('input', editRow);
  check('the line pre-fills in the edit form',
    eItem.value === 'Rice' && eQty.value === '1' && ePrice.value === '5000');
  type(ePrice, '7,500');
  click(btnByText('Save Changes', form));
  for (let i = 0; i < 200; i++) {
    const r = await db.Entry.list();
    if (r.length && r[0].amount === 7500) break;
    await new Promise(r2 => setTimeout(r2, 25));
  }
  const rows = await db.Entry.list();
  check('edit form stores the forgiving number 7500', rows[0].amount === 7500);
}

// --- Batch form
await openDetail();
click(btnByText('Add Entries'));
await until(() => document.querySelector('.sk-batch-row-error'), 'batch form');
{
  const row = document.querySelector('.sk-batch-rows > div');
  const [item, qty, price] = $$('input', row);
  type(item, 'Rice');
  type(qty, '2');
  type(price, '2,500');
  check('line total shows 5,000', row.textContent.includes('5,000'));
  type(qty, '0');
  qty.dispatchEvent(new window.Event('blur'));
  const errEl = row.querySelector('.sk-batch-row-error');
  check('blur with quantity 0 shows the row error',
    errEl.textContent.includes('Quantity must be a whole number above 0'));
  type(qty, '2');
  check('typing a valid quantity clears the row error', errEl.textContent === '');
}

console.log(`form-polish (gbesebook): ${assertions} assertions, ${failures} failed`);
if (failures === 0) console.log('PASS');
process.exit(failures === 0 ? 0 : 1);
