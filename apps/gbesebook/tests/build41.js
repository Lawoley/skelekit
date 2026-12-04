/**
 * apps/gbesebook/tests/build41.js
 *
 * Phase 40 proofs for GbeseBook, Items 16/19/10 (the owner, 3 Dec 2026):
 *  - Record pictures: a customer carries a picture — disc in the list,
 *    the working picture on their page, rides the backup.
 *  - History: day / week / month look-back with period totals.
 *  - Form clears: the invoice's Clear Form and the payment form's Clear
 *    empty the working inputs only — saved records untouched.
 *
 * Run: node apps/gbesebook/tests/build41.js
 */

try { await import('fake-indexeddb/auto'); } catch (_) { console.error('needs fake-indexeddb'); process.exit(2); }
let JSDOM;
try { ({ JSDOM } = await import('jsdom')); } catch (_) { console.error('needs jsdom'); process.exit(2); }

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(appDir, 'index.html'), 'utf8');
// The ledger below is seeded around a fixed "today" (2026-12-03). The test's
// clock is pinned to that day (Part 1), so the Day/Week/Month assertions do
// not depend on the date the suite happens to run.
{
  const RealDate = Date;
  const FIXED = RealDate.parse('2026-12-03T12:00:00Z');
  class PinnedDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(FIXED); else super(...a); }
    static now() { return FIXED; }
  }
  globalThis.Date = PinnedDate;
}
const dom = new JSDOM(html, { url: 'http://localhost/apps/gbesebook/', pretendToBeVisual: true });

globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.Option = dom.window.Option;
globalThis.Node = dom.window.Node;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.localStorage = dom.window.localStorage;
globalThis.history = dom.window.history;
globalThis.Event = dom.window.Event;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.KeyboardEvent = dom.window.KeyboardEvent;
globalThis.confirm = () => true;
globalThis.alert = () => {};
dom.window.confirm = globalThis.confirm;
dom.window.alert = globalThis.alert;
dom.window.print = () => {};

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, timeout = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { try { if (await fn()) return; } catch (_) {} await sleep(50); }
  throw new Error('timeout waiting for: ' + what);
}
const view = () => document.getElementById('view');
const btn = (text, root = view()) => [...root.querySelectorAll('button')].find(b => b.textContent.trim() === text);
function type(elm, value) {
  elm.value = String(value);
  elm.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  elm.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}

localStorage.setItem('skelekit-gbesebook-profile', JSON.stringify({
  ownerName: 'Mama Ada', shopName: 'Ada Provisions Store', tagline: '', phone: '', address: '', email: '',
}));
const { db } = await import('../generated/db.js');
const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
const ada = await db.Customer.add({ firstName: 'Adaeze', lastName: 'Obi', phone: '08031234567', picture: PIC });
const james = await db.Customer.add({ firstName: 'James', lastName: 'Abiola', phone: '08059998877' });
// Book activity across dates: today 2026-12-03 (Thu), yesterday, last week, November.
// (GbeseBook's ledger is one Entry entity: kind 'credit' | 'payment'.)
const T = '2026-12-03', Y = '2026-12-02', W = '2026-12-10', N = '2026-11-15';
await db.Entry.add({ customer: ada, kind: 'credit', item: 'Rice 50kg', amount: 50000, date: T });
await db.Entry.add({ customer: ada, kind: 'credit', item: 'Beans 25kg', amount: 30000, date: Y });
await db.Entry.add({ customer: james, kind: 'credit', item: 'Oil 10L', amount: 20000, date: W });
await db.Entry.add({ customer: james, kind: 'credit', item: 'Sugar 10kg', amount: 15000, date: N });
await db.Entry.add({ customer: ada, kind: 'payment', amount: 20000, date: T });
await db.Entry.add({ customer: james, kind: 'payment', amount: 5000, date: N });
await import('../app.js');
await until(() => view().querySelector('.sk-home'), 'boot settled');
await sleep(250);

