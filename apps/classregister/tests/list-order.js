/**
 * apps/classregister/tests/list-order.js
 *
 * Phase 17 — sorting + search across ClassRegister (kit list renderer
 * + kit form pickers):
 *   - Pupils: alphabetical by name by default (case-insensitive);
 *     search narrows and clearing restores; the sort dropdown re-orders
 *     by Highest Average.
 *   - Sorting is one "Sort by: <current> ▾" dropdown (.sk-sort-button,
 *     .sk-sort-menu, .sk-sort-option): the current order is ticked, choosing
 *     applies at once, clicking elsewhere closes it without changing the order.
 *   - Subjects list: alphabetical.
 *   - Score form: Pupil and Subject dropdowns alphabetical.
 *   - Scores list: most recently added first by default (Score has no
 *     date field); the Oldest option reverses.
 *
 * Run in Node (from the repo root):
 *   node apps/classregister/tests/list-order.js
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

const dom = new JSDOM(html, { url: 'https://localhost/apps/classregister/' });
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
function openSortMenu(root = document) {
  click($$('.sk-sort-button', root)[0]);
  return $$('.sk-sort-option', root);
}
function chooseSort(label, root = document) {
  const opt = openSortMenu(root).find(o => o.textContent.replace(/^✓ /, '').trim() === label);
  if (!opt) throw new Error('no sort option: ' + label);
  click(opt);
}
function sortButtonText(root = document) {
  return $$('.sk-sort-button', root)[0].textContent;
}
function menuIsOpen(root = document) {
  return $$('.sk-sort-menu', root).some(m => m.style.display !== 'none');
}
function click(elm) {
  elm.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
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
// Part 14: a score row is name, assessment and subject on separate lines; the order check reads name and assessment together.
const rowTitles = () => $$('.sk-list-row .sk-row-title').map(t => {
  const next = t.nextElementSibling;
  const isScore = next && /^Test \d/.test(next.textContent.trim());
  return t.textContent.trim() + (isScore ? ' · ' + next.textContent.trim() : '');
});

// ---------------------------------------------------------------------------
// Seed — pupils and subjects out of order; one score each, added in order
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const zainab = await db.Pupil.add({ firstName: 'Zainab', lastName: 'Bello', gender: 'female' });
const adaeze = await db.Pupil.add({ firstName: 'adaeze', lastName: 'Obi', gender: 'female' });
const bola = await db.Pupil.add({ firstName: 'Bola', lastName: 'Ahmed', gender: 'male' });
check('seed pupils created', [zainab, adaeze, bola].every(Number.isInteger));

const science = await db.Subject.add({ name: 'Science' });
const english = await db.Subject.add({ name: 'english' });
const maths = await db.Subject.add({ name: 'Maths' });
check('seed subjects created', [science, english, maths].every(Number.isInteger));

await db.Score.add({ pupil: zainab, subject: maths, assessment: 'Test 1', score: 40 });
await db.Score.add({ pupil: adaeze, subject: maths, assessment: 'Test 2', score: 90 });
await db.Score.add({ pupil: bola, subject: maths, assessment: 'Test 3', score: 70 });

await import('../app.js');

// Phase 32: the app boots to Home now — settle there, then open the list.
await until(() => document.querySelector('.sk-home'), 'home on boot');
await tab('pupils');

// ---------------------------------------------------------------------------
// A — Pupils: default alphabetical, search, Highest Average switch
// ---------------------------------------------------------------------------

await until(() => rowTitles().length === 3, 'pupils list renders');
check('pupils default order is by Last Name (register convention), case-insensitive',
  JSON.stringify(rowTitles()) === JSON.stringify(['Bola Ahmed', 'Zainab Bello', 'adaeze Obi']));

const pupilSearch = document.querySelector('.sk-list-search');
check('pupils search bar present', !!pupilSearch);
type(pupilSearch, 'bola');
await until(() => rowTitles().length === 1, 'pupil search narrows');
check('pupil search narrows to the match', rowTitles()[0] === 'Bola Ahmed');
type(pupilSearch, '');
await until(() => rowTitles().length === 3, 'pupil search clear restores');
check('clearing pupil search restores all pupils', rowTitles().length === 3);

check('sort button rests as "Sort by: Name ▾"', sortButtonText() === 'Sort by: Last Name ▾');
{
  const opts = openSortMenu();
  const ticked = opts.filter(o => o.textContent.startsWith('✓'));
  check('open menu ticks exactly one option, the current order (Last Name)',
    ticked.length === 1 && ticked[0].textContent === '✓ Last Name');
  click(document.body);
  check('clicking elsewhere closes the menu', !menuIsOpen());
  check('closing without choosing leaves the order and label unchanged',
    sortButtonText() === 'Sort by: Last Name ▾'
    && JSON.stringify(rowTitles()) === JSON.stringify(['Bola Ahmed', 'Zainab Bello', 'adaeze Obi']));
}
chooseSort('Highest Average');
await until(() => rowTitles()[0] === 'adaeze Obi' && rowTitles()[2] === 'Zainab Bello',
  'pupils re-order by highest average');
check('button label updates to the chosen order', sortButtonText() === 'Sort by: Highest Average ▾');
check('Highest Average order: 90, 70, 40',
  JSON.stringify(rowTitles()) === JSON.stringify(['adaeze Obi', 'Bola Ahmed', 'Zainab Bello']));

// ---------------------------------------------------------------------------
// B — Subjects list alphabetical
// ---------------------------------------------------------------------------

await tab('subjects');
await until(() => rowTitles().length === 3, 'subjects list renders');
check('subjects are alphabetical, case-insensitive',
  JSON.stringify(rowTitles()) === JSON.stringify(['english', 'Maths', 'Science']));

// ---------------------------------------------------------------------------
// C — Scores: form pickers alphabetical; list newest-added first, Oldest switch
// ---------------------------------------------------------------------------

await tab('scores');
await until(() => rowTitles().length === 3, 'scores list renders');
check('scores default order is most recently added first',
  JSON.stringify(rowTitles()) === JSON.stringify(
    ['Bola Ahmed · Test 3', 'adaeze Obi · Test 2', 'Zainab Bello · Test 1']));

chooseSort('Oldest');
await until(() => rowTitles()[0] === 'Zainab Bello · Test 1', 'scores re-order oldest first');
check('Oldest order reverses the scores list',
  JSON.stringify(rowTitles()) === JSON.stringify(
    ['Zainab Bello · Test 1', 'adaeze Obi · Test 2', 'Bola Ahmed · Test 3']));

click(btnByText('Add Scores'));
await until(() => document.querySelector('#view .sk-form .sk-option-list'), 'entry sheet opens');
const subjSel = document.querySelector('#view .sk-form .sk-option-list');
check('entry sheet subject picker is alphabetical',
  JSON.stringify([...subjSel.querySelectorAll('.sk-option')].map(o => o.textContent.trim()))
    === JSON.stringify(['english', 'Maths', 'Science']));
await until(() => document.querySelectorAll('#view .sk-form .sk-list-row').length === 3,
  'entry sheet class list loads');
check('entry sheet lists the class by last name (Ahmed, Bello, Obi)',
  JSON.stringify([...document.querySelectorAll('#view .sk-form .sk-list-row')]
    .map(r => r.textContent.replace(/\s+/g, ' ').trim().split('/')[0].trim()))
    === JSON.stringify(['Bola Ahmed', 'Zainab Bello', 'adaeze Obi']),
  JSON.stringify([...document.querySelectorAll('#view .sk-form .sk-list-row')].map(r => r.textContent)));

// ---------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------

console.log(`list-order (classregister): ${assertions} assertions, ${failures} failed`);
if (failures === 0) console.log('PASS');
process.exit(failures === 0 ? 0 : 1);
