/**
 * apps/gbesebook/tests/delete-cascade.js
 *
 * Phase 11 acceptance: the customer DETAIL view can delete a customer.
 * A customer with no entries deletes after a plain confirm; a customer
 * WITH entries gets a confirm that names the entry count, and only an
 * explicit "yes" cascades (entries first, then the customer). Declining
 * changes nothing. The data-layer guard in kit/db.js still refuses a
 * bare remove() (see delete-guard.js). Phase 32: the Customers LIST
 * row Delete runs this same cascade (sections d–e below).
 *
 * Drives the real app UI under jsdom + fake-indexeddb.
 *
 * Run in Node:
 *   node apps/gbesebook/tests/delete-cascade.js
 * (needs jsdom and fake-indexeddb:  npm i -D jsdom fake-indexeddb)
 */

try {
  await import('fake-indexeddb/auto');
} catch (_) {
  console.error('This test needs fake-indexeddb (npm i -D fake-indexeddb).');
  // eslint-disable-next-line no-undef
  process.exit(2);
}
let JSDOM;
try {
  ({ JSDOM } = await import('jsdom'));
} catch (_) {
  console.error('This test needs jsdom (npm i -D jsdom).');
  // eslint-disable-next-line no-undef
  process.exit(2);
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(appDir, 'index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/apps/gbesebook/', pretendToBeVisual: true });

// --- Browser globals the app expects ---------------------------------------
const alerts = [];
const confirmMessages = [];
let confirmAnswer = true;

globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.Option = dom.window.Option;
globalThis.Node = dom.window.Node;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.localStorage = dom.window.localStorage;
globalThis.confirm = (msg) => { confirmMessages.push(String(msg)); return confirmAnswer; };
globalThis.alert = (msg) => { alerts.push(String(msg)); };
dom.window.confirm = globalThis.confirm;
dom.window.alert = globalThis.alert;

// --- Harness helpers ---------------------------------------------------------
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

const { db } = await import('../generated/db.js');

// --- Seed --------------------------------------------------------------------
const today = '2026-01-01';
const bola = await db.Customer.add({ firstName: 'Bola', lastName: 'Empty', phone: '08033330001' });
const adaeze = await db.Customer.add({ firstName: 'Adaeze', phone: '08033330002' });
await db.Entry.add({ customer: adaeze, kind: 'credit', item: 'Rice', amount: 5000, date: today });
await db.Entry.add({ customer: adaeze, kind: 'credit', item: 'Beans', amount: 3000, date: today });
await db.Entry.add({ customer: adaeze, kind: 'payment', amount: 2000, date: today });
const chidi = await db.Customer.add({ firstName: 'Chidi', lastName: 'Keeper', phone: '08033330003' });
await db.Entry.add({ customer: chidi, kind: 'credit', item: 'Oil', amount: 1000, date: today });
const dapo = await db.Customer.add({ firstName: 'Dapo', lastName: 'Decline', phone: '08033330004' });
await db.Entry.add({ customer: dapo, kind: 'credit', item: 'Yam', amount: 4000, date: today });

// --- Boot the real app ---------------------------------------------------------
await import('../app.js');
const view = document.getElementById('view');
// Phase 32: the app boots to Home now — settle there, then open the list.
await until(() => document.querySelector('.sk-home'), 'home on boot');
document.querySelector('.sk-home-pivot[data-view-target="customers"]').click();
await until(() => view.textContent.includes('Adaeze'), 'customers list render');

function rowFor(name) {
  return [...view.querySelectorAll('.sk-list-row')].find(r => r.textContent.includes(name));
}
function buttonWith(text) {
  return [...view.querySelectorAll('button')].find(b => b.textContent.trim() === text);
}
async function openDetail(name) {
  // Phase 38: a row tap expands in place; the detail page opens from the
  // expansion's Open row.
  const row = rowFor(name);
  row.firstElementChild.click();
  await until(() => row.querySelector('.sk-row-open'), `expansion for ${name}`);
  row.querySelector('.sk-row-open').click();
  await until(() => buttonWith('Delete customer'), `detail view for ${name}`);
}
// Phase 38: row actions live behind the row's ⋮ menu.
async function menuAction(row, label) {
  row.querySelector('.sk-row-actions').click();
  await until(() => document.querySelector('.sk-row-menu'), 'row menu');
  const item = [...document.querySelectorAll('.sk-row-menu__row')]
    .find(b => b.textContent.trim() === label);
  if (!item) throw new Error('menu item not found: ' + label);
  item.click();
}

