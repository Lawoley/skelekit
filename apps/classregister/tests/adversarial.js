/**
 * apps/classregister/tests/adversarial.js
 *
 * Phase 31 sweep — hostile data and boundary states, driven through the
 * real UI: empty database everywhere, grade-band boundaries (69.5 is a
 * B, 70 is an A), Mark All Present twice with no duplicates, attendance
 * edit-in-place, percent rounding, a pupil with scores but no marks,
 * the guarded subject delete, very long names, and a 200-pupil roster.
 *
 * Run: node apps/classregister/tests/adversarial.js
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
const alerts = [];
window.alert = (m) => { alerts.push(String(m)); };
window.confirm = () => true;
setGlobal('confirm', window.confirm);
setGlobal('alert', window.alert);

const document = window.document;
const view = document.getElementById('view');

let assertions = 0;
let failures = 0;
function check(name, cond) {
  assertions++;
  if (!cond) { failures++; console.log('  FAIL:', name); }
}

async function until(fn, what, timeout = 30000) {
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
const viewText = () => view.textContent.replace(/\s+/g, ' ');
function checkClean(label) {
  const t = viewText();
  check(label + ': no NaN on screen', !/NaN/.test(t));
  check(label + ': no "undefined" on screen', !/undefined/.test(t));
}

const { db } = await import('../generated/db.js');
await import('../app.js');

// Phase 32: a fresh install boots to the profile setup — skip it, then
// these empty-surface checks run exactly as before.
await until(() => document.querySelector('.sk-profile-form') || document.querySelector('.sk-home'),
  'boot settled');
if (document.querySelector('.sk-profile-form')) {
  [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Skip for now').click();
  await until(() => document.querySelector('.sk-home'), 'home after skip');
}

const today = new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// E — The empty database
// ---------------------------------------------------------------------------

await tab('pupils');
await until(() => viewText().includes('records yet'), 'empty pupils');
check('empty pupils: a plain no-records line', viewText().includes('No Student records yet.'));
await tab('subjects');
await until(() => viewText().includes('records yet'), 'empty subjects');
check('empty subjects: a plain no-records line', viewText().includes('No Subject records yet.'));
await tab('scores');
await until(() => viewText().includes('records yet'), 'empty scores');
check('empty scores: a plain no-records line', viewText().includes('No Score records yet.'));
await tab('attendance');
await until(() => viewText().includes('No students yet'), 'empty attendance');
check('empty attendance: tells the teacher where to add pupils',
  viewText().includes('No students yet. Add students in the Students tab.'));
check('empty attendance: counts read zero', viewText().includes('Present: 0 · Absent: 0 · Unmarked: 0'));
await tab('summary');
await until(() => viewText().includes('No students yet'), 'empty summary');
check('empty summary: the class summary explains itself',
  viewText().includes('No students yet — the class summary fills in as you add students.'));
checkClean('empty summary');

// ---------------------------------------------------------------------------
// BND — Grade-band boundaries, through the real computed pipeline
// ---------------------------------------------------------------------------

const maths = await db.Subject.add({ name: 'Mathematics' });
async function pupilWithScores(name, scores) {
  const id = await db.Pupil.add({ firstName: name.split(' ')[0], lastName: name.split(' ').slice(1).join(' '), gender: 'female' });
  for (const s of scores) {
    await db.Score.add({ pupil: id, subject: maths, assessment: 'Test', score: s });
  }
  return db.Pupil.withComputed(await db.Pupil.get(id));
}
const bandCases = [
  ['Band A100', [100], 100, 'A'],
  ['Band A70', [70], 70, 'A'],
  ['Band B695', [70, 69], 69.5, 'B'],
  ['Band B60', [60], 60, 'B'],
  ['Band C595', [59, 60], 59.5, 'C'],
  ['Band C50', [50], 50, 'C'],
  ['Band D495', [49, 50], 49.5, 'D'],
  ['Band D45', [45], 45, 'D'],
  ['Band E445', [44, 45], 44.5, 'E'],
  ['Band E40', [40], 40, 'E'],
  ['Band F395', [39, 40], 39.5, 'F'],
  ['Band F0', [0], 0, 'F'],
];
for (const [name, scores, avg, band] of bandCases) {
  const p = await pupilWithScores(name, scores);
  check(`${name}: average is ${avg}`, p.averageScore === avg);
  check(`${name}: band is ${band}`, p.gradeBand === band);
}

// The 69.5 pupil's page: the average is not a debt and must not wear red.
await tab('pupils');
await until(() => rowFor('Band B695'), 'band pupil row');
await openRow(rowFor('Band B695'));
await until(() => document.querySelector('h1.detail-name'), 'band pupil detail');
const avgLine = document.querySelector('.detail-figure');
check('pupil page shows Average 69.5', !!avgLine && avgLine.textContent.includes('Average 69.5'));
check('the average does not wear the debt red',
  !!avgLine && !avgLine.classList.contains('detail-figure--owed')
  && !avgLine.classList.contains('detail-figure--advance'));
check('pupil with scores but no marks: attendance reads "no marks yet"',
  viewText().includes('Attendance: no marks yet'));
checkClean('pupil detail');

// ---------------------------------------------------------------------------
// ATT — Attendance: mark all twice, edit in place, percent rounding
// ---------------------------------------------------------------------------

const trio = [];
for (const n of ['Trio One', 'Trio Two', 'Trio Three']) {
  trio.push(await db.Pupil.add({ firstName: n.split(' ')[0], lastName: n.split(' ').slice(1).join(' '), gender: 'male' }));
}
await tab('attendance');
await until(() => btnByText('Mark All Present'), 'mark all button');
await until(() => view.querySelectorAll('.sk-list-row').length >= 15, 'roster painted');
click(btnByText('Mark All Present'));
await until(() => viewText().includes('Not saved yet'), 'drafts staged by mark all');
check('mark all stages drafts: nothing in the register yet',
  (await db.Attendance.list({ date: today })).length === 0);
click(btnByText('Save Attendance'));
await until(() => viewText().includes('Present: 15'), 'counts after first mark all + save');
let rowsToday = await db.Attendance.list({ date: today });
check('mark all once: one row per pupil', rowsToday.length === 15);
click(btnByText('Mark All Present'));
await new Promise(r => setTimeout(r, 300));
check('mark all over an all-present register stages nothing (nothing to change)',
  !viewText().includes('Not saved yet'));
rowsToday = await db.Attendance.list({ date: today });
check('mark all twice: still one row per pupil, no duplicates', rowsToday.length === 15);

// Edit in place: Trio One flips to absent on the same row (staged, then saved).
const trioRow = rowFor('Trio One');
click(btnByText('Absent', trioRow));
click(btnByText('Save Attendance'));
await until(() => viewText().includes('Absent: 1'), 'counts after flip');
rowsToday = await db.Attendance.list({ date: today });
check('edit in place: still 15 rows, the flip updated the same day',
  rowsToday.length === 15 && rowsToday.find(r => r.pupil === trio[0]).status === 'absent');

// Percent rounding: 2 of 3 days present = 67%.
const pctId = await db.Pupil.add({ firstName: 'Percent', lastName: 'Pupil', gender: 'female' });
const d1 = '2026-11-30', d2 = '2026-12-01', d3 = '2026-12-02';
await db.Attendance.add({ pupil: pctId, date: d1, status: 'present' });
await db.Attendance.add({ pupil: pctId, date: d2, status: 'present' });
await db.Attendance.add({ pupil: pctId, date: d3, status: 'absent' });
const pct = await db.Pupil.withComputed(await db.Pupil.get(pctId));
check('attendance percent rounds 2/3 to 67', pct.attendancePercent === 67);

// Duplicate day is refused by the data layer, not silently doubled.
let dupRejected = false;
try {
  await db.Attendance.add({ pupil: pctId, date: d1, status: 'absent' });
} catch (_) { dupRejected = true; }
check('a second mark for the same pupil and day is refused', dupRejected);

// ---------------------------------------------------------------------------
// MIS — Guards, long names, scale
// ---------------------------------------------------------------------------

// A subject with scores cannot be deleted out from under them.
await tab('subjects');
await until(() => rowFor('Mathematics'), 'subjects list');
alerts.length = 0;
await menuAction(rowFor('Mathematics'), 'Delete');
await until(() => alerts.length > 0, 'subject guard alert');
check('subject with scores: the delete is refused, explained in plain words',
  alerts.join(' ').includes('This subject has') && alerts.join(' ').includes('Delete those scores first.')
  && !alerts.join(' ').includes('referenced by'));
check('subject with scores: the subject survives', !!(await db.Subject.get(maths)));

// A subject with no scores deletes cleanly.
const emptySubject = await db.Subject.add({ name: 'Empty Subject' });
await tab('subjects');
await until(() => rowFor('Empty Subject'), 'empty subject row');
await menuAction(rowFor('Empty Subject'), 'Delete');
for (let i = 0; i < 80 && (await db.Subject.get(emptySubject)); i++) {
  await new Promise(r => setTimeout(r, 25));
}
check('subject with no scores: the delete goes through', !(await db.Subject.get(emptySubject)));

// Scores name their pupil and subject.
await tab('scores');
await until(() => rowFor('Band A70'), 'scores list');
const scoreRow = rowFor('Band A70');
check('a score row names its pupil and its subject',
  scoreRow.textContent.includes('Band A70') && scoreRow.textContent.includes('Mathematics'));
checkClean('scores list');

// Very long names and a 200-pupil roster.
const LONGPUPIL = 'Chiamaka Alexandria Nwosu-Ezenwa Oluwaseun Babafemi Adeyemi-Jones Junior';
await db.Pupil.add({ firstName: LONGPUPIL.split(' ')[0], lastName: LONGPUPIL.split(' ').slice(1).join(' '), gender: 'female' });
for (let i = 0; i < 200; i++) {
  await db.Pupil.add({ firstName: 'Roster', lastName: `Pupil ${String(i).padStart(3, '0')}`, gender: i % 2 ? 'male' : 'female' });
}
await tab('attendance');
await until(() => viewText().includes('Unmarked:'), 'roster counts', 60000);
const rosterRows = $$('.sk-list-row').length;
check('200+ pupils: the roster renders every pupil', rosterRows >= 216);
check('the long pupil name renders whole on the roster',
  viewText().includes(LONGPUPIL));
checkClean('roster at scale');

console.log(`\nadversarial (classregister): ${assertions} assertions, ${failures} failed`);
if (failures > 0) process.exit(1);
