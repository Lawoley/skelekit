/**
 * apps/gbesebook/tests/list-order.js
 *
 * Phase 17 — sorting + search across GbeseBook (kit list renderer,
 * hand-written views, report chooser):
 *   - Sorting is one "Sort by: <current> ▾" dropdown (.sk-sort-button,
 *     .sk-sort-menu, .sk-sort-option): the current order is ticked, choosing
 *     applies at once, clicking elsewhere closes it without changing the order.
 *   - Customers: alphabetical by name by default (case-insensitive);
 *     the sort dropdown re-orders by Biggest Outstanding; the search bar
 *     filters by name and by phone digits, and clearing restores.
 *   - Entries (global): newest date first by default; Oldest reverses.
 *     The entry form's Customer dropdown is alphabetical.
 *   - A customer's own entry list: newest first; Biggest Amount switch.
 *   - Who Owes Me: default Biggest; Oldest Debt keeps the defaulter
 *     order (oldest unpaid first); search narrows within that order.
 *   - Reports chooser (search-first): no names until you type, matches
 *     only, capped at 30 with an overflow line; tapping a match produces
 *     that customer's statement and is remembered in a Recent row (max 5).
 *   - F — Scale: lists render at most 50 rows with Show More (+50) and a
 *     'Showing X of Y' line; search reaches records beyond the rendered 50.
 *
 * Run in Node (from the repo root):
 *   node apps/gbesebook/tests/list-order.js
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
function btnByText(text, root = document) {
  return $$('button', root).find(b => b.textContent.trim() === text);
}
function openSortMenu(root = document) {
  click($$('.sk-sort-button', root)[0]);
  return $$('.sk-sort-option', root);
}
function chooseSort(label, root = document) {
  const opt = openSortMenu(root).find(o => o.textContent.replace(/^✓ /, '').trim() === label);
  if (!opt) throw new Error('no sort option: ' + label);
  click(opt);
}
function sortButtonText(root = document) {
  return $$('.sk-sort-button', root)[0].textContent;
}
function menuIsOpen(root = document) {
  return $$('.sk-sort-menu', root).some(m => m.style.display !== 'none');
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
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
// Phase 39: entry dates now render in human form ("1 Dec 2026") — text-matching
// checks use the display form; stored/seeded dates stay ISO.
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const daysAgoDisplay = (n) => { const d = new Date(Date.now() - n * 864e5); return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const rowTitles = () => $$('.sk-list-row .sk-row-title').map(t => t.textContent.trim());

// ---------------------------------------------------------------------------
// Seed — customers out of order, entries on distinct dates
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const zainab = await db.Customer.add({ firstName: 'Zainab', lastName: 'Bello', phone: '0803 111 2222' });
const adaeze = await db.Customer.add({ firstName: 'adaeze', lastName: 'Obi', phone: '0805 333 4444' });
const bola = await db.Customer.add({ firstName: 'Bola', lastName: 'Ahmed', phone: '0906 555 6666' });
check('seed customers created', [zainab, adaeze, bola].every(Number.isInteger));

await db.Entry.add({ customer: zainab, kind: 'credit', item: 'Rice', amount: 5000, date: daysAgo(60) });
await db.Entry.add({ customer: bola, kind: 'credit', item: 'Oil', amount: 3000, date: daysAgo(30) });
await db.Entry.add({ customer: adaeze, kind: 'credit', item: 'Beans', amount: 9000, date: daysAgo(10) });
await db.Entry.add({ customer: adaeze, kind: 'payment', amount: 1000, date: daysAgo(2) });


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

// ---------------------------------------------------------------------------
// A — Customers: default alphabetical, sort switch, search
// ---------------------------------------------------------------------------

await until(() => rowTitles().length === 3, 'customers list renders');
check('customers default order is alphabetical, case-insensitive',
  JSON.stringify(rowTitles()) === JSON.stringify(['adaeze Obi', 'Bola Ahmed', 'Zainab Bello']));

check('sort button rests as "Sort by: Name ▾"', sortButtonText() === 'Sort by: Name ▾');
{
  const opts = openSortMenu();
  const ticked = opts.filter(o => o.textContent.startsWith('✓'));
  check('open menu ticks exactly one option, the current order (Name)',
    ticked.length === 1 && ticked[0].textContent === '✓ Name');
  click(document.body);
  check('clicking elsewhere closes the menu', !menuIsOpen());
  check('closing without choosing leaves the order and label unchanged',
    sortButtonText() === 'Sort by: Name ▾'
    && JSON.stringify(rowTitles()) === JSON.stringify(['adaeze Obi', 'Bola Ahmed', 'Zainab Bello']));
}
chooseSort('Biggest Outstanding');
await until(() => rowTitles()[0] === 'adaeze Obi' && rowTitles()[1] === 'Zainab Bello',
  'customers re-order by biggest balance');
check('button label updates to the chosen order', sortButtonText() === 'Sort by: Biggest Outstanding ▾');
check('Biggest Outstanding order: 8000, 5000, 3000',
  JSON.stringify(rowTitles()) === JSON.stringify(['adaeze Obi', 'Zainab Bello', 'Bola Ahmed']));

chooseSort('Name');
await until(() => rowTitles()[2] === 'Zainab Bello', 'customers back to name order');

const custSearch = document.querySelector('.sk-list-search');
check('customers search bar present', !!custSearch);
type(custSearch, 'zain');
await until(() => rowTitles().length === 1, 'search narrows to one customer');
check('search by partial name finds Zainab', rowTitles()[0] === 'Zainab Bello');
type(custSearch, '555');
await until(() => rowTitles().length === 1 && rowTitles()[0] === 'Bola Ahmed',
  'search by phone digits finds Bola');
check('search matches phone digits', rowTitles()[0] === 'Bola Ahmed');
type(custSearch, '');
await until(() => rowTitles().length === 3, 'clearing search restores the full list');
check('clearing search restores all customers', rowTitles().length === 3);

// ---------------------------------------------------------------------------
// B — Entries: newest first by default, Oldest switch, form picker sorted
// ---------------------------------------------------------------------------

await tab('entries');
await until(() => rowTitles().length === 4, 'entries list renders');
check('entries default order is newest date first, each row naming its customer',
  JSON.stringify(rowTitles()) === JSON.stringify(['adaeze Obi', 'adaeze Obi', 'Bola Ahmed', 'Zainab Bello']));

chooseSort('Oldest');
await until(() => rowTitles()[0] === 'Zainab Bello', 'entries re-order oldest first');
check('Oldest order reverses the list',
  JSON.stringify(rowTitles()) === JSON.stringify(['Zainab Bello', 'Bola Ahmed', 'adaeze Obi', 'adaeze Obi']));

click(btnByText('Add Entries'));
await until(() => document.querySelector('#view form'), 'batch form opens');
const custPicker = document.querySelector('#view form .sk-ref-picker');
click(custPicker.querySelector('.sk-ref-picker-button'));
await until(() => custPicker.querySelectorAll('.sk-ref-picker-option').length === 3, 'customer options load');
const optionTexts = [...custPicker.querySelectorAll('.sk-ref-picker-option')].map(o => o.textContent);
check('batch form customer picker is alphabetical',
  JSON.stringify(optionTexts) === JSON.stringify(['adaeze Obi', 'Bola Ahmed', 'Zainab Bello']));

// ---------------------------------------------------------------------------
// C — Customer detail: her entries newest first, Biggest Amount switch
// ---------------------------------------------------------------------------

await tab('customers');
await until(() => rowTitles().length === 3, 'customers list renders again');
const adaRow = $$('.sk-list-row').find(r => r.textContent.includes('adaeze Obi'));
await openRow(adaRow);
await until(() => btnByText('Add Entries'), 'customer detail renders');
const detailRows = () => $$('.sk-list-row');
await until(() => detailRows().length === 2, 'detail entry list renders');
check('detail entries are newest first',
  detailRows()[0].textContent.includes(daysAgoDisplay(2)) && detailRows()[1].textContent.includes(daysAgoDisplay(10)));

chooseSort('Biggest Amount');
await until(() => detailRows()[0].textContent.includes(daysAgoDisplay(10)), 'detail entries re-order by amount');
check('Biggest Amount puts the ₦9,000 credit first',
  detailRows()[0].textContent.includes(daysAgoDisplay(10)) && detailRows()[1].textContent.includes(daysAgoDisplay(2)));

// ---------------------------------------------------------------------------
// D — Who Owes Me: default Biggest, Oldest Debt order, search within order
// ---------------------------------------------------------------------------

await tab('owing');
const cardNames = () => $$('.balance-card__name').map(t => t.textContent.trim());
await until(() => cardNames().length === 3, 'owing cards render');
check('owing sort button rests as "Sort by: Biggest ▾"', sortButtonText() === 'Sort by: Biggest ▾');
check('owing default order is Biggest balance first',
  JSON.stringify(cardNames()) === JSON.stringify(['adaeze Obi', 'Zainab Bello', 'Bola Ahmed']));

chooseSort('Oldest Debt');
await until(() => cardNames()[0] === 'Zainab Bello', 'owing re-orders to oldest debt');
check('Oldest Debt keeps the defaulter order (oldest unpaid first)',
  JSON.stringify(cardNames()) === JSON.stringify(['Zainab Bello', 'Bola Ahmed', 'adaeze Obi']));

check('owing sort button reads "Sort by: Oldest Debt ▾" after choosing', sortButtonText() === 'Sort by: Oldest Debt ▾');
{
  // Part 15: the Advance Payments section now carries its own control, so the
  // tick is read from the owing control alone (the first .sk-sort-control).
  const opts = openSortMenu($$('.sk-sort-control')[0]);
  const ticked = opts.filter(o => o.textContent.startsWith('✓'));
  check('owing menu ticks exactly the current order', ticked.length === 1 && ticked[0].textContent === '✓ Oldest Debt');
  click(document.body);
  check('owing menu closes on outside click, order unchanged',
    !menuIsOpen() && JSON.stringify(cardNames()) === JSON.stringify(['Zainab Bello', 'Bola Ahmed', 'adaeze Obi']));
}

const owingSearch = document.querySelector('.sk-owing-search');
check('owing search bar present', !!owingSearch);
type(owingSearch, 'bola');
await until(() => cardNames().length === 1, 'owing search narrows');
check('owing search narrows to the matching debtor', cardNames()[0] === 'Bola Ahmed');
type(owingSearch, '');
await until(() => cardNames().length === 3, 'owing search clear restores');
check('owing full list returns in the same (Oldest Debt) order',
  JSON.stringify(cardNames()) === JSON.stringify(['Zainab Bello', 'Bola Ahmed', 'adaeze Obi']));

// ---------------------------------------------------------------------------
// E — Reports chooser: search-first, capped, tap runs the statement, recents row
// ---------------------------------------------------------------------------

await tab('reports');
await until(() => document.querySelector('.sk-report-search'), 'reports view renders');
check('report chooser lists customers with entries before typing (Phase 38, Item 6)',
  $$('.sk-report-choice').length > 0);
check('report chooser shows no search prompt',
  !(document.querySelector('.sk-report-prompt')?.textContent || '').includes('Type a name to search'));

const reportSearch = document.querySelector('.sk-report-search');
check('report search bar present', !!reportSearch);
const initialChoices = $$('.sk-report-choice').length;
type(reportSearch, 'zai');
await until(() => $$('.sk-report-choice').length === 1, 'report search narrows the choices');
check('report search offers only the match',
  $$('.sk-report-choice')[0].textContent.trim() === 'Zainab Bello');
type(reportSearch, '');
await until(() => $$('.sk-report-choice').length === initialChoices, 'report search clear restores the full list');
check('report chooser returns to the full eligible list after clearing (Phase 38, Item 6)',
  $$('.sk-report-choice').length === initialChoices && initialChoices > 0);
check('no search prompt ever returns', !document.querySelector('.sk-report-prompt'));

for (let i = 1; i <= 35; i++) {
  const n = String(i).padStart(2, '0');
  const tp = await db.Customer.add({ firstName: 'Testperson', lastName: n, phone: '0700 000 00' + n });
  await db.Entry.add({ customer: tp, kind: 'credit', item: 'Rice', amount: 100, date: '2026-11-30' });
}
await tab('customers');
await new Promise(r => setTimeout(r, 100));
await tab('reports');
await until(() => document.querySelector('.sk-report-search'), 'reports view re-renders');
const reportSearch2 = document.querySelector('.sk-report-search');
type(reportSearch2, 'testperson');
await until(() => $$('.sk-report-choice').length === 30, 'chooser caps at 30');
check('chooser renders exactly 30 matches', $$('.sk-report-choice').length === 30);
check('overflow line says Showing 30 of 35',
  (document.querySelector('.sk-report-more')?.textContent || '').includes('Showing 30 of 35'));

click($$('.sk-report-choice').find(b => b.textContent.trim() === 'Testperson 35'));
await until(() => document.getElementById('view').textContent.includes('Customer Statement')
  && document.getElementById('view').textContent.includes('Testperson 35'),
  'statement renders for the chosen customer');
check('choosing a name produces that customer\'s statement', true);

await tab('customers');
await new Promise(r => setTimeout(r, 100));
await tab('reports');
await until(() => document.querySelector('.sk-report-search'), 'reports view re-renders after a statement');
check('no recents mechanism remains: opening a statement shrinks nothing (Phase 38, Item 6)',
  !document.querySelector('.sk-report-recents-label') && $$('.sk-report-recent').length === 0
  && $$('.sk-report-choice').length === 30);
type(document.querySelector('.sk-report-search'), 'testperson');
await until(() => $$('.sk-report-choice').length > 0, 'query shows matches');
check('typing a query still narrows the full list', $$('.sk-report-recent').length === 0);

// ---------------------------------------------------------------------------
// F — Scale: render cap + Show More
// ---------------------------------------------------------------------------

await tab('customers');
await new Promise(r => setTimeout(r, 100));
for (let i = 1; i <= 82; i++) {
  const n = String(i).padStart(2, '0');
  await db.Customer.add({ firstName: 'Scale', lastName: 'Person ' + n, phone: '0800 000 00' + n });
}
await tab('reports');
await new Promise(r => setTimeout(r, 100));
await tab('customers');
await until(() => $$('.sk-list-row').length === 50, 'customers list renders 50 rows');
const countText = () => document.querySelector('.sk-list-count')?.textContent.trim();
check('exactly 50 rows rendered of 120', $$('.sk-list-row').length === 50);
check('count line reads Showing 50 of 120', countText() === 'Showing 50 of 120');
check('Show More button exists', !!document.querySelector('.sk-list-more'));

click(document.querySelector('.sk-list-more'));
await until(() => $$('.sk-list-row').length === 100, 'Show More renders 100 rows');
check('after Show More, 100 rows', $$('.sk-list-row').length === 100);
check('count line reads Showing 100 of 120', countText() === 'Showing 100 of 120');

click(document.querySelector('.sk-list-more'));
await until(() => $$('.sk-list-row').length === 120, 'second Show More renders 120 rows');
check('after second Show More, 120 rows', $$('.sk-list-row').length === 120);
check('Show More button gone when all rendered', !document.querySelector('.sk-list-more'));

const scaleSearch = document.querySelector('.sk-list-search');
type(scaleSearch, 'Scale Person 82');
await until(() => $$('.sk-list-row').length === 1, 'search narrows to one row');
check('search finds exactly one row', $$('.sk-list-row').length === 1);
check('the row is Scale Person 82', $$('.sk-list-row')[0].textContent.includes('Scale Person 82'));
type(scaleSearch, '');
await until(() => $$('.sk-list-row').length === 50, 'clearing search returns to 50 rows');
check('clearing search renders 50 rows again', $$('.sk-list-row').length === 50);

// ---------------------------------------------------------------------------
// G — Who Owes Me: the Advance Payments section has its own Sort by
// ---------------------------------------------------------------------------

{
  const chidi = await db.Customer.add({ firstName: 'Chidi', lastName: 'Eze', phone: '0701 000 0001' });
  const ngozi = await db.Customer.add({ firstName: 'Ngozi', lastName: 'Dike', phone: '0701 000 0002' });
  const femi = await db.Customer.add({ firstName: 'Femi', lastName: 'Ade', phone: '0701 000 0003' });
  await db.Entry.add({ customer: chidi, kind: 'payment', amount: 4000, date: daysAgo(5) });
  await db.Entry.add({ customer: ngozi, kind: 'payment', amount: 7000, date: daysAgo(40) });
  await db.Entry.add({ customer: femi, kind: 'payment', amount: 2000, date: daysAgo(90) });

  await tab('home');
  await tab('owing');
  const advNames = () => $$('.sk-advance-card .balance-card__name').map(t => t.textContent.trim());
  const owingNames = () => $$('.balance-card:not(.sk-advance-card) .balance-card__name').map(t => t.textContent.trim());
  const buttons = () => $$('.sk-sort-button');
  const optionsOf = (i) => $$('.sk-sort-menu', buttons()[i].parentElement)[0];
  const choose = async (i, label) => {
    click(buttons()[i]);
    const opt = $$('.sk-sort-option', optionsOf(i)).find(o => o.textContent.replace(/^✓ /, '').trim() === label);
    if (!opt) throw new Error('no option ' + label);
    click(opt);
  };
  const J = JSON.stringify;
  await until(() => advNames().length === 3, 'advance cards render');
  const owingBefore = owingNames();
  check('two Sort by controls on the screen: owing first, advance second', buttons().length === 2);
  check('advance sort rests as "Sort by: Biggest ▾"', buttons()[1].textContent === 'Sort by: Biggest ▾');
  check('advance default is the largest advance first', J(advNames()) === J(['Ngozi Dike', 'Chidi Eze', 'Femi Ade']));
  check('advance menu offers the same three options as the owing menu',
    J($$('.sk-sort-option', optionsOf(1)).map(o => o.textContent.replace(/^✓ /, ''))) === J($$('.sk-sort-option', optionsOf(0)).map(o => o.textContent.replace(/^✓ /, ''))) &&
    $$('.sk-sort-option', optionsOf(1)).length === 3);

  await choose(1, 'Oldest Debt');
  await until(() => advNames()[0] === 'Femi Ade', 'advance re-orders to oldest');
  check('advance Oldest Debt is the longest-standing advance first', J(advNames()) === J(['Femi Ade', 'Ngozi Dike', 'Chidi Eze']));
  check('advance button reads "Sort by: Oldest Debt ▾"', buttons()[1].textContent === 'Sort by: Oldest Debt ▾');
  check('owing order and choice untouched by the advance sort',
    J(owingNames()) === J(owingBefore) && buttons()[0].textContent === 'Sort by: Biggest ▾');
  {
    click(buttons()[1]);
    const ticked = $$('.sk-sort-option', optionsOf(1)).filter(o => o.textContent.startsWith('✓'));
    check('advance menu ticks exactly the current order', ticked.length === 1 && ticked[0].textContent === '✓ Oldest Debt');
    click(document.body);
  }

  await choose(1, 'Name');
  await until(() => advNames()[0] === 'Chidi Eze', 'advance re-orders by name');
  check('advance Name orders by customer name', J(advNames()) === J(['Chidi Eze', 'Femi Ade', 'Ngozi Dike']));

  // Earlier sections seed further debtors, so the expected owing Name order is
  // the rendered debtor set sorted by name (same comparator rule as the app).
  const owingByName = [...owingBefore].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  check('owing Name order differs from its Biggest order in this seed', J(owingByName) !== J(owingBefore));
  await choose(0, 'Name');
  await until(() => J(owingNames()) === J(owingByName), 'owing re-orders by name');
  check('owing sort changed on its own', J(owingNames()) === J(owingByName) && buttons()[0].textContent === 'Sort by: Name ▾');
  check('advance order and choice untouched by the owing sort',
    J(advNames()) === J(['Chidi Eze', 'Femi Ade', 'Ngozi Dike']) && buttons()[1].textContent === 'Sort by: Name ▾');

  await choose(1, 'Biggest');
  await until(() => advNames()[0] === 'Ngozi Dike' && buttons()[1].textContent === 'Sort by: Biggest ▾', 'advance back to biggest');
  check('advance Biggest restored, owing still by Name',
    J(advNames()) === J(['Ngozi Dike', 'Chidi Eze', 'Femi Ade']) && J(owingNames()) === J(owingByName));
  check('advance total is the sum over every advance',
    (document.querySelector('.sk-advance-cards')?.previousElementSibling?.previousElementSibling?.textContent || '').replace(/[^0-9]/g, '').includes('13000'));
}

// ---------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------

console.log(`list-order (gbesebook): ${assertions} assertions, ${failures} failed`);
if (failures === 0) console.log('PASS');
process.exit(failures === 0 ? 0 : 1);
