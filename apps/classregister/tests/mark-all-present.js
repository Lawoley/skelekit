/**
 * apps/classregister/tests/mark-all-present.js
 *
 * Phase 21 acceptance: "Mark All Present" on the attendance view sets every
 * pupil present for the chosen date, updates in place (no duplicates), and
 * per-pupil Absent correction still works afterwards.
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
// Phase 32: the app boots to Home now — the roster is one pivot away.
await until(() => document.querySelector('.sk-home'), 'home on boot');

const buttonWith = (t) => [...view.querySelectorAll('button')].find(b => b.textContent.trim() === t);
const counts = () => [...view.querySelectorAll('p')].map(p => p.textContent).find(t => t.startsWith('Present:'));
const rowFor = (n) => [...view.querySelectorAll('.sk-list-row')].find(r => r.textContent.includes(n));
const rowButton = (n, t) => [...rowFor(n).querySelectorAll('button')].find(b => b.textContent.trim() === t);

document.querySelector('.sk-home-pivot[data-view-target="attendance"]').click();
await until(() => buttonWith('Mark All Present'), 'attendance view');
const today = document.getElementById('attendanceDate').value;

async function percents() {
  const out = [];
  for (const id of ids) out.push((await db.Pupil.withComputed(await db.Pupil.get(id))).attendancePercent);
  return out;
}
const allStatus = async (s) => (await db.Attendance.list({ date: today })).every(r => r.status === s);

// 1. First mark-all: no confirm
buttonWith('Mark All Present').click();
await until(() => counts() === 'Present: 5 · Absent: 0 · Unmarked: 0', 'counts after mark all');
let marks = await db.Attendance.list({ date: today });
report('Mark all: exactly 5 records', marks.length === 5, String(marks.length));
report('Mark all: all present', await allStatus('present'));
report('Mark all: every attendancePercent is 100', (await percents()).every(p => p === 100), JSON.stringify(await percents()));
report('Mark all: counts line', counts() === 'Present: 5 · Absent: 0 · Unmarked: 0', counts());
report('Mark all: no confirm when no marks existed', confirmMessages.length === 0, JSON.stringify(confirmMessages));

// 2. Flip two to Absent
rowButton('Pupil Two', 'Absent').click();
rowButton('Pupil Four', 'Absent').click();
await until(() => counts() === 'Present: 3 · Absent: 2 · Unmarked: 0', 'counts after flips');
marks = await db.Attendance.list({ date: today });
const p = await percents();
report('Flip: still exactly 5 records', marks.length === 5, String(marks.length));
report('Flip: flipped pupils at 0, others at 100',
  p[1] === 0 && p[3] === 0 && p[0] === 100 && p[2] === 100 && p[4] === 100, JSON.stringify(p));
report('Flip: counts line', counts() === 'Present: 3 · Absent: 2 · Unmarked: 0', counts());

// 3. Mark all again: confirm path
buttonWith('Mark All Present').click();
await until(() => counts() === 'Present: 5 · Absent: 0 · Unmarked: 0', 'counts after second mark all');
marks = await db.Attendance.list({ date: today });
report('Again: confirm shown with exact text',
  confirmMessages.length === 1 &&
  confirmMessages[0] === 'This will set every pupil to Present for this date, replacing the marks already there. Continue?',
  JSON.stringify(confirmMessages));
report('Again: still exactly 5 records (no duplicates)', marks.length === 5, String(marks.length));
report('Again: all present', await allStatus('present'));
report('Again: counts line', counts() === 'Present: 5 · Absent: 0 · Unmarked: 0', counts());

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} assertions passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
