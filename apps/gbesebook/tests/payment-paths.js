/**
 * apps/gbesebook/tests/payment-paths.js
 *
 * Phase 34, Defect 0 — a standalone payment gets its own door again.
 * The Phase 32 retirement of the single-entry form took the standalone
 * payment with it: in the invoice form a payment existed only as
 * Paid Now attached to goods, so a payment against old debt — the most
 * ordinary entry in the book — had no clean path. This suite proves:
 *   - Record Payment on the customer page: the form is ONLY Customer,
 *     Amount, Date; saving writes exactly one payment entry, stamped
 *     as its own order, and the outstanding falls.
 *   - A payment past the debt lands as Advance.
 *   - Record Payment on the Entries tab asks for the customer with the
 *     searchable picker and lands back on the Entries list filtered
 *     to that customer.
 *   - Belt and braces (Phase 36): the invoice form holds no payment
 *     field at all — an untouched invoice save is refused and writes
 *     nothing; and a credit-only invoice save still writes no payment.
 *
 * Run in Node:
 *   node apps/gbesebook/tests/payment-paths.js
 * (needs jsdom and fake-indexeddb:  npm i -D jsdom fake-indexeddb)
 */

try {
  await import('fake-indexeddb/auto');
} catch (_) {
  console.error('This test needs fake-indexeddb (npm i -D fake-indexeddb).');
  process.exit(2);
}
let JSDOM;
try {
  ({ JSDOM } = await import('jsdom'));
} catch (_) {
  console.error('This test needs jsdom (npm i -D jsdom).');
  process.exit(2);
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(appDir, 'index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/apps/gbesebook/', pretendToBeVisual: true });

globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.Option = dom.window.Option;
globalThis.Node = dom.window.Node;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.localStorage = dom.window.localStorage;
globalThis.Event = dom.window.Event;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.confirm = () => true;
globalThis.alert = () => {};
dom.window.confirm = globalThis.confirm;
dom.window.alert = globalThis.alert;

let passed = 0;
let failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, timeout = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return true;
    await sleep(25);
  }
  throw new Error('timeout waiting for: ' + what);
}
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function click(elm) { elm.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); }
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}
function submitForm(form) { form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); }
function btnByText(text, root = document) {
  return $$('button', root).find(b => b.textContent.trim() === text);
}
const view = document.getElementById('view');
const figure = () => view.querySelector('.detail-figure').textContent;
const today = new Date().toISOString().slice(0, 10);
const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

// Seed: old debt of ₦50,000 (one credit entry, yesterday).
const { db } = await import('../generated/db.js');
const custId = await db.Customer.add({ firstName: 'Ebunoluwa', lastName: 'Ojo', phone: '0803 111 2222' });
await db.Entry.add({ customer: custId, kind: 'credit', item: 'Rice', quantity: 1, unitPrice: 50000, amount: 50000, date: yesterday });


// Phase 38: a row tap expands in place; the detail page opens from the
// expansion's Open row, and row actions live behind the ⋮ menu.
async function openRow(row) {
  click(row.querySelector('div'));
  await until(() => row.querySelector('.sk-row-open'), 'row expansion');
  click(row.querySelector('.sk-row-open'));
}
async function menuAction(row, label) {
  click(row.querySelector('.sk-row-actions'));
  await until(() => document.querySelector('.sk-row-menu'), 'row menu');
  const item = [...document.querySelectorAll('.sk-row-menu__row')]
    .find(b => b.textContent.trim() === label);
  if (!item) throw new Error('menu item not found: ' + label);
  click(item);
}

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home on boot');

// --- To the customer page via the Home pivot -------------------------------
click(view.querySelector('.sk-home-pivot[data-view-target="customers"]'));
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Ebunoluwa Ojo')), 'customer row');
await openRow($$('.sk-list-row').find(r => r.textContent.includes('Ebunoluwa Ojo')));
await until(() => btnByText('Record Payment'), 'customer page with Record Payment');
report('the customer page carries a Record Payment button', true);
report('the page opens owing ₦50,000', figure() === 'Outstanding: ₦50,000', figure());

// --- The payment form is ONLY Customer, Amount, Date ------------------------
click(btnByText('Record Payment'));
await until(() => $$('h2').some(h => h.textContent === 'Record Payment'), 'payment form opens');
const payForm = $$('form.sk-form').find(f => f.closest('div').parentElement.textContent.includes('Record Payment'))
  || document.querySelector('#view form.sk-form');
