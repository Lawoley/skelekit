/**
 * apps/gbesebook/tests/balance-words.js
 *
 * Phase 23 (additions 2 + 3), reworded in Phase 27 — a negative balance is
 * an ADVANCE: money the customer paid ahead, to take goods against. It is
 * shown as "Advance: ₦…", never as "₦-…", never in the retired wording,
 * and never called "credit" (that word belongs to goods taken). Advance
 * amounts render in the payment green; debts stay red.
 *   - Customers list row and customer page header wording; a debtor's plain
 *     balance is unchanged.
 *   - Statement: amounts print signed (+ credit / − payment, matching the
 *     customer's page), an Outstanding column walks the entries (a
 *     negative cell reads "₦… advance"), and the footer uses the same words.
 *   - Who Owes Me is a pair of opposed sections: Who Owes Me (debts, with
 *     a "Total owed" line) and Advance Payments (advances, green, with a
 *     "Total in advance" line). Membership (payment-only and overpaid
 *     customers in, debtors and zero-balance out), biggest first, the
 *     since date, the view's search covering both sections, and a debtor
 *     moving sections when he pays past zero.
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
const viewText = () => document.querySelector('#view').textContent;
const rowFor = name => $$('.sk-list-row').find(r => r.textContent.includes(name));
// Phase 38: a row tap expands in place; the detail page opens from the
// expansion's Open row.
async function openCustomer(name) {
  const row = rowFor(name);
  click(row.querySelector('div'));
  await until(() => row.querySelector('.sk-row-open'), 'expansion for ' + name);
  click(row.querySelector('.sk-row-open'));
}

// ---------------------------------------------------------------------------
// Seed — James paid ahead ₦1,000,000; Dan owes; Zara is settled; Ola overpaid
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const james = await db.Customer.add({ firstName: 'James', lastName: 'Abiola', phone: '08030000001' });
await db.Entry.add({ customer: james, kind: 'payment', item: 'Paid ahead', amount: 1000000, date: '2026-12-02' });
const dan = await db.Customer.add({ firstName: 'Dan', lastName: 'Debtor', phone: '08030000002' });
await db.Entry.add({ customer: dan, kind: 'credit', item: 'Rice', amount: 20000, date: '2026-11-15' });
const musa = await db.Customer.add({ firstName: 'Musa', lastName: 'Debtor', phone: '08030000005' });
await db.Entry.add({ customer: musa, kind: 'credit', item: 'Garri', amount: 30000, date: '2026-11-18' });
const zara = await db.Customer.add({ firstName: 'Zara', lastName: 'Zero', phone: '08030000003' });
await db.Entry.add({ customer: zara, kind: 'credit', item: 'Oil', amount: 5000, date: '2026-11-10' });
await db.Entry.add({ customer: zara, kind: 'payment', item: 'Payment', amount: 5000, date: '2026-11-12' });
const ola = await db.Customer.add({ firstName: 'Ola', lastName: 'Over', phone: '08030000004' });
await db.Entry.add({ customer: ola, kind: 'credit', item: 'Yam', amount: 50000, date: '2026-11-05' });
await db.Entry.add({ customer: ola, kind: 'payment', item: 'Payment', amount: 100000, date: '2026-11-20' });

await import('../app.js');

// Phase 32: the app boots to Home now — settle there, then open the list.
await until(() => document.querySelector('.sk-home'), 'home on boot');
await tab('customers');

await until(() => rowFor('James Abiola'), 'customers list renders');
check('payment-only row reads "Advance: ₦1,000,000"',
  rowFor('James Abiola').textContent.includes('Advance: ₦1,000,000'));
check('overpaid row reads "Advance: ₦50,000"',
  rowFor('Ola Over').textContent.includes('Advance: ₦50,000'));
const danRow = rowFor('Dan Debtor').textContent;
check('a debtor still reads a plain outstanding figure, no advance wording',
  danRow.includes('Outstanding: ₦20,000') && !danRow.includes('Advance'));
check('no list row prints negative money',
  !$$('.sk-list-row').some(r => r.textContent.includes('₦-')));
check('no list row uses the retired wording',
  !$$('.sk-list-row').some(r => /with us/i.test(r.textContent)));
const jamesMoneyLine = [...rowFor('James Abiola').querySelectorAll('.money')]
  .find(e => e.textContent.includes('Advance'));
check('the advance line on the list renders in the payment green',
  !!jamesMoneyLine && jamesMoneyLine.classList.contains('sk-kind--payment'));

// ---------------------------------------------------------------------------
// B — Customer page header wording
// ---------------------------------------------------------------------------

await openCustomer('James Abiola');
await until(() => viewText().includes('Advance: ₦1,000,000'), 'James page renders');
check('header reads "Advance: ₦1,000,000"',
  viewText().includes('Advance: ₦1,000,000'));
check('the page never prints negative money', !viewText().includes('₦-'));
const headerAdvance = document.querySelector('#view .detail-figure');
check('the header advance wears the advance style (green pill, Phase 31)',
  !!headerAdvance && headerAdvance.textContent.trim() === 'Advance: ₦1,000,000'
  && headerAdvance.classList.contains('detail-figure--advance'));
await tab('customers');
await until(() => rowFor('Dan Debtor'), 'back to the list');
await openCustomer('Dan Debtor');
await until(() => viewText().includes('Outstanding: ₦20,000'), 'Dan page renders');
check('debtor header is the plain outstanding figure, no advance wording', !viewText().includes('Advance'));

// ---------------------------------------------------------------------------
// C — Statements: signed amounts, running balance, footer
// ---------------------------------------------------------------------------

async function openStatement(name) {
  await tab('reports');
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
check('statement has an Outstanding column', jHead.includes('Outstanding'));
check('the payment prints signed, matching the page', jText.includes('− ₦1,000,000'));
check('the last outstanding cell reads "₦1,000,000 advance"',
  jRows.length === 1 && jRows[0].querySelectorAll('td')[jHead.length - 1].textContent.trim() === '₦1,000,000 advance');
check('the statement footer says "Advance: ₦1,000,000"', jText.includes('Advance: ₦1,000,000'));
check('the footer lines are label-only — his name is not prefixed onto them',
  !jText.includes('James Abiola Balance') && !jText.includes('James Abiola Last Activity')
  && !jText.includes('James Abiola Outstanding'));
check('the footer last-activity line is label-only', jText.includes('Last Activity: 2026-12-02'));
check('the statement never prints negative money', !jText.includes('₦-'));
check('the statement never uses the retired wording', !/with us/i.test(jText));

const olaStmt = await openStatement('Ola Over');
const oHead = $$('thead th', olaStmt).map(th => th.textContent);
const oRows = $$('tbody tr', olaStmt);
const oText = olaStmt.textContent;
const lastCell = tr => tr.querySelectorAll('td')[oHead.length - 1].textContent.trim();
check('overpayment statement signs both amounts', oText.includes('+ ₦50,000') && oText.includes('− ₦100,000'));
check('outstanding walks +50,000 then 50,000 advance',
  oRows.length === 2 && lastCell(oRows[0]) === '₦50,000' && lastCell(oRows[1]) === '₦50,000 advance');
check('the overpayment footer is label-only too',
  oText.includes('Advance: ₦50,000') && !oText.includes('Ola Over Balance') && !oText.includes('Ola Over Last Activity'));

// ---------------------------------------------------------------------------
// D — The two opposed sections: Who Owes Me and Advance Payments
// ---------------------------------------------------------------------------

const owingCards = () => $$('.balance-card').filter(c => !c.closest('.sk-advance-cards'));
const advanceCards = () => $$('.sk-advance-cards .balance-card');
await tab('owing');
await until(() => owingCards().some(c => c.textContent.includes('Dan Debtor')), 'owing view renders');
check('the debtor is under Who Owes Me', true);
check('James is NOT under Who Owes Me', !owingCards().some(c => c.textContent.includes('James Abiola')));
check('both debtors are under Who Owes Me',
  owingCards().some(c => c.textContent.includes('Musa Debtor')));
check('the Who Owes Me heading is NOT printed twice (Phase 31: the view title is the heading)',
  !document.querySelector('.sk-owing-heading'));
check('the owed total sums every debtor', viewText().includes('Total owed: ₦50,000'));
const heading = document.querySelector('.sk-advance-heading');
check('the Advance Payments heading shows', !!heading && heading.textContent.trim() === 'Advance Payments'
  && heading.style.display !== 'none');
check('the advance total sums every advance', viewText().includes('Total in advance: ₦1,050,000'));
const adv = advanceCards().map(c => c.textContent);
const jamesCard = adv.find(t => t.includes('James Abiola')) || '';
check('James is under Advance Payments with amount and since date',
  jamesCard.includes('₦1,000,000') && jamesCard.includes('Advance since 2026-12-02'));
check('the advance card never uses the retired wording', !/with us/i.test(jamesCard));
const jamesCardEl = advanceCards().find(c => c.textContent.includes('James Abiola'));
check('the advance card carries the green modifier and a plain amount element',
  !!jamesCardEl && jamesCardEl.classList.contains('balance-card--advance')
  && !!jamesCardEl.querySelector('.balance-card__amount'));
check('Ola is under Advance Payments with ₦50,000', (adv.find(t => t.includes('Ola Over')) || '').includes('₦50,000'));
check('biggest amount first in Advance Payments',
  adv.findIndex(t => t.includes('James Abiola')) < adv.findIndex(t => t.includes('Ola Over')));
check('a zero-balance customer is in neither section',
  !owingCards().some(c => c.textContent.includes('Zara Zero')) && !adv.some(t => t.includes('Zara Zero')));
check('the debtor is not in Advance Payments', !adv.some(t => t.includes('Dan Debtor')));

const search = document.querySelector('.sk-owing-search');
type(search, 'over');
await until(() => advanceCards().length === 1, 'search filters Advance Payments too');
check('the Who Owes Me search covers both sections',
  advanceCards()[0].textContent.includes('Ola Over'));
type(search, '');
await until(() => advanceCards().length === 2, 'clearing the search restores Advance Payments');

// Dan pays past zero: he moves sections, and both totals follow.
await db.Entry.add({ customer: dan, kind: 'payment', item: 'Payment', amount: 25000, date: '2026-12-02' });
await tab('customers');
await until(() => rowFor('Dan Debtor'), 'list again');
await tab('owing');
await until(() => advanceCards().some(c => c.textContent.includes('Dan Debtor')), 'Dan moves to Advance Payments');
check('paying past zero moves the debtor to Advance Payments',
  (advanceCards().find(c => c.textContent.includes('Dan Debtor')) || { textContent: '' }).textContent.includes('₦5,000')
  && !owingCards().some(c => c.textContent.includes('Dan Debtor')));
check('the totals follow the move',
  viewText().includes('Total owed: ₦30,000') && viewText().includes('Total in advance: ₦1,055,000'));

console.log(failures === 0 ? `PASS: ${assertions} assertions` : `FAIL: ${failures} of ${assertions} assertions failed`);
process.exit(failures === 0 ? 0 : 1);
