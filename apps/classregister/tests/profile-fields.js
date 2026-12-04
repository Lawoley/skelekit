/**
 * apps/classregister/tests/profile-fields.js
 *
 * Phase 38, Item 1 — the ClassRegister profile carries real fields:
 * Teacher Name, School Name (display), Class, Class Arm (the one optional
 * field), Academic Session and Term (a First/Second/Third picker). The
 * identity second line composes "Primary 5A · First Term · 2026/2027"
 * from whatever parts are set, with no dangling separators, and every
 * field travels in the backup payload.
 *
 * Run in Node:
 *   node apps/classregister/tests/profile-fields.js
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
const { schema } = await import('../generated/schema.js');
await db.Pupil.add({ firstName: 'Tunde', lastName: 'Bello', gender: 'male' });

await import('../app.js');
const view = document.getElementById('view');
await until(() => view.querySelector('.sk-home'), 'home on boot');
report('an install with records boots to Home, not the setup', !view.querySelector('.sk-profile-form'));

async function openProfile() {
  document.querySelector('.app-header__disc').click();
  await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden, 'disc menu');
  [...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Profile').click();
  await until(() => view.querySelector('.sk-profile-form'), 'profile form');
  return view.querySelector('.sk-profile-form');
}

const form = await openProfile();
const labels = [...form.querySelectorAll('label')].map(l => l.textContent.trim());
for (const want of ['Teacher Name', 'School Name', 'Class', 'Academic Session', 'Term']) {
  report(`the profile form renders ${want}`, labels.includes(want), labels.join(' | '));
}
report('Class Arm is the one field marked (optional), following the Notes precedent',
  labels.some(l => l === 'Class Arm (optional)'), labels.join(' | '));
const termSelect = form.querySelector('[data-field="term"] select');
report('Term is a picker: blank, First, Second, Third',
  !!termSelect && [...termSelect.options].map(o => o.value).join(',') === ',First,Second,Third',
  termSelect ? [...termSelect.options].map(o => o.value).join(',') : 'no select');

type(form.querySelector('[data-field="teacherName"] input'), 'Mrs Bello');
type(form.querySelector('[data-field="schoolName"] input'), 'Bright Future Primary School');
type(form.querySelector('[data-field="className"] input'), 'Primary 5');
type(form.querySelector('[data-field="classArm"] input'), 'A');
type(form.querySelector('[data-field="session"] input'), '2026/2027');
termSelect.value = 'First';
termSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
[...form.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Profile').click();
await until(() => document.querySelector('.app-header__profile')?.textContent === 'Bright Future Primary School', 'header updated');
report('saving puts the school name in the header', true);
report('the identity second line composes Class+Arm, Term, Session',
  document.querySelector('.app-hero__subline')?.textContent === 'Primary 5A · First Term · 2026/2027',
  document.querySelector('.app-hero__subline')?.textContent || 'no subline');

// --- Partial set: no dangling separators ---
// Part 10: a saved session is chosen, never retyped, so it cannot be blanked from the form.
// The no-dangling-separator check keeps its strictness by starting from a profile with no session.
{
  const stored = JSON.parse(localStorage.getItem('skelekit-classregister-profile'));
  localStorage.setItem('skelekit-classregister-profile', JSON.stringify({ ...stored, session: '' }));
}
const form2 = await openProfile();
type(form2.querySelector('[data-field="classArm"] input'), '');
type(form2.querySelector('[data-field="session"] input'), '');
[...form2.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Profile').click();
await until(() => document.querySelector('.app-hero__subline')?.textContent === 'Primary 5 · First Term', 'partial subline');
report('with Arm and Session cleared the line reads "Primary 5 · First Term" — nothing dangles',
  document.querySelector('.app-hero__subline')?.textContent === 'Primary 5 · First Term');

// --- Backup payload carries every field ---
const form3 = await openProfile();
type(form3.querySelector('[data-field="classArm"] input'), 'A');
type(form3.querySelector('[data-field="session"] input'), '2026/2027');
[...form3.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Profile').click();
await until(() => document.querySelector('.app-hero__subline')?.textContent === 'Primary 5A · First Term · 2026/2027', 'full subline again');
const { createBackup } = await import('../../../kit/backup.js');
const backup = createBackup(db, schema, 'classregister');
const payload = await backup.exportData();
report('the backup payload carries the full profile',
  payload.profile?.teacherName === 'Mrs Bello'
  && payload.profile?.schoolName === 'Bright Future Primary School'
  && payload.profile?.className === 'Primary 5'
  && payload.profile?.classArm === 'A'
  && payload.profile?.session === '2026/2027'
  && payload.profile?.term === 'First',
  JSON.stringify(payload.profile));

// --- The Profile view's identity head carries the second line too ---
const form4 = await openProfile();
report('the Profile view identity second line composes the same parts',
  view.querySelector('.sk-profile-subline')?.textContent === 'Primary 5A · First Term · 2026/2027',
  view.querySelector('.sk-profile-subline')?.textContent || 'no subline');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