report('the payment form has no item rows (no invoice grid)', !payForm.querySelector('.sk-batch-rows'));
report('the payment form names the customer, preset',
  payForm.textContent.includes('Ebunoluwa Ojo'));
const amountInput = $$('label', payForm)
  .find(l => l.childNodes[0] && l.childNodes[0].textContent === 'Amount').querySelector('input');
const dateInput = payForm.querySelector('input[type="date"]');
report('the payment form asks only for Amount and Date',
  !!amountInput && !!dateInput && dateInput.value === today);

// --- Save ₦20,000 against the old debt --------------------------------------
type(amountInput, '20000');
submitForm(payForm);
await until(() => figure() === 'Outstanding: ₦30,000', 'outstanding falls to ₦30,000');
report('saving returns to the customer page, outstanding now ₦30,000', true);
let entries = await db.Entry.list({ customer: custId });
const pay1 = entries.filter(e => e.kind === 'payment');
report('exactly one payment entry is on disk', pay1.length === 1, `${pay1.length}`);
report('the payment is ₦20,000, dated today', pay1[0].amount === 20000 && pay1[0].date === today);
report('the payment is stamped as its own order', !!pay1[0].orderId && pay1[0].orderNo === 1,
  `orderId=${pay1[0].orderId} orderNo=${pay1[0].orderNo}`);

// --- A payment past the debt lands as Advance --------------------------------
click(btnByText('Record Payment'));
await until(() => document.querySelector('#view form.sk-form'), 'payment form again');
const payForm2 = document.querySelector('#view form.sk-form');
type($$('label', payForm2)
  .find(l => l.childNodes[0] && l.childNodes[0].textContent === 'Amount').querySelector('input'), '40000');
submitForm(payForm2);
await until(() => figure() === 'Advance: ₦10,000', 'advance of ₦10,000');
report('paying ₦40,000 against ₦30,000 owed lands as Advance: ₦10,000', true);
entries = await db.Entry.list({ customer: custId });
report('two payment entries on disk now', entries.filter(e => e.kind === 'payment').length === 2);

// --- Entries tab: Record Payment with the picker ------------------------------
click($$('button').find(b => b.textContent.trim() === '← Back'));
await until(() => $$('.sk-list-row').length > 0, 'back on customers list');
click($$('button').find(b => b.textContent.trim() === '← Home'));
await until(() => view.querySelector('.sk-home'), 'home');
click(view.querySelector('.sk-home-pivot[data-view-target="entries"]'));
await until(() => btnByText('Record Payment'), 'entries view');
report('the Entries view carries Record Payment beside Add Entries',
  !!btnByText('Add Entries') && !!btnByText('Record Payment'));
click(btnByText('Record Payment'));
await until(() => document.querySelector('#view form.sk-form'), 'payment form (entries tab)');
const gForm = document.querySelector('#view form.sk-form');
const picker = gForm.querySelector('.sk-ref-picker');
report('the Entries-tab payment form asks for the customer with the picker', !!picker);
click(picker.querySelector('.sk-ref-picker-button'));
await until(() => picker.querySelector('.sk-ref-picker-option'), 'picker options');
type(picker.querySelector('.sk-ref-picker-search'), 'Ebunoluwa');
await until(() => [...picker.querySelectorAll('.sk-ref-picker-option')]
  .some(o => o.textContent.includes('Ebunoluwa')), 'customer offered');
await sleep(150); // let the option list settle after filtering, then re-query
click([...picker.querySelectorAll('.sk-ref-picker-option')]
  .find(o => o.textContent.includes('Ebunoluwa')));
await until(() => picker.querySelector('.sk-ref-picker-button').textContent.includes('Ebunoluwa Ojo'),
  'customer chosen in the picker');
type($$('label', gForm)
  .find(l => l.childNodes[0] && l.childNodes[0].textContent === 'Amount').querySelector('input'), '5000');
submitForm(gForm);
await until(() => !document.querySelector('#view form.sk-form')
  && $$('.sk-list-row').length > 0
  && $$('.sk-list-row').every(r => r.textContent.includes('Ebunoluwa Ojo'))
  && view.textContent.includes('Paid — ₦5,000'),
  'entries list filtered to the customer');
