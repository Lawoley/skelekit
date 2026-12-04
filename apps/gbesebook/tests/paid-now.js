/**
 * apps/gbesebook/tests/paid-now.js
 *
 * Part 4 — Paid Now on the Add Entries screen. The one sanctioned exception
 * to the goods/payment separation: an optional Paid Now amount saves with
 * the goods as one order (same Order number, same date). Real path through
 * the form, the customer page, the statement and Home's Paid Today.
 *   A. goods + Paid Now: grouping, balance, statement lines, Paid Today
 *   B. no Paid Now (empty or 0): exactly the old goods-only order
 *   C. Paid Now above the goods: the excess is an advance
 *   D. the draft: dirty until Save, cleared by Clear Form; bad input refused
 *   E. the edit form still holds no payment field
 *
 * Run in Node:  node apps/gbesebook/tests/paid-now.js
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
const amountInputOf = (form) => $$('label', form)
  .find(l => l.childNodes[0] && l.childNodes[0].textContent === 'Amount')
  .querySelector('input');


const groups = () => $$('.sk-list-row.sk-list-group');
const balanceOf = async (id) => (await db.Customer.withComputed(await db.Customer.get(id))).balance;
const labelInput = (form, text) => $$('label', form).find(l => l.childNodes[0] && l.childNodes[0].textContent === text)?.querySelector('input');
const { db } = await import('../generated/db.js');
const todayISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const idA = await db.Customer.add({ firstName: 'Paid', lastName: 'Alpha', phone: '0803 111 0001' });
const idB = await db.Customer.add({ firstName: 'Paid', lastName: 'Bravo', phone: '0803 111 0002' });
const idC = await db.Customer.add({ firstName: 'Paid', lastName: 'Charlie', phone: '0803 111 0003' });

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home on boot');
async function openRow(row) { click(row.querySelector('div')); await until(() => row.querySelector('.sk-row-open'), 'row expansion'); click(row.querySelector('.sk-row-open')); }
async function goHome() {
  for (let i = 0; i < 6 && !view.querySelector('.sk-home'); i++) {
    const b = $$('button').find(x => /Home/.test(x.textContent)) || $$('button').find(x => /Back/.test(x.textContent));
    if (!b) break;
    click(b); await sleep(120);
  }
  await until(() => view.querySelector('.sk-home'), 'home');
}
async function openCustomer(name) {
  await goHome();
  click(view.querySelector('.sk-home-pivot[data-view-target="customers"]'));
  await until(() => $$('.sk-list-row').some(r => r.textContent.includes(name)), 'row ' + name);
  await openRow($$('.sk-list-row').find(r => r.textContent.includes(name)));
  await until(() => btnByText('Add Entries'), 'customer page');
}
async function addOrder(name, items, paid) {
  click(btnByText('Add Entries'));
  await until(() => document.querySelector('#view form.sk-form .sk-batch-rows'), 'invoice form');
  const form = document.querySelector('#view form.sk-form');
  const rows = form.querySelector('.sk-batch-rows');
  items.forEach(([it, q, p], i) => {
    if (i > 0) click(btnByText('+ Add Item', form));
    const inp = rows.children[i].querySelectorAll('input');
    type(inp[0], it); type(inp[1], String(q)); type(inp[2], String(p));
  });
  if (paid !== null) type(labelInput(form, 'Paid Now'), paid);
  submitForm(form);
  await until(() => !document.querySelector('#view form'), 'order saved');
}

// A — goods + Paid Now
await openCustomer('Paid Alpha');
click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form.sk-form .sk-batch-rows'), 'form');
{
  const f = document.querySelector('#view form.sk-form');
  report('the create form carries a Paid Now field, empty', labelInput(f, 'Paid Now') && labelInput(f, 'Paid Now').value === '');
  report('its label has no asterisk or (optional) marker', !f.textContent.includes('Paid Now *') && !f.textContent.includes('Paid Now (optional)'));
  click(btnByText('Cancel', f));
  await until(() => !document.querySelector('#view form'), 'cancelled');
}
await addOrder('Paid Alpha', [['Rice', 2, 1000], ['Beans', 1, 3000]], '2,000');
{
  const es = await db.Entry.list({ customer: idA });
  const credits = es.filter(e => e.kind === 'credit'), pays = es.filter(e => e.kind === 'payment');
  report('A: two credit lines and one payment were saved', credits.length === 2 && pays.length === 1);
  report('A: the payment is ₦2,000', pays[0].amount === 2000);
  report('A: all three share one orderId and Order #1',
    new Set(es.map(e => e.orderId)).size === 1 && es.every(e => e.orderNo === 1));
  report('A: the payment has the order date', pays[0].date === credits[0].date && pays[0].date === todayISO());
  report('A: the payment carries no item', !pays[0].item);
  report('A: balance is credits minus payments: 5000 - 2000 = 3000', (await balanceOf(idA)) === 3000);
  await until(() => groups().length === 1, 'one order card');
  const card = groups()[0].textContent;
  report('A: the customer page shows ONE card with Order #1, Paid line and goods total',
    groups().length === 1 && card.includes('Order #1') && card.includes('Paid') && card.includes('₦2,000') && card.includes('₦5,000'));
  click(btnByText('Statement'));
  await until(() => document.querySelector('#view .report.statement table'), 'statement');
  const st = document.querySelector('#view .report.statement');
  const trs = $$('tbody tr', st);
  report('A: the statement has three lines, all Order #1', trs.length === 3 && trs.every(r => r.textContent.includes('Order #1')), 'rows=' + trs.length);
  report('A: the statement shows the payment line and the closing outstanding ₦3,000',
    trs.some(r => /Payment/i.test(r.textContent) && r.textContent.includes('₦2,000')) && st.textContent.includes('Outstanding: ₦3,000'));
}

// B — no Paid Now: exactly the old behaviour
const snapshot = (es) => JSON.stringify(es.map(({ id, ...r }) => r));
for (const [who, paid] of [['Paid Bravo', null], ['Paid Charlie', ''], ['Paid Charlie', '0']]) {
  const id = who === 'Paid Bravo' ? idB : idC;
  await openCustomer(who);
  const before = (await db.Entry.list({ customer: id })).length;
  await addOrder(who, [['Yam', 3, 500]], paid);
  const es = await db.Entry.list({ customer: id });
  const added = es.slice(before);
  report(`B: Paid Now ${paid === null ? 'untouched' : JSON.stringify(paid)} writes goods only`,
    added.length === 1 && added[0].kind === 'credit' && added[0].amount === 1500 && !es.some(e => e.kind === 'payment'));
  const keys = Object.keys(added[0]).sort().join(',');
  report('B: the credit has exactly the old field set', keys === ['amount','createdAt','customer','date','id','item','kind','orderId','orderNo','quantity','unitPrice','updatedAt'].sort().join(','), keys);
}
report('B: Bravo owes the goods alone: 1500', (await balanceOf(idB)) === 1500);

// C — overpayment becomes an advance
await openCustomer('Paid Bravo');
await addOrder('Paid Bravo', [['Salt', 1, 1000]], '5000');
{
  const es = await db.Entry.list({ customer: idB });
  const last = es.filter(e => e.orderNo === 2);
  report('C: order 2 is one credit of 1000 and one payment of 5000', last.length === 2 && last.some(e => e.kind === 'payment' && e.amount === 5000));
  report('C: balance 1500 + 1000 - 5000 = -2500 (advance)', (await balanceOf(idB)) === -2500);
  await until(() => view.textContent.includes('Advance: ₦2,500'), 'advance shown');
  report('C: the customer page words it as an advance', view.textContent.includes('Advance: ₦2,500') && !view.textContent.includes('₦-'));
}

// D — draft behaviour and validation
await openCustomer('Paid Charlie');
click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form.sk-form .sk-batch-rows'), 'form');
{
  const f = document.querySelector('#view form.sk-form');
  const inp = f.querySelector('.sk-batch-rows').children[0].querySelectorAll('input');
  type(inp[0], 'Oil'); type(inp[1], '1'); type(inp[2], '400');
  const paid = labelInput(f, 'Paid Now');
  type(paid, 'abc');
  const before = (await db.Entry.list({ customer: idC })).length;
  submitForm(f);
  await sleep(150);
  report('D: a non-number Paid Now is refused at save with its own message', f.textContent.includes('Paid Now must be a number, 0 or more.'));
  type(paid, '-5');
  submitForm(f);
  await sleep(150);
  report('D: a negative Paid Now is refused', f.textContent.includes('Paid Now must be a number, 0 or more.'));
  report('D: nothing was written by the refused saves', (await db.Entry.list({ customer: idC })).length === before);
  type(paid, '100');
  click(btnByText('Clear Form', f));
  report('D: Clear Form empties Paid Now', paid.value === '');
  // Paid Now alone is enough to make the form a dirty draft: leaving asks first.
  type(inp[0], ''); type(inp[1], ''); type(inp[2], '');
  type(paid, '100');
  const asked = [];
  globalThis.confirm = window.confirm = (m) => { asked.push(String(m)); return false; };
  const leave = () => click($$('button').find(x => /Home/.test(x.textContent)) || $$('button').find(x => /Back/.test(x.textContent)));
  leave();
  await sleep(150);
  report('D: Paid Now is part of the draft: leaving with only Paid Now typed asks first', asked.length >= 1 && !!document.querySelector('#view form'), asked.join(' | '));
  globalThis.confirm = window.confirm = () => true;
  leave();
  await sleep(200);
  report('D: confirming the discard leaves the form and writes nothing', !document.querySelector('#view form.sk-form .sk-batch-rows') && (await db.Entry.list({ customer: idC })).length === before);
}

// E — the edit form holds no payment field
await sleep(100);
await openCustomer('Paid Alpha');
await until(() => groups().length >= 1, 'alpha card');
click(groups()[0].querySelector('.sk-order-line-text'));
await until(() => document.querySelector('#view h1') && document.querySelector('#view h1').textContent === 'Edit Order #1', 'edit form');
{
  const f = document.querySelector('#view form.sk-form');
  report('E: the edit form holds no Paid Now field', !labelInput(f, 'Paid Now') && !f.textContent.includes('Paid Now'));
  const pre = JSON.stringify((await db.Entry.list({ customer: idA })).filter(e => e.kind === 'payment'));
  const inp = f.querySelector('.sk-batch-rows').children[0].querySelectorAll('input');
  type(inp[1], '3');
  click(btnByText('Save Changes', f));
  await until(() => !document.querySelector('#view form'), 'saved');
  report('E: an order edit leaves the payment untouched', JSON.stringify((await db.Entry.list({ customer: idA })).filter(e => e.kind === 'payment')) === pre);
}

// Paid Today on Home: A's 2000 + B's 5000 = 7000 (C wrote none)
await goHome();
await sleep(150);
report('Paid Today counts the Paid Now amounts: ₦7,000', /Paid Today\s*₦\s*7,000/.test(view.textContent.replace(/\s+/g, ' ')) || view.textContent.replace(/\s+/g, '').includes('PaidToday₦7,000'), view.textContent.replace(/\s+/g, ' ').slice(0, 300));

console.log(`\npaid-now: ${passed + failed} assertions, ${failed} failed`);
process.exit(failed ? 1 : 0);
