/**
 * apps/classregister/tests/ref-picker.js
 *
 * Phase 23 — the kit searchable picker in ClassRegister:
 *   - Score form pupil + subject pickers: type a partial name, only matches
 *     offered, tap sets the value, saving persists the score with the right
 *     pupil and subject.
 *   - Scores filter picker: 'All students' pinned first; choosing a pupil
 *     filters; choosing All restores.
 *   - Global score rows name the pupil and the subject (a record in a
 *     shared list names the person it belongs to).
 *
 * Run in Node (from the repo root):
 *   node apps/classregister/tests/ref-picker.js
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
    try { ok = await fn(); } catch (_) { ok = false; }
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
const scoreRowsText = () => $$('.sk-list-row').map(r => r.textContent);

// ---------------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');
const pA = await db.Pupil.add({ firstName: 'Adaeze', lastName: 'Obi', gender: 'female' });
const pB = await db.Pupil.add({ firstName: 'Bola', lastName: 'Ahmed', gender: 'male' });
await db.Pupil.add({ firstName: 'Zainab', lastName: 'Bello', gender: 'female' });
const sE = await db.Subject.add({ name: 'english' });
const sM = await db.Subject.add({ name: 'Maths' });
const sS = await db.Subject.add({ name: 'Science' });
await db.Score.add({ pupil: pA, subject: sM, assessment: 'ca1', score: 80 });
await db.Score.add({ pupil: pB, subject: sS, assessment: 'ca1', score: 70 });

await import('../app.js');

// Phase 32: the app boots to Home now — settle there before the first tab.
await until(() => document.querySelector('.sk-home'), 'home on boot');

// ---------------------------------------------------------------------------
// A — Entry sheet: choose subject + assessment, fill the class list, save persists
// (Phase 40, Item 12: the per-pupil score form is gone; the searchable
// picker survives on this view as the scores filter — section B.)
// ---------------------------------------------------------------------------

await tab('scores');
await until(() => btnByText('Add Scores'), 'scores view renders');
click(btnByText('Add Scores'));
await until(() => document.querySelector('.sk-form select.sk-input'), 'entry sheet opens');
const sheet = document.querySelector('.sk-form');
const [subjSel, typeSel] = sheet.querySelectorAll('select.sk-input');
check('the entry sheet chooses subject and assessment with plain selects',
  !!subjSel && !!typeSel);
const pickByText = (sel, text) => {
  const opt = [...sel.options].find(o => o.textContent.trim() === text);
  sel.value = opt.value;
  sel.dispatchEvent(new window.Event('change', { bubbles: true }));
};
pickByText(subjSel, 'Maths');
pickByText(typeSel, 'Exam');
const bolaRow = () => $$('.sk-list-row', sheet).find(r => r.textContent.includes('Bola Ahmed'));
await until(() => bolaRow() && bolaRow().querySelector('input'), 'class list for Maths + Exam');
const inp = bolaRow().querySelector('input');
type(inp, '55');
click(btnByText('Save Scores', sheet));
await until(async () => (await db.Score.list({ pupil: pB })).some(s => Number(s.score) === 55 && s.assessment === 'Exam'), 'entry saved');
const saved = await db.Score.list({ pupil: pB });
check('the saved score carries the chosen pupil, subject, type and basis',
  saved.some(s => String(s.subject) === String(sM) && Number(s.score) === 55
    && s.assessment === 'Exam' && Number(s.maxScore) === 60));

// ---------------------------------------------------------------------------
// B — Global rows name pupil + subject; filter picker with All pinned
// ---------------------------------------------------------------------------

click($$('button').find(b => /Add Scores|Close/.test(b.textContent.trim())));
await until(() => !document.querySelector('.sk-form'), 'entry sheet closed');
await until(() => $$('.sk-list-row').length > 0, 'scores list renders');
const rows = scoreRowsText();
check('a global score row names its pupil and subject',
  rows.some(t => t.includes('Adaeze Obi') && t.includes('Maths'))
  && rows.some(t => t.includes('Bola Ahmed') && t.includes('Science')));
const filter = document.querySelector('.sk-ref-picker');
await openPicker(filter, 'filter options load');
const firstOpt = filter.querySelector('.sk-ref-picker-option');
check('picker option text takes size and colour from the stylesheet, not inline styles',
  !!firstOpt && firstOpt.style.fontSize === '' && firstOpt.style.color === '');
type(filter.querySelector('.sk-ref-picker-search'), 'bola');
await until(() => $$('.sk-ref-picker-option', filter).length === 2, 'filter search narrows');
check('partial pupil name offers All plus the match only',
  optionTexts(filter).join('|') === 'All students|Bola Ahmed', optionTexts(filter).join('|'));
type(filter.querySelector('.sk-ref-picker-search'), '');
await until(() => $$('.sk-ref-picker-option', filter).length === 4, 'filter search clears');
const pinned = filter.querySelector('.sk-ref-picker-option.sk-ref-picker-pinned');
check('All students is the pinned first option', !!pinned && pinned.textContent.trim() === 'All students'
  && filter.querySelector('.sk-ref-picker-option') === pinned);
click($$('.sk-ref-picker-option', filter).find(b => b.textContent.trim() === 'Adaeze Obi'));
await until(() => {
  const t = scoreRowsText();
  return t.length > 0 && t.every(x => x.includes('Adaeze Obi'));
}, 'scores filter to Adaeze');
check('choosing a pupil filters the scores to theirs', true);
await openPicker(filter, 'filter options reload');
click(filter.querySelector('.sk-ref-picker-option.sk-ref-picker-pinned'));
await until(() => scoreRowsText().some(t => t.includes('Bola Ahmed')), 'All restores every score');
check('choosing All students restores the full list', true);

// ---------------------------------------------------------------------------
// C — Stylesheet standard + unmarked optional labels (Phase 24)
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

await tab('pupils');
await until(() => btnByText('Add Student'), 'pupils view renders');
click(btnByText('Add Student'));
await until(() => document.querySelector('form'), 'pupil form opens');
const pupilForm = document.querySelector('form');
const admLabel = pupilForm.querySelector('[data-field="admissionNo"] label');
check('Admission No label carries no (optional) marker',
  !!admLabel && !admLabel.textContent.includes('(optional)'));
check('no label in the pupil form carries an (optional) marker',
  !$$('label', pupilForm).some(l => l.textContent.includes('(optional)')));

console.log(failures === 0 ? `PASS: ${assertions} assertions` : `FAIL: ${failures} of ${assertions} assertions failed`);
process.exit(failures === 0 ? 0 : 1);
