/**
 * apps/gbesebook/tests/orders.js
 *
 * Phase 25 — orders: one purchase, one card, one ID.
 * Boots the REAL GbeseBook UI in jsdom over fake-indexeddb:
 *   - Entries saved before orders existed (no orderId) render as single
 *     cards, exactly as before — no "Order #" anywhere.
 *   - One batch save (Rice 5 × ₦25,000 + Beans 5 × ₦50,000) renders as
 *     ONE card headed "Order #1" with both item lines and the goods
 *     total. Phase 36: the invoice form writes goods only — a payment
 *     stamped on the order (the Builds 25–34 legacy shape, seeded here
 *     directly) still displays its Paid line on the card.
 *   - Colour restraint: only the kind word carries colour; the item
 *     detail (single card and grouped line alike) carries none.
 *   - Phase 26: grouped cards carry no Delete buttons and start
 *     collapsed (header, total and Paid summary visible; item lines
 *     hidden until the header is tapped); single cards keep their
 *     Delete button.
 *   - Deleting one line of a grouped order (by removing its row in the
 *     order's edit form) leaves the other line and the balance correct.
 *   - A one-row invoice save is stamped as the next order (Order #2)
 *     and renders as its own order card.
 *   - Phase 32: adding and editing are the same form. Opening any entry
 *     — a line in an order card, the card's Edit action, a single row —
 *     opens its whole ORDER in the invoice form: every line pre-filled
 *     and fully editable (name, quantity, price), the customer locked.
 *     Saving updates the order in place under the same stamp; a legacy
 *     entry gains the next stamp on save.
 *   - Phase 36 (strict separation): the invoice form renders NO payment
 *     field and never writes, updates or deletes a payment — an order
 *     edit leaves a stamped payment exactly as it was, and Delete Order
 *     / the warned clear-everything save remove the order's GOODS only.
 *     Opening a payment (the Paid line, a payment row) opens the
 *     payment form instead: amount pre-filled, Save updates in place,
 *     Delete payment removes it. A credit-only save writes no payment.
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
const viewText = () => document.getElementById('view').textContent;

// ---------------------------------------------------------------------------
// Seed — one customer with two legacy entries (no orderId, pre-Phase-25)
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const custId = await db.Customer.add({ firstName: 'Ebunoluwa', lastName: 'Ojo', phone: '0807 000 0000' });
await db.Entry.add({ customer: custId, kind: 'credit', item: 'Rice', amount: 20000, date: '2026-11-20' });
await db.Entry.add({ customer: custId, kind: 'payment', amount: 5000, date: '2026-11-21' });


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

// ---------------------------------------------------------------------------
// A — legacy entries render as single cards, and colour is restrained
// ---------------------------------------------------------------------------

await tab('entries');
await until(() => $$('.sk-list-row').length === 2, 'legacy entries render');
check('legacy entries render as single cards, not order groups',
  $$('.sk-list-row.sk-list-group').length === 0);
check('no Order reference appears for legacy entries', !viewText().includes('Order #'));
const legacyCredit = $$('.sk-list-row').find(r => r.textContent.includes('Rice'));
const kindEl = legacyCredit.querySelector('.sk-entry-kind');
check('the kind word carries the credit colour',
  !!kindEl && kindEl.classList.contains('sk-kind--credit'));
const detailEl = legacyCredit.querySelector('.sk-entry-detail');
check('the item detail carries no colour',
  !!detailEl && detailEl.style.color === '' && detailEl.textContent === 'Rice');
check('single cards carry a ⋮ menu and no inline Delete (Phase 38)',
  !!legacyCredit.querySelector('.sk-row-actions') && !legacyCredit.querySelector('.sk-row-delete'));

// ---------------------------------------------------------------------------
// B — one batch save becomes Order #1, one card
// ---------------------------------------------------------------------------

await tab('customers');
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Ebunoluwa Ojo')),
  'customers list renders');
await openRow($$('.sk-list-row').find(r => r.textContent.includes('Ebunoluwa Ojo')));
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
check('the invoice create form renders an empty optional Paid Now field (Part 4; edit forms still hold none)',
  $$('label', batchForm).some(l => l.childNodes[0] && l.childNodes[0].textContent === 'Paid Now' && l.querySelector('input').value === ''));
submitForm(batchForm);
await until(() => !document.querySelector('#view form')
  && $$('.sk-list-row.sk-list-group').length === 1, 'the save renders as one order card');
let card = $$('.sk-list-row.sk-list-group')[0];
const cardText = card.textContent;
check('the batch save is headed Order #1 (legacy entries do not count)', cardText.includes('Order #1'));
check('the card lists the Rice line with its total', cardText.includes('5 × Rice @ ₦25,000 — ₦125,000'));
check('the card lists the Beans line with its total', cardText.includes('5 × Beans @ ₦50,000 — ₦250,000'));
check('the card shows no Paid line — the save wrote goods only', !cardText.includes('Paid'));
check('the card totals the goods at ₦375,000', cardText.includes('Total for goods: ₦375,000'));
check('the legacy singles are still listed beside the order card',
  $$('.sk-list-row').length === 3);
// Phase 36 legacy shape: Builds 25–34 could stamp a payment onto the order.
// Seed one directly, as those builds wrote it; the card must still display
// it, and the order's edits must never touch it (sections C, F, G).
const storedB = await db.Entry.list({ customer: custId });
const bOrder = storedB.find(e => e.orderId);
check('the batch save wrote exactly two entries, both credit, no payment',
  storedB.filter(e => e.orderId).length === 2
  && storedB.filter(e => e.orderId).every(e => e.kind === 'credit'));
await db.Entry.add({ customer: custId, kind: 'payment', amount: 200000, date: bOrder.date, orderId: bOrder.orderId, orderNo: bOrder.orderNo });
await tab('customers');
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Ebunoluwa Ojo')),
  'customers list returns');
await openRow($$('.sk-list-row').find(r => r.textContent.includes('Ebunoluwa Ojo')));
await until(() => $$('.sk-list-row.sk-list-group').length === 1, 'the order card renders with its legacy payment');
card = $$('.sk-list-row.sk-list-group')[0];
check('the card shows the legacy Paid line', card.textContent.includes('Paid — ₦200,000'));
const beansLine = $$('.sk-order-line-text', card).find(t => t.textContent.includes('Beans'));
check('a grouped item line carries no colour', !!beansLine && beansLine.style.color === '');
let stored = await db.Entry.list({ customer: custId });
const orderEntries = stored.filter(e => e.orderId);
check('the three saved entries share one orderId and orderNo 1',
  orderEntries.length === 3 && new Set(orderEntries.map(e => e.orderId)).size === 1
  && orderEntries.every(e => e.orderNo === 1));

check('the grouped card carries no Delete buttons at all — only its ⋮ menu button (Phase 38)',
  $$('button', card).every(btn => btn.classList.contains('sk-row-actions')));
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
// C — removing one line of the order (in its edit form) leaves the rest
// ---------------------------------------------------------------------------

// Open the card, tap the Beans line: the whole order opens for editing.
// Remove the Beans row there and save — only Beans goes.
click(card.querySelector('.sk-order-head'));
const beansLineEl = $$('.sk-order-line', card).find(l => l.textContent.includes('Beans'));
click(beansLineEl.querySelector('.sk-order-line-text'));
await until(() => document.querySelector('#view form')
  && document.querySelector('#view h1').textContent === 'Edit Order #1',
  'the order opens in the invoice edit form, headed Edit Order #1');
const cForm = document.querySelector('#view form');
check('the edit form is the invoice form (batch rows present)',
  !!cForm.querySelector('.sk-batch-rows'));
const cRows = $$('.sk-batch-rows > div', cForm);
check('both item lines are pre-filled as rows', cRows.length === 2);
check('the edit form renders no payment field (Phase 36)',
  !$$('label', cForm).some(l => l.childNodes[0] && l.childNodes[0].textContent === 'Paid Now'));
const cPayBefore = (await db.Entry.list({ customer: custId }))
  .find(e => e.kind === 'payment' && e.orderId);
const cBeansRow = cRows.find(r => $$('input', r)[0].value === 'Beans');
click($$('button', cBeansRow).find(b => b.textContent.trim() === '✕'));
click(btnByText('Save Changes', cForm));
await until(() => {
  const g = $$('.sk-list-row.sk-list-group')[0];
  return g && !g.textContent.includes('Beans') && g.textContent.includes('Rice');
}, 'back on the list, the Beans line is gone and the order card remains');
check('the order card keeps the Rice line and the Paid line',
  $$('.sk-list-row.sk-list-group')[0].textContent.includes('Paid — ₦200,000'));
stored = await db.Entry.list({ customer: custId });
check('two entries remain in the order after the line delete (the credit and the payment)',
  stored.filter(e => e.orderId).length === 2
  && stored.filter(e => e.orderId).some(e => e.kind === 'credit')
  && stored.filter(e => e.orderId).some(e => e.kind === 'payment'));
const cPayAfter = stored.find(e => e.id === cPayBefore.id);
check('the order edit left the stamped payment exactly as it was',
  !!cPayAfter && cPayAfter.amount === 200000 && cPayAfter.date === cPayBefore.date
  && cPayAfter.orderId === cPayBefore.orderId && cPayAfter.orderNo === cPayBefore.orderNo);
const afterDelete = await db.Customer.withComputed(await db.Customer.get(custId));
check('balance after the line delete is -60000 (advance)',
  afterDelete.balance === -60000);

// ---------------------------------------------------------------------------
// D — a one-row invoice save stamps the next order (Order #2)
// (Phase 31: the invoice form is the only create path; one row is one line)
// ---------------------------------------------------------------------------

await tab('customers');
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Ebunoluwa Ojo')),
  'customers list returns');
await openRow($$('.sk-list-row').find(r => r.textContent.includes('Ebunoluwa Ojo')));
await until(() => btnByText('Add Entries'), 'customer detail renders');

click(btnByText('Add Entries'));
await until(() => document.querySelector('.sk-batch-rows > div'), 'invoice form opens');
const brow = document.querySelector('.sk-batch-rows > div');
const [bItem, bQty, bPrice] = $$('input', brow);
type(bItem, 'Sugar');
type(bQty, '2');
type(bPrice, '1000');
click(btnByText('Save Entries'));
await until(() => $$('.sk-list-row.sk-list-group')
  .some(g => g.textContent.includes('Order #2')), 'the single save renders as Order #2');
const sugarCard = $$('.sk-list-row.sk-list-group').find(g => g.textContent.includes('Order #2'));
check('Order #2 holds the one-row line', sugarCard.textContent.includes('2 × Sugar @ ₦1,000 — ₦2,000'));
stored = await db.Entry.list({ customer: custId });
const sugar = stored.find(e => e.item === 'Sugar');
check('the one-row entry is stamped orderNo 2 with its own orderId',
  !!sugar && sugar.orderNo === 2 && !!sugar.orderId
  && sugar.orderId !== orderEntries[0].orderId);

// ---------------------------------------------------------------------------
// E — the statement prints the order reference and still walks the balance
// ---------------------------------------------------------------------------

await tab('customers');
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Ebunoluwa Ojo')),
  'customers list returns');
await openRow($$('.sk-list-row').find(r => r.textContent.includes('Ebunoluwa Ojo')));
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
// F — the summary Paid line opens the PAYMENT form (Phase 36); deleting
// the payment there removes it — the behaviour that used to live in
// clearing Paid Now, re-pointed to its new home
// ---------------------------------------------------------------------------

await tab('entries');
await until(() => $$('.sk-list-row.sk-list-group').some(g => g.textContent.includes('Order #1')),
  'the Entries view shows the Order #1 card');
const order1 = $$('.sk-list-row.sk-list-group').find(g => g.textContent.includes('Order #1'));
click(order1.querySelector('.sk-order-paid'));
await until(() => document.querySelector('#view form')
  && document.querySelector('#view h1').textContent === 'Edit Payment',
  'tapping the Paid line opens the payment form');
check('the tap opened the payment form, not just toggled the card',
  !!document.querySelector('#view form'));
const fForm = document.querySelector('#view form');
check('the payment form holds no item fields', !fForm.querySelector('.sk-batch-rows'));
const fAmount = $$('label', fForm)
  .find(l => l.childNodes[0] && l.childNodes[0].textContent === 'Amount')
  .querySelector('input');
check('the payment form opens pre-filled with the ₦200,000 payment',
  fAmount.value === '200000');
click(btnByText('Delete payment'));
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
// G — Phase 32: the full edit — rename, re-quantity, remove, add,
// re-date — in the one invoice form, under the same stamp. Phase 36:
// the payment is NOT part of it — the goods edit leaves it untouched,
// and the re-pay goes through the payment form
// ---------------------------------------------------------------------------

const amountInputOf = (form) => $$('label', form)
  .find(l => l.childNodes[0] && l.childNodes[0].textContent === 'Amount')
  .querySelector('input');
const rowsOf = (form) => $$('.sk-batch-rows > div', form);

const gCust = await db.Customer.add({ firstName: 'Edit', lastName: 'Case', phone: '08031110000' });
const gRiceId = await db.Entry.add({ customer: gCust, kind: 'credit', item: 'Rice', quantity: 5, unitPrice: 25000, amount: 125000, date: '2026-12-01', orderId: 'ord-g1', orderNo: 1 });
await db.Entry.add({ customer: gCust, kind: 'credit', item: 'Beans', quantity: 5, unitPrice: 50000, amount: 250000, date: '2026-12-01', orderId: 'ord-g1', orderNo: 1 });
const gPayId = await db.Entry.add({ customer: gCust, kind: 'payment', amount: 200000, date: '2026-12-01', orderId: 'ord-g1', orderNo: 1 });

await tab('entries');
await until(() => $$('.sk-list-row.sk-list-group').some(g => g.textContent.includes('Edit Case')),
  'the Edit Case order card renders');
const gCard = $$('.sk-list-row.sk-list-group').find(g => g.textContent.includes('Edit Case'));
click(gCard.querySelector('.sk-order-head'));
const gEditSpan = $$('span', gCard).find(s => s.textContent.trim() === 'Edit');
check('the expanded order card carries a labelled Edit action', !!gEditSpan);
click(gEditSpan);
await until(() => document.querySelector('#view h1').textContent === 'Edit Order #1'
  && document.querySelector('#view .sk-batch-rows'),
  'the Edit action opens the order edit form');
check('the edit form never calls itself Add Entries',
  !$$('#view h2').some(h => h.textContent.includes('Add')));
const gForm = document.querySelector('#view form');
let gRows = rowsOf(gForm);
check('both lines are pre-filled as rows', gRows.length === 2);
const gRiceRow = gRows.find(r => $$('input', r)[0].value === 'Rice');
const gBeansRow = gRows.find(r => $$('input', r)[0].value === 'Beans');
const [gRItem, gRQty, gRPrice] = $$('input', gRiceRow);
check('the Rice row pre-fills name, quantity and price',
  gRItem.value === 'Rice' && gRQty.value === '5' && gRPrice.value === '25000');
check('every line field is a live input — nothing read-only or disabled',
  [gRItem, gRQty, gRPrice].every(i => !i.readOnly && !i.disabled));
const gPicker = gForm.querySelector('.sk-ref-picker');
check('the customer is shown in a locked picker',
  !!gPicker && gPicker.value === String(gCust)
  && gPicker.querySelector('.sk-ref-picker-button').disabled === true);
type(gRItem, 'Rice (Basmati)');
type(gRQty, '6');
click($$('button', gBeansRow).find(b => b.textContent.trim() === '✕'));
click(btnByText('+ Add Item', gForm));
gRows = rowsOf(gForm);
const [gSItem, gSQty, gSPrice] = $$('input', gRows[gRows.length - 1]);
type(gSItem, 'Sugar'); type(gSQty, '2'); type(gSPrice, '1000');
check('the full-edit form renders no payment field (Phase 36)',
  !$$('label', gForm).some(l => l.childNodes[0] && l.childNodes[0].textContent === 'Paid Now'));
const gDate = gForm.querySelector('input[type="date"]');
check('the order date sits in an editable date field', !!gDate && !gDate.disabled);
gDate.value = '2026-12-02';
click(btnByText('Save Changes', gForm));
await until(() => !document.querySelector('#view form'), 'the edit save returns to the list');
const gStored = await db.Entry.list({ customer: gCust });
const gOrder = gStored.filter(e => e.orderId === 'ord-g1');
check('the order still holds exactly 3 entries (2 credits + 1 payment)',
  gOrder.length === 3);
check('every entry kept the same orderId and orderNo 1',
  gOrder.every(e => e.orderNo === 1));
const gRiceStored = gOrder.find(e => e.kind === 'credit' && e.item.startsWith('Rice'));
check('the Rice line was updated in place — same id, renamed, 6 × 25000 = 150000',
  !!gRiceStored && gRiceStored.id === gRiceId && gRiceStored.item === 'Rice (Basmati)'
  && gRiceStored.quantity === 6 && gRiceStored.amount === 150000);
check('the removed Beans line is gone from the store',
  !gStored.some(e => e.item === 'Beans'));
const gSugarStored = gOrder.find(e => e.item === 'Sugar');
check('the added Sugar line was created under the same stamp',
  !!gSugarStored && gSugarStored.amount === 2000);
const gPayUntouched = gOrder.find(e => e.kind === 'payment');
check('the goods edit left the payment exactly as it was (₦200,000, same id, same date)',
  !!gPayUntouched && gPayUntouched.id === gPayId && gPayUntouched.amount === 200000
  && gPayUntouched.date === '2026-12-01');
check('the credit lines carry the edited date; the payment keeps its own',
  gOrder.filter(e => e.kind === 'credit').every(e => e.date === '2026-12-02'));
// The re-pay goes through the payment door (Phase 36).
await tab('entries');
await until(() => $$('.sk-list-row.sk-list-group').some(g => g.textContent.includes('Edit Case')),
  'the Edit Case card renders for the re-pay');
const gCard2 = $$('.sk-list-row.sk-list-group').find(g => g.textContent.includes('Edit Case'));
click(gCard2.querySelector('.sk-order-paid'));
await until(() => document.querySelector('#view h1').textContent === 'Edit Payment',
  'the payment form opens from the Paid line');
const gPayForm = document.querySelector('#view form');
check('the payment form pre-fills the ₦200,000 payment',
  amountInputOf(gPayForm).value === '200000');
type(amountInputOf(gPayForm), '210000');
click(btnByText('Save Payment', gPayForm));
await until(() => !document.querySelector('#view form'), 'the payment edit saves');
const gPays = (await db.Entry.list({ customer: gCust })).filter(e => e.kind === 'payment');
check('one payment entry, raised to ₦210,000, same id',
  gPays.length === 1 && gPays[0].amount === 210000 && gPays[0].id === gPayId);
const gBal = await db.Customer.withComputed(await db.Customer.get(gCust));
check('the balance follows the edit: 152,000 − 210,000 = −58,000',
  gBal.balance === -58000);

// ---------------------------------------------------------------------------
// H — Phase 36: a payment-only order edits through the payment form
// alone (it used to edit through Paid Now in the invoice form)
// ---------------------------------------------------------------------------

const hCust = await db.Customer.add({ firstName: 'Advance', lastName: 'Case', phone: '08032220000' });
const hPayId = await db.Entry.add({ customer: hCust, kind: 'payment', amount: 100000, date: '2026-12-01', orderId: 'ord-h1', orderNo: 1 });
await tab('entries');
await until(() => $$('.sk-list-row.sk-list-group').some(g => g.textContent.includes('Advance Case')),
  'the Advance Case card renders');
const hCard = $$('.sk-list-row.sk-list-group').find(g => g.textContent.includes('Advance Case'));
click(hCard.querySelector('.sk-order-paid'));
await until(() => document.querySelector('#view form')
  && document.querySelector('#view h1').textContent === 'Edit Payment',
  'the payment-only order opens in the payment form');
const hForm = document.querySelector('#view form');
check('the payment form is pre-filled with the ₦100,000 advance',
  amountInputOf(hForm).value === '100000');
check('the payment form holds no item rows',
  !hForm.querySelector('.sk-batch-rows'));
type(amountInputOf(hForm), '40000');
click(btnByText('Save Payment', hForm));
await until(() => !document.querySelector('#view form'), 'the advance edit saves');
const hStored = await db.Entry.list({ customer: hCust });
check('the advance is still one payment entry — ₦40,000, same id',
  hStored.length === 1 && hStored[0].amount === 40000 && hStored[0].id === hPayId);
const hBal = await db.Customer.withComputed(await db.Customer.get(hCust));
check('the balance follows the lowered advance: −40,000', hBal.balance === -40000);

// ---------------------------------------------------------------------------
// I — Phase 32: a legacy unstamped entry edits as an order of one and
// gains the customer's next stamp on save
// ---------------------------------------------------------------------------

const iCust = await db.Customer.add({ firstName: 'Legacy', lastName: 'Case', phone: '08033330000' });
const iId = await db.Entry.add({ customer: iCust, kind: 'credit', item: 'Garri', amount: 9000, date: '2026-11-15' });
await tab('entries');
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Garri')),
  'the legacy Garri row renders');
const iRow = $$('.sk-list-row').find(r => r.textContent.includes('Garri'));
check('a legacy single card exposes a ⋮ menu, not an inline Edit label (Phase 38)',
  !!iRow.querySelector('.sk-row-actions') && !iRow.querySelector('.sk-row-edit'));
await menuAction(iRow, 'Edit Entry');
await until(() => document.querySelector('#view h1').textContent === 'Edit Entry'
  && document.querySelector('#view .sk-batch-rows'),
  'the legacy entry opens as Edit Entry in the invoice form');
const iForm = document.querySelector('#view form');
const [iItem, iQty, iPrice] = $$('input', rowsOf(iForm)[0]);
check('the bare legacy credit pre-fills as 1 × its amount',
  iItem.value === 'Garri' && iQty.value === '1' && iPrice.value === '9000');
check('a credit-only order opens with no payment field in the form',
  !$$('label', iForm).some(l => l.childNodes[0] && l.childNodes[0].textContent === 'Paid Now'));
click(btnByText('Save Changes', iForm));
await until(() => !document.querySelector('#view form'), 'the legacy edit saves');
const iStored = await db.Entry.get(iId);
check('the legacy entry gained the next stamp on save (Order #1)',
  !!iStored.orderId && iStored.orderNo === 1);
check('its amount survived the round trip', iStored.amount === 9000);

// ---------------------------------------------------------------------------
// J — Phase 32: Delete Order from inside the form. Phase 36: it removes
// the order's GOODS only — the stamped payment is not deleted here
// ---------------------------------------------------------------------------

const jCust = await db.Customer.add({ firstName: 'Delete', lastName: 'Case', phone: '08034440000' });
await db.Entry.add({ customer: jCust, kind: 'credit', item: 'Yam', quantity: 1, unitPrice: 3000, amount: 3000, date: '2026-12-01', orderId: 'ord-j1', orderNo: 1 });
await db.Entry.add({ customer: jCust, kind: 'payment', amount: 1000, date: '2026-12-01', orderId: 'ord-j1', orderNo: 1 });
await tab('entries');
await until(() => $$('.sk-list-row.sk-list-group').some(g => g.textContent.includes('Delete Case')),
  'the Delete Case card renders');
const jCard = $$('.sk-list-row.sk-list-group').find(g => g.textContent.includes('Delete Case'));
click(jCard.querySelector('.sk-order-head'));
click($$('span', jCard).find(s => s.textContent.trim() === 'Edit'));
await until(() => document.querySelector('#view form'), 'the order opens for editing');
const jDel = btnByText('Delete Order');
check('the edit form carries a quiet Delete Order action',
  !!jDel && jDel.classList.contains('btn-text') && jDel.classList.contains('btn-text-danger'));
click(jDel);
await until(() => !document.querySelector('#view form'), 'Delete Order returns to the list');
const jStored = await db.Entry.list({ customer: jCust });
check('Delete Order removed the order’s goods — and only its goods',
  jStored.length === 1 && jStored[0].kind === 'payment' && jStored[0].amount === 1000);
const jBal = await db.Customer.withComputed(await db.Customer.get(jCust));
check('the surviving payment still counts: balance is −1000 (advance)', jBal.balance === -1000);

// ---------------------------------------------------------------------------
// K — Phase 32: a refused edit writes nothing; clearing everything warns
// first, then deletes on save
// ---------------------------------------------------------------------------

await tab('entries');
await until(() => $$('.sk-list-row.sk-list-group').some(g => g.textContent.includes('Edit Case')),
  'the Edit Case card renders again');
const kCard = $$('.sk-list-row.sk-list-group').find(g => g.textContent.includes('Edit Case'));
click(kCard.querySelector('.sk-order-head'));
click($$('span', kCard).find(s => s.textContent.trim() === 'Edit'));
await until(() => document.querySelector('#view form'), 'the Edit Case order reopens');
const kForm = document.querySelector('#view form');
const kRiceRow = rowsOf(kForm).find(r => $$('input', r)[0].value.startsWith('Rice'));
type($$('input', kRiceRow)[1], '0');
click(btnByText('Save Changes', kForm));
await until(() => {
  const box = kForm.querySelector('.sk-error-summary');
  return box && box.style.display !== 'none' && box.textContent.includes('Quantity must be a whole number');
}, 'the refusal names the row problem');
check('a refused edit keeps the form open', !!document.querySelector('#view form'));
const kUntouched = (await db.Entry.list({ customer: gCust })).filter(e => e.orderId === 'ord-g1');
check('the refused edit left the stored order untouched',
  kUntouched.length === 3 && kUntouched.some(e => e.item === 'Rice (Basmati)' && e.amount === 150000));
for (;;) {
  const rs = rowsOf(kForm);
  if (!rs.length) break;
  click($$('button', rs[0]).find(b => b.textContent.trim() === '✕'));
}
await until(() => {
  const w = $$('div', kForm).find(d => d.textContent === 'Saving removes the goods in this order. Its payment is not touched.');
  return w && w.style.display !== 'none';
}, 'the clear-everything warning shows before save');
check('clearing every row warns: "Saving removes the goods in this order. Its payment is not touched." (the order carries a payment)', true);
click(btnByText('Save Changes', kForm));
await until(() => !document.querySelector('#view form'), 'the warned save returns to the list');
const kStored = await db.Entry.list({ customer: gCust });
check('saving the emptied order deleted its goods; the payment survives untouched',
  kStored.length === 1 && kStored[0].kind === 'payment' && kStored[0].amount === 210000);

// ---------------------------------------------------------------------------
// L — pure credit (Phase 36): the form holds no payment field at all;
// a credit-only save writes no payment, and the summary is one line
// ---------------------------------------------------------------------------

const lCust = await db.Customer.add({ firstName: 'Credit', lastName: 'Only', phone: '08035550000' });
await tab('customers');
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Credit Only')),
  'the Credit Only row renders');
await openRow($$('.sk-list-row').find(r => r.textContent.includes('Credit Only')));
await until(() => btnByText('Add Entries'), 'the Credit Only detail renders');
click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form'), 'the create form opens');
const lForm = document.querySelector('#view form');
check('a fresh create form renders Paid Now, empty (Part 4: leaving it blank writes no payment)',
  $$('label', lForm).some(l => l.childNodes[0] && l.childNodes[0].textContent === 'Paid Now' && l.querySelector('input').value === ''));
check('the summary is one line — Total for goods only',
  !!lForm.querySelector('.sk-batch-summary')
  && !lForm.querySelector('.sk-batch-summary').textContent.includes('Paid'));
const [lItem, lQty, lPrice] = $$('input', rowsOf(lForm)[0]);
type(lItem, 'Yam'); type(lQty, '3'); type(lPrice, '4000');
check('the summary still shows no payment figure after items are typed',
  !lForm.querySelector('.sk-batch-summary').textContent.includes('Paid'));
click(btnByText('Save Entries', lForm));
await until(() => $$('.sk-list-row.sk-list-group').some(g => g.textContent.includes('Total for goods: ₦12,000')),
  'the credit-only order card renders');
const lStored = await db.Entry.list({ customer: lCust });
check('a credit-only save wrote exactly the credit entries',
  lStored.length === 1 && lStored[0].kind === 'credit' && lStored[0].amount === 12000);
check('a credit-only save wrote zero payment entries',
  lStored.filter(e => e.kind === 'payment').length === 0);
const lCard = $$('.sk-list-row.sk-list-group')
  .find(g => g.textContent.includes('Total for goods: ₦12,000'));
check('the credit-only order card shows no Paid line anywhere',
  !lCard.textContent.includes('Paid'));
const lBal = await db.Customer.withComputed(await db.Customer.get(lCust));
check('the outstanding rises by the full goods total', lBal.balance === 12000);

// ---------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------

console.log(`orders: ${assertions} assertions, ${failures} failed`);
if (failures === 0) console.log('PASS');
process.exit(failures === 0 ? 0 : 1);
