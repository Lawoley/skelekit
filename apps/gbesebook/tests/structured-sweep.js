/**
 * apps/gbesebook/tests/structured-sweep.js
 *
 * Part 14 — no loose-text data anywhere. Every GbeseBook screen that displays records, totals or
 * summaries is rendered with seeded data and scanned: outside the table component and the kit's
 * structured pieces (stat strip, fact list, list rows), no text element may carry two values run
 * together ("A · B", or two "Label: value" pairs in one string). The summary strips and expanded
 * rows are asserted to be structured cells and ruled rows.
 *
 * Run: node apps/gbesebook/tests/structured-sweep.js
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
globalThis.confirm = () => true; globalThis.alert = () => {};
dom.window.confirm = globalThis.confirm; dom.window.alert = globalThis.alert; dom.window.print = () => {};

let passed = 0, failed = 0;
function report(name, ok, detail = '') { if (ok) passed++; else failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, timeout = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { try { if (await fn()) return; } catch (_) {} await sleep(40); }
  throw new Error('timeout waiting for: ' + what);
}
const view = () => document.getElementById('view');
const btn = (text, root = view()) => [...root.querySelectorAll('button')].find(b => b.textContent.trim() === text);

// A loose-text offender: a leaf text element (outside tables) that runs two values together.
const ALLOWED = '.sk-entry-date, .sk-sep, table, .sk-print-doc, script, style, .sk-pd-foot';
function offenders(root = view()) {
  const bad = [];
  for (const e of root.querySelectorAll('*')) {
    if (e.children.length) continue;
    if (e.closest(ALLOWED)) continue;
    const t = e.textContent.trim();
    if (!t) continue;
    const dots = / · /.test(t);
    const pairs = (t.match(/[A-Za-z][A-Za-z ]*: \S/g) || []).length >= 2;
    if (dots || pairs) bad.push(t.slice(0, 80));
  }
  return bad;
}
const audited = [];
function audit(screen, root = view()) {
  const bad = offenders(root);
  audited.push(screen);
  report(`${screen}: no run-on text`, bad.length === 0, bad.join(' | '));
}

localStorage.setItem('skelekit-gbesebook-profile', JSON.stringify({ ownerName: 'Ngozi Eze', shopName: 'Ngozi Stores', businessType: 'Provisions', shopAddress: '12 Market Road', businessPhone: '08011112222', currency: 'NGN' }));
const { db } = await import('../generated/db.js');
const today = new Date().toISOString().slice(0, 10);
const ada = await db.Customer.add({ firstName: 'Adaeze', lastName: 'Obi', phone: '08030000000', email: 'ada@example.com', notes: 'Pays on Fridays' });
const bola = await db.Customer.add({ firstName: 'Bola', lastName: 'Ahmed', phone: '08040000000' });
const chidi = await db.Customer.add({ firstName: 'Chidi', lastName: 'Eze', phone: '08050000000' });
const oid = 'order-1';
await db.Entry.add({ customer: ada, date: '2026-12-01', kind: 'credit', item: 'Rice', quantity: 2, unitPrice: 5000, amount: 10000, orderId: oid, orderNo: 1 });
await db.Entry.add({ customer: ada, date: '2026-12-01', kind: 'credit', item: 'Beans', quantity: 1, unitPrice: 3000, amount: 3000, orderId: oid, orderNo: 1 });
await db.Entry.add({ customer: ada, date: '2026-12-01', kind: 'payment', amount: 4000, orderId: oid, orderNo: 1 });
await db.Entry.add({ customer: bola, date: today, kind: 'credit', item: 'Oil', amount: 2500 });
await db.Entry.add({ customer: chidi, date: today, kind: 'payment', amount: 1500 });
await import('../app.js');
await until(() => view().querySelector('.sk-home'), 'home');
await sleep(250);

async function goHome() {
  for (let i = 0; i < 6 && !view().querySelector('.sk-home'); i++) { const b = btn('← Home') || btn('← Back'); if (!b) break; b.click(); await sleep(150); }
  await until(() => view().querySelector('.sk-home'), 'home');
}
async function pivot(target) { await goHome(); document.querySelector(`.sk-home-pivot[data-view-target="${target}"]`).click(); await sleep(350); }
async function discRow(label) { await goHome(); document.querySelector('.app-header__disc').click(); await sleep(80); [...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === label).click(); await sleep(350); }

// Home
audit('Home');
report('Home: stats sit in one panel of cells', !!view().querySelector('.sk-home-stats, .sk-stats-panel, .sk-home-stat'));
// Profile / Settings (no record data; scanned for completeness)
await discRow('Profile'); audit('Profile');
await discRow('Settings'); audit('Settings');
// Customers
await pivot('customers');
await until(() => view().querySelector('.sk-list-row'), 'customer rows');
audit('Customers list');
const cs = view().querySelector('.sk-list-summary .sk-stats');
report('Customers summary is a stat strip of three cells', !!cs && cs.querySelectorAll('.sk-stat').length === 3, cs ? cs.textContent : 'none');
const adaRow = [...view().querySelectorAll('.sk-list-row')].find(r => r.textContent.includes('Adaeze'));
adaRow.querySelector('div').click();
await until(() => adaRow.querySelector('.sk-row-open'), 'row expansion');
audit('Customers list, row expanded');
const facts = adaRow.querySelectorAll('.sk-facts .sk-fact');
report('Customer expansion is ruled fact rows (phone, email, balance, taken, paid, last activity, notes)', facts.length >= 7, String(facts.length));
// Customer detail
adaRow.querySelector('.sk-row-open').click();
await until(() => document.querySelector('h1.detail-name'), 'detail');
await sleep(300);
audit('Customer detail');
const card = view().querySelector('.sk-order-card, .sk-entry-card, .sk-list-row');
report('Customer detail lists entries as rows/cards', !!card);
const st = view().querySelector('.sk-list-summary .sk-stats');
report('Customer detail entries summary is a stat strip', !!st && st.querySelectorAll('.sk-stat').length === 3, st ? st.textContent : 'none');
// Forms
btn('Add Entries').click(); await sleep(400); audit('Add Entries form'); await goHome();
// Statement in-app
await pivot('customers');
await until(() => view().querySelector('.sk-list-row'), 'rows');
[...view().querySelectorAll('.sk-list-row')].find(r => r.textContent.includes('Adaeze')).querySelector('div').click();
await sleep(200);
[...view().querySelectorAll('.sk-list-row')].find(r => r.textContent.includes('Adaeze')).querySelector('.sk-row-open').click();
await until(() => btn('Statement'), 'statement button');
btn('Statement').click();
await until(() => view().querySelector('.statement-head'), 'statement');
audit('Statement (in-app)');
const meta = [...view().querySelectorAll('.statement-head__meta')].map(m => m.textContent.trim());
report('Statement letterhead names Customer and Date on separate lines', meta.includes('Customer: Adaeze Obi') && meta.some(m => m.startsWith('Date: ')), meta.join(' | '));
report('Statement figures are a table', !!view().querySelector('table'));
// Entries
await pivot('entries');
await sleep(300);
audit('Entries (Add Entries form)');
const eRows = [...view().querySelectorAll('.sk-list-row, .sk-order-card')];
report('Entries screen lists the book as rows or order cards', eRows.length > 0, String(eRows.length));
const es = view().querySelector('.sk-list-summary .sk-stats');
report('Entries summary is a stat strip of three cells', !!es && es.querySelectorAll('.sk-stat').length === 3, es ? es.textContent : 'none');
const single = [...view().querySelectorAll('.sk-list-row')].find(r => r.textContent.includes('Oil'));
if (single) { single.querySelector('div').click(); await sleep(150); audit('Entries, row expanded'); report('Entry expansion is ruled fact rows', single.querySelectorAll('.sk-facts .sk-fact').length >= 3, String(single.querySelectorAll('.sk-fact').length)); }
// Who Owes Me
await pivot('owing');
await until(() => view().querySelector('.sk-section-total .sk-stats'), 'owing totals');
audit('Who Owes Me');
const owingSub = [...view().querySelectorAll('.balance-card__sub')].map(x => x.textContent);
report('Who Owes Me cards give "Owing since" and the days on separate lines', owingSub.some(t => t.startsWith('Owing since')) && owingSub.some(t => /day/.test(t) && !t.includes('·')), owingSub.join(' | '));
// Reports
await pivot('reports');
await sleep(500);
audit('Reports');
// History
await pivot('history');
await sleep(500);
audit('History');
const hs = view().querySelectorAll('.sk-stats .sk-stat');
report('History period and totals are stat cells', hs.length >= 3, String(hs.length));
// Record Payment
await pivot('payment');
await sleep(400);
audit('Record Payment form');

console.log('\nAudited ' + audited.length + ' screens: ' + audited.join(', '));
console.log(`\n${failed ? 'FAIL' : 'PASS'} structured-sweep (gbesebook): ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
