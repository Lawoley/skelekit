/**
 * apps/classregister/tests/delete-paths.js
 *
 * Phase 32 — every record type deletable end to end from where it is
 * viewed, driven through the real UI (jsdom + fake-indexeddb):
 *   (a) a score, from the Scores list;
 *   (b) a subject with no scores, from the Subjects list; a subject WITH
 *       scores is refused in plain words ("This subject has 1 score.
 *       Delete that score first.") — no technical guard text, no
 *       "Delete failed" prefix — and both survive;
 *   (c) a pupil with records, from the PUPILS LIST: the confirm names
 *       the cascade counts and accepting deletes the pupil, her
 *       attendance and her scores (this path used to dead-end on the
 *       data-layer guard after a bare confirm);
 *   (d) a pupil with no records, from the Pupils list.
 *
 * Run in Node:
 *   node apps/classregister/tests/delete-paths.js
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
const english = await db.Subject.add({ name: 'English' });
const adaeze = await db.Pupil.add({ firstName: 'Adaeze', lastName: 'Obi', gender: 'female' });
await db.Attendance.add({ pupil: adaeze, date: '2026-01-01', status: 'present' });
await db.Attendance.add({ pupil: adaeze, date: '2026-01-02', status: 'absent' });
await db.Score.add({ pupil: adaeze, subject: maths, assessment: 'Test 1', score: 70 });
const bello = await db.Pupil.add({ firstName: 'Bello', lastName: 'Plain', gender: 'male' });
await db.Score.add({ pupil: bello, subject: english, assessment: 'Quiz', score: 40 });

// --- Boot the real app ---------------------------------------------------------
await import('../app.js');
const view = document.getElementById('view');
// Phase 32: the app boots to Home now — settle there, then open the list.
await until(() => document.querySelector('.sk-home'), 'home on boot');
await tab('pupils');
await until(() => view.textContent.includes('Adaeze Obi'), 'pupils list render');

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
async function menuAction(row, label) {
  row.querySelector('.sk-row-actions').click();
  await until(() => document.querySelector('.sk-row-menu'), 'row menu');
  const item = [...document.querySelectorAll('.sk-row-menu__row')]
    .find(b => b.textContent.trim() === label);
  if (!item) throw new Error('menu item not found: ' + label);
  item.click();
}
function resetDialogs(answer) {
  confirmMessages.length = 0; alerts.length = 0; confirmAnswer = answer;
}

// (a) A score, deleted from the Scores list (Phase 40: rows carry a direct Delete)
{
  await tab('scores');
  await until(() => view.textContent.includes('Quiz'), 'scores list render');
  resetDialogs(true);
  const delBtn = [...rowFor('Quiz').querySelectorAll('button')]
    .find(b => b.textContent.trim() === 'Delete');
  report('(a) The score row carries its own Delete action', !!delBtn);
  delBtn.click();
  await until(async () => (await db.Score.list({ pupil: bello })).length === 0, 'score deleted');
  report('(a) Score delete confirm names the assessment',
    confirmMessages.length === 1 && confirmMessages[0] === 'Delete "Quiz"? This cannot be undone.',
    JSON.stringify(confirmMessages));
  report('(a) Score gone from the store, no alert',
    alerts.length === 0, JSON.stringify(alerts));
}

// (b) Subjects: scoreless deletes; one with scores refuses in plain words
{
  await tab('subjects');
  await until(() => view.textContent.includes('English'), 'subjects list render');
  resetDialogs(true);
  await menuAction(rowFor('English'), 'Delete');
  await until(async () => (await db.Subject.get(english)) === null, 'English deleted');
  report('(b) Scoreless subject deletes from the list', true);

  resetDialogs(true);
  await menuAction(rowFor('Maths'), 'Delete');
  await sleep(300);
  report('(b) Subject with a score: refused in plain words, exactly',
    alerts.length === 1 && alerts[0] === 'This subject has 1 score. Delete that score first.',
    JSON.stringify(alerts));
  report('(b) The refusal carries no technical guard text',
    !/referenced by|via the field|Delete failed/.test(alerts.join(' ')));
  report('(b) Subject and its score both survive',
    (await db.Subject.get(maths)) !== null &&
    (await db.Score.list({ subject: maths })).length === 1);
}

// (c) A pupil with records, deleted from the PUPILS LIST with cascade
{
  await tab('pupils');
  await until(() => view.textContent.includes('Adaeze Obi'), 'pupils list render again');
  resetDialogs(true);
  await menuAction(rowFor('Adaeze Obi'), 'Delete Student');
  await until(async () => (await db.Pupil.get(adaeze)) === null, 'Adaeze deleted from list');
  report('(c) List delete confirm names the cascade counts',
    confirmMessages.length === 1 &&
    confirmMessages[0] === 'Adaeze Obi has 2 attendance records and 1 score. Deleting this student will also delete all of them. This cannot be undone.',
    JSON.stringify(confirmMessages));
  report('(c) Her attendance and scores went with her',
    (await db.Attendance.list({ pupil: adaeze })).length === 0 &&
    (await db.Score.list({ pupil: adaeze })).length === 0);
  report('(c) No alert fired', alerts.length === 0, JSON.stringify(alerts));
  await until(() => !view.textContent.includes('Adaeze Obi'), 'Adaeze gone from the list');
  report('(c) The list no longer shows her', true);
}

// (d) A pupil with no records, deleted from the Pupils list
{
  resetDialogs(true);
  await menuAction(rowFor('Bello Plain'), 'Delete Student');
  await until(async () => (await db.Pupil.get(bello)) === null, 'Bello deleted from list');
  report('(d) No-record pupil: plain confirm, deleted, no alert',
    confirmMessages.length === 1 &&
    confirmMessages[0] === 'Delete "Bello Plain"? This cannot be undone.' &&
    alerts.length === 0,
    JSON.stringify(confirmMessages));
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
