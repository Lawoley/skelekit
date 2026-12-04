/**
 * apps/gbesebook/tests/add-several.js
 *
 * Part 11 — Customers are added as repeatable rows in one form.
 * Nothing is saved until the one Save; duplicates are named and block the Save.
 *
 * Run: node apps/gbesebook/tests/add-several.js
 */
try { await import('fake-indexeddb/auto'); } catch (_) { console.error('needs fake-indexeddb'); process.exit(2); }
let JSDOM;
try { ({ JSDOM } = await import('jsdom')); } catch (_) { console.error('needs jsdom'); process.exit(2); }
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(appDir, 'index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/apps/gbesebook/', pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
for (const k of ['Option', 'Node', 'HTMLElement', 'localStorage', 'history', 'Event', 'MouseEvent', 'CustomEvent', 'KeyboardEvent']) globalThis[k] = dom.window[k];
globalThis.confirm = () => true; globalThis.alert = (m) => console.log('ALERT', m);
dom.window.confirm = globalThis.confirm; dom.window.alert = globalThis.alert; dom.window.print = () => {};

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, timeout = 10000) {
  const t0 = performance.now();
  while (performance.now() - t0 < timeout) { try { if (await fn()) return; } catch (_) {} await sleep(50); }
  throw new Error('timeout waiting for: ' + what);
}
const view = () => document.getElementById('view');
const btn = (text, root = view()) => [...root.querySelectorAll('button')].find(b => b.textContent.trim() === text);
function type(elm, value) {
  elm.value = String(value);
  elm.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  elm.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}
async function openFromDisc(label, marker) {
  document.querySelector('.app-header__disc').click();
  await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden, 'disc menu');
  [...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === label).click();
  await until(() => view().textContent.includes(marker), label + ' view');
}
async function goHome() {
  for (let i = 0; i < 6 && !view().querySelector('.sk-home'); i++) {
    const b = btn('← Home') || btn('← Back');
    if (!b) break;
    b.click(); await sleep(200);
  }
  await until(() => view().querySelector('.sk-home'), 'home');
}
async function markAllAndSave(date) {
  await until(() => btn('Mark All Present') && view().textContent.includes('Unmarked: 2'), 'register rows');
  if (date) {
    const d = view().querySelector('input[type="date"]');
    type(d, date);
    await until(() => view().textContent.includes('Unmarked: 2') && d.value === date, 'date ' + date);
    await sleep(300);
  }
  btn('Mark All Present').click();
  await until(() => !btn('Save Attendance').disabled, 'drafts staged');
  await sleep(300);
  btn('Save Attendance').click();
}
async function openPivot(text, marker) {
  await goHome();
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes(text)).click();
  await until(() => view().textContent.includes(marker), text + ' view');
}
const sessionRows = () => [...view().querySelectorAll('[data-field="session"] .sk-option')];


localStorage.setItem('skelekit-gbesebook-profile', JSON.stringify({ ownerName: 'Mama Ngozi', shopName: 'Ngozi Provisions' }));
const { db } = await import('../generated/db.js');
await db.Customer.add({ firstName: 'Ada', lastName: 'Obi', phone: '08030000001' });
await import('../app.js');
await until(() => view().querySelector('.sk-home'), 'boot settled on home');
await sleep(250);

await openPivot('Customers', 'Add Customer');
btn('Add Several Customers').click();
await until(() => view().querySelector('form.sk-batch'), 'customer batch form');
const cform = () => view().querySelector('form.sk-batch');
const crows = () => [...cform().querySelectorAll('.sk-batch-row')];
const fill = (r, first, last, phone) => {
  type(r.querySelector('[name="firstName"]'), first);
  type(r.querySelector('[name="lastName"]'), last);
  type(r.querySelector('[name="phone"]'), phone);
};
fill(crows()[0], 'Bola', 'Ahmed', '08030000002');
btn('Add Another', cform()).click();
fill(crows()[1], 'ada', 'obi', '08030000009');
btn('Add Another', cform()).click();
fill(crows()[2], 'Chidi', 'Eze', '08030000003');
btn('Add Another', cform()).click();
fill(crows()[3], 'Chidi', 'Eze', '08030000004');
report('rows accumulate before Save', crows().length === 4);
report('zero new customers before Save', (await db.Customer.list()).length === 1);
cform().querySelector('button[type="submit"]').click();
await until(() => cform().querySelector('.sk-batch-problems li'), 'problems');
const msg = cform().querySelector('.sk-batch-problems').textContent;
report('a customer already on the book is flagged by name', msg.includes('"ada obi" is already a customer here.'), msg);
report('a name repeated in the batch is flagged by name', msg.includes('"Chidi Eze" appears more than once'), msg);
await sleep(200);
report('blocked Save writes nothing', (await db.Customer.list()).length === 1);
// fix: remove the existing-duplicate row and the repeat row
crows()[3].querySelector('.btn-text').click();
crows()[1].querySelector('.btn-text').click();
report('rows can be removed', crows().length === 2);
btn('Add Another', cform()).click();
fill(crows()[2], 'Dayo', 'Fashola', '08030000005');
cform().querySelector('button[type="submit"]').click();
await until(async () => (await db.Customer.list()).length === 4, 'three customers saved');
report('one Save commits three customers as individual records (1 + 3 = 4)',
  (await db.Customer.list()).length === 4 && (await db.Customer.list()).every(c => c.id && c.firstName));

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
