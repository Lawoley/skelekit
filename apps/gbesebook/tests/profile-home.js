/**
 * apps/gbesebook/tests/profile-home.js
 *
 * Phase 32 — an EXISTING install (records already in the book) is never
 * gated by the profile setup: it boots straight to Home. Home's figures
 * agree with the sections they summarise, every pivot lands on its
 * section, and the profile — filled in later from the Profile tab —
 * names the header, the Home identity and the statement letterhead.
 *
 * Run in Node:
 *   node apps/gbesebook/tests/profile-home.js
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
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}

const { db } = await import('../generated/db.js');
const today = new Date().toISOString().slice(0, 10);
const adaeze = await db.Customer.add({ firstName: 'Adaeze', lastName: 'Obi', phone: '08031112222' });
await db.Entry.add({ customer: adaeze, kind: 'credit', item: 'Rice', amount: 5000, date: today });
await db.Entry.add({ customer: adaeze, kind: 'payment', amount: 1000, date: today });
const bala = await db.Customer.add({ firstName: 'Bala', lastName: 'Advance', phone: '08033334444' });
await db.Entry.add({ customer: bala, kind: 'payment', amount: 2000, date: '2026-11-01' });


// Phase 38: a row tap expands in place; the detail page opens from the
// expansion's Open row.
async function openRow(row) {
  row.querySelector('div').click();
  await until(() => row.querySelector('.sk-row-open'), 'row expansion');
  row.querySelector('.sk-row-open').click();
}

await import('../app.js');
const view = document.getElementById('view');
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
const pivot = (label) => [...view.querySelectorAll('.sk-home-pivot')]
  .find(b => (b.querySelector('.sk-home-pivot__label') || b).textContent.trim() === label);

// --- Boot: existing data is never gated; Home is the front door ---
await until(() => view.querySelector('.sk-home'), 'home on boot');
report('an install with records boots to Home, not the setup',
  !view.querySelector('.sk-profile-form'));
report('with no profile set, Home has no identity heading — the app name is never printed twice',
  !view.querySelector('.sk-home-identity')
  && document.querySelector('.app-hero__greeting').style.display === 'none');
report('and the setup prompt row is offered',
  !!view.querySelector('.sk-home-setup')
  && view.querySelector('.sk-home-setup .sk-home-pivot__label').textContent === 'Set up your shop profile');

// --- Figures ---
const stat = (label) => [...view.querySelectorAll('.sk-home-stat')]
  .find(t => t.querySelector('.sk-home-stat__label').textContent === label);
report('Total Outstanding is ₦4,000 (5,000 taken − 1,000 paid) — the hero headline',
  document.querySelector('.app-hero__headline-label').textContent === 'Total Outstanding'
  && document.querySelector('.app-hero__headline-value').textContent === '₦4,000');
report('its sub-line counts the debtors',
  document.querySelector('.app-hero__headline-sub').textContent === '1 customer owing');
report('the card no longer repeats the all-time advance total (it lives on the hero)', !stat('Total in Advance'));
report('Advances Today is ₦0 (the ₦2,000 advance was taken on an earlier date; the hero keeps it)',
  stat('Advances Today').querySelector('.sk-home-stat__value').textContent === '₦0'
  && document.querySelector('.app-hero__second-value').textContent === '₦2,000');
report('the card orders Goods Out Today, Paid Today, Advances Today',
  [...view.querySelectorAll('.sk-home-stat__label')].map(l => l.textContent).join('|') === 'Goods Out Today|Paid Today|Advances Today');
report('Goods Out Today is ₦5,000',
  stat('Goods Out Today').querySelector('.sk-home-stat__value').textContent === '₦5,000');
report('Paid Today is ₦1,000',
  stat('Paid Today').querySelector('.sk-home-stat__value').textContent === '₦1,000');

// --- Pivots land on their sections ---
pivot('Customers').click();
await until(() => view.querySelector('h1') && view.querySelector('h1').textContent === 'Customers',
  'customers pivot');
report('the Customers pivot lands on the Customers view', true);

await tab('home');
await until(() => view.querySelector('.sk-home'), 'home again');
pivot('Who Owes Me').click();
await until(() => view.textContent.includes('Total owed:'), 'owing view');
report('the Who Owes Me pivot lands on Who Owes Me', true);
report('Home’s outstanding equals the Who Owes Me total',
  view.textContent.includes('Total owed: ₦4,000'));

await tab('home');
await until(() => view.querySelector('.sk-home'), 'home a third time');
pivot('Add Entries').click();
await until(() => [...view.querySelectorAll('button')].some(b => b.textContent.trim() === 'Add Entries'),
  'entries view');
report('the Add Entries pivot lands where entries are added', true);

await tab('home');
await until(() => view.querySelector('.sk-home'), 'home a fourth time');
pivot('Reports').click();
await until(() => !view.querySelector('.sk-home'), 'reports view');
report('the Reports pivot lands on Reports', true);
report('Backup no longer lives in Reports (Phase 37: its one home is Settings)',
  !view.textContent.includes('Download Backup'));

// --- The Profile view, from the header disc's menu: fill it in later ---
document.querySelector('.app-header__disc').click();
await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden,
  'disc menu opens');
report('the header disc opens a menu, not the Profile view directly (Phase 37)', true);
[...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Profile').click();
await until(() => view.querySelector('.sk-profile-form'), 'profile form');
const form = view.querySelector('.sk-profile-form');
report('the Profile view shows this app’s declared labels',
  [...form.querySelectorAll('label')].some(l => l.textContent.trim() === 'Shop Name'));
report('the Profile view carries no storage-truth note (Phase 37: it lives in Settings)',
  !form.textContent.includes('Your book lives in this browser on this phone only'));
type(form.querySelector('[data-field="ownerName"] input'), 'Adaeze Obi');
type(form.querySelector('[data-field="shopName"] input'), "Adaeze's Provisions");
[...form.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Profile').click();
await until(() => document.querySelector('.app-header__profile').textContent === "Adaeze's Provisions",
  'header updated');
report('saving the profile puts the shop name in the header', true);

await tab('home');
await until(() => view.querySelector('.sk-home'), 'home with profile');
report('the hero greeting identity is now the shop name',
  document.querySelector('.app-header__profile').textContent === "Adaeze's Provisions");

// --- The statement letterhead carries the shop name ---
await tab('customers');
await until(() => [...view.querySelectorAll('.sk-list-row')]
  .some(r => r.textContent.includes('Adaeze Obi')), 'customers list');
await openRow([...view.querySelectorAll('.sk-list-row')]
  .find(r => r.textContent.includes('Adaeze Obi')));
await until(() => [...view.querySelectorAll('button')]
  .some(b => b.textContent.trim() === 'Statement'), 'customer page');
[...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Statement').click();
await until(() => view.querySelector('.statement-head__business'), 'statement renders');
report('the statement letterhead prints the shop name above Customer Statement',
  view.querySelector('.statement-head__business').textContent === "Adaeze's Provisions"
  && view.querySelector('.statement-head__title').textContent === 'Customer Statement');

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
