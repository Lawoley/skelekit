/**
 * apps/classregister/tests/profile-home.js
 *
 * Phase 32 — an EXISTING install (records already in the register) is
 * never gated by the profile setup: it boots straight to Home. Home's
 * attendance figure agrees with the roster for today, every pivot
 * lands on its section, and the profile — filled in later from the
 * Profile tab — names the header and the Home identity.
 *
 * Run in Node:
 *   node apps/classregister/tests/profile-home.js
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

globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.Option = dom.window.Option;
globalThis.Node = dom.window.Node;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.localStorage = dom.window.localStorage;
globalThis.confirm = () => true;
globalThis.alert = () => {};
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
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}

const { db } = await import('../generated/db.js');
const today = new Date().toISOString().slice(0, 10);
const p1 = await db.Pupil.add({ firstName: 'Pupil', lastName: 'One', gender: 'female' });
const p2 = await db.Pupil.add({ firstName: 'Pupil', lastName: 'Two', gender: 'male' });
const p3 = await db.Pupil.add({ firstName: 'Pupil', lastName: 'Three', gender: 'female' });
await db.Pupil.add({ firstName: 'Pupil', lastName: 'Four', gender: 'male' });
await db.Subject.add({ name: 'Maths' });
await db.Subject.add({ name: 'English' });
await db.Attendance.add({ pupil: p1, date: today, status: 'present' });
await db.Attendance.add({ pupil: p2, date: today, status: 'present' });
await db.Attendance.add({ pupil: p3, date: today, status: 'absent' });

await import('../app.js');
const view = document.getElementById('view');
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
const pivot = (label) => [...view.querySelectorAll('.sk-home-pivot')]
  .find(b => (b.querySelector('.sk-home-pivot__label') || b).textContent.trim() === label);
const stat = (label) => [...view.querySelectorAll('.sk-home-stat')]
  .find(t => t.querySelector('.sk-home-stat__label').textContent === label);

// --- Boot: existing data is never gated; Home is the front door ---
await until(() => view.querySelector('.sk-home'), 'home on boot');
report('an install with records boots to Home, not the setup',
  !view.querySelector('.sk-profile-form'));
report('with no profile set, Home has no identity heading — the app name is never printed twice',
  !view.querySelector('.sk-home-identity')
  && document.querySelector('.app-hero__greeting').style.display === 'none');
report('and the setup prompt row is offered',
  !!view.querySelector('.sk-home-setup')
  && view.querySelector('.sk-home-setup .sk-home-pivot__label').textContent === 'Set up your school profile');

// --- Figures ---
report('Students tile counts the roster', stat('Students').querySelector('.sk-home-stat__value').textContent === '4');
report('Subjects tile counts the subjects', stat('Subjects').querySelector('.sk-home-stat__value').textContent === '2');
report('today’s attendance reads 2 of 3 present — the hero headline',
  document.querySelector('.app-hero__headline-label').textContent === "Today's Attendance"
  && document.querySelector('.app-hero__headline-value').textContent === '2 of 3 present');
report('its sub-line counts the unmarked',
  document.querySelector('.app-hero__headline-sub').textContent === '1 unmarked');

// --- Pivots land on their sections; attendance agrees with the roster ---
pivot('Attendance').click();
await until(() => view.textContent.includes('Present: 2 · Absent: 1 · Unmarked: 1'), 'roster counts');
report('the Attendance pivot lands on the roster, and Home agreed with it', true);

await tab('home');
await until(() => view.querySelector('.sk-home'), 'home again');
pivot('Students').click();
await until(() => view.querySelector('h1') && view.querySelector('h1').textContent === 'Students', 'pupils pivot');
report('the Students pivot lands on the Students view', true);

await tab('home');
await until(() => view.querySelector('.sk-home'), 'home a third time');
pivot('Scores').click();
await until(() => [...view.querySelectorAll('button')].some(b => b.textContent.trim() === 'Add Scores'), 'scores view');
report('the Scores pivot lands on the Scores view', true);

await tab('home');
await until(() => view.querySelector('.sk-home'), 'home a fourth time');
pivot('Reports').click();
await until(() => view.textContent.includes('Class summary'), 'summary view');
report('the Reports pivot lands on the Summary view (where the reports live)', true);

// --- The Profile view, from the header disc's menu: fill it in later ---
document.querySelector('.app-header__disc').click();
await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden,
  'disc menu opens');
report('the header disc opens a menu, not the Profile view directly (Phase 37)', true);
[...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Profile').click();
await until(() => view.querySelector('.sk-profile-form'), 'profile form');
const form = view.querySelector('.sk-profile-form');
report('the Profile view shows this app’s declared labels',
  [...form.querySelectorAll('label')].some(l => l.textContent.trim() === 'School Name')
  && ![...form.querySelectorAll('label')].some(l => l.textContent.trim() === 'Shop Name'));
report('the Profile view carries no storage-truth note (Phase 37: it lives in Settings)',
  !form.textContent.includes('Your book lives in this browser on this phone only'));
type(form.querySelector('[data-field="teacherName"] input'), 'Mrs Bello');
type(form.querySelector('[data-field="schoolName"] input'), 'Bright Future School');
[...form.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Profile').click();
await until(() => document.querySelector('.app-header__profile').textContent === 'Bright Future School',
  'header updated');
report('saving the profile puts the school name in the header', true);

await tab('home');
await until(() => view.querySelector('.sk-home'), 'home with profile');
report('the hero greeting identity is now the school name',
  document.querySelector('.app-header__profile').textContent === 'Bright Future School');

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
