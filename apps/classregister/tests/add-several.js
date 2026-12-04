/**
 * apps/classregister/tests/add-several.js
 *
 * Part 11 — Subjects are added one per line and Students as repeatable rows in one form.
 * Nothing is saved until the one Save; duplicates are named and block the Save.
 *
 * Run: node apps/classregister/tests/add-several.js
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
await db.Subject.add({ name: 'Mathematics' });
await db.Pupil.add({ firstName: 'Adaeze', lastName: 'Obi', gender: 'female' });
await import('../app.js');
await until(() => view().querySelector('.sk-home'), 'boot settled on home');
await sleep(250);

// ---- Subjects: one per line ----
await openPivot('Subjects', 'Add Subject');
btn('Add Several Subjects').click();
await until(() => view().querySelector('textarea'), 'subject lines box');
const area = view().querySelector('textarea');
type(area, 'English\n\nScience\nmathematics\nCivic Education\n  \nHistory\n');
const saveBtn = () => [...view().querySelectorAll('form.sk-batch button[type="submit"]')][0];
report('before Save the five lines wait as a draft (status says Not saved yet)', view().textContent.includes('Not saved yet · 5 subjects waiting'));
report('blank lines are ignored (5 lines counted from 8)', saveBtn().textContent.includes('Save 5'));
report('nothing is saved before Save', (await db.Subject.list()).length === 1);
saveBtn().click();
await until(() => view().querySelector('.sk-batch-problems li'), 'duplicate message');
report('the duplicate of an existing subject is flagged by name', view().querySelector('.sk-batch-problems').textContent.includes('"mathematics" is already a subject here.'), view().querySelector('.sk-batch-problems').textContent);
report('Save is blocked and says nothing was saved', view().querySelector('.sk-batch-problems').textContent.includes('Nothing was saved'));
await sleep(200);
report('zero subjects were written by the blocked Save', (await db.Subject.list()).length === 1);

// a name repeated inside the batch is flagged too
type(area, 'English\nScience\nenglish');
saveBtn().click();
await until(() => view().querySelector('.sk-batch-problems li'), 'in-batch duplicate message');
report('a name repeated inside the batch is flagged by name', view().querySelector('.sk-batch-problems').textContent.includes('"english" appears more than once'));
report('still nothing written', (await db.Subject.list()).length === 1);

// fixed: five distinct subjects save together
type(area, 'English\nScience\nCivic Education\nHistory\nGeography');
saveBtn().click();
await until(async () => (await db.Subject.list()).length === 6, 'five subjects saved');
report('one Save commits all five as normal individual records',
  (await db.Subject.list()).map(s => s.name).sort().join('|') === 'Civic Education|English|Geography|History|Mathematics|Science'.split('|').sort().join('|'));

// ---- Students: repeatable rows ----
await openPivot('Students', 'Add Student');
btn('Add Several Students').click();
await until(() => view().querySelector('form.sk-batch'), 'student batch form');
const sform = () => view().querySelector('form.sk-batch');
const srows = () => [...sform().querySelectorAll('.sk-batch-row')];
report('the batch form opens with one row', srows().length === 1);
const fill = (r, first, last, gender) => {
  type(r.querySelector('[name="firstName"]'), first);
  type(r.querySelector('[name="lastName"]'), last);
  type(r.querySelector('[name="gender"]'), gender);
};
fill(srows()[0], 'Bola', 'Ahmed', 'male');
btn('Add Another', sform()).click();
fill(srows()[1], 'Chidi', 'Eze', 'male');
btn('Add Another', sform()).click();
fill(srows()[2], 'adaeze', 'obi', 'female');
report('Add Another keeps adding rows', srows().length === 3);
report('nothing is saved before Save (1 student on the register)', (await db.Pupil.list()).length === 1);
sform().querySelector('button[type="submit"]').click();
await until(() => sform().querySelector('.sk-batch-problems li'), 'student duplicate message');
report('a student already on the register is flagged by name and blocks the Save',
  sform().querySelector('.sk-batch-problems').textContent.includes('"adaeze obi" is already a student here.'));
await sleep(200);
report('no student was half-saved', (await db.Pupil.list()).length === 1);
fill(srows()[2], 'Dayo', 'Fashola', 'male');
sform().querySelector('button[type="submit"]').click();
await until(async () => (await db.Pupil.list()).length === 4, 'three students saved');
report('one Save commits the three rows as three records (1 + 3 = 4)', (await db.Pupil.list()).length === 4);

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
