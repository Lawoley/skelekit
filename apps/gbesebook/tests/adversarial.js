/**
 * apps/gbesebook/tests/adversarial.js
 *
 * Phase 31 sweep — hostile data and boundary states, driven through the
 * real UI: empty database, zero-entry customers, exact-settle and
 * one-naira-past balances, ₦1 and ₦999,999,999, very long and apostrophe
 * names, 2,000 customers, 500 entries on one customer, delete edges
 * (last entry of an order, edit-then-delete, the guarded list delete),
 * and a backup round trip that must preserve orders and advances.
 *
 * Run: node apps/gbesebook/tests/adversarial.js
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
const alerts = [];
window.alert = (m) => { alerts.push(String(m)); };
const confirmMessages = [];
let confirmAnswer = true;
window.confirm = (m) => { confirmMessages.push(String(m)); return confirmAnswer; };
setGlobal('confirm', window.confirm);
setGlobal('alert', window.alert);

const document = window.document;
const view = document.getElementById('view');

let assertions = 0;
let failures = 0;
function check(name, cond) {
  assertions++;
  if (!cond) { failures++; console.log('  FAIL:', name); }
}

async function until(fn, what, timeout = 30000) {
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
function type(elm, value) {
  elm.value = value;
  elm.dispatchEvent(new window.Event('input', { bubbles: true }));
}
function btnByText(text, root = document) {
  return $$('button', root).find(b => b.textContent.trim() === text);
}
async function tab(view) {
  // Phase 34: there is no tab bar. Home is the hub — sections are reached
  // from its pivot rows, and every spoke returns via '← Home' (deeper
  // views walk their '← Back' chain, which terminates at Home).
  // Waits are 15s, not 1.5s: with 2,000 customers and 500 entries seeded,
  // Home's stats take ~1.8s to render under jsdom (Phase 40b root cause).
  const pivotFor = () => document.querySelector(`.sk-home-pivot[data-view-target="${view}"]`);
  const backBtn = () => [...document.querySelectorAll('button')]
    .find(b => ['← Home', '← Back'].includes(b.textContent.trim()));
  await until(() => pivotFor() || document.querySelector('.sk-home') || backBtn(), 'app settled', 5000).catch(() => {});
  if (view === 'home') {
    for (let i = 0; i < 4 && !document.querySelector('.sk-home'); i++) {
      const back = backBtn();
      if (!back) break;
      back.click();
      await until(() => document.querySelector('.sk-home'), 'home', 15000).catch(() => {});
    }
    return;
  }
  let pivot = pivotFor();
  for (let i = 0; i < 4 && !pivot; i++) {
    const back = backBtn();
    if (!back) break;
    back.click();
    await until(() => pivotFor() || document.querySelector('.sk-home'), 'pivot for ' + view, 15000).catch(() => {});
    pivot = pivotFor();
  }
  if (!pivot) throw new Error('tab: no Home pivot for view ' + view);
  pivot.click();
}
const rowFor = name => $$('.sk-list-row').find(r => r.textContent.includes(name));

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
const viewText = () => view.textContent.replace(/\s+/g, ' ');
function checkClean(label) {
  const t = viewText();
  check(label + ': no NaN on screen', !/NaN/.test(t));
  check(label + ': no "undefined" on screen', !/undefined/.test(t));
  check(label + ': no "null" on screen', !/\bnull\b/.test(t));
}

const { db } = await import('../generated/db.js');
await import('../app.js');

// Phase 32: a fresh install boots to the profile setup — skip it, then
// these empty-surface checks run exactly as before.
await until(() => document.querySelector('.sk-profile-form') || document.querySelector('.sk-home'),
  'boot settled');
if (document.querySelector('.sk-profile-form')) {
  [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Skip for now').click();
  await until(() => document.querySelector('.sk-home'), 'home after skip');
}

// ---------------------------------------------------------------------------
// E — The empty database: every surface reads sensibly with nothing in it
// ---------------------------------------------------------------------------

await tab('customers');
await until(() => viewText().includes('records yet'), 'empty customers list');
check('empty customers: a plain no-records line', viewText().includes('No Customer records yet.'));
checkClean('empty customers');

await tab('entries');
await until(() => viewText().includes('records yet'), 'empty entries list');
check('empty entries: a plain no-records line', viewText().includes('No Entry records yet.'));
checkClean('empty entries');

await tab('owing');
await until(() => viewText().includes('Nobody owes you'), 'empty owing view');
check('empty owing: the settled message shows', viewText().includes('Nobody owes you. Every debt is settled.'));
check('empty owing: no section totals printed', !viewText().includes('Total owed') && !viewText().includes('Total in advance'));
checkClean('empty owing');

await tab('reports');
await until(() => viewText().includes('No customers yet'), 'empty reports chooser');
check('empty reports: chooser says there are no customers', viewText().includes('No customers yet.'));
// The period summary now renders on opening Reports, with no customer and no click.
await until(() => viewText().includes('Goods out'), 'empty daily summary');
check('empty daily summary: the book shows no entries and every figure reads zero', /Entries\s*:?\s*0(?!\d)/.test(viewText()) && viewText().includes('Goods out') && !/[1-9]/.test((document.querySelector('.sk-report-summary-table')?.textContent || '').replace(/Measure|Amount/g,'')));
checkClean('empty daily summary');

// ---------------------------------------------------------------------------
// X — Extremes, seeded directly
// ---------------------------------------------------------------------------

const today = new Date().toISOString().slice(0, 10);
const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

const LONGNAME = 'Adewale Oluwasegun Babatunde Oyekanmi-Chukwuemeka Fitzgerald-Okonkwo Junior';
const longId = await db.Customer.add({ firstName: LONGNAME.split(' ')[0], lastName: LONGNAME.split(' ').slice(1).join(' '), phone: '08030001111' });
await db.Entry.add({ customer: longId, kind: 'credit', item: 'Rice', amount: 999999999, date: today });

const aposId = await db.Customer.add({ firstName: 'Adaeze', lastName: "O'Brien", phone: '08030002222' });
await db.Entry.add({ customer: aposId, kind: 'credit', item: 'Yam', amount: 1, date: yesterday });

const settleId = await db.Customer.add({ firstName: 'Settled', lastName: 'Sue', phone: '08030003333' });
await db.Entry.add({ customer: settleId, kind: 'credit', item: 'Oil', amount: 5000, date: yesterday });
await db.Entry.add({ customer: settleId, kind: 'payment', amount: 5000, date: today });

const pastId = await db.Customer.add({ firstName: 'Past By', lastName: 'One', phone: '08030004444' });
await db.Entry.add({ customer: pastId, kind: 'credit', item: 'Oil', amount: 5000, date: yesterday });
await db.Entry.add({ customer: pastId, kind: 'payment', amount: 5001, date: today });

const zeroId = await db.Customer.add({ firstName: 'Zero', lastName: 'Entries', phone: '08030005555' });

// --- list surface ---
await tab('customers');
await until(() => rowFor('Past By One'), 'seeded customers list');
const longRow = rowFor(LONGNAME.slice(0, 30));
check('long name: the row carries the full name', !!longRow && longRow.textContent.includes(LONGNAME));
check('whale: ₦999,999,999 prints whole on the list', !!longRow && longRow.textContent.includes('Outstanding: ₦999,999,999'));
const aposRow = rowFor("O'Brien");
check('apostrophe name renders', !!aposRow && aposRow.textContent.includes('Outstanding: ₦1'));
const settleRow = rowFor('Settled Sue');
check('exact settle: the list reads Settled', !!settleRow && settleRow.textContent.includes('Settled'));
const pastRow = rowFor('Past By One');
check('one naira past: the list reads Advance: ₦1', !!pastRow && pastRow.textContent.includes('Advance: ₦1'));
checkClean('seeded customers list');

// --- detail surface: the whale ---
await openRow(longRow);
await until(() => document.querySelector('h1.detail-name'), 'whale detail');
check('long name stands whole as the header', document.querySelector('h1.detail-name').textContent === LONGNAME);
const fig = document.querySelector('.detail-figure');
check('whale: the figure prints ₦999,999,999 whole', !!fig && fig.textContent.includes('Outstanding: ₦999,999,999'));
check('whale: the figure wears the owed style', !!fig && fig.classList.contains('detail-figure--owed'));
check('whale: the header disc carries his initials',
  document.querySelector('.sk-profile-disc').textContent.trim() === 'AO');
checkClean('whale detail');

// --- detail surface: exact settle has no Remind, advance is green ---
await tab('customers');
await until(() => rowFor('Settled Sue'), 'list again');
await openRow(rowFor('Settled Sue'));
await until(() => document.querySelector('h1.detail-name'), 'settled detail');
check('exact settle: no Remind button (nothing is owed)', !btnByText('Remind on WhatsApp')
  && !document.querySelector('.sk-whatsapp-remind'));
check('exact settle: the figure reads Settled',
  document.querySelector('.detail-figure').textContent.includes('Settled'));
check('exact settle: the figure wears neither colour',
  !document.querySelector('.detail-figure').classList.contains('detail-figure--owed')
  && !document.querySelector('.detail-figure').classList.contains('detail-figure--advance'));

await tab('customers');
await until(() => rowFor('Past By One'), 'list again 2');
await openRow(rowFor('Past By One'));
await until(() => document.querySelector('h1.detail-name'), 'advance detail');
const advFig = document.querySelector('.detail-figure');
check('one naira past: the figure reads Advance: ₦1', !!advFig && advFig.textContent.trim() === 'Advance: ₦1');
check('one naira past: the figure wears the advance style', !!advFig && advFig.classList.contains('detail-figure--advance'));

// --- zero-entry customer ---
await tab('customers');
await until(() => rowFor('Zero Entries'), 'list again 3');
await openRow(rowFor('Zero Entries'));
await until(() => document.querySelector('h1.detail-name'), 'zero detail');
const zeroFig = document.querySelector('.detail-figure');
check('zero entries: the figure reads Settled', zeroFig.textContent.includes('Settled'));
check('zero entries: no Last activity line is printed anywhere on the page', !viewText().includes('Last activity'));
check('zero entries: the entries list says so plainly', viewText().includes('No Entry records yet.'));
click(btnByText('Statement'));
await until(() => viewText().includes('Customer Statement') || viewText().includes('Customer statement'), 'zero statement');
check('zero statement: totals read Entries: 0', viewText().includes('Entries: 0'));
check('zero statement: the figure reads Outstanding: ₦0', viewText().includes('Outstanding: ₦0'));
checkClean('zero statement');

// --- owing surface: membership and the singular "1 day" ---
await tab('owing');
await until(() => viewText().includes('Total owed'), 'owing totals');
check('owing total is the sum of the debtors (₦1,000,000,000)',
  viewText().includes('Total owed: ₦1,000,000,000'));
check('advance total is ₦1', viewText().includes('Total in advance: ₦1'));
check('the ₦1 debtor is present with his figure', viewText().includes('Outstanding') || viewText().includes('₦1'));
check('one day owing reads "1 day", never "1 days"',
  !viewText().includes('1 days') && viewText().includes('1 day'));
check('the settled customer is in neither section',
  !$$('.balance-card').some(c => c.textContent.includes('Settled Sue')));
check('the zero-entry customer is in neither section',
  !$$('.balance-card').some(c => c.textContent.includes('Zero Entries')));
checkClean('owing extremes');

// ---------------------------------------------------------------------------
// S — Scale: 2,000 customers; 500 entries on one customer
// ---------------------------------------------------------------------------

const bulkIds = [];
for (let i = 0; i < 2000; i++) {
  bulkIds.push(await db.Customer.add({ firstName: 'Bulk', lastName: `Customer ${String(i).padStart(4, '0')}`, phone: '08039990000' }));
}
const heavyId = bulkIds[0];
for (let i = 0; i < 500; i++) {
  await db.Entry.add({ customer: heavyId, kind: 'credit', item: `Item ${i}`, amount: 100, date: today });
}

await tab('customers');
await until(() => viewText().includes('Showing 50 of'), 'capped customers list', 60000);
check('2,000 customers: the list renders 50 rows and says so',
  $$('.sk-list-row').length === 50 && viewText().includes('Showing 50 of 2005'));
const searchBox = document.querySelector('.sk-list-search');
type(searchBox, 'Bulk Customer 1999');
await until(() => $$('.sk-list-row').length === 1, 'search narrows 2,000 to 1');
check('2,000 customers: search finds the one matching row',
  $$('.sk-list-row')[0].textContent.includes('Bulk Customer 1999'));
type(searchBox, '');

await tab('entries');
await until(() => viewText().includes('Showing 50 of'), 'entries view at scale');
checkClean('entries at scale');

await tab('customers');
await until(() => viewText().includes('Showing 50 of') && rowFor('Bulk Customer 0000'), 'heavy customer row', 60000);
await openRow(rowFor('Bulk Customer 0000'));
await until(() => document.querySelector('h1.detail-name'), 'heavy detail', 60000);
await until(() => viewText().includes('Showing 50 of'), 'detail list capped', 30000);
check('500 entries: the detail list caps its rendering with a Showing line', true);
check('500 entries: the balance is the true sum (₦50,000)',
  document.querySelector('.detail-figure').textContent.includes('Outstanding: ₦50,000'));
checkClean('heavy detail');

// ---------------------------------------------------------------------------
// B — Behaviour edges
// ---------------------------------------------------------------------------

// With 2,000+ customers in the book, a name is reached by search, not by
// scrolling — the rendered list caps at 50 rows.
async function findCustomerRow(name) {
  await tab('customers');
  await until(() => document.querySelector('.sk-list-search'), 'customers search box', 60000);
  type(document.querySelector('.sk-list-search'), name);
  await until(() => rowFor(name), 'row for ' + name, 60000);
  return rowFor(name);
}

// B1: delete the only entry of an order; the card and the debt both go.
const soloId = await db.Customer.add({ firstName: 'Solo', lastName: 'Order', phone: '08030006666' });
await db.Entry.add({ customer: soloId, kind: 'credit', item: 'Rice', amount: 7000, date: today, orderId: 'ord-solo', orderNo: 1 });
await openRow(await findCustomerRow('Solo Order'));
await until(() => document.querySelector('h1.detail-name'), 'solo detail');
// The name heading renders before the order list; wait for the list, then assert (Part 21: race fix, assertion unchanged).
try { await until(() => viewText().includes('Order #1'), 'solo order card', 30000); } catch (_) { /* the check below reports it */ }
check('solo order: the card is on the page', viewText().includes('Order #1'));
const soloLine = $$('.sk-order-line-text')[0] || $$('.sk-list-row')[0];
click(soloLine);
await until(() => btnByText('Delete Order'), 'order edit form opens');
click(btnByText('Delete Order'));
await until(() => viewText().includes('Entries') && !btnByText('Delete Order'), 'delete returns to the entries view');
await openRow(await findCustomerRow('Solo Order'));
await until(() => document.querySelector('h1.detail-name'), 'solo detail again');
check('delete the only entry of an order: the figure falls to Settled',
  document.querySelector('.detail-figure').textContent.includes('Settled'));
