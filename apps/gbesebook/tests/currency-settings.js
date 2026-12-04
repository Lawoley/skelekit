/**
 * apps/gbesebook/tests/currency-settings.js
 *
 * Phase 37 — currency. At the owner's direction, GbeseBook is not
 * limited to the naira, because worldwide use is expected. The currency is the
 * owner's profile setting (declared in the schema, edited in Settings),
 * never the app's assumption:
 *   - fresh install renders ₦ (NGN default) on every surface;
 *   - switching to $ in Settings re-renders the Home headline, the
 *     customer figure, order cards, the statement and the WhatsApp
 *     reminder in $ — immediately, everywhere;
 *   - the choice persists in the profile, rides the backup payload, and
 *     a restore through the Settings file input applies it;
 *   - switching back restores ₦;
 *   - grep-asserted: no '₦' literal remains in GbeseBook product code or
 *     in kit/forms.js / kit/reports.js — only kit/money.js's table.
 * Amounts are plain numbers in the owner's currency: no conversion is
 * asserted anywhere because none exists.
 *
 * Run in Node:
 *   node apps/gbesebook/tests/currency-settings.js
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
const repoRoot = join(appDir, '..', '..');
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
async function until(fn, what, timeout = 8000) {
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
const view = document.getElementById('view');
const headline = () => (document.querySelector('.app-hero__headline') || {}).textContent || '';
const figure = () => view.querySelector('.detail-figure').textContent;

// --- Source-level: the sign lives only in kit/money.js -----------------------
report('no ₦ literal in GbeseBook app.js', !readFileSync(join(appDir, 'app.js'), 'utf8').includes('₦'));
report('no ₦ literal in kit/forms.js', !readFileSync(join(repoRoot, 'kit', 'forms.js'), 'utf8').includes('₦'));
report('no ₦ literal in kit/reports.js', !readFileSync(join(repoRoot, 'kit', 'reports.js'), 'utf8').includes('₦'));
report('the ₦ lives in kit/money.js’s currency table', readFileSync(join(repoRoot, 'kit', 'money.js'), 'utf8').includes('₦'));

// --- Seed: one customer, ₦70,000 of credit (a single + a stamped order) -----
const { db } = await import('../generated/db.js');
const { schema } = await import('../generated/schema.js');
const custId = await db.Customer.add({ firstName: 'Currency', lastName: 'Case', phone: '0803 123 4567' });
await db.Entry.add({ customer: custId, kind: 'credit', item: 'Rice', quantity: 1, unitPrice: 50000, amount: 50000, date: '2026-12-01' });
await db.Entry.add({ customer: custId, kind: 'credit', item: 'Beans', quantity: 1, unitPrice: 20000, amount: 20000, date: '2026-12-01', orderId: 'ord-cur1', orderNo: 1 });


// Phase 38: a row tap expands in place; the detail page opens from the
// expansion's Open row.
async function openRow(row) {
  click(row.querySelector('div'));
  await until(() => row.querySelector('.sk-row-open'), 'row expansion');
  click(row.querySelector('.sk-row-open'));
}

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home on boot');

async function goHome() {
  for (let i = 0; i < 5 && !view.querySelector('.sk-home'); i++) {
    const back = $$('#view button').find(b => ['← Home', '← Back'].includes(b.textContent.trim()));
    if (!back) break;
    click(back);
    await sleep(60);
  }
  await until(() => view.querySelector('.sk-home'), 'home');
}
async function openCustomer() {
  click(view.querySelector('.sk-home-pivot[data-view-target="customers"]'));
  await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Currency Case')), 'customer row');
  await openRow($$('.sk-list-row').find(r => r.textContent.includes('Currency Case')));
  await until(() => view.querySelector('.detail-figure'), 'customer page');
}
async function openSettings() {
  document.querySelector('.app-header__disc').click();
  await until(() => { const m = document.querySelector('.sk-disc-menu'); return m && !m.hidden; }, 'disc menu opens');
  [...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Settings').click();
  await until(() => view.querySelector('.sk-settings'), 'settings view');
}
const currencySelect = () => view.querySelector('.sk-settings select.sk-control');
async function setCurrency(code) {
  const sel = currencySelect();
  sel.value = code;
  sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await until(() => currencySelect() && currencySelect().value === code, 'settings re-renders on ' + code);
}

// --- Fresh install: ₦ everywhere ----------------------------------------------
report('the Home view contains no Settings element (placement rule)', !view.textContent.includes('Settings'));
report('the hero headline renders ₦70,000 by default', headline().includes('₦70,000'), headline());
await openCustomer();
report('the customer figure renders ₦', figure() === 'Outstanding: ₦70,000', figure());
// The order cards paint after the detail figure; wait for them before asserting.
await until(() => view.textContent.includes('Total for goods:'), 'order card paints').catch(() => {});
report('the order card renders ₦', view.textContent.includes('Total for goods: ₦20,000'));
const waHref = () => decodeURIComponent((view.querySelector('.sk-whatsapp-remind') || {}).getAttribute?.('href') || '');
report('the WhatsApp reminder renders ₦', waHref().includes('₦70,000'));

// --- Switch to $ in Settings ----------------------------------------------------
await goHome();
await openSettings();
report('Settings carries a currency select, defaulting to NGN',
  !!currencySelect() && currencySelect().value === 'NGN');
report('the select offers the world list (USD, JPY present)',
  [...currencySelect().options].some(o => o.value === 'USD') && [...currencySelect().options].some(o => o.value === 'JPY'));
await setCurrency('USD');
await goHome();
report('the hero headline re-renders in $', headline().includes('$70,000') && !headline().includes('₦'), headline());
await openCustomer();
report('the customer figure re-renders in $', figure() === 'Outstanding: $70,000', figure());
report('the order card re-renders in $', view.textContent.includes('Total for goods: $20,000'));
report('the WhatsApp reminder re-renders in $', waHref().includes('$70,000'));
// The statement too.
await goHome();
click(view.querySelector('.sk-home-pivot[data-view-target="reports"]'));
await until(() => document.querySelector('.sk-report-search'), 'report chooser');
type(document.querySelector('.sk-report-search'), 'currency case');
await until(() => $$('.sk-report-choice').some(r => r.textContent.includes('Currency Case')), 'statement choice');
click($$('.sk-report-choice').find(r => r.textContent.includes('Currency Case')));
await until(() => document.querySelector('#view .report.statement'), 'statement renders');
const stmtText = document.querySelector('#view .report.statement').textContent;
report('the statement renders $ and no ₦', stmtText.includes('$') && !stmtText.includes('₦'));

// --- Persistence: profile + backup payload --------------------------------------
const storedProfile = JSON.parse(dom.window.localStorage.getItem('skelekit-gbesebook-profile'));
report('the choice persists in the profile', storedProfile.currency === 'USD', JSON.stringify(storedProfile));
const { createBackup } = await import('../../../kit/backup.js');
const backup = createBackup(db, schema, 'gbesebook');
const payload = await backup.exportData();
report('the backup payload carries the currency', payload.profile && payload.profile.currency === 'USD');

// --- Restore applies a different currency, end to end through Settings ---------
await goHome();
await openSettings();
await setCurrency('EUR');
const eurPayload = await backup.exportData();
await setCurrency('GBP');
await goHome();
report('after switching away, the headline renders £', headline().includes('£70,000'), headline());
await openSettings();
const fileInput = view.querySelector('.sk-backup-file');
const file = new dom.window.File(['x'], 'backup.json', { type: 'application/json' });
file.text = async () => JSON.stringify(eurPayload);
Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
fileInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
await until(() => !view.querySelector('.sk-settings'), 'restore leaves Settings');
await goHome();
report('the restore applied the payload’s currency (€)', headline().includes('€70,000'), headline());
report('the restored profile holds EUR',
  JSON.parse(dom.window.localStorage.getItem('skelekit-gbesebook-profile')).currency === 'EUR');

// --- Switch back to ₦ --------------------------------------------------------------
await openSettings();
await setCurrency('NGN');
await goHome();
report('switching back restores ₦', headline().includes('₦70,000'), headline());

console.log(`\ncurrency-settings: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
