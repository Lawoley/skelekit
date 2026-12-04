/**
 * apps/classregister/tests/delete-cascade.js
 *
 * Phase 11 acceptance: the pupil DETAIL view can delete a pupil — the
 * same trap GbeseBook had. A pupil with no records deletes after a
 * plain confirm; a pupil with Attendance/Score rows gets a confirm
 * naming both counts, and only an explicit "yes" cascades (rows first,
 * then the pupil). Declining changes nothing. The data-layer guard in
 * kit/db.js still refuses a bare remove() — since Phase 32 it refuses
 * in plain words (see apps/gbesebook/tests/delete-guard.js). Phase 32:
 * the Pupils LIST row Delete runs this same cascade (delete-paths.js).
 *
 * Drives the real app UI under jsdom + fake-indexeddb.
 *
 * Run in Node:
 *   node apps/classregister/tests/delete-cascade.js
 * (needs jsdom and fake-indexeddb:  npm i -D jsdom fake-indexeddb)
 */

try {
  await import('fake-indexeddb/auto');
} catch (_) {
  console.error('This test needs fake-indexeddb (npm i -D fake-indexeddb).');
  // eslint-disable-next-line no-undef
  process.exit(2);
}
let JSDOM;
try {
  ({ JSDOM } = await import('jsdom'));
} catch (_) {
  console.error('This test needs jsdom (npm i -D jsdom).');
  // eslint-disable-next-line no-undef
  process.exit(2);
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(appDir, 'index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/apps/classregister/', pretendToBeVisual: true });

// --- Browser globals the app expects ---------------------------------------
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

// --- Harness helpers ---------------------------------------------------------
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
const emeka = await db.Pupil.add({ firstName: 'Emeka', lastName: 'Empty', gender: 'male' });
const ngozi = await db.Pupil.add({ firstName: 'Ngozi', gender: 'female' });
await db.Attendance.add({ pupil: ngozi, date: '2026-01-01', status: 'present' });
await db.Attendance.add({ pupil: ngozi, date: '2026-01-02', status: 'absent' });
await db.Score.add({ pupil: ngozi, subject: maths, assessment: 'Test 1', score: 70 });
const sade = await db.Pupil.add({ firstName: 'Sade', lastName: 'Keeper', gender: 'female' });
await db.Attendance.add({ pupil: sade, date: '2026-01-01', status: 'present' });

// --- Boot the real app ---------------------------------------------------------
await import('../app.js');
const view = document.getElementById('view');
// Phase 32: the app boots to Home now — settle there, then open the list.
await until(() => document.querySelector('.sk-home'), 'home on boot');
document.querySelector('.sk-home-pivot[data-view-target="pupils"]').click();
// Wait for the list rows themselves: the prepared print document (Part 7) carries the
// names too and can render before the rows, so a page-text wait raced the list.
await until(() => [...view.querySelectorAll('.sk-list-row')].some(r => r.textContent.includes('Ngozi')), 'pupils list render');

function rowFor(name) {
  return [...view.querySelectorAll('.sk-list-row')].find(r => r.textContent.includes(name));
}
function buttonWith(text) {
  return [...view.querySelectorAll('button')].find(b => b.textContent.trim() === text);
}
async function openDetail(name) {
  // The list heading can render before its rows; wait for the row itself.
  await until(() => rowFor(name), `list row for ${name}`);
  const row = rowFor(name);
  row.querySelector('div').click();
  await until(() => row.querySelector('.sk-row-open'), 'row expansion');
  row.querySelector('.sk-row-open').click();
  await until(() => buttonWith('Delete student'), `detail view for ${name}`);
}

// (a) Detail-view delete of a pupil with NO records
{
  await openDetail('Emeka Empty');
  const btn = buttonWith('Delete student');
  report('(a) Detail view offers a quiet danger-styled "Delete pupil" button (red text, Phase 30)',
    !!btn && btn.className.includes('btn-text-danger') && !btn.classList.contains('btn-danger'),
    btn ? btn.className : 'missing');
  const nameHead = view.querySelector('h1.detail-name');
  report('(a) Phase 30 header: the name stands alone as the page header, back is a quiet text button',
    !!nameHead && nameHead.textContent.trim() === 'Emeka Empty' &&
    !!view.querySelector('button.btn-text') &&
    view.querySelector('button.btn-text').textContent.trim() === '← Back');

  confirmMessages.length = 0; alerts.length = 0; confirmAnswer = true;
  btn.click();
  await until(async () => (await db.Pupil.get(emeka)) === null, 'Emeka deleted');
  report('(a) No-record pupil: plain confirm shown',
    confirmMessages.length === 1 && confirmMessages[0] === 'Delete "Emeka Empty"? This cannot be undone.',
    JSON.stringify(confirmMessages));
  report('(a) No-record pupil: deleted, no alert', alerts.length === 0, JSON.stringify(alerts));
  await until(() => view.textContent.includes('Students') && !view.textContent.includes('Emeka Empty'),
    'back on pupils list without Emeka');
  report('(a) View returns to the pupils list without him', true);
}

// (b) Pupil WITH records — declining the cascade confirm changes nothing
{
  await openDetail('Ngozi');
  confirmMessages.length = 0; alerts.length = 0; confirmAnswer = false;
  buttonWith('Delete student').click();
  await sleep(300);
  report('(b) Cascade confirm names attendance and score counts',
    confirmMessages.length === 1 &&
    confirmMessages[0].includes('Ngozi has 2 attendance records and 1 score') &&
    confirmMessages[0].includes('also delete all of them') &&
    confirmMessages[0].includes('This cannot be undone.'),
    JSON.stringify(confirmMessages));
  report('(b) Declined: pupil untouched', (await db.Pupil.get(ngozi)) !== null);
  report('(b) Declined: attendance and scores untouched',
    (await db.Attendance.list({ pupil: ngozi })).length === 2 &&
    (await db.Score.list({ pupil: ngozi })).length === 1);
  report('(b) Declined: no alert, still on detail view',
    alerts.length === 0 && !!buttonWith('Delete student'));
}

// (c) Pupil WITH records — accepting cascades, then removes the pupil
{
  confirmMessages.length = 0; alerts.length = 0; confirmAnswer = true;
  buttonWith('Delete student').click();
  await until(async () => (await db.Pupil.get(ngozi)) === null, 'Ngozi deleted');
  report('(c) Accepted: pupil deleted', true);
  report('(c) Accepted: her attendance and scores deleted with her',
    (await db.Attendance.list({ pupil: ngozi })).length === 0 &&
    (await db.Score.list({ pupil: ngozi })).length === 0);
  await until(() => !view.textContent.includes('Ngozi'), 'Ngozi gone from list');
  report('(c) Accepted: pupils list no longer shows her', true);
  report('(c) Accepted: no alert fired', alerts.length === 0, JSON.stringify(alerts));
  report('(c) Other pupils untouched (Sade + her attendance row)',
    (await db.Pupil.get(sade)) !== null &&
    (await db.Attendance.list({ pupil: sade })).length === 1);
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
// eslint-disable-next-line no-undef
process.exit(failed === 0 ? 0 : 1);