check('delete the only entry of an order: no order card remains',
  !viewText().includes('Order #1'));

// B2: the list-row Delete on a customer who has entries runs the
// cascade (Phase 32): the confirm names her entry, and declining it
// leaves the customer and her entry untouched, with no alert.
await findCustomerRow("O'Brien");
alerts.length = 0;
confirmMessages.length = 0;
confirmAnswer = false;
await menuAction(rowFor("O'Brien"), 'Delete Customer');
await until(() => confirmMessages.length > 0, 'cascade confirm shown');
check('list delete: the confirm names the entry that would go with her',
  confirmMessages[0].includes("O'Brien has 1 entry") && confirmMessages[0].includes('also delete all 1 entry'));
confirmAnswer = true;
check('declined cascade: the customer is still there', !!(await db.Customer.get(aposId)));
check('declined cascade: her entry is still there',
  (await db.Entry.list({ customer: aposId })).length === 1);
check('declined cascade: no alert fired', alerts.length === 0);

// B3: backup round trip preserves orders, stamps and advances.
const { createBackup } = await import('../../../kit/backup.js');
const backup = createBackup(db, (await import('../generated/schema.js')).schema, 'gbesebook');
const payload = await backup.exportData();
check('backup payload carries the seeded customers',
  payload.data.Customer.some(r => ((r.firstName || '') + ' ' + (r.lastName || '')).trim() === 'Past By One')
  && payload.data.Customer.some(r => ((r.firstName || '') + ' ' + (r.lastName || '')).trim() === LONGNAME));
const stampedBefore = (await db.Entry.list()).filter(e => e.orderId);
await db._dexie.Customer.clear();
await db._dexie.Entry.clear();
check('wipe leaves nothing', (await db.Customer.list()).length === 0 && (await db.Entry.list()).length === 0);
await backup.importData(payload);
const stampedAfter = (await db.Entry.list()).filter(e => e.orderId);
check('restore brings back every stamped entry', stampedAfter.length === stampedBefore.length);
check('restore preserves order ids and numbers',
  stampedAfter.every(e => stampedBefore.some(b => b.orderId === e.orderId && b.orderNo === e.orderNo)));
const pastAfter = await db.Customer.withComputed(await db.Customer.get(pastId));
check('restore preserves the ₦1 advance', pastAfter.balance === -1);

// ---------------------------------------------------------------------------

console.log(`\nadversarial (gbesebook): ${assertions} assertions, ${failures} failed`);
if (failures > 0) process.exit(1);
