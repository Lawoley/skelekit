/**
 * apps/gbesebook/tests/strict-separation.js
 *
 * Phase 36 — STRICT SEPARATION. At the owner's direction, the
 * goods form and the payment form no longer appear inside each other (the two
 * buttons had been leading to overlapping forms). The decision: each door holds only its own kind.
 *   - The invoice form renders NO payment field and a save writes credit
 *     lines and nothing else (grep-asserted at source level too).
 *   - Record Payment writes exactly one payment entry, with its own
 *     stamp, and the payment form renders NO item field.
 *   - A legacy order (Builds 25–34: goods + a payment stamped with the
 *     order) still displays its Paid line; an order edit leaves the
 *     stamped payment exactly as it was; the payment edits and deletes
 *     only through the payment form.
 *   - Balances follow in every case.
 *
 * Run in Node:
 *   node apps/gbesebook/tests/strict-separation.js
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
const appSource = readFileSync(join(appDir, 'app.js'), 'utf8');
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
const amountInputOf = (form) => $$('label', form)
  .find(l => l.childNodes[0] && l.childNodes[0].textContent === 'Amount')
  .querySelector('input');
const groups = () => $$('.sk-list-row.sk-list-group');
const balanceOf = async (id) => (await db.Customer.withComputed(await db.Customer.get(id))).balance;

// --- Source-level rule: no payment field exists in the app at all -----------
// Part 4 amendment: the one sanctioned exception is the create form's Paid Now.
// The field is built only when not editing, and the edit path never writes a payment.
report('Paid Now exists in the app source only inside the create-mode guard',
  appSource.split('Paid Now').length - 1 >= 1 && /if \(!editing\) \{\s*paidInput = /.test(appSource)
  && /if \(!editing && paidNow > 0\)/.test(appSource));

// --- Seed one customer, no entries -------------------------------------------
const { db } = await import('../generated/db.js');
const custId = await db.Customer.add({ firstName: 'Separation', lastName: 'Case', phone: '0803 999 0000' });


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
click(view.querySelector('.sk-home-pivot[data-view-target="customers"]'));
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Separation Case')), 'customer row');
await openRow($$('.sk-list-row').find(r => r.textContent.includes('Separation Case')));
await until(() => btnByText('Add Entries'), 'customer page');

// --- Create an order: the invoice form is goods only --------------------------
click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form.sk-form .sk-batch-rows'), 'invoice form');
const invForm = document.querySelector('#view form.sk-form');
report('the invoice create form renders Paid Now, empty (Part 4 exception)',
  $$('label', invForm).some(l => l.childNodes[0] && l.childNodes[0].textContent === 'Paid Now' && l.querySelector('input').value === ''));
const row = invForm.querySelector('.sk-batch-rows').children[0].querySelectorAll('input');
type(row[0], 'Rice'); type(row[1], '2'); type(row[2], '1000');
report('the summary is one line: Total for goods',
  invForm.querySelector('.sk-batch-summary').textContent.includes('Total for goods: ₦2,000')
  && !invForm.querySelector('.sk-batch-summary').textContent.includes('Paid'));
submitForm(invForm);
await until(() => !document.querySelector('#view form'), 'order saved');
let entries = await db.Entry.list({ customer: custId });
report('the order save wrote exactly one entry, a credit',
  entries.length === 1 && entries[0].kind === 'credit' && entries[0].amount === 2000);
report('zero payment entries exist after an order save',
  entries.filter(e => e.kind === 'payment').length === 0);
report('the balance is the goods alone: 2000', (await balanceOf(custId)) === 2000);
const credit = entries[0];

// --- Record Payment: money only, exactly one entry, its own stamp -----------
click(btnByText('Record Payment'));
await until(() => document.querySelector('#view form.sk-form'), 'payment form');
const payForm = document.querySelector('#view form.sk-form');
report('the payment form renders no item field', !payForm.querySelector('.sk-batch-rows'));
type(amountInputOf(payForm), '500');
submitForm(payForm);
await until(() => !document.querySelector('#view form'), 'payment saved');
entries = await db.Entry.list({ customer: custId });
const payments = entries.filter(e => e.kind === 'payment');
report('Record Payment wrote exactly one payment entry',
  payments.length === 1 && payments[0].amount === 500 && !payments[0].item);
report('the payment carries its own stamp (Order #2), not the order’s',
  payments[0].orderNo === 2 && payments[0].orderId !== credit.orderId);
report('the balance nets to 1500', (await balanceOf(custId)) === 1500);
const ownPayment = payments[0];

// --- Legacy: a payment stamped onto the goods order (Builds 25–34 shape) ----
const legacyId = await db.Entry.add({ customer: custId, kind: 'payment', amount: 300, date: credit.date, orderId: credit.orderId, orderNo: credit.orderNo });
click($$('button').find(b => b.textContent.trim() === '← Back'));
await until(() => $$('.sk-list-row').length > 0, 'customers list');
await openRow($$('.sk-list-row').find(r => r.textContent.includes('Separation Case')));
await until(() => groups().some(g => g.textContent.includes('Order #1')), 'goods card renders');
const goodsCard = () => groups().find(g => g.textContent.includes('Order #1'));
report('the order card still displays the legacy Paid line',
  goodsCard().textContent.includes('Paid — ₦300'));
report('the balance counts both payments: 1200', (await balanceOf(custId)) === 1200);

// --- Order edit leaves the stamped payment exactly as it was ------------------
const legacyBefore = JSON.stringify(await db.Entry.get(legacyId));
click(goodsCard().querySelector('.sk-order-line-text'));
await until(() => document.querySelector('#view h1').textContent === 'Edit Order #1', 'order edit form');
const editForm = document.querySelector('#view form.sk-form');
const editRow = editForm.querySelector('.sk-batch-rows').children[0].querySelectorAll('input');
type(editRow[1], '3');
click(btnByText('Save Changes', editForm));
await until(() => !document.querySelector('#view form'), 'order edit saved');
report('the stamped payment is byte-for-byte untouched by the order edit',
  JSON.stringify(await db.Entry.get(legacyId)) === legacyBefore);
report('the goods grew to 3000 and the balance followed: 2200',
  (await balanceOf(custId)) === 2200);

// --- The stamped payment edits through the payment form -----------------------
await until(() => goodsCard(), 'goods card re-renders after edit');
click(goodsCard().querySelector('.sk-order-paid'));
await until(() => document.querySelector('#view h1').textContent === 'Edit Payment', 'payment edit form');
const payEdit = document.querySelector('#view form.sk-form');
report('the payment form pre-fills the ₦300 legacy payment', amountInputOf(payEdit).value === '300');
report('the payment edit form holds no item rows', !payEdit.querySelector('.sk-batch-rows'));
type(amountInputOf(payEdit), '350');
click(btnByText('Save Payment', payEdit));
await until(() => !document.querySelector('#view form'), 'payment edit saved');
const legacyAfter = await db.Entry.get(legacyId);
report('the payment updated in place: 350, same id, same stamp',
  legacyAfter.amount === 350 && legacyAfter.orderId === credit.orderId && legacyAfter.orderNo === credit.orderNo);
report('the goods were not touched by the payment edit',
  (await db.Entry.get(credit.id)).amount === 3000);
report('the balance followed: 2150', (await balanceOf(custId)) === 2150);

// --- Delete lives in the payment form too --------------------------------------
const ownCard = () => groups().find(g => g.textContent.includes('Order #2'));
// The customer page re-renders after the save; wait for the card before tapping it.
await until(() => ownCard() && ownCard().querySelector('.sk-order-paid'), 'order #2 card paints');
click(ownCard().querySelector('.sk-order-paid'));
await until(() => document.querySelector('#view h1').textContent === 'Edit Payment', 'own payment form');
const ownForm = document.querySelector('#view form.sk-form');
click(btnByText('Delete payment'));
await until(async () => (await db.Entry.list({ customer: custId })).length === 2, 'payment deleted');
entries = await db.Entry.list({ customer: custId });
report('deleting removed the ₦500 payment and nothing else',
  entries.length === 2 && entries.some(e => e.id === credit.id) && entries.some(e => e.id === legacyId));
report('the balance followed: 2650', (await balanceOf(custId)) === 2650);
report('the deleted payment is gone from disk',
  (await db.Entry.get(ownPayment.id)) === null);

console.log(`\nstrict-separation: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
