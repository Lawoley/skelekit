/**
 * apps/gbesebook/tests/balance-words.js
 *
 * Phase 23 (additions 2 + 3) — a negative balance is money the customer has
 * WITH US (paid ahead). It is shown as a positive amount with the words
 * "with us", never as "₦-…", and never called "credit" (that word belongs
 * to goods taken).
 *   - Customers list row and customer page header wording; a debtor's plain
 *     balance is unchanged.
 *   - Statement: amounts print signed (+ credit / − payment, matching the
 *     customer's page), a Running Balance column walks the entries, and the
 *     footer uses the same words.
 *   - Who Owes Me gains a Money With Us section: membership (payment-only
 *     and overpaid customers in, debtors and zero-balance out), biggest
 *     first, the since date, the view's search covering both sections, and
 *     a debtor moving sections when he pays past zero.
 *
 * Run in Node (from the repo root):
 *   node apps/gbesebook/tests/balance-words.js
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
function tab(view) {
  click(document.querySelector(`.tabbar__btn[data-view="${view}"]`));
}
const viewText = () => document.querySelector('#view').textContent;
const rowFor = name => $$('.sk-list-row').find(r => r.textContent.includes(name));

// ---------------------------------------------------------------------------
// Seed — James paid ahead ₦1,000,000; Dan owes; Zara is settled; Ola overpaid
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const james = await db.Customer.add({ fullName: 'James Abiola', phone: '08030000001' });
await db.Entry.add({ customer: james, kind: 'payment', item: 'Paid ahead', amount: 1000000, date: '2026-12-02' });
const dan = await db.Customer.add({ fullName: 'Dan Debtor', phone: '08030000002' });
await db.Entry.add({ customer: dan, kind: 'credit', item: 'Rice', amount: 20000, date: '2026-11-15' });
const zara = await db.Customer.add({ fullName: 'Zara Zero', phone: '08030000003' });
await db.Entry.add({ customer: zara, kind: 'credit', item: 'Oil', amount: 5000, date: '2026-11-10' });
await db.Entry.add({ customer: zara, kind: 'payment', item: 'Payment', amount: 5000, date: '2026-11-12' });
const ola = await db.Customer.add({ fullName: 'Ola Over', phone: '08030000004' });
await db.Entry.add({ customer: ola, kind: 'credit', item: 'Yam', amount: 50000, date: '2026-11-05' });
await db.Entry.add({ customer: ola, kind: 'payment', item: 'Payment', amount: 100000, date: '2026-11-20' });

await import('../app.js');

// ---------------------------------------------------------------------------
// A — Customers list wording
// ---------------------------------------------------------------------------

await until(() => rowFor('James Abiola'), 'customers list renders');
check('payment-only row reads "Balance: ₦1,000,000 with us"',
  rowFor('James Abiola').textContent.includes('Balance: ₦1,000,000 with us'));
check('overpaid row reads "Balance: ₦50,000 with us"',
  rowFor('Ola Over').textContent.includes('Balance: ₦50,000 with us'));
const danRow = rowFor('Dan Debtor').textContent;
check('a debtor still reads a plain balance, no "with us"',
  danRow.includes('Balance: ₦20,000') && !danRow.includes('with us'));
check('no list row prints negative money',
  !$$('.sk-list-row').some(r => r.textContent.includes('₦-')));

// ---------------------------------------------------------------------------
// B — Customer page header wording
// ---------------------------------------------------------------------------

click(rowFor('James Abiola').querySelector('div'));
await until(() => viewText().includes('with us (paid ahead)'), 'James page renders');
check('header reads "Balance: ₦1,000,000 with us (paid ahead)"',
  viewText().includes('Balance: ₦1,000,000 with us (paid ahead)'));
check('the page never prints negative money', !viewText().includes('₦-'));
tab('customers');
await until(() => rowFor('Dan Debtor'), 'back to the list');
click(rowFor('Dan Debtor').querySelector('div'));
await until(() => viewText().includes('Balance: ₦20,000'), 'Dan page renders');
check('debtor header is the plain balance', !viewText().includes('with us'));

// ---------------------------------------------------------------------------
// C — Statements: signed amounts, running balance, footer
// ---------------------------------------------------------------------------

async function openStatement(name) {
  tab('reports');
  await until(() => document.querySelector('.sk-report-search'), 'report chooser renders');
  const search = document.querySelector('.sk-report-search');
  // The chooser loads its list async; re-typing is idempotent and covers a
  // first keystroke that lands before the list is ready.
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

const jamesStmt = await openStatement('James Abiola');
const jHead = $$('thead th', jamesStmt).map(th => th.textContent);
const jRows = $$('tbody tr', jamesStmt);
const jText = jamesStmt.textContent;
check('statement has a Running Balance column', jHead.includes('Running Balance'));
check('the payment prints signed, matching the page', jText.includes('− ₦1,000,000'));
check('the last running balance reads "₦1,000,000 with us"',
  jRows.length === 1 && jRows[0].querySelectorAll('td')[jHead.length - 1].textContent.trim() === '₦1,000,000 with us');
check('the statement footer says "with us"', jText.includes('₦1,000,000 with us'));
check('the statement never prints negative money', !jText.includes('₦-'));

const olaStmt = await openStatement('Ola Over');
const oHead = $$('thead th', olaStmt).map(th => th.textContent);
const oRows = $$('tbody tr', olaStmt);
const oText = olaStmt.textContent;
const lastCell = tr => tr.querySelectorAll('td')[oHead.length - 1].textContent.trim();
check('overpayment statement signs both amounts', oText.includes('+ ₦50,000') && oText.includes('− ₦100,000'));
check('running balance walks +50,000 then 50,000 with us',
  oRows.length === 2 && lastCell(oRows[0]) === '₦50,000' && lastCell(oRows[1]) === '₦50,000 with us');

// ---------------------------------------------------------------------------
// D — Money With Us section
// ---------------------------------------------------------------------------

const owingCards = () => $$('.balance-card').filter(c => !c.closest('.sk-withus-cards'));
const withUsCards = () => $$('.sk-withus-cards .balance-card');
tab('owing');
await until(() => owingCards().some(c => c.textContent.includes('Dan Debtor')), 'owing view renders');
check('the debtor is under Who Owes Me', true);
check('James is NOT under Who Owes Me', !owingCards().some(c => c.textContent.includes('James Abiola')));
const heading = document.querySelector('.sk-withus-heading');
check('the Money With Us heading shows', !!heading && heading.textContent.trim() === 'Money With Us'
  && heading.style.display !== 'none');
const wu = withUsCards().map(c => c.textContent);
const jamesCard = wu.find(t => t.includes('James Abiola')) || '';
check('James is under Money With Us with amount and since date',
  jamesCard.includes('₦1,000,000 with us') && jamesCard.includes('With us since 2026-12-02'));
check('Ola is under Money With Us with ₦50,000', (wu.find(t => t.includes('Ola Over')) || '').includes('₦50,000 with us'));
check('biggest amount first in Money With Us',
  wu.findIndex(t => t.includes('James Abiola')) < wu.findIndex(t => t.includes('Ola Over')));
check('a zero-balance customer is in neither section',
  !owingCards().some(c => c.textContent.includes('Zara Zero')) && !wu.some(t => t.includes('Zara Zero')));
check('the debtor is not in Money With Us', !wu.some(t => t.includes('Dan Debtor')));

const search = document.querySelector('.sk-owing-search');
type(search, 'over');
await until(() => withUsCards().length === 1, 'search filters Money With Us too');
check('the Who Owes Me search covers both sections',
  withUsCards()[0].textContent.includes('Ola Over'));
type(search, '');
await until(() => withUsCards().length === 2, 'clearing the search restores Money With Us');

// Dan pays past zero: he moves sections.
await db.Entry.add({ customer: dan, kind: 'payment', item: 'Payment', amount: 25000, date: '2026-12-02' });
tab('customers');
await until(() => rowFor('Dan Debtor'), 'list again');
tab('owing');
await until(() => withUsCards().some(c => c.textContent.includes('Dan Debtor')), 'Dan moves to Money With Us');
check('paying past zero moves the debtor to Money With Us',
  (withUsCards().find(c => c.textContent.includes('Dan Debtor')) || { textContent: '' }).textContent.includes('₦5,000 with us')
  && !owingCards().some(c => c.textContent.includes('Dan Debtor')));

console.log(failures === 0 ? `PASS: ${assertions} assertions` : `FAIL: ${failures} of ${assertions} assertions failed`);
process.exit(failures === 0 ? 0 : 1);