// --- Item 19: History -------------------------------------------------------
{
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('History')).click();
  await until(() => view().textContent.includes('Credit given'), 'history view');
  let t = view().textContent.replace(/\s+/g, ' ');
  report('Day view (today): only today\u2019s credit and payment, with totals',
    t.includes('Credit given: ₦50,000') && t.includes('Payments received: ₦20,000') && t.includes('Order — Adaeze Obi') && !t.includes('80,000'),
    t.slice(0, 300));
  btn('Week').click();
  await until(() => view().textContent.includes('Credit given: ₦80,000'), 'week view');
  t = view().textContent.replace(/\s+/g, ' ');
  report('Week view: the whole Mon–Sun week (today + yesterday), totals follow',
    t.includes('Credit given: ₦80,000') && t.includes('Payments received: ₦20,000') && !t.includes('100,000'), t.slice(0, 300));
  btn('Month').click();
  await until(() => view().textContent.includes('Credit given: ₦100,000'), 'month view');
  t = view().textContent.replace(/\s+/g, ' ');
  report('Month view (December): the week\u2019s entries plus last week\u2019s, November excluded',
    t.includes('Credit given: ₦100,000') && !t.includes('15,000'), t.slice(0, 300));
  const dateInput = view().querySelector('input[type="date"]');
  type(dateInput, N);
  await until(() => view().textContent.includes('Credit given: ₦15,000'), 'november month view');
  t = view().textContent.replace(/\s+/g, ' ');
  report('Picking a November date looks back at November (credit 15,000, payments 5,000)',
    t.includes('Credit given: ₦15,000') && t.includes('Payments received: ₦5,000'), t.slice(0, 300));
  btn('Print History').click();
  await sleep(200);
  const doc = view().querySelector('.sk-print-doc');
  report('the period prints in the daily-summary discipline',
    !!doc && doc.textContent.includes('Sugar 10kg') && doc.textContent.includes('Credit given'), doc ? '' : 'no print doc');
  // Stage C print standard
  report('the History print meets the print standard: letterhead, title, details naming the period, standard table, totals block, footer',
    !!doc && !!doc.querySelector('.sk-letterhead') && doc.querySelector('.sk-print-title')?.textContent === 'History'
    && [...doc.querySelectorAll('.sk-pd-details dt')].map(d => d.textContent).includes('Period')
    && !!doc.querySelector('table.sk-pd-table thead th') && !!doc.querySelector('.sk-pd-totals')
    && /^GbeseBook · Generated /.test(doc.querySelector('.sk-pd-foot')?.textContent || ''),
    doc ? doc.textContent.replace(/\s+/g, ' ').slice(0, 240) : 'no print doc');
  btn('← Home').click();
  await until(() => view().querySelector('.sk-home'), 'home');
}

// --- Item 16: record picture -------------------------------------------------
{
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Customers')).click();
  await until(() => [...view().querySelectorAll('.sk-list-row')].some(r => r.textContent.includes('Adaeze Obi')), 'customers list');
  const row = [...view().querySelectorAll('.sk-list-row')].find(r => r.textContent.includes('Adaeze Obi'));
  const discImg = row.querySelector('img.sk-disc__img');
  report('the list row shows the customer\u2019s picture disc', !!discImg && discImg.getAttribute('src') === PIC);
  row.querySelector('div').click();
  await until(() => view().querySelector('.sk-row-open'), 'row expansion');
  view().querySelector('.sk-row-open').click();
  await until(() => document.querySelector('h1.detail-name'), 'customer detail');
  const pic = view().querySelector('.sk-profile-picture img.sk-disc__img');
  report('the customer page carries the working picture', !!pic && pic.getAttribute('src') === PIC);
  const pencil = view().querySelector('.sk-picture-edit');
  pencil.click();
  await until(() => view().querySelector('.sk-picture-menu'), 'picture menu');
  const items = [...view().querySelectorAll('.sk-picture-menu button')].map(b => b.textContent.trim());
  report('the pencil offers Change Picture / Remove Picture, quietly',
    items.join('|') === 'Change Picture|Remove Picture', items.join('|'));
  const { createBackup } = await import('../../../kit/backup.js');
  const schemaMod = await import('../generated/schema.js');
  const bk = createBackup(db, schemaMod.schema || schemaMod.default, 'gbesebook');
  const payload = await bk.exportData();
  const crow = payload.data.Customer.find(c => c.firstName === 'Adaeze');
  report('the backup payload carries the record picture', crow.picture === PIC);
}

// --- Item 10: form clears -----------------------------------------------------
{
  // Invoice: Add Entries on Ada's page -> type an item -> Clear Form.
  btn('Add Entries').click();
  await until(() => view().querySelector('.invoice-item-row') || view().textContent.includes('Add Item'), 'invoice form');
  const descInput = [...view().querySelectorAll('input')].find(i => i.placeholder && i.placeholder.toLowerCase().includes('item'));
  if (descInput) type(descInput, 'Test item');
  const entriesBefore = (await db.Entry.list()).length;
  btn('Clear Form').click();
  await sleep(200);
  const descAfter = [...view().querySelectorAll('input')].find(i => i.placeholder && i.placeholder.toLowerCase().includes('item'));
  report('Clear Form empties the invoice\u2019s working inputs',
    !descAfter || descAfter.value === '', descAfter ? JSON.stringify(descAfter.value) : 'no desc input');
  report('Clear Form touched no saved records', (await db.Entry.list()).length === entriesBefore);
  const cancelBtn = [...view().querySelectorAll('button')].find(b => b.textContent.trim() === 'Cancel');
  if (cancelBtn) { cancelBtn.click(); await sleep(200); }
  // Payment: Record Payment -> type an amount -> Clear.
  await until(() => btn('Record Payment'), 'back on customer page');
  btn('Record Payment').click();
  await until(() => view().querySelector('form input'), 'payment form inputs');
  const amountInput = view().querySelector('form input');
  type(amountInput, '12345');
  btn('Clear').click();
  await sleep(150);
  report('the payment form\u2019s Clear empties the amount', amountInput.value === '', JSON.stringify(amountInput.value));
  report('no payment was written by clearing',
    (await db.Entry.list()).filter(e => e.kind === 'payment').length === 2);
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
