/**
 * apps/classregister/tests/backup-roundtrip.js
 *
 * Backup export -> wipe -> restore keeps every record and computed value;
 * the Summary tab offers download and restore controls.
 *
 * Run: node apps/classregister/tests/backup-roundtrip.js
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
const rowTitles = () => $$('.sk-list-row .sk-row-title').map(t => t.textContent.trim());

const { db } = await import('../generated/db.js');
const { createBackup } = await import('../../../kit/backup.js');
const { schema } = await import('../generated/schema.js');
const strip = (rows) => [...rows].sort((x, y) => x.id - y.id).map(({ createdAt, updatedAt, ...rest }) => rest);
const snapshot = async () => {
  const out = {};
  for (const e of schema.entities) out[e.name] = strip(await db[e.name].list());
  return out;
};
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const backup = createBackup(db, schema, 'classregister');

const p1 = await db.Pupil.add({ firstName: 'Amina', lastName: 'Yusuf', gender: 'female' });
const p2 = await db.Pupil.add({ firstName: 'Biodun', lastName: 'Ade', gender: 'male' });
const s1 = await db.Subject.add({ name: 'Mathematics' });
await db.Attendance.add({ pupil: p1, date: '2026-11-01', status: 'present' });
await db.Attendance.add({ pupil: p1, date: '2026-11-02', status: 'absent' });
await db.Score.add({ pupil: p1, subject: s1, assessment: 'Test 1', score: 80 });

const before = await snapshot();
const payload = await backup.exportData();
check('export has all four entities', schema.entities.every(e => Array.isArray(payload.data[e.name])));
check('export counts 2 pupils, 1 subject, 2 attendance, 1 score',
  payload.data.Pupil.length === 2 && payload.data.Subject.length === 1
  && payload.data.Attendance.length === 2 && payload.data.Score.length === 1);

await backup.importData({ app: 'classregister', version: 1, data: { Pupil: [], Subject: [], Attendance: [], Score: [] } });
let empty = true;
for (const e of schema.entities) if ((await db[e.name].list()).length !== 0) empty = false;
check('wipe empties every list', empty);

await backup.importData(payload);
check('restored snapshot deep-equals the original', same(before, await snapshot()));
const pupil = (await db.Pupil.list()).find(p => p.id === p1);
const enriched = await db.Pupil.withComputed(pupil);
check('attendancePercent survives the round trip (50)', Number(enriched.attendancePercent) === 50);

// Phase 32: the declared profile rides with the backup — a phone change
// restores the records and the school's identity together.
const { createProfile } = await import('../../../kit/profile.js');
const prof = createProfile(schema);
prof.save({ teacherName: 'Mrs Roundtrip', schoolName: 'Roundtrip Academy' });
const payload2 = await backup.exportData();
check('export carries the profile values',
  !!payload2.profile && payload2.profile.schoolName === 'Roundtrip Academy'
  && payload2.profile.teacherName === 'Mrs Roundtrip');
localStorage.removeItem('skelekit-classregister-profile');
localStorage.removeItem('skelekit-classregister-profile-seen');
check('profile cleared locally before restore', prof.displayName() === '');
await backup.importData(payload2);
check('restore brings the profile back with the records',
  prof.displayName() === 'Roundtrip Academy' && prof.load().teacherName === 'Mrs Roundtrip');
check('a restored profile counts as seen (no setup on the new phone)', prof.seen() === true);

await import('../app.js');
// Phase 32: the app boots to Home now — settle there before tapping tabs.
await until(() => document.querySelector('.sk-home'), 'home on boot');
await tab('pupils');
await until(() => rowTitles().length === 2, 'pupils list renders');
document.querySelector('.app-header__disc').click();
await until(() => { const m = document.querySelector('.sk-disc-menu'); return m && !m.hidden; }, 'disc menu');
[...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Settings').click();
await until(() => document.querySelector('.sk-settings'), 'settings view');
check('Settings has a download button', !![...document.querySelectorAll('.sk-settings button')].find(b => b.textContent.trim() === 'Download Backup'));
check('Settings has a restore file input', !!document.querySelector('.sk-settings input.sk-backup-file'));

console.log(`backup-roundtrip (classregister): ${assertions} assertions, ${failures} failed`);
if (failures === 0) console.log('PASS');
process.exit(failures === 0 ? 0 : 1);
