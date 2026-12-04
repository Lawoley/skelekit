/**
 * apps/classregister/tests/mark-all-present.js
 *
 * Phase 40 (Item 7/8 model): "Mark All Present" STAGES the whole class as
 * draft marks — nothing reaches the register until "Save Attendance" is
 * tapped. Saving writes exactly one record per pupil (no duplicates), and
 * per-pupil corrections stage and save the same way.
 *
 * Run in Node:
 *   node apps/classregister/tests/mark-all-present.js
 * (needs jsdom and fake-indexeddb)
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

const confirmMessages = [];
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
globalThis.confirm = (msg) => { confirmMessages.push(String(msg)); return true; };
globalThis.alert = () => {};
dom.window.confirm = globalThis.confirm;
dom.window.alert = () => {};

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

const names = ['Pupil One', 'Pupil Two', 'Pupil Three', 'Pupil Four', 'Pupil Five'];
const ids = [];
for (const n of names) ids.push(await db.Pupil.add({ firstName: n.split(' ')[0], lastName: n.split(' ').slice(1).join(' '), gender: 'female' }));

await import('../app.js');
const view = document.getElementById('view');
await until(() => document.querySelector('.sk-home'), 'home on boot');

const buttonWith = (t) => [...view.querySelectorAll('button')].find(b => b.textContent.trim() === t);
// Part 14: the counts are stat cells (label above value); their plain text still reads as one line.
const counts = () => [...view.querySelectorAll('.sk-list-summary .sk-stats')].map(p => p.textContent).find(t => t.startsWith('Present:'));
const stateLine = () => { const el = view.querySelector('.sk-attendance-saved'); return el ? el.textContent : ''; };
const rowFor = (n) => [...view.querySelectorAll('.sk-list-row')].find(r => r.textContent.includes(n));
const rowButton = (n, t) => [...rowFor(n).querySelectorAll('button')].find(b => b.textContent.trim() === t);

document.querySelector('.sk-home-pivot[data-view-target="attendance"]').click();
await until(() => buttonWith('Mark All Present'), 'attendance view');
await until(() => view.querySelectorAll('.sk-list-row').length === 5, 'roster painted');
const today = document.getElementById('attendanceDate').value;

async function percents() {
  const out = [];
  for (const id of ids) out.push((await db.Pupil.withComputed(await db.Pupil.get(id))).attendancePercent);
  return out;
}
const allStatus = async (s) => (await db.Attendance.list({ date: today })).every(r => r.status === s);

// 1. Mark All Present STAGES drafts — the register is untouched until Save.
buttonWith('Mark All Present').click();
await until(() => stateLine().startsWith('Not saved yet'), 'draft state line after mark all');
let marks = await db.Attendance.list({ date: today });
report('Mark all stages drafts: the register still holds nothing', marks.length === 0, String(marks.length));
report('Mark all stages drafts: counts still read the saved register (all unmarked)',
  counts() === 'Present: 0 · Absent: 0 · Unmarked: 5', counts());
report('Mark all: no confirm for a staging action', confirmMessages.length === 0, JSON.stringify(confirmMessages));
report('Save Attendance is live once drafts exist', !buttonWith('Save Attendance').disabled);

// 2. Save commits the set in one action.
buttonWith('Save Attendance').click();
await until(() => counts() === 'Present: 5 · Absent: 0 · Unmarked: 0', 'counts after save');
marks = await db.Attendance.list({ date: today });
report('Save: exactly 5 records', marks.length === 5, String(marks.length));
report('Save: all present', await allStatus('present'));
report('Save: every attendancePercent is 100', (await percents()).every(p => p === 100), JSON.stringify(await percents()));
report('Save: state line reads saved', stateLine() === 'All marks saved.', stateLine());

// 3. Flip two to Absent — staged, then saved; still one record per pupil.
rowButton('Pupil Two', 'Absent').click();
rowButton('Pupil Four', 'Absent').click();
await until(() => stateLine().startsWith('Not saved yet'), 'draft state after flips');
marks = await db.Attendance.list({ date: today });
report('Flip staged: register unchanged until Save', marks.length === 5 && (await allStatus('present')));
buttonWith('Save Attendance').click();
await until(() => counts() === 'Present: 3 · Absent: 2 · Unmarked: 0', 'counts after flip save');
marks = await db.Attendance.list({ date: today });
const p = await percents();
report('Flip: still exactly 5 records', marks.length === 5, String(marks.length));
report('Flip: flipped pupils at 0, others at 100',
  p[1] === 0 && p[3] === 0 && p[0] === 100 && p[2] === 100 && p[4] === 100, JSON.stringify(p));

// 4. Mark All again over saved marks: stages without a confirm; Save restores all-present.
confirmMessages.length = 0;
buttonWith('Mark All Present').click();
await until(() => stateLine().startsWith('Not saved yet'), 'draft state after second mark all');
report('Again: staging over saved marks asks nothing', confirmMessages.length === 0, JSON.stringify(confirmMessages));
buttonWith('Save Attendance').click();
await until(() => counts() === 'Present: 5 · Absent: 0 · Unmarked: 0', 'counts after second save');
marks = await db.Attendance.list({ date: today });
report('Again: still exactly 5 records (no duplicates)', marks.length === 5, String(marks.length));
report('Again: all present', await allStatus('present'));

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} assertions passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
