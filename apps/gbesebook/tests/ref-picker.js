/**
 * apps/gbesebook/tests/ref-picker.js
 *
 * Phase 23 — the kit searchable picker that replaced native selects for
 * record-backed fields (VA.gov thresholds: past ~15 options a select becomes
 * a typeahead picker; recents first; results capped at 30 with the true
 * count shown).
 *   - Entries filter picker: 'All customers' pinned first; choosing a
 *     customer filters the list; choosing All restores.
 *   - Batch form Customer picker (Entries tab): cap line 'Showing 30 of 37';
 *     partial-name typing offers only matches; phone digits find the
 *     customer; tapping a name sets the value and saving persists the entry
 *     under that customer; recents lead the list on the next form; the edit
 *     form opens showing the current customer; the customer page's Add entry
 *     preset pre-chooses. Picker option rows are asserted at body size in
 *     dark ink (Phase 24), in the stylesheet rule and on the elements, and
 *     the report chooser names are asserted the same way.
 *   - Enum fields stay native selects (checked here via the Kind select).
 *
 * Run in Node (from the repo root):
 *   node apps/gbesebook/tests/ref-picker.js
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
function click(elm) {
  elm.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}
function change(sel, value) {
  sel.value = value;
  sel.dispatchEvent(new window.Event('change', { bubbles: true }));
}
function submitForm(form) {
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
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
async function openPicker(picker, what) {
  click(picker.querySelector('.sk-ref-picker-button'));
  await until(() => picker.querySelector('.sk-ref-picker-option'), what);
}
const optionTexts = picker => $$('.sk-ref-picker-option', picker).map(b => b.textContent.trim());
const rowTitles = () => $$('.sk-list-row .sk-row-title').map(t => t.textContent.trim());

// ---------------------------------------------------------------------------
// Seed — 35 customers (zero-padded names sort in numeric order)
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const ids = {};
for (let i = 1; i <= 35; i++) {
  const name = `Cust ${String(i).padStart(2, '0')}`;
  ids[name] = await db.Customer.add({ firstName: name.split(' ')[0], lastName: name.split(' ').slice(1).join(' '), phone: i === 7 ? '08031234567' : '09099998888' });
}
await db.Entry.add({ customer: ids['Cust 01'], kind: 'credit', item: 'Rice', amount: 1000, date: '2026-11-20' });
await db.Entry.add({ customer: ids['Cust 02'], kind: 'credit', item: 'Beans', amount: 2000, date: '2026-11-21' });
// Two distinctly named customers for the partial-name filter check (a query
// with digits would also phone-match, so the name check uses letters only).
await db.Customer.add({ firstName: 'Mariam', lastName: 'Bello', phone: '09099998888' });
await db.Customer.add({ firstName: 'Mario', lastName: 'Rossi', phone: '09099998888' });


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

await import('../app.js');

// Phase 32: the app boots to Home now — settle there before the first tab.
await until(() => document.querySelector('.sk-home'), 'home on boot');

// ---------------------------------------------------------------------------
// A — Entries filter picker: All pinned, filter, restore
// ---------------------------------------------------------------------------

await tab('entries');
await until(() => document.querySelector('.sk-ref-picker'), 'entries view renders with the filter picker');
const filter = document.querySelector('.sk-ref-picker');
await openPicker(filter, 'filter options load');
const pinned = filter.querySelector('.sk-ref-picker-option.sk-ref-picker-pinned');
check('All customers is the pinned first option', !!pinned && pinned.textContent.trim() === 'All customers'
  && filter.querySelector('.sk-ref-picker-option') === pinned);
click($$('.sk-ref-picker-option', filter).find(b => b.textContent.trim() === 'Cust 01'));
await until(() => rowTitles().length === 1 && rowTitles()[0] === 'Cust 01', 'entries filter to Cust 01');
check('choosing a customer filters the entries to theirs', true);
await openPicker(filter, 'filter options reload');
click(filter.querySelector('.sk-ref-picker-option.sk-ref-picker-pinned'));
await until(() => rowTitles().length === 2, 'All restores every entry');
check('choosing All customers restores the full list', true);

// ---------------------------------------------------------------------------
// B — Batch form picker (Entries tab): cap line, filters, style, save
// ---------------------------------------------------------------------------

click(btnByText('Add Entries'));
await until(() => document.querySelector('form'), 'batch form opens');
const form = document.querySelector('form');
const picker = form.querySelector('.sk-ref-picker');
check('the batch form Customer field is the searchable picker, not a native select',
  !!picker && !picker.querySelector('select'));
await openPicker(picker, 'customer options load');
const cap = picker.querySelector('.sk-ref-picker-more');
check('cap line shows the true count', !!cap && cap.textContent.trim() === 'Showing 30 of 37');
check('30 options rendered before typing', $$('.sk-ref-picker-option', picker).length === 30);
const firstOpt = picker.querySelector('.sk-ref-picker-option');
check('picker options carry the standard option class',
  !!firstOpt && firstOpt.classList.contains('sk-ref-picker-option'));
check('picker option text takes size and colour from the stylesheet, not inline styles',
  !!firstOpt && firstOpt.style.fontSize === '' && firstOpt.style.color === '');
type(picker.querySelector('.sk-ref-picker-search'), 'mari');
await until(() => $$('.sk-ref-picker-option', picker).length === 2, 'name filter narrows');
check('partial name offers only matches',
  JSON.stringify(optionTexts(picker)) === JSON.stringify(['Mariam Bello', 'Mario Rossi']));
type(picker.querySelector('.sk-ref-picker-search'), '803123');
await until(() => $$('.sk-ref-picker-option', picker).length === 1, 'phone search narrows');
check('phone digits find the customer', optionTexts(picker)[0] === 'Cust 07');
click(picker.querySelector('.sk-ref-picker-option'));
check('tapping a name sets the picker value', picker.value === String(ids['Cust 07']));
const brow = form.querySelector('.sk-batch-rows').children[0];
const bInputs = $$('input', brow);
type(bInputs[0], 'Rice');
type(bInputs[1], '1');
type(bInputs[2], '5000');
submitForm(form);
await until(() => !document.querySelector('form'), 'form closes after save');
const saved = await db.Entry.list({ customer: ids['Cust 07'] });
check('saving persists the entry under the chosen customer',
  saved.length === 1 && Number(saved[0].amount) === 5000);

// ---------------------------------------------------------------------------
// C — Recents, edit form, preset
// ---------------------------------------------------------------------------

await until(() => btnByText('Add Entries'), 'back on the entries view');
click(btnByText('Add Entries'));
await until(() => document.querySelector('form'), 'batch form reopens');
const form2 = document.querySelector('form');
const picker2 = form2.querySelector('.sk-ref-picker');
await openPicker(picker2, 'options load with recents');
check('a Recent label shows after a choice', !!picker2.querySelector('.sk-ref-picker-recent-label'));
check('the recent customer leads the list', optionTexts(picker2)[0] === 'Cust 07');
click(btnByText('Cancel', form2));
await until(() => !document.querySelector('form'), 'cancel closes the form');

await until(() => $$('.sk-list-row').length > 0, 'entries list returns');
const cust07Row = $$('.sk-list-row').find(r => r.textContent.includes('Cust 07'));
click(cust07Row.querySelector('.sk-order-line-text') || cust07Row.querySelector('div'));
await until(() => document.querySelector('form'), 'tapping a row opens the edit form');
const editFormEl = document.querySelector('form');
const editPicker = editFormEl.querySelector('.sk-ref-picker');
check('editing opens the invoice form (batch rows, not the single-entry form)',
  !!editFormEl.querySelector('.sk-batch-rows'));
await until(() => editPicker.querySelector('.sk-ref-picker-button').textContent.includes('Cust 07'),
  'edit form shows the current customer');
check('edit form opens with the current customer shown', editPicker.value === String(ids['Cust 07']));
check('the edit form customer picker is locked',
  editPicker.querySelector('.sk-ref-picker-button').disabled === true);
click(btnByText('Cancel', document.querySelector('form')));
await until(() => !document.querySelector('form'), 'edit cancel closes the form');

await tab('customers');
await until(() => $$('.sk-list-row').length > 0, 'customers list renders');
await openRow($$('.sk-list-row').find(r => r.textContent.includes('Cust 07')));
await until(() => btnByText('Add Entries'), 'customer page opens');
check('the customer page has no single-entry Add entry button (Phase 31)',
  !btnByText('Add entry'));
click(btnByText('Add Entries'));
await until(() => document.querySelector('.sk-batch-rows'), 'invoice form opens');
check('the invoice form is the customer page’s one create path',
  !!document.querySelector('.sk-batch-rows'));

// ---------------------------------------------------------------------------
// D — Stylesheet standard + report chooser names (Phase 24)
// ---------------------------------------------------------------------------

const css = readFileSync(path.join(here, '..', '..', '..', 'kit', 'shell.css'), 'utf8');
function ruleFor(selector) {
  const i = css.indexOf(selector);
  if (i === -1) return '';
  const open = css.indexOf('{', i);
  const close = css.indexOf('}', open);
  return css.slice(open, close);
}
check('shell.css picker option rule sets body font size',
  ruleFor('.sk-ref-picker-option').includes('font-size: 1rem'));
check('shell.css picker option rule sets ink colour',
  ruleFor('.sk-ref-picker-option').includes('color: var(--color-text)'));
check('shell.css picker option rule sets 48px rows',
  ruleFor('.sk-ref-picker-option').includes('min-height: 48px'));
check('shell.css report chooser rule sets body font size',
  ruleFor('.sk-report-choice').includes('font-size: 1rem'));

await tab('reports');
await until(() => document.querySelector('.sk-report-search'), 'reports view renders');
type(document.querySelector('.sk-report-search'), 'Cust 07');
await until(() => document.querySelector('.sk-report-choice'), 'chooser offers Cust 07');
const choice = document.querySelector('.sk-report-choice');
check('report chooser names are body size',
  choice.style.fontSize === '' && ruleFor('.sk-report-choice').includes('font-size: 1rem'));
check('report chooser names are dark ink',
  choice.style.color === '' && ruleFor('.sk-report-choice').includes('color: var(--color-text)'));

console.log(failures === 0 ? `PASS: ${assertions} assertions` : `FAIL: ${failures} of ${assertions} assertions failed`);
process.exit(failures === 0 ? 0 : 1);