// (a) Detail-view delete of a customer with NO entries
{
  await openDetail('Bola Empty');
  const btn = buttonWith('Delete customer');
  report('(a) Detail view offers a quiet danger-styled "Delete customer" button (red text, Phase 30)',
    !!btn && btn.className.includes('btn-text-danger') && !btn.classList.contains('btn-danger'),
    btn ? btn.className : 'missing');

  confirmMessages.length = 0; alerts.length = 0; confirmAnswer = true;
  btn.click();
  await until(async () => (await db.Customer.get(bola)) === null, 'Bola deleted');
  report('(a) No-entry customer: plain confirm shown',
    confirmMessages.length === 1 && confirmMessages[0] === 'Delete "Bola Empty"? This cannot be undone.',
    JSON.stringify(confirmMessages));
  report('(a) No-entry customer: deleted, no alert', alerts.length === 0, JSON.stringify(alerts));
  await until(() => view.textContent.includes('Customers') && !view.textContent.includes('Bola Empty'),
    'back on customers list without Bola');
  report('(a) View returns to the customers list without her', true);
}

// (b) Customer WITH entries — declining the cascade confirm changes nothing
{
  await openDetail('Adaeze');
  confirmMessages.length = 0; alerts.length = 0; confirmAnswer = false;
  buttonWith('Delete customer').click();
  await sleep(300);
  report('(b) Cascade confirm names the entry count',
    confirmMessages.length === 1 &&
    confirmMessages[0].includes('Adaeze has 3 entries') &&
    confirmMessages[0].includes('also delete all 3 entries') &&
    confirmMessages[0].includes('This cannot be undone.'),
    JSON.stringify(confirmMessages));
  report('(b) Declined: customer untouched', (await db.Customer.get(adaeze)) !== null);
  report('(b) Declined: all 3 entries untouched',
    (await db.Entry.list({ customer: adaeze })).length === 3);
  report('(b) Declined: no alert, still on detail view',
    alerts.length === 0 && !!buttonWith('Delete customer'));
}

// (c) Customer WITH entries — accepting cascades, then removes the customer
{
  confirmMessages.length = 0; alerts.length = 0; confirmAnswer = true;
  buttonWith('Delete customer').click();
  await until(async () => (await db.Customer.get(adaeze)) === null, 'Adaeze deleted');
  report('(c) Accepted: customer deleted', true);
  report('(c) Accepted: all her entries deleted with her',
    (await db.Entry.list({ customer: adaeze })).length === 0);
  await until(() => !view.textContent.includes('Adaeze'), 'Adaeze gone from list');
  report('(c) Accepted: customers list no longer shows her', true);
  report('(c) Accepted: no alert fired', alerts.length === 0, JSON.stringify(alerts));
  const chidiNow = await db.Customer.withComputed(await db.Customer.get(chidi));
  report('(c) Other customers untouched (Chidi, balance ₦1,000)',
    chidiNow !== null && chidiNow.balance === 1000 &&
    (await db.Entry.list({ customer: chidi })).length === 1,
    `balance=${chidiNow && chidiNow.balance}`);
}

// (d) Phase 32 — the SAME cascade from the Customers LIST row Delete:
// declining leaves everything untouched (this path used to dead-end on
// the data-layer guard with a technical alert)
{
  confirmMessages.length = 0; alerts.length = 0; confirmAnswer = false;
  const dapoRow = rowFor('Dapo Decline');
  report('(d) The list row carries no inline Delete — its actions live behind ⋮ (Phase 38)',
    !dapoRow.querySelector('.sk-row-delete') && !!dapoRow.querySelector('.sk-row-actions'));
  await menuAction(dapoRow, 'Delete Customer');
  await sleep(300);
  report('(d) List delete confirm names the entry count, like the page',
    confirmMessages.length === 1 &&
    confirmMessages[0].includes('Dapo Decline has 1 entry') &&
    confirmMessages[0].includes('also delete all 1 entry') &&
    confirmMessages[0].includes('This cannot be undone.'),
    JSON.stringify(confirmMessages));
  report('(d) Declined: customer and entry untouched, no alert',
    (await db.Customer.get(dapo)) !== null &&
    (await db.Entry.list({ customer: dapo })).length === 1 && alerts.length === 0,
    JSON.stringify(alerts));
}

// (e) Phase 32 — accepting the list delete cascades and removes the customer
{
  confirmMessages.length = 0; alerts.length = 0; confirmAnswer = true;
  await menuAction(rowFor('Chidi Keeper'), 'Delete Customer');
  await until(async () => (await db.Customer.get(chidi)) === null, 'Chidi deleted from the list');
  report('(e) List delete: customer deleted', true);
  report('(e) List delete: his entry deleted with him',
    (await db.Entry.list({ customer: chidi })).length === 0);
  report('(e) List delete: no alert fired', alerts.length === 0, JSON.stringify(alerts));
  await until(() => !view.textContent.includes('Chidi Keeper'), 'Chidi gone from the list');
  report('(e) List delete: the list no longer shows him', true);
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
// eslint-disable-next-line no-undef
process.exit(failed === 0 ? 0 : 1);
