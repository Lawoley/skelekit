/**
 * apps/classregister/tests/home-design.js
 *
 * Phase 34 — Home and navigation design repair (ClassRegister side):
 *   - There is NO tab bar. Home is the hub; Pupils, Subjects,
 *     Attendance, Scores and Reports (Summary) are spokes reached
 *     from its pivot rows, each returning via '← Home'. Subjects —
 *     a tab until now — is a Home pivot and its view is unchanged.
 *   - The stats live in ONE panel; pivots are navigation rows with
 *     marker, label and chevron.
 *   - Phase 35: the header is the hero — the greeting carries the
 *     identity (hidden when unset, with the setup prompt offered), and
 *     today's attendance state lives in the hero as the headline; the
 *     panel holds the remaining stats.
 *   - The header disc owns the top right: neutral mark unset, the
 *     teacher's initials when set, opening a Profile view that leads
 *     with a proper profile header.
 *
 * Run in Node:
 *   node apps/classregister/tests/home-design.js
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
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function click(elm) { elm.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); }
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}
function btnByText(text, root = document) {
  return $$('button', root).find(b => b.textContent.trim() === text);
}
const view = document.getElementById('view');

const { db } = await import('../generated/db.js');
await db.Pupil.add({ firstName: 'Adaeze', lastName: 'Obi', gender: 'female' });
await db.Pupil.add({ firstName: 'Bala', lastName: 'Musa', gender: 'male' });
await db.Subject.add({ name: 'Mathematics' });

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home on boot');

// --- No tab bar ------------------------------------------------------------------
report('there is no tab bar in the document', !document.querySelector('.tabbar'));
report('and no tab buttons', document.querySelectorAll('.tabbar__btn').length === 0);

// --- Header disc, unset --------------------------------------------------------------
const disc = () => document.querySelector('.app-header__disc');
report('the header carries a profile disc at the top right', !!disc());
report('with no profile set it shows the neutral mark',
  disc().classList.contains('app-header__disc--empty') && !!disc().querySelector('svg'));
report('and its accessible label is "Profile"', disc().getAttribute('aria-label') === 'Profile');

// --- Heading + setup prompt --------------------------------------------------------------
report('Home carries no identity heading — the identity lives in the hero, hidden when unset',
  !view.querySelector('.sk-home-identity')
  && document.querySelector('.app-hero__greeting').style.display === 'none');
const setupRow = view.querySelector('.sk-home-setup');
report('the setup prompt row offers the school profile',
  !!setupRow && setupRow.querySelector('.sk-home-pivot__label').textContent === 'Set up your school profile');
report('the app name is never printed twice on Home', !view.textContent.includes('ClassRegister'));

// --- One panel, three stats ------------------------------------------------------------------
const panels = view.querySelectorAll('.sk-home-panel');
report('the stats live in exactly ONE panel', panels.length === 1);
report('the panel holds the two remaining stats (attendance lives in the hero)', $$('.sk-home-stat', panels[0]).length === 2);
report('the hero headline carries today’s attendance state',
  document.querySelector('.app-hero__headline-label').textContent === "Today's Attendance"
  && document.querySelector('.app-hero__headline-value').textContent === 'Not marked yet');

// --- Pivot rows ----------------------------------------------------------------------------------
const pivots = $$('.sk-home-pivot', view).filter(p => !p.classList.contains('sk-home-setup'));
report('every pivot row carries a marker, a label and a chevron',
  pivots.every(p => p.querySelector('.sk-home-pivot__mark')
    && p.querySelector('.sk-home-pivot__label')
    && p.querySelector('.sk-home-pivot__chev').textContent === '›'));
report('the pivots are the work sections, in order (Subjects among them, Profile not)',
  JSON.stringify(pivots.map(p => p.querySelector('.sk-home-pivot__label').textContent))
    === JSON.stringify(['Students', 'Subjects', 'Attendance', 'Scores', 'Reports']),
  JSON.stringify(pivots.map(p => p.querySelector('.sk-home-pivot__label').textContent)));
report('there is NO Profile pivot', !pivots.some(p => p.dataset.viewTarget === 'profile'));

// --- Every spoke reachable, every spoke returns ------------------------------------------------------
for (const [label, view_, marker] of [
  ['Students', 'pupils', 'Adaeze Obi'],
  ['Subjects', 'subjects', 'Mathematics'],
  ['Attendance', 'attendance', 'Mark All Present'],
  ['Scores', 'scores', ''],
  ['Reports', 'summary', 'Summary'],
]) {
  click(pivots.find(p => p.dataset.viewTarget === view_));
  await until(() => btnByText('← Home') && (marker === '' || view.textContent.includes(marker)),
    label + ' view');
  report(`${label} is reachable from its Home pivot and exposes a '← Home' return`, true);
  click(btnByText('← Home'));
  await until(() => view.querySelector('.sk-home'), 'home again');
}
report('every section returns to Home', true);

// --- Profile: set it, from a deep view ------------------------------------------------------------
click(pivots.find(p => p.dataset.viewTarget === 'pupils'));
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Adaeze Obi')), 'pupil row');
click(disc());
await until(() => { const m = document.querySelector('.sk-disc-menu'); return m && !m.hidden; }, 'disc menu from the pupils list');
[...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Profile').click();
await until(() => view.querySelector('.sk-profile-form'), 'profile view from the pupils list');
report('the header disc’s menu on a deep view opens the Profile view', true);
report('with nothing set, the Profile view is the setup form — no profile header',
  !view.querySelector('.sk-profile-head'));
const form = view.querySelector('.sk-profile-form');
type(form.querySelector('[data-field="teacherName"] input'), 'Mrs Bello');
type(form.querySelector('[data-field="schoolName"] input'), 'Sunrise Academy');
click([...form.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Profile'));
await until(() => disc().getAttribute('aria-label') === 'Mrs Bello', 'disc updated');
report('the disc now carries the teacher’s initials', disc().textContent.trim() === 'MB');
report('and its accessible label is the teacher’s name', disc().getAttribute('aria-label') === 'Mrs Bello');
await until(() => view.querySelector('.sk-profile-head'), 'profile header after save');
const head = view.querySelector('.sk-profile-head');
report('the Profile view leads with a proper profile header: big disc, teacher name, school name',
  head.querySelector('.sk-profile-disc').textContent.trim() === 'MB'
  && head.querySelector('.sk-profile-person').textContent === 'Mrs Bello'
  && head.querySelector('.sk-profile-display').textContent === 'Sunrise Academy');
report('with Edit (the form) below it', !!view.querySelector('.sk-profile-form'));

click(btnByText('← Home'));
await until(() => view.querySelector('.sk-home'), 'home with profile');
report('the hero greeting now carries the school name',
  document.querySelector('.app-header__profile').textContent === 'Sunrise Academy');
report('and the setup prompt is gone', !view.querySelector('.sk-home-setup'));

console.log(`\nhome-design (classregister): ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
