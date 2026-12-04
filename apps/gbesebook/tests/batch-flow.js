/**
 * apps/gbesebook/tests/batch-flow.js
 *
 * Phase 15 — batch entry flow.
 * Boots the REAL GbeseBook UI (apps/gbesebook/app.js) in jsdom over
 * fake-indexeddb and drives it with clicks and typing:
 *   - "Add Entries" on a customer: two item rows + an empty extra row
 *     save as 2 credit entries (amount = quantity × unitPrice). Phase 36:
 *     the invoice form writes goods only — the part-payment is then made
 *     through Record Payment on the customer page, and the balance nets
 *     correctly.
 *   - An incomplete row is refused with a row-named message and
 *     creates nothing; an empty save is refused too.
 *   - Phase 32: opening one of the saved lines opens the whole order in
 *     the same invoice form — every line pre-filled, the customer shown
 *     in a locked picker. Phase 36: the part-payment is NOT in this
 *     form — it edits through the payment form.
 *   - Phase 24: the Entries tab's add flow is the SAME batch form with the
 *     customer picked at the top — three items (the payment made
 *     separately through Record Payment), a payment-only advance
 *     through Record Payment, a row missing its price, and no-customer
 *     refusal are all driven there.
 *   - Phase 25: one save is one order — the batch's credits share an
 *     orderId with orderNo 1 and render as ONE grouped card headed
 *     "Order #1" with a goods total; the payment from Record Payment
 *     carries its own stamp (Order #2) and renders as its own card with
 *     a Paid line; a payment-only save is its own order.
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

const today = () => new Date().toISOString().slice(0, 10);
const viewText = () => document.getElementById('view').textContent;

// ---------------------------------------------------------------------------
// Seed one customer, then boot the real app
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const custId = await db.Customer.add({ firstName: 'Adaeze', lastName: 'Obi', phone: '0803 000 0000' });
const balaId = await db.Customer.add({ firstName: 'Bala', lastName: 'Musa', phone: '0805 000 0000' });
const chidiId = await db.Customer.add({ firstName: 'Chidi', lastName: 'Eze', phone: '0806 000 0000' });
check('seed customer created', Number.isInteger(custId));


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
document.querySelector('.sk-home-pivot[data-view-target="customers"]').click();

// ---------------------------------------------------------------------------
// A — batch flow: two items + empty row + part-payment
// ---------------------------------------------------------------------------

await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Adaeze Obi')),
  'customers list renders the seeded customer');
const row = $$('.sk-list-row').find(r => r.textContent.includes('Adaeze Obi'));
await openRow(row); // Phase 38: tap expands, Open goes to the detail view

await until(() => btnByText('Add Entries') && viewText().includes('Settled'),
  'customer detail view renders');
check('detail shows zero balance', viewText().includes('Settled'));
check('Add Entries button present', !!btnByText('Add Entries'));

click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form'), 'batch form opens');
const batchForm = document.querySelector('#view form');
check('batch heading is just Add Entries — the page already names the customer (Phase 31)',
  batchForm.parentElement.textContent.includes('Add Entries')
  && !batchForm.parentElement.textContent.includes('Add Entries — Adaeze Obi'));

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

// Part 4: the create form carries an optional Paid Now field (empty here);
// the summary stays the goods line alone. (Re-pointed from Phase 36's "no payment field".)
check('the batch form renders an empty optional Paid Now field',
  $$('label', batchForm).some(l => l.childNodes[0] && l.childNodes[0].textContent === 'Paid Now' && l.querySelector('input').value === ''));
check('the summary is the goods line alone',
  summaryValue('Paid Now: ') === null && summaryValue("Added to What's Owed: ") === null);

submitForm(batchForm);
await until(() => !document.querySelector('#view form') && viewText().includes('Outstanding: ₦210,000')
  && viewText().includes('3 × Bags of Rice @ ₦50,000'),
  'save returns to the detail view with the goods balance');
check('balance after batch save is ₦210,000 (goods only)', viewText().includes('Outstanding: ₦210,000'));
check('detail list shows the quantity format',
  viewText().includes('3 × Bags of Rice @ ₦50,000'));
const aEntries = await db.Entry.list({ customer: custId });
check('the batch save wrote exactly 2 entries, both credit, no payment',
  aEntries.length === 2 && aEntries.every(e => e.kind === 'credit'));

// The ₦60,000 part-payment goes through its own door (Phase 36).
click(btnByText('Record Payment'));
await until(() => document.querySelector('#view form'), 'payment form opens');
const aPayForm = document.querySelector('#view form');
check('the payment form holds no item rows', !aPayForm.querySelector('.sk-batch-rows'));
type($$('label', aPayForm)
  .find(l => l.childNodes[0] && l.childNodes[0].textContent === 'Amount')
  .querySelector('input'), '60000');
submitForm(aPayForm);
await until(() => !document.querySelector('#view form') && viewText().includes('Outstanding: ₦150,000'),
  'the part-payment lands on the detail view');
check('balance after the part-payment is ₦150,000', viewText().includes('Outstanding: ₦150,000'));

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
check('cancel returns without changes', viewText().includes('Outstanding: ₦150,000'));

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
// D — global batch flow from the Entries tab (Phase 24): the same invoice
// form as the customer page, with the customer picked at the top
// ---------------------------------------------------------------------------

function summaryValueIn(form, label) {
  const line = $$('div', form).find(d =>
    d.childNodes.length > 0 && d.childNodes[0].nodeType === 3 &&
    d.childNodes[0].textContent.startsWith(label));
  return line ? line.querySelector('span.money').textContent : null;
}
async function pickCustomer(form, name) {
  const picker = form.querySelector('.sk-ref-picker');
  click(picker.querySelector('.sk-ref-picker-button'));
  await until(() => picker.querySelector('.sk-ref-picker-option'), 'picker options load');
  type(picker.querySelector('.sk-ref-picker-search'), name);
  await until(() => [...picker.querySelectorAll('.sk-ref-picker-option')]
    .some(o => o.textContent.includes(name)), name + ' offered');
  click([...picker.querySelectorAll('.sk-ref-picker-option')]
    .find(o => o.textContent.includes(name)));
  return picker;
}


await tab('entries');
await until(() => btnByText('Add Entries'), 'entries view renders');
click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form'), 'global batch form opens');
const gForm = document.querySelector('#view form');
check('global batch heading carries no preset customer name',
  gForm.parentElement.textContent.includes('Add Entries')
  && !gForm.parentElement.textContent.includes('Add Entries —'));
const gPicker = await pickCustomer(gForm, 'Bala Musa');
check('global picker holds Bala', gPicker.value === String(balaId));
const gRows = gForm.querySelector('.sk-batch-rows');
let gi = gRows.children[0].querySelectorAll('input');
type(gi[0], 'Rice'); type(gi[1], '2'); type(gi[2], '10000');
click(btnByText('+ Add Item', gForm));
gi = gRows.children[1].querySelectorAll('input');
type(gi[0], 'Beans'); type(gi[1], '3'); type(gi[2], '5000');
click(btnByText('+ Add Item', gForm));
gi = gRows.children[2].querySelectorAll('input');
type(gi[0], 'Yam'); type(gi[1], '1'); type(gi[2], '8000');
check('global summary goods is ₦43,000', summaryValueIn(gForm, 'Total for goods: ') === '₦43,000');
check('the global form renders Paid Now (Part 4) and no Added line',
  summaryValueIn(gForm, "Added to What's Owed: ") === null && gForm.textContent.includes('Paid Now'));
submitForm(gForm);
await until(() => !document.querySelector('#view form') && viewText().includes('Bala Musa'),
  'save returns to the entries view showing Bala');
const balaGoods = await db.Entry.list({ customer: balaId });
check('the global save wrote exactly 3 entries for Bala, all credit, no payment',
  balaGoods.length === 3 && balaGoods.every(e => e.kind === 'credit'));
check('three credit entries carry the row amounts (20000, 15000, 8000)',
  [20000, 15000, 8000].every(a => balaGoods.some(e => e.kind === 'credit' && e.amount === a)));
// Bala's ₦13,000 payment goes through Record Payment (Phase 36).
click(btnByText('Record Payment'));
await until(() => document.querySelector('#view form'), 'global payment form opens');
const bPayForm = document.querySelector('#view form');
await pickCustomer(bPayForm, 'Bala Musa');
type($$('label', bPayForm)
  .find(l => l.childNodes[0] && l.childNodes[0].textContent === 'Amount')
  .querySelector('input'), '13000');
submitForm(bPayForm);
await until(() => !document.querySelector('#view form'), 'Bala payment form closes');
const balaEntries = await db.Entry.list({ customer: balaId });
check('Bala now holds 3 credits + 1 payment', balaEntries.length === 4);
const balaPay = balaEntries.find(e => e.kind === 'payment');
check('one payment entry of 13000', !!balaPay && balaPay.amount === 13000);
const balaEnriched = await db.Customer.withComputed(await db.Customer.get(balaId));
check('Bala balance nets to 30000', balaEnriched.balance === 30000);

// ---------------------------------------------------------------------------
// E — payment-only from the Entries tab: money paid ahead. Phase 36:
// it goes through Record Payment — the invoice form cannot hold it
// ---------------------------------------------------------------------------

click(btnByText('Record Payment'));
await until(() => document.querySelector('#view form'), 'global payment form opens');
const pForm = document.querySelector('#view form');
await pickCustomer(pForm, 'Chidi Eze');
check('the payment form holds no item rows', !pForm.querySelector('.sk-batch-rows'));
type($$('label', pForm)
  .find(l => l.childNodes[0] && l.childNodes[0].textContent === 'Amount')
  .querySelector('input'), '1000000');
submitForm(pForm);
await until(() => !document.querySelector('#view form'), 'payment-only save completes');
const chidiEntries = await db.Entry.list({ customer: chidiId });
check('payment-only created exactly one entry', chidiEntries.length === 1);
check('the one entry is a payment of 1000000',
  chidiEntries[0].kind === 'payment' && chidiEntries[0].amount === 1000000);
const chidiEnriched = await db.Customer.withComputed(await db.Customer.get(chidiId));
check('Chidi balance is -1000000 (advance)', chidiEnriched.balance === -1000000);
await tab('customers');
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Chidi Eze')), 'customers list shows Chidi');
await openRow($$('.sk-list-row').find(r => r.textContent.includes('Chidi Eze')));
await until(() => btnByText('Add Entries'), 'Chidi detail renders');
check('Chidi page says the advance in words',
  viewText().includes('Advance: ₦1,000,000'));

// ---------------------------------------------------------------------------
// F — a row missing its price blocks the whole global save (Phase 24)
// ---------------------------------------------------------------------------

await tab('entries');
await until(() => btnByText('Add Entries'), 'entries view again');
click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form'), 'batch form for the refusal test');
const rForm = document.querySelector('#view form');
await pickCustomer(rForm, 'Adaeze Obi');
const ri = rForm.querySelector('.sk-batch-rows').children[0].querySelectorAll('input');
type(ri[0], 'Sugar'); type(ri[1], '2');
submitForm(rForm);
await until(() => {
  const box = rForm.querySelector('.sk-error-summary');
  return box && box.style.display !== 'none'
    && box.textContent.includes('Row 1') && box.textContent.includes('Unit Price');
}, 'row-named price refusal appears');
check('missing price refused, naming Row 1 and Unit Price', true);
entries = await db.Entry.list({ customer: custId });
check('refused global batch created nothing', entries.length === 3);
click(btnByText('Cancel', rForm));
await until(() => !document.querySelector('#view form'), 'refusal form cancelled');

// ---------------------------------------------------------------------------
// G — no customer chosen: refused in plain words (Phase 24)
// ---------------------------------------------------------------------------

click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form'), 'batch form for the no-customer test');
const nForm = document.querySelector('#view form');
const ni = nForm.querySelector('.sk-batch-rows').children[0].querySelectorAll('input');
type(ni[0], 'Rice'); type(ni[1], '1'); type(ni[2], '100');
submitForm(nForm);
await until(() => {
  const box = nForm.querySelector('.sk-error-summary');
  return box && box.style.display !== 'none'
    && box.textContent.includes('Choose the customer first.');
}, 'no-customer refusal appears');
check('saving without a customer is refused in plain words', true);
const allEntries = await db.Entry.list();
check('no-customer save created nothing', allEntries.length === 8);
click(btnByText('Cancel', nForm));

// ---------------------------------------------------------------------------
// H — entry edit: opening one of Adaeze's lines opens the whole ORDER in
// the same invoice form (Phase 32 — adding and editing are one form)
// ---------------------------------------------------------------------------

await tab('customers');
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Adaeze Obi')), 'customers list returns');
await openRow($$('.sk-list-row').find(r => r.textContent.includes('Adaeze Obi')));
await until(() => btnByText('Add Entries'), 'Adaeze detail renders');
await until(() => $$('.sk-order-line-text').some(t => t.textContent.includes('Bags of Rice')), 'Adaeze order lines paint');
click($$('.sk-order-line-text').find(t => t.textContent.includes('Bags of Rice')));
await until(() => document.querySelector('#view form')
  && document.querySelector('#view h1').textContent === 'Edit Order #1',
  'the order edit form opens, headed Edit Order #1');
const editForm = document.querySelector('#view form');
check('editing opens the invoice form, not a single-entry form',
  !!editForm.querySelector('.sk-batch-rows'));
const editRows = $$('.sk-batch-rows > div', editForm);
check('both of Adaeze’s lines are pre-filled as rows', editRows.length === 2);
const riceRowInputs = $$('input', editRows.find(r => $$('input', r)[0].value === 'Bags of Rice'));
check('the Rice row pre-fills name, quantity and price',
  riceRowInputs[0].value === 'Bags of Rice' && riceRowInputs[1].value === '3'
  && riceRowInputs[2].value === '50000');
const oilRowInputs = $$('input', editRows.find(r => $$('input', r)[0].value === 'Cartons of Oil'));
check('the Oil row pre-fills name, quantity and price',
  oilRowInputs[0].value === 'Cartons of Oil' && oilRowInputs[1].value === '2'
  && oilRowInputs[2].value === '30000');
check('the edit form renders no payment field (Phase 36)',
  !$$('label', editForm).some(l => l.childNodes[0] && l.childNodes[0].textContent === 'Paid Now'));
const editPicker = editForm.querySelector('.sk-ref-picker');
check('the customer picker shows Adaeze and is locked',
  !!editPicker && editPicker.value === String(custId)
  && editPicker.querySelector('.sk-ref-picker-button').disabled === true);
click(btnByText('Cancel', editForm));
await until(() => btnByText('Add Entries'), 'cancel returns to Adaeze detail');

// ---------------------------------------------------------------------------
// I — Phase 25: one save is one order (grouped card, shared stamp)
// ---------------------------------------------------------------------------

const adaCreditsI = entries.filter(e => e.kind === 'credit');
const adaPaymentI = entries.find(e => e.kind === 'payment');
check('the batch save\'s two credits share one orderId (Order #1)',
  entries.length === 3 && adaCreditsI.length === 2
  && adaCreditsI.every(e => !!e.orderId && e.orderNo === 1)
  && new Set(adaCreditsI.map(e => e.orderId)).size === 1);
check('the Record Payment entry carries its own stamp (Order #2), not the order\'s',
  !!adaPaymentI && adaPaymentI.orderNo === 2 && adaPaymentI.orderId !== adaCreditsI[0].orderId);
const adaGroups = () => $$('.sk-list-row.sk-list-group');
await until(() => adaGroups().length === 2, 'Adaeze entries render as two order cards (goods, then the payment)');
const adaCard = adaGroups().map(g => g.textContent).find(t => t.includes('Order #1'));
const adaPayCard = adaGroups().map(g => g.textContent).find(t => t.includes('Order #2'));
check('the goods card is headed Order #1', !!adaCard);
check('the goods card lists both items with their line totals',
  !!adaCard && adaCard.includes('3 × Bags of Rice @ ₦50,000 — ₦150,000')
  && adaCard.includes('2 × Cartons of Oil @ ₦30,000 — ₦60,000'));
check('the goods card shows no Paid line', !!adaCard && !adaCard.includes('Paid'));
check('the goods card totals the goods', !!adaCard && adaCard.includes('Total for goods: ₦210,000'));
check('the payment card shows the part-payment as a Paid line',
  !!adaPayCard && adaPayCard.includes('Paid — ₦60,000'));
const balaCreditsI = balaEntries.filter(e => e.kind === 'credit');
const balaPaymentI = balaEntries.find(e => e.kind === 'payment');
check('Bala\'s credits share his own Order #1 stamp; his payment carries its own (Order #2)',
  balaEntries.length === 4 && balaCreditsI.length === 3
  && balaCreditsI.every(e => !!e.orderId && e.orderNo === 1)
  && new Set(balaCreditsI.map(e => e.orderId)).size === 1
  && !!balaPaymentI && balaPaymentI.orderNo === 2
  && balaPaymentI.orderId !== balaCreditsI[0].orderId
  && balaCreditsI[0].orderId !== adaCreditsI[0].orderId);
check('payment-only save stamped Chidi\'s advance as his Order #1',
  chidiEntries.length === 1 && !!chidiEntries[0].orderId && chidiEntries[0].orderNo === 1);

// A second goods save for Adaeze is Order #3 (the payment took #2),
// never merged into Order #1.
click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form'), 'batch form for the second order');
const oForm = document.querySelector('#view form');
const oi = oForm.querySelector('.sk-batch-rows').children[0].querySelectorAll('input');
type(oi[0], 'Sugar'); type(oi[1], '1'); type(oi[2], '2000');
submitForm(oForm);
await until(() => !document.querySelector('#view form') && adaGroups().length === 3,
  'second save renders as its own order card');
const groupTexts = adaGroups().map(g => g.textContent);
check('the second goods save is headed Order #3', groupTexts.some(t => t.includes('Order #3')));
check('Order #1 was not merged or renumbered',
  groupTexts.some(t => t.includes('Order #1') && t.includes('Bags of Rice')));
entries = await db.Entry.list({ customer: custId });
const sugar = entries.find(e => e.item === 'Sugar');
const firstOrderId = entries.find(e => e.item === 'Bags of Rice').orderId;
check('the second save\'s entry carries orderNo 3 and a fresh orderId',
  !!sugar && sugar.orderNo === 3 && !!sugar.orderId && sugar.orderId !== firstOrderId);

// Chidi's payment-only order renders as its own card in the Entries view.
await tab('entries');
await until(() => document.querySelector('.sk-ref-picker'), 'entries view filter renders');
const chidiFilter = document.querySelector('.sk-ref-picker');
click(chidiFilter.querySelector('.sk-ref-picker-button'));
await until(() => chidiFilter.querySelector('.sk-ref-picker-option'), 'filter options load');
type(chidiFilter.querySelector('.sk-ref-picker-search'), 'Chidi Eze');
await until(() => [...chidiFilter.querySelectorAll('.sk-ref-picker-option')]
  .some(o => o.textContent.includes('Chidi Eze')), 'Chidi offered in the filter');
click([...chidiFilter.querySelectorAll('.sk-ref-picker-option')]
  .find(o => o.textContent.includes('Chidi Eze')));
await until(() => adaGroups().length === 1, 'Chidi renders as one order card');
check('the payment-only order card shows its Paid line and a zero goods total',
  adaGroups()[0].textContent.includes('Order #1')
  && adaGroups()[0].textContent.includes('Paid — ₦1,000,000')
  && adaGroups()[0].textContent.includes('Total for goods: ₦0'));

// ---------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------

console.log(`batch-flow: ${assertions} assertions, ${failures} failed`);
if (failures === 0) console.log('PASS');
process.exit(failures === 0 ? 0 : 1);
