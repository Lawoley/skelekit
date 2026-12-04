/**
 * apps/classregister/tests/subject-sort.js
 *
 * Part 12 — the Subjects list offers Name A to Z, Name Z to A and Order added. The choice is
 * remembered (device storage, one key per app), survives leaving the view and a reload, and the
 * same order is used by the subject chooser in class scores entry.
 *
 * Run: node apps/classregister/tests/subject-sort.js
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
// seeded out of alphabetical order: this is also the "added" order
for (const n of ['Mathematics', 'English', 'Science', 'Civic Education', 'Biology']) await db.Subject.add({ name: n });
await db.Pupil.add({ firstName: 'Adaeze', lastName: 'Obi', gender: 'female' });
await import('../app.js');
await until(() => view().querySelector('.sk-home'), 'boot settled on home');
await sleep(250);

const SORT_KEY = 'skelekit-classregister-subject-sort';
const shown = () => [...view().querySelectorAll('.sk-row-title')].map(e => e.textContent.trim());
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const AZ = ['Biology', 'Civic Education', 'English', 'Mathematics', 'Science'];
const ZA = [...AZ].reverse();
const ADDED = ['Mathematics', 'English', 'Science', 'Civic Education', 'Biology'];
async function pick(label) {
  view().querySelector('.sk-sort-button').click();
  const opt = [...view().querySelectorAll('.sk-sort-option')].find(o => o.textContent.replace('✓', '').trim() === label);
  opt.click();
  await sleep(250);
}
// a reload: leave to Home and open the view afresh, which re-reads everything from storage
async function reopen() { await openPivot('Subjects', 'Add Subject'); await sleep(250); }

await openPivot('Subjects', 'Add Subject');
await until(() => shown().length === 5, 'five subjects');
report('default order is Name A to Z', same(shown(), AZ), shown().join(','));
report('the control reads "Sort by: Name A to Z"', view().querySelector('.sk-sort-button').textContent.includes('Sort by: Name A to Z'));
view().querySelector('.sk-sort-button').click();
const labels = [...view().querySelectorAll('.sk-sort-option')].map(o => o.textContent.replace('✓', '').trim());
report('offers exactly Name A to Z, Name Z to A, Order added', same(labels, ['Name A to Z', 'Name Z to A', 'Order added']), labels.join('|'));
view().querySelector('.sk-sort-button').click();

await pick('Name Z to A');
report('Name Z to A renders reversed', same(shown(), ZA), shown().join(','));
report('the choice is stored', localStorage.getItem(SORT_KEY) === 'name-desc');
await reopen();
report('Name Z to A survives reload', same(shown(), ZA) && view().querySelector('.sk-sort-button').textContent.includes('Name Z to A'), shown().join(','));

await pick('Order added');
report('Order added renders the seeded order', same(shown(), ADDED), shown().join(','));
await reopen();
report('Order added survives reload', same(shown(), ADDED), shown().join(','));

// a subject added later lands last under Order added
await db.Subject.add({ name: 'Agriculture' });
await reopen();
report('a newly added subject is last under Order added', shown()[5] === 'Agriculture', shown().join(','));

// class scores entry follows the same remembered order
await openPivot('Scores', 'Add Scores');
btn('Add Scores').click();
await until(() => view().querySelector('[aria-label="Subject"]'), 'subject chooser');
const chooser = () => [...view().querySelectorAll('[aria-label="Subject"] .sk-option')].map(o => o.textContent.replace('✓', '').trim());
report('scores entry lists subjects in Order added', same(chooser(), [...ADDED, 'Agriculture']), chooser().join(','));

await openPivot('Subjects', 'Add Subject');
await pick('Name A to Z');
report('Name A to Z renders alphabetical (with the new subject)', same(shown(), ['Agriculture', ...AZ]), shown().join(','));
await openPivot('Scores', 'Add Scores');
btn('Add Scores').click();
await until(() => view().querySelector('[aria-label="Subject"]'), 'subject chooser 2');
report('scores entry lists subjects A to Z', same(chooser(), ['Agriculture', ...AZ]), chooser().join(','));
await openPivot('Subjects', 'Add Subject');
await pick('Name Z to A');
await openPivot('Scores', 'Add Scores');
btn('Add Scores').click();
await until(() => view().querySelector('[aria-label="Subject"]'), 'subject chooser 3');
report('scores entry lists subjects Z to A', same(chooser(), ['Agriculture', ...AZ].reverse()), chooser().join(','));

console.log(`\nSUBJECT SORT: ${failed ? 'FAIL' : 'PASS'} — ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
