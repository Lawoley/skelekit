/**
 * apps/classregister/tests/attendance-edit.js
 *
 * Phase 32 — attendance behaves like the rest of the product, driven
 * through the real UI (jsdom + fake-indexeddb):
 *   (a) a roster mark saves the moment it is set (the saved line says
 *       so) and is still painted after leaving and returning;
 *   (b) a past date reopens and a mark flips Present -> Absent in
 *       place — one record, updated, never duplicated;
 *   (c) Clear on a marked roster row removes just that mark;
 *   (d) on the pupil page, a single mark opens in an edit form: its
 *       status changes and persists; the form's own Delete removes it;
 *       a row Delete removes another;
 *   (e) the data layer still refuses a second record for the same
 *       pupil on the same day.
 *
 * Run in Node:
 *   node apps/classregister/tests/attendance-edit.js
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
globalThis.history = dom.window.history;
globalThis.Event = dom.window.Event;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.KeyboardEvent = dom.window.KeyboardEvent;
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

const funmi = await db.Pupil.add({ firstName: 'Funmi', lastName: 'Ade', gender: 'female' });
const tunde = await db.Pupil.add({ firstName: 'Tunde', lastName: 'Bakare', gender: 'male' });

await import('../app.js');
const view = document.getElementById('view');
// Phase 32: the app boots to Home now — settle there, then open the list.
await until(() => document.querySelector('.sk-home'), 'home on boot');
await tab('pupils');
await until(() => view.textContent.includes('Funmi Ade'), 'pupils render');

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
const today = new Date().toISOString().slice(0, 10);
function rosterRow(name) {
  return [...view.querySelectorAll('.sk-list-row')].find(r => r.textContent.includes(name));
}
async function menuAction(row, label) {
  row.querySelector('.sk-row-actions').click();
  await until(() => document.querySelector('.sk-row-menu'), 'row menu');
  const item = [...document.querySelectorAll('.sk-row-menu__row')]
    .find(b => b.textContent.trim() === label);
  if (!item) throw new Error('menu item not found: ' + label);
  item.click();
}
async function openPupilPage(name) {
  const row = [...view.querySelectorAll('.sk-list-row')]
    .find(r => r.textContent.includes(name));
  row.querySelector('div').click();
  await until(() => row.querySelector('.sk-row-open'), 'row expansion');
  row.querySelector('.sk-row-open').click();
}
function btnIn(row, text) {
  return [...row.querySelectorAll('button')].find(b => b.textContent.trim() === text);
}
async function openAttendance(date) {
  await tab('attendance');
  await until(() => view.querySelector('#attendanceDate'), 'attendance view');
  const input = view.querySelector('#attendanceDate');
  if (input.value !== date) {
    input.value = date;
    input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  }
  await until(() => rosterRow('Funmi Ade') && rosterRow('Tunde Bakare'), 'roster painted');
  // Let the roster settle on the requested date before reading buttons.
  await until(() => view.querySelector('#attendanceDate').value === date, 'date settled');
  await sleep(50);
}

// (a) Tap stages a draft -> Save Attendance commits -> leave and return -> still marked
{
  await openAttendance(today);
  btnIn(rosterRow('Funmi Ade'), 'Present').click();
  await until(() => {
    const line = view.querySelector('.sk-attendance-saved');
    return line && line.textContent.startsWith('Not saved yet');
  }, 'draft state line shows');
  report('(a) Tapping Present stages a draft — the register is not written yet',
    (await db.Attendance.list({ pupil: funmi, date: today })).length === 0);
  report('(a) The staged mark is painted as a draft (dashed outline class)',
    btnIn(rosterRow('Funmi Ade'), 'Present').className.includes('btn-primary')
    && btnIn(rosterRow('Funmi Ade'), 'Present').classList.contains('sk-toggle-draft'));
  report('(a) Save Attendance is offered once a draft exists',
    ![...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Attendance').disabled);
  [...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Attendance').click();
  await until(async () => (await db.Attendance.list({ pupil: funmi, date: today })).length === 1,
    'mark written on save');
  const stored = (await db.Attendance.list({ pupil: funmi, date: today }))[0];
  report('(a) Saving commits the record', stored.status === 'present');
  await until(() => {
    const line = view.querySelector('.sk-attendance-saved');
    return line && line.textContent === 'All marks saved.';
  }, 'saved line shows');
  report('(a) The view says the marks are saved', true);

  await tab('pupils');
  await until(() => view.textContent.includes('Funmi Ade'), 'pupils again');
  await openAttendance(today);
  report('(a) After leaving and returning, the mark is still painted',
    btnIn(rosterRow('Funmi Ade'), 'Present').className.includes('btn-primary'));
}

// (b) A past date reopens; a flip stages, then Save updates the one record in place
{
  await openAttendance('2026-01-05');
  btnIn(rosterRow('Tunde Bakare'), 'Absent').click();
  [...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Attendance').click();
  await until(async () => (await db.Attendance.list({ pupil: tunde, date: '2026-01-05' })).length === 1,
    'past-date mark written');
  btnIn(rosterRow('Tunde Bakare'), 'Present').click();
  report('(b) The flip is a draft until Save — the record still says absent',
    (await db.Attendance.list({ pupil: tunde, date: '2026-01-05' }))[0].status === 'absent');
  [...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Attendance').click();
  await until(async () => {
    const rows = await db.Attendance.list({ pupil: tunde, date: '2026-01-05' });
    return rows.length === 1 && rows[0].status === 'present';
  }, 'flip persisted');
  const rows = await db.Attendance.list({ pupil: tunde, date: '2026-01-05' });
  report('(b) Flipping a past mark updates it in place — still one record',
    rows.length === 1 && rows[0].status === 'present');
}

// (c) Per-pupil Clear stages an un-mark (no confirm, no danger styling); Save removes just that mark
{
  await openAttendance(today);
  const clearBtn = btnIn(rosterRow('Funmi Ade'), 'Clear');
  report('(c) A marked roster row offers Clear', !!clearBtn && clearBtn.style.display !== 'none');
  report('(c) Clear is a plain text action now, not a danger one',
    !!clearBtn && clearBtn.classList.contains('btn-text') && !clearBtn.classList.contains('btn-text-danger'));
  confirmMessages.length = 0; confirmAnswer = true;
  clearBtn.click();
  report('(c) Clear stages without asking', confirmMessages.length === 0, JSON.stringify(confirmMessages));
  report('(c) The record survives until Save',
    (await db.Attendance.list({ pupil: funmi, date: today })).length === 1);
  report('(c) The row is unmarked again on screen',
    !btnIn(rosterRow('Funmi Ade'), 'Present').className.includes('btn-primary'));
  [...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Attendance').click();
  await until(async () => (await db.Attendance.list({ pupil: funmi, date: today })).length === 0,
    'mark cleared on save');
  report('(c) Saving removes just that mark', true);
  report('(c) The other pupil’s mark is untouched',
    (await db.Attendance.list({ pupil: tunde })).length === 1);
}

// (d) The pupil page: open one mark, edit it, delete it; row Delete too
{
  await tab('pupils');
  await until(() => view.textContent.includes('Tunde Bakare'), 'pupils render for detail');
  await openPupilPage('Tunde Bakare');
  await until(() => view.textContent.includes('Attendance'), 'pupil page with Attendance section');
  const markRow = () => [...view.querySelectorAll('.sk-list-row')]
    .find(r => r.textContent.includes('5 Jan 2026'));
  report('(d) The pupil page lists the single mark with its date and status',
    !!markRow() && markRow().textContent.includes('Present'));

  await menuAction(markRow(), 'Edit');
  await until(() => view.querySelector('form [data-field="status"] select'), 'mark edit form opens');
  const form = view.querySelector('form');
  const statusSelect = form.querySelector('[data-field="status"] select');
  report('(d) The edit form opens on the mark (status pre-filled)',
    statusSelect.value === 'present');
  const deleteInForm = [...form.querySelectorAll('button')]
    .find(b => b.textContent.trim() === 'Delete attendance record');
  report('(d) The edit form carries a quiet Delete for the record',
    !!deleteInForm && deleteInForm.classList.contains('btn-text-danger'));

  statusSelect.value = 'absent';
  statusSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  [...form.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save changes').click();
  await until(async () => {
    const rows = await db.Attendance.list({ pupil: tunde, date: '2026-01-05' });
    return rows.length === 1 && rows[0].status === 'absent';
  }, 'edit persisted');
  report('(d) Editing the mark’s status persists — same day, one record', true);
  await until(() => {
    const r = [...view.querySelectorAll('.sk-list-row')]
      .find(x => x.textContent.includes('5 Jan 2026'));
    return r && r.textContent.includes('Absent');
  }, 'page shows the edited mark');

  // Delete this mark from inside its edit form
  const row2 = [...view.querySelectorAll('.sk-list-row')]
    .find(x => x.textContent.includes('5 Jan 2026'));
  await menuAction(row2, 'Edit');
  await until(() => view.querySelector('form [data-field="status"] select'), 'mark edit form reopens');
  confirmMessages.length = 0; confirmAnswer = true;
  [...view.querySelectorAll('form button')]
    .find(b => b.textContent.trim() === 'Delete attendance record').click();
  await until(async () => (await db.Attendance.list({ pupil: tunde })).length === 0,
    'mark deleted from its form');
  report('(d) Delete inside the edit form removes the record',
    confirmMessages.some(m => m.includes('Delete the attendance mark for 5 Jan 2026')),
    JSON.stringify(confirmMessages));
  await until(() => view.textContent.includes('No attendance marks yet.'), 'empty state shows');
  report('(d) The section falls back to its empty state', true);

  // Row Delete path on a fresh mark
  const extra = await db.Attendance.add({ pupil: tunde, date: '2026-01-06', status: 'present' });
  await tab('pupils');
  await until(() => view.textContent.includes('Tunde Bakare'), 'pupils render again');
  await openPupilPage('Tunde Bakare');
  await until(() => [...view.querySelectorAll('.sk-list-row')]
    .some(r => r.textContent.includes('6 Jan 2026')), 'fresh mark listed');
  const row3 = [...view.querySelectorAll('.sk-list-row')]
    .find(r => r.textContent.includes('6 Jan 2026'));
  confirmAnswer = true;
  await menuAction(row3, 'Delete');
  await until(async () => (await db.Attendance.get(extra)) === null, 'row delete removes the mark');
  report('(d) The row Delete removes the mark too', true);
}

// (e) One record per pupil per day, still enforced
{
  await db.Attendance.add({ pupil: funmi, date: '2026-02-01', status: 'present' });
  let rejected = false;
  try {
    await db.Attendance.add({ pupil: funmi, date: '2026-02-01', status: 'absent' });
  } catch (_) { rejected = true; }
  report('(e) A second record for the same pupil and day is refused',
    rejected && (await db.Attendance.list({ pupil: funmi, date: '2026-02-01' })).length === 1);
}

report('No alert fired anywhere in the suite', alerts.length === 0, JSON.stringify(alerts));

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
