/**
 * apps/gbesebook/tests/detail-header.js
 *
 * Phase 30 built this page's header; Phase 31 gives it a designed
 * identity and removes the duplicate create path. The header is one
 * unit (.detail-head): an initials disc, the name as the page header,
 * phone and Last activity as quiet meta lines, and the money as a
 * figure pill on its own line inside the unit — red-tinted while the
 * customer owes ("Outstanding: ₦…"), green-tinted when the figure is
 * a plus from them ("Advance: ₦…"), plain at zero. A quiet text Back
 * sits above the unit. Actions: ONE row — Add Entries (the page's one
 * create path, filled, standard size, no longer a full-width banner) ·
 * Statement · Remind on WhatsApp (Remind only while money is owed);
 * there is NO single-entry 'Add entry' button anywhere on the page.
 * Edit/Delete stay small text buttons in the quiet management row,
 * Delete in red text. The single-entry form survives only as the edit
 * form when an existing entry is opened.
 *
 * Run: node apps/gbesebook/tests/detail-header.js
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
const view = document.getElementById('view');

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
function btnByText(text, root = document) {
  return $$('button', root).find(b => b.textContent.trim() === text);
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
const rowFor = name => $$('.sk-list-row').find(r => r.textContent.includes(name));

async function openDetail(name) {
  await tab('customers');
  await until(() => rowFor(name), 'row for ' + name);
  await openRow(rowFor(name));
  await until(() => document.querySelector('h1.detail-name'), 'detail for ' + name);
}

// ---------------------------------------------------------------------------
// Seed — Ebunoluwa owes ₦550,000 (the screenshot's shape); James is a
// ₦1,000,000 advance; Zara is settled at zero.
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const ebun = await db.Customer.add({ firstName: 'Ebunoluwa', lastName: 'Ojo', phone: '08031112222' });
await db.Entry.add({ customer: ebun, kind: 'credit', item: 'Rice', amount: 650000, date: '2026-12-02' });
await db.Entry.add({ customer: ebun, kind: 'payment', item: 'Payment', amount: 100000, date: '2026-12-02' });
const james = await db.Customer.add({ firstName: 'James', lastName: 'Abiola', phone: '08030000001' });
await db.Entry.add({ customer: james, kind: 'payment', item: 'Paid ahead', amount: 1000000, date: '2026-12-02' });
const zara = await db.Customer.add({ firstName: 'Zara', lastName: 'Zero', phone: '08030000003' });
await db.Entry.add({ customer: zara, kind: 'credit', item: 'Oil', amount: 5000, date: '2026-11-10' });
await db.Entry.add({ customer: zara, kind: 'payment', item: 'Payment', amount: 5000, date: '2026-11-12' });


// Phase 38: a row tap expands in place; the detail page opens from the
// expansion's Open row.
async function openRow(row) {
  click(row.querySelector('div'));
  await until(() => row.querySelector('.sk-row-open'), 'row expansion');
  click(row.querySelector('.sk-row-open'));
}

await import('../app.js');

// Phase 32: the app boots to Home now — let it settle before tapping tabs.
await until(() => document.querySelector('.sk-home'), 'home on boot');

// ---------------------------------------------------------------------------
// A — Header structure and the summary band (a debtor's page)
// ---------------------------------------------------------------------------

await openDetail('Ebunoluwa Ojo');
const h1s = $$('#view h1');
check('the page has exactly one h1', h1s.length === 1);
const nameHead = document.querySelector('h1.detail-name');
check('the name is the header', !!nameHead && nameHead.textContent.trim() === 'Ebunoluwa Ojo');
const backBtn = btnByText('← Back');
check('Back is a small quiet text button', !!backBtn && backBtn.classList.contains('btn-text')
  && !backBtn.classList.contains('btn'));
check('Back sits directly in the view, above the header unit',
  !!backBtn && backBtn.parentElement === view);
const head = document.querySelector('.detail-head');
check('the header is one designed unit in the view, under the Back',
  !!head && head.parentElement === view
  && (backBtn.compareDocumentPosition(head) & window.Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
check('the name lives inside the header unit', !!head && head.contains(nameHead));
const disc = head ? head.querySelector('.detail-disc') : null;
check('the unit carries an initials disc with her initials', !!disc && disc.textContent.trim() === 'EO');
check('the phone is a quiet meta line inside the unit',
  !!head && [...head.querySelectorAll('.detail-meta')].some(m => m.textContent.trim() === '08031112222'));
check('Last activity is a quiet meta line inside the unit',
  !!head && [...head.querySelectorAll('.detail-meta')].some(m => m.textContent.includes('Last activity: 2026-12-02')));
const fig = head ? head.querySelector('.detail-figure') : null;
check('the figure is a pill inside the unit, on its own line — not in the name’s line',
  !!fig && fig.textContent.trim() === 'Outstanding: ₦550,000' && !nameHead.contains(fig));
check('an owed figure wears the owed style', !!fig && fig.classList.contains('detail-figure--owed'));

// ---------------------------------------------------------------------------
// B — The arrangement of the actions
// ---------------------------------------------------------------------------

const addEntries = btnByText('Add Entries');
const actionsRow = document.querySelector('.detail-actions');
check('Add Entries sits in the actions row at standard size — filled, not a banner',
  !!addEntries && addEntries.classList.contains('btn-primary')
  && !addEntries.classList.contains('btn-block')
  && !!actionsRow && actionsRow.contains(addEntries));
const actionTexts = actionsRow ? [...actionsRow.children].map(c => c.textContent.trim()) : [];
check('one even row: Add Entries · Record Payment · Statement · Remind on WhatsApp',
  JSON.stringify(actionTexts) === JSON.stringify(['Add Entries', 'Record Payment', 'Statement', 'Remind on WhatsApp']));
check('there is NO single-entry Add entry button anywhere on the page',
  !btnByText('Add entry'));
check('Remind is the WhatsApp anchor, as before',
  !!document.querySelector('.detail-actions a.sk-whatsapp-remind'));
const manageRow = document.querySelector('.detail-manage');
const editBtn = btnByText('Edit customer');
const deleteBtn = btnByText('Delete customer');
check('Edit and Delete sit in the quiet management row as text buttons',
  !!manageRow && manageRow.contains(editBtn) && manageRow.contains(deleteBtn)
  && editBtn.classList.contains('btn-text') && deleteBtn.classList.contains('btn-text'));
check('Delete is red text, not a big outlined block',
  deleteBtn.classList.contains('btn-text-danger') && !deleteBtn.classList.contains('btn')
  && !deleteBtn.classList.contains('btn-danger'));
check('no shouting danger block remains anywhere on the page',
  !document.querySelector('#view .btn-danger'));

// ---------------------------------------------------------------------------
// C — Every action still opens what it opened before
// ---------------------------------------------------------------------------

await until(() => $$('.sk-list-row').length > 0, 'entries list paints');
{
  const entryRow = $$('.sk-list-row')[0];
  entryRow.querySelector('.sk-row-actions').click();
  await until(() => document.querySelector('.sk-row-menu'), 'entry row menu');
  [...document.querySelectorAll('.sk-row-menu__row')].find(x => /^(Edit)/.test(x.textContent.trim())).click();
}
await until(() => document.querySelector('#view form'), 'entry edit form opens');
check('opening an entry opens its edit form', true);
const orderDangerBtn = btnByText('Delete Order') || btnByText('Delete Entry') || btnByText('Delete payment');
check('the edit form’s Delete action is quiet red text, not a block',
  !!orderDangerBtn && orderDangerBtn.classList.contains('btn-text')
  && orderDangerBtn.classList.contains('btn-text-danger'));
await openDetail('Ebunoluwa Ojo');
click(btnByText('Add Entries'));
await until(() => document.querySelector('.sk-batch-rows'), 'batch form opens');
check('Add Entries opens the invoice form', true);
await openDetail('Ebunoluwa Ojo');
click(btnByText('Edit customer'));
await until(() => document.querySelector('#view form'), 'edit form opens');
check('Edit customer opens the edit form with her name in it',
  document.querySelector('[data-field="firstName"] input')?.value === 'Ebunoluwa'
  && document.querySelector('[data-field="lastName"] input')?.value === 'Ojo');
await openDetail('Ebunoluwa Ojo');
click(btnByText('Statement'));
await until(() => document.querySelector('#view .report.statement'), 'statement opens');
check('Statement opens the statement document', true);
check('the statement page title is just "Statement" — no name squeezed beside Back',
  document.querySelector('#view h1').textContent.trim() === 'Statement');
check('the statement heading appears once (the letterhead), the report h2 is gone',
  !!document.querySelector('.statement-head__title')
  && !document.querySelector('#view .report.statement h2'));
check('the name appears once in the document, as the letterhead subject line',
  document.querySelector('.statement-head__meta').textContent.includes('Ebunoluwa Ojo'));

// ---------------------------------------------------------------------------
// D — The advance page: the figure is a plus from them, so it is green
// ---------------------------------------------------------------------------

await openDetail('James Abiola');
const jamesFig = document.querySelector('.detail-figure');
check('the advance figure reads "Advance: ₦1,000,000" in the header unit',
  !!jamesFig && jamesFig.textContent.trim() === 'Advance: ₦1,000,000');
check('a plus from them wears the advance style on this page',
  !!jamesFig && jamesFig.classList.contains('detail-figure--advance'));
check('no Remind on an advance page, and the row shares evenly without it',
  !document.querySelector('.sk-whatsapp-remind')
  && document.querySelector('.detail-actions').children.length === 3);

// ---------------------------------------------------------------------------
// E — A settled page: no Remind either
// ---------------------------------------------------------------------------

await openDetail('Zara Zero');
check('no Remind at zero', !document.querySelector('.sk-whatsapp-remind'));
check('the settled figure still reads plainly in the header unit',
  document.querySelector('.detail-figure').textContent.trim() === 'Outstanding: ₦0');
check('the settled figure wears neither colour',
  !document.querySelector('.detail-figure').classList.contains('detail-figure--owed')
  && !document.querySelector('.detail-figure').classList.contains('detail-figure--advance'));

console.log(failures === 0 ? `PASS: ${assertions} assertions` : `FAIL: ${failures} of ${assertions} assertions failed`);
process.exit(failures === 0 ? 0 : 1);
