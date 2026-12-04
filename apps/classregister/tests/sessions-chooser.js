/**
 * apps/classregister/tests/sessions-chooser.js
 *
 * Part 10 — Academic Session is chosen from a list of every session that
 * exists, never retyped. Two sessions with distinct records; switching back
 * and forth through the Profile chooser; each session shows only its own
 * records; the closed session refuses edits; a new entry lands only in the
 * open session; first setup offers a typed name only when no session exists.
 *
 * Run: node apps/classregister/tests/sessions-chooser.js
 */
try { await import('fake-indexeddb/auto'); } catch (_) { console.error('needs fake-indexeddb'); process.exit(2); }
let JSDOM;
try { ({ JSDOM } = await import('jsdom')); } catch (_) { console.error('needs jsdom'); process.exit(2); }
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(appDir, 'index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/apps/classregister/', pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
for (const k of ['Option', 'Node', 'HTMLElement', 'localStorage', 'history', 'Event', 'MouseEvent', 'CustomEvent', 'KeyboardEvent']) globalThis[k] = dom.window[k];
globalThis.confirm = () => true; globalThis.alert = (m) => console.log('ALERT', m);
dom.window.confirm = globalThis.confirm; dom.window.alert = globalThis.alert; dom.window.print = () => {};

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, timeout = 10000) {
  const t0 = performance.now();
  while (performance.now() - t0 < timeout) { try { if (await fn()) return; } catch (_) {} await sleep(50); }
  throw new Error('timeout waiting for: ' + what);
}
const view = () => document.getElementById('view');
const btn = (text, root = view()) => [...root.querySelectorAll('button')].find(b => b.textContent.trim() === text);
function type(elm, value) {
  elm.value = String(value);
  elm.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  elm.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}
async function openFromDisc(label, marker) {
  document.querySelector('.app-header__disc').click();
  await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden, 'disc menu');
  [...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === label).click();
  await until(() => view().textContent.includes(marker), label + ' view');
}
async function goHome() {
  for (let i = 0; i < 6 && !view().querySelector('.sk-home'); i++) {
    const b = btn('← Home') || btn('← Back');
    if (!b) break;
    b.click(); await sleep(200);
  }
  await until(() => view().querySelector('.sk-home'), 'home');
}
async function markAllAndSave(date) {
  await until(() => btn('Mark All Present') && view().textContent.includes('Unmarked: 2'), 'register rows');
  if (date) {
    const d = view().querySelector('input[type="date"]');
    type(d, date);
    await until(() => view().textContent.includes('Unmarked: 2') && d.value === date, 'date ' + date);
    await sleep(300);
  }
  btn('Mark All Present').click();
  await until(() => !btn('Save Attendance').disabled, 'drafts staged');
  await sleep(300);
  btn('Save Attendance').click();
}
async function openPivot(text, marker) {
  await goHome();
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes(text)).click();
  await until(() => view().textContent.includes(marker), text + ' view');
}
const sessionRows = () => [...view().querySelectorAll('[data-field="session"] .sk-option')];

localStorage.setItem('skelekit-classregister-profile', JSON.stringify({
  teacherName: 'Mrs Bello', schoolName: 'Bright Future School', className: 'Primary 5', classArm: 'A', session: '2026/2027', term: 'First',
}));
const { db } = await import('../generated/db.js');
await db.Pupil.add({ firstName: 'Adaeze', lastName: 'Obi', gender: 'female' });
await db.Pupil.add({ firstName: 'Bola', lastName: 'Ahmed', gender: 'male' });
await import('../app.js');
await until(() => view().querySelector('.sk-home'), 'boot settled on home');
await sleep(250);

// Session A (open): one saved register day.
await openPivot('Attendance', 'Mark All Present');
await markAllAndSave();
await until(async () => (await db.Attendance.list()).length === 2, 'session A register saved');
report('session A holds its own two attendance records',
  (await db.Attendance.list()).every(r => r.session === '2026/2027'));

// Start session B through Settings (the only place a name is typed).
await openFromDisc('Settings', 'Marks Setup');
{
  await until(() => view().querySelector('input[aria-label="New session name"]'), 'new session input');
  const inp = view().querySelector('input[aria-label="New session name"]');
  type(inp, '2027/2028');
  btn('Start New Session').click();
  await until(() => view().textContent.includes('Current session: 2027/2028'), 'session B started');
}
// Session B (open): its own register day, one pupil only absent.
await openPivot('Attendance', 'Mark All Present');
await markAllAndSave('2027-09-20');
await until(async () => (await db.Attendance.list()).length === 4, 'session B register saved');
{
  const rows = await db.Attendance.list();
  report('each session holds exactly its own records',
    rows.filter(r => r.session === '2026/2027').length === 2 && rows.filter(r => r.session === '2027/2028').length === 2);
}

