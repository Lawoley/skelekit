/**
 * apps/classregister/tests/edit-paths.js
 *
 * Phase 33 — Scores and Subjects are editable from their lists, driven
 * through the real UI (jsdom + fake-indexeddb):
 *   (a) a Score is edited where scores are now entered — the class entry
 *       sheet (Phase 40, Item 12): reopening the subject + assessment shows
 *       the saved score in place; changing 42 -> 36 (of 60) saves the same
 *       record and the pupil's average and grade band follow (A -> B) on
 *       the pupil page and in the class summary;
 *   (b) the pupil page's "Add Scores" door opens the same entry sheet;
 *       entering a CA 1 score there records it against the pupil;
 *   (c) a Score is deleted from its row in the Scores list (confirm names
 *       the assessment);
 *   (d) a Subject row opens its edit form; renaming the subject keeps
 *       its scores resolving to it in the Scores list;
 *   (e) tap audit: a Pupils row opens the pupil page; an attendance
 *       mark's Edit on the pupil page opens the mark's form;
 *   (f) a Subject with scores, deleted from inside its edit form, is
 *       refused in plain words and both survive;
 *   (g) a scoreless Subject deletes from inside its edit form.
 *
 * Run in Node:
 *   node apps/classregister/tests/edit-paths.js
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
const dom = new JSDOM(html, { url: 'http://localhost/apps/classregister/', pretendToBeVisual: true });

const alerts = [];
const confirmMessages = [];
let confirmAnswer = true;

globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.Option = dom.window.Option;
globalThis.Node = dom.window.Node;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.localStorage = dom.window.localStorage;
globalThis.confirm = (msg) => { confirmMessages.push(String(msg)); return confirmAnswer; };
globalThis.alert = (msg) => { alerts.push(String(msg)); };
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
const maths = await db.Subject.add({ name: 'Maths' });
const art = await db.Subject.add({ name: 'Art' });
const adaeze = await db.Pupil.add({ firstName: 'Adaeze', lastName: 'Obi', gender: 'female' });
const bello = await db.Pupil.add({ firstName: 'Bello', lastName: 'Plain', gender: 'male' });
const score1 = await db.Score.add({ pupil: adaeze, subject: maths, assessment: 'Exam', score: 42, maxScore: 60 });
const score2 = await db.Score.add({ pupil: bello, subject: maths, assessment: 'Quiz', score: 50 });

// --- Boot the real app ---------------------------------------------------------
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
async function openRow(row) {
  row.querySelector('div').click();
  await until(() => row.querySelector('.sk-row-open'), 'row expansion');
  row.querySelector('.sk-row-open').click();
}
async function menuAction(row, label) {
  row.querySelector('.sk-row-actions').click();
  await until(() => document.querySelector('.sk-row-menu'), 'row menu');
  const item = [...document.querySelectorAll('.sk-row-menu__row')]
    .find(b => b.textContent.trim() === label);
  if (!item) throw new Error('menu item not found: ' + label);
  item.click();
}
function tapRow(row) { row.firstElementChild.click(); }
function btnIn(scope, text) {
  return [...scope.querySelectorAll('button')].find(b => b.textContent.trim() === text);
}
function resetDialogs(answer) {
  confirmMessages.length = 0; alerts.length = 0; confirmAnswer = answer;
}
async function openPupil(name) {
  await tab('pupils');
  await until(() => rowFor(name), 'pupils list render');
  await openRow(rowFor(name));
  await until(() => {
    const h = view.querySelector('h1.detail-name');
    return h && h.textContent === name;
  }, 'pupil page for ' + name);
}

// (a) Class entry sheet edit: reopen Maths + Exam, 42 -> 36, average and band follow
{
  await tab('scores');
  await until(() => rowFor('Exam'), 'scores list render');
  btnIn(view, 'Add Scores').click();
  await until(() => view.querySelector('.sk-form select.sk-input'), 'entry panel opens');
  const box = view.querySelector('.sk-form');
  const pickByText = (sel, text) => {
    const opt = [...sel.options].find(o => o.textContent.trim() === text);
    sel.value = opt.value;
    sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  };
  const [subjSel, typeSel] = box.querySelectorAll('select.sk-input');
  pickByText(subjSel, 'Maths');
  pickByText(typeSel, 'Exam');
  const entryRow = () => [...box.querySelectorAll('.sk-list-row')]
    .find(r => r.textContent.includes('Adaeze Obi'));
  await until(() => entryRow() && entryRow().querySelector('input'), 'entry list for Maths + Exam');
  const inp = entryRow().querySelector('input');
  report('(a) Reopening the set shows the saved score in place (42, out of 60)',
    inp.value === '42' && entryRow().textContent.includes('/60'),
    inp.value + ' ' + entryRow().textContent);
  inp.value = '36';
  inp.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  btnIn(box, 'Save Scores').click();
  await until(async () => (await db.Score.get(score1)).score === 36, 'score updated');
  report('(a) Saving updates the same record in place (42 -> 36 of 60)',
    (await db.Score.list({ pupil: adaeze })).length === 1);
  await until(() => rowFor('Exam'), 'scores list after save');

  await openPupil('Adaeze Obi');
  const figure = view.querySelector('.detail-figure');
  report('(a) The pupil page now reads Average 60',
    !!figure && figure.textContent.includes('Average 60'), figure && figure.textContent);
  const chip = view.querySelector('.detail-figure .band-chip');
  report('(a) The grade band followed the edit: A -> B',
    !!chip && chip.textContent.trim() === 'B', chip && chip.textContent);

  await tab('summary');
  await until(() => [...view.querySelectorAll('tr')].some(tr => tr.textContent.includes('Adaeze Obi')),
    'class summary renders');
  const tr = [...view.querySelectorAll('tr')].find(r => r.textContent.includes('Adaeze Obi'));
  report('(a) The class summary shows the edited average and band',
    tr.textContent.includes('60') && tr.textContent.includes('B'), tr.textContent);
}

// (b) The pupil page's Add Scores door opens the entry sheet; a CA 1 score lands from there
{
  await openPupil('Adaeze Obi');
  await until(() => btnIn(view, 'Add Scores'), 'pupil page Add Scores door');
  btnIn(view, 'Add Scores').click();
  await until(() => view.querySelector('.sk-form select.sk-input'), 'entry panel opens from the pupil page');
  const box = view.querySelector('.sk-form');
  const pickByText = (sel, text) => {
    const opt = [...sel.options].find(o => o.textContent.trim() === text);
    sel.value = opt.value;
    sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  };
  const [subjSel, typeSel] = box.querySelectorAll('select.sk-input');
  pickByText(subjSel, 'Maths');
  pickByText(typeSel, 'CA 1');
  const entryRow = () => [...box.querySelectorAll('.sk-list-row')]
    .find(r => r.textContent.includes('Adaeze Obi'));
  await until(() => entryRow() && entryRow().querySelector('input'), 'entry list for Maths + CA 1');
  const inp = entryRow().querySelector('input');
  report('(b) A type with no score yet starts blank (not zero)', inp.value === '');
  inp.value = '18';
  inp.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  btnIn(box, 'Save Scores').click();
  await until(async () => {
    const rows = await db.Score.list({ pupil: adaeze, subject: maths });
    return rows.some(s => s.assessment === 'CA 1' && s.score === 18 && s.maxScore === 20);
  }, 'CA 1 score recorded');
  report('(b) The door leads to the same sheet and the score is recorded with its type basis', true);
}

// (c) Score deleted from its row in the Scores list
{
  await tab('scores');
  await until(() => rowFor('Quiz'), 'scores list render');
  resetDialogs(true);
  const delBtn = [...rowFor('Quiz').querySelectorAll('button')]
    .find(b => b.textContent.trim() === 'Delete');
  report('(c) The score row carries a direct Delete', !!delBtn);
  delBtn.click();
  await until(async () => (await db.Score.get(score2)) === null, 'score deleted from its row');
  report('(c) Row Delete confirm names the assessment',
    confirmMessages.length === 1 && confirmMessages[0] === 'Delete "Quiz"? This cannot be undone.',
    JSON.stringify(confirmMessages));
  report('(c) Score gone, no alert', alerts.length === 0, JSON.stringify(alerts));
}

// (d) Subject rename; scores still resolve to it
{
  await tab('subjects');
  await until(() => rowFor('Maths'), 'subjects list render');
  await menuAction(rowFor('Maths'), 'Edit');
  await until(() => view.querySelector('form [data-field="name"] input'), 'subject edit form opens');
  const form = view.querySelector('form');
  report('(d) Tapping a Subject row opens its edit form (name pre-filled)',
    form.querySelector('[data-field="name"] input').value === 'Maths');
  report('(d) The subject edit form carries a quiet Delete subject',
    !!btnIn(form, 'Delete subject'));
  const nameInput = form.querySelector('[data-field="name"] input');
  nameInput.value = 'Mathematics';
  nameInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  btnIn(form, 'Save changes').click();
  await until(async () => (await db.Subject.get(maths)).name === 'Mathematics', 'subject renamed');
  report('(d) The rename saves in place under the same id', true);

  await tab('scores');
  await until(() => rowFor('CA 1'), 'scores list after rename');
  report('(d) Her score still resolves to the renamed subject',
    rowFor('CA 1').textContent.includes('Mathematics'),
    rowFor('CA 1').textContent);
}

// (e) Tap audit: Pupils row; attendance mark Edit on the pupil page
{
  await db.Attendance.add({ pupil: bello, date: '2026-01-07', status: 'present' });
  await openPupil('Bello Plain');
  report('(e) Tapping a Pupils row opens that pupil\u2019s page', true);
  await until(() => rowFor('7 Jan 2026'), 'attendance mark listed on the pupil page');
  await menuAction(rowFor('7 Jan 2026'), 'Edit');
  await until(() => view.querySelector('form [data-field="status"] select'), 'mark edit form opens');
  report('(e) The mark\u2019s Edit opens its record form', true);
  btnIn(view.querySelector('form'), 'Cancel').click();
}

// (f) Subject with scores: in-form delete refused in plain words
{
  await tab('subjects');
  await until(() => rowFor('Mathematics'), 'subjects list render');
  await menuAction(rowFor('Mathematics'), 'Edit');
  await until(() => view.querySelector('form [data-field="name"] input'), 'subject form reopens');
  resetDialogs(true);
  btnIn(view.querySelector('form'), 'Delete subject').click();
  await sleep(300);
  report('(f) Refused in plain words, exactly',
    alerts.length === 1 && alerts[0] === 'This subject has 2 scores. Delete those scores first.',
    JSON.stringify(alerts));
  report('(f) Subject and its scores both survive',
    (await db.Subject.get(maths)) !== null &&
    (await db.Score.list({ subject: maths })).length === 2);
}

// (g) Scoreless subject deletes from inside its edit form
{
  await tab('subjects');
  await until(() => rowFor('Art'), 'subjects list render');
  await menuAction(rowFor('Art'), 'Edit');
  await until(() => view.querySelector('form [data-field="name"] input'), 'art edit form opens');
  resetDialogs(true);
  btnIn(view.querySelector('form'), 'Delete subject').click();
  await until(async () => (await db.Subject.get(art)) === null, 'art deleted from its form');
  report('(g) Scoreless subject deletes from its edit form, plain confirm, no alert',
    confirmMessages.length === 1 && confirmMessages[0] === 'Delete "Art"? This cannot be undone.' &&
    alerts.length === 0,
    JSON.stringify(confirmMessages));
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