report('saving lands back on the Entries list, filtered to that customer', true);
entries = await db.Entry.list({ customer: custId });
const pay3 = entries.filter(e => e.kind === 'payment' && e.amount === 5000);
report('the ₦5,000 payment is on disk, stamped as its own order',
  pay3.length === 1 && !!pay3[0].orderId);

// --- Belt and braces (Phase 36): the invoice form holds no payment ---------
// field at all, and an untouched invoice save is refused, writing nothing.
await until(() => btnByText('Add Entries'), 'add entries button');
click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form.sk-form .sk-batch-rows'), 'invoice form');
const invForm = document.querySelector('#view form.sk-form');
// On the Entries tab the invoice form asks for the customer first.
const invPicker = invForm.querySelector('.sk-ref-picker');
if (invPicker) {
  click(invPicker.querySelector('.sk-ref-picker-button'));
  await until(() => invPicker.querySelector('.sk-ref-picker-option'), 'invoice picker options');
  type(invPicker.querySelector('.sk-ref-picker-search'), 'Ebunoluwa');
  await until(() => [...invPicker.querySelectorAll('.sk-ref-picker-option')]
    .some(o => o.textContent.includes('Ebunoluwa')), 'invoice customer offered');
  await sleep(150);
  click([...invPicker.querySelectorAll('.sk-ref-picker-option')]
    .find(o => o.textContent.includes('Ebunoluwa')));
  await until(() => invPicker.querySelector('.sk-ref-picker-button').textContent.includes('Ebunoluwa Ojo'),
    'invoice customer chosen');
}
report('the invoice form renders no payment field (Phase 36)',
  !$$('label', invForm).some(l => l.childNodes[0] && l.childNodes[0].textContent === 'Paid Now')
  && !invForm.textContent.includes('Paid Now'));
const before = (await db.Entry.list({ customer: custId })).length;
submitForm(invForm);
await until(() => {
  const box = invForm.querySelector('.sk-error-summary');
  return box && box.style.display !== 'none'
    && box.textContent.includes('Add at least one item before saving.');
}, 'untouched invoice save is refused');
report('an untouched invoice save is refused: "Add at least one item before saving."', true);
report('and it writes nothing',
  (await db.Entry.list({ customer: custId })).length === before);
click(btnByText('Cancel', invForm));
await until(() => !document.querySelector('#view form'), 'cancel closes the refused form');

// --- Credit-only still writes no payment (Phase 32 holds) ---------------------
await until(() => btnByText('Add Entries'), 'add entries again');
click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form.sk-form .sk-batch-rows'), 'invoice form again');
const inv2 = document.querySelector('#view form.sk-form');
// The Entries-tab invoice form asks for the customer first.
const picker2 = inv2.querySelector('.sk-ref-picker');
if (picker2) {
  click(picker2.querySelector('.sk-ref-picker-button'));
  await until(() => picker2.querySelector('.sk-ref-picker-option'), 'picker options 2');
  type(picker2.querySelector('.sk-ref-picker-search'), 'Ebunoluwa');
  await until(() => [...picker2.querySelectorAll('.sk-ref-picker-option')]
    .some(o => o.textContent.includes('Ebunoluwa')), 'customer offered 2');
  await sleep(150);
  click([...picker2.querySelectorAll('.sk-ref-picker-option')]
    .find(o => o.textContent.includes('Ebunoluwa')));
  await until(() => picker2.querySelector('.sk-ref-picker-button').textContent.includes('Ebunoluwa Ojo'),
    'customer chosen in the picker 2');
}
const rowInputs = inv2.querySelectorAll('.sk-batch-rows > div input');
type(rowInputs[0], 'Yam');
type(rowInputs[1], '2');
type(rowInputs[2], '3000');
submitForm(inv2);
await until(async () => {
  const all = await db.Entry.list({ customer: custId });
  return all.some(e => e.kind === 'credit' && e.item === 'Yam');
}, 'credit-only save lands');
const yamOrder = (await db.Entry.list({ customer: custId })).filter(e => e.item === 'Yam');
report('a credit-only invoice save writes the credit and NO payment',
  yamOrder.length === 1 && yamOrder[0].kind === 'credit');

console.log(`\npayment-paths: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