// Profile: Academic Session is the chooser, not a text box.
await openFromDisc('Profile', 'Academic Session');
await until(() => sessionRows().length === 2, 'session chooser rows');
report('Profile lists every session as one full-width option row each', sessionRows().length === 2,
  sessionRows().map(o => o.textContent).join(' | '));
report('Academic Session is not a free-text input in Profile', !view().querySelector('input#profile-session'));
report('the viewed session is marked current',
  sessionRows().find(o => o.getAttribute('aria-current') === 'true')?.textContent.startsWith('2027/2028'));
report('the open and closed sessions are named as such',
  sessionRows().some(o => o.textContent.includes('2027/2028 — open')) && sessionRows().some(o => o.textContent.includes('2026/2027 — closed')));

// Switch to the closed session through the chooser: view-only, only its records.
sessionRows().find(o => o.textContent.startsWith('2026/2027')).click();
await until(() => sessionRows().find(o => o.getAttribute('aria-current') === 'true')?.textContent.startsWith('2026/2027'), 'switched to A');
report('choosing a session switches the viewed session without retyping',
  JSON.parse(localStorage.getItem('skelekit-classregister-profile')).session === '2027/2028');
await openPivot('Attendance', 'viewing only');
report('the closed session shows the banner and refuses edits',
  view().textContent.includes('2026/2027') && view().textContent.includes('past session, viewing only') && !btn('Save Attendance') && !btn('Mark All Present'));
{
  const before = (await db.Attendance.list()).length;
  await sleep(200);
  report('no record was written while viewing the closed session', (await db.Attendance.list()).length === before);
}

// Back to the open session through the chooser: edits are live and land only there.
await openFromDisc('Profile', 'Academic Session');
await until(() => sessionRows().length === 2, 'chooser again');
report('the chooser still marks the viewed (closed) session', sessionRows().find(o => o.getAttribute('aria-current') === 'true')?.textContent.startsWith('2026/2027'));
sessionRows().find(o => o.textContent.startsWith('2027/2028')).click();
await until(() => sessionRows().find(o => o.getAttribute('aria-current') === 'true')?.textContent.startsWith('2027/2028'), 'switched to B');
await openPivot('Attendance', 'Mark All Present');
report('the open session offers its edit controls', !!btn('Mark All Present'));
{
  const before = await db.Attendance.list();
  await markAllAndSave('2027-09-21');
  await until(async () => (await db.Attendance.list()).length === before.length + 2, 'new entries saved');
  const after = await db.Attendance.list();
  const added = after.filter(r => !before.find(b => b.id === r.id));
  report('a new entry lands only in the open session',
    added.length === 2 && added.every(r => r.session === '2027/2028'), `added=${added.length}`);
  report('the closed session\u2019s records are untouched',
    JSON.stringify(after.filter(r => r.session === '2026/2027')) === JSON.stringify(before.filter(r => r.session === '2026/2027')));
}

// Each session's register shows only its own days.
{
  const d = () => view().querySelector('input[type="date"]');
  type(d(), '2026-12-04');
  await until(() => view().textContent.includes('Present: 0 · Absent: 0 · Unmarked: 2'), 'B has no marks on A\u2019s day');
  report('the open session does not show the closed session\u2019s marks on that day', true);
}
await openFromDisc('Profile', 'Academic Session');
await until(() => sessionRows().length === 2, 'chooser for per-session view');
sessionRows().find(o => o.textContent.startsWith('2026/2027')).click();
await until(() => sessionRows().find(o => o.getAttribute('aria-current') === 'true')?.textContent.startsWith('2026/2027'), 'viewing A again');
await openPivot('Attendance', 'viewing only');
{
  const d = view().querySelector('input[type="date"]');
  type(d, '2026-12-04');
  await until(() => view().textContent.includes('Present: 2 · Absent: 0 · Unmarked: 0'), 'A shows its own day');
  type(d, '2027-09-20');
  await until(() => view().textContent.includes('Present: 0 · Absent: 0 · Unmarked: 2'), 'A shows nothing on B\u2019s day');
  report('the closed session shows its own marks and none of the open session\u2019s', true);
}

// Saving the Profile keeps the open session; the chooser never rewrites it.
await openFromDisc('Profile', 'Academic Session');
await until(() => sessionRows().length === 2, 'chooser for save');
sessionRows().find(o => o.textContent.startsWith('2026/2027')).click();
await until(() => sessionRows().find(o => o.getAttribute('aria-current') === 'true')?.textContent.startsWith('2026/2027'), 'viewing A');
btn('Save Profile').click(); await sleep(400);
report('Save Profile while viewing a closed session leaves the open session unchanged',
  JSON.parse(localStorage.getItem('skelekit-classregister-profile')).session === '2027/2028');
console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
