/**
 * apps/gbesebook/tests/tap-audit.js
 *
 * Phase 33 — tap audit for the GbeseBook surfaces the orders suite does
 * not already click end to end (jsdom + fake-indexeddb):
 *   (a) a Customers row opens that customer's page;
 *   (b) a Who Owes Me card opens the debtor's page;
 *   (c) an Advance Payments card opens that customer's page;
 *   (d) a legacy single Entry row in the Entries list opens its
 *       "Edit Entry" form (grouped order cards, their lines, the Paid
 *       line and the Edit action are covered by orders.js).
 *
 * Run in Node:
 *   node apps/gbesebook/tests/tap-audit.js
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

const { db } = await import('../generated/db.js');

// --- Seed --------------------------------------------------------------------
const dan = await db.Customer.add({ firstName: 'Dan', lastName: 'Debtor', phone: '08030000002' });
await db.Entry.add({ customer: dan, kind: 'credit', item: 'Rice', amount: 20000, date: '2026-11-15' });
const james = await db.Customer.add({ firstName: 'James', lastName: 'Abiola', phone: '08030000001' });
await db.Entry.add({ customer: james, kind: 'payment', item: 'Paid ahead', amount: 1000000, date: '2026-12-02' });
const zara = await db.Customer.add({ firstName: 'Zara', lastName: 'Zero', phone: '08030000003' });
await db.Entry.add({ customer: zara, kind: 'credit', item: 'Oil', amount: 5000, date: '2026-11-10' });

// --- Boot the real app ---------------------------------------------------------

// Phase 38: a row tap expands in place; the detail page opens from the
// expansion's Open row.
async function menuAction(row, label) {
  row.querySelector('.sk-row-actions').click();
  await until(() => document.querySelector('.sk-row-menu'), 'row menu');
  const item = [...document.querySelectorAll('.sk-row-menu__row')]
    .find(b => b.textContent.trim() === label);
  if (!item) throw new Error('menu item not found: ' + label);
  item.click();
}
async function openRow(row) {
  row.firstElementChild.click();
  await until(() => row.querySelector('.sk-row-open'), 'row expansion');
  row.querySelector('.sk-row-open').click();
}

await import('../app.js');
const view = document.getElementById('view');
await until(() => document.querySelector('.sk-home'), 'home on boot');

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
function rowFor(text) {
  return [...view.querySelectorAll('.sk-list-row')].find(r => r.textContent.includes(text));
}
async function onCustomerPage(name) {
  await until(() => {
    const h = view.querySelector('h1.detail-name');
    return h && h.textContent === name;
  }, 'customer page for ' + name);
}

// (a) Customers row -> customer page
{
  await tab('customers');
  await until(() => rowFor('Dan Debtor'), 'customers list render');
  await openRow(rowFor('Dan Debtor'));
  await onCustomerPage('Dan Debtor');
  report('(a) Tapping a Customers row opens that customer\u2019s page', true);
}

// (b) Who Owes Me card -> debtor's page
{
  await tab('owing');
  await until(() => [...view.querySelectorAll('.balance-card')].some(c => c.textContent.includes('Dan Debtor')),
    'owing cards render');
  [...view.querySelectorAll('.balance-card')].find(c => c.textContent.includes('Dan Debtor')).click();
  await onCustomerPage('Dan Debtor');
  report('(b) Tapping a Who Owes Me card opens the debtor\u2019s page', true);
}

// (c) Advance Payments card -> that customer's page
{
  await tab('owing');
  await until(() => [...view.querySelectorAll('.sk-advance-card')].some(c => c.textContent.includes('James Abiola')),
    'advance cards render');
  [...view.querySelectorAll('.sk-advance-card')].find(c => c.textContent.includes('James Abiola')).click();
  await onCustomerPage('James Abiola');
  report('(c) Tapping an Advance Payments card opens that customer\u2019s page', true);
}

// (d) Legacy single Entry row -> its Edit Entry form
{
  await tab('entries');
  await until(() => rowFor('Zara Zero'), 'entries list render');
  await menuAction(rowFor('Zara Zero'), 'Edit Entry');
  await until(() => {
    const h = view.querySelector('h1');
    return h && h.textContent === 'Edit Entry';
  }, 'edit entry form opens');
  report('(d) A legacy Entry row opens its Edit Entry form from its ⋮ menu (Phase 38)', true);
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
