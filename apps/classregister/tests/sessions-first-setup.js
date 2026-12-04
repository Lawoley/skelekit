/**
 * apps/classregister/tests/sessions-first-setup.js
 *
 * Part 10 — first setup: with no session in existence the Academic Session
 * field takes a typed name once (creation); afterwards Profile shows the
 * chooser, with that session listed and marked.
 *
 * Run: node apps/classregister/tests/sessions-first-setup.js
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

await import('../app.js');
const view = document.getElementById('view');
await until(() => view.querySelector('.sk-profile-form'), 'setup form on fresh boot');
await until(() => view.querySelector('[data-field="session"] input'), 'session name field');
const f = view.querySelector('[data-field="session"]');
report('first setup asks for the first session name as text', f.querySelector('input').type === 'text' && !f.querySelector('.sk-option'));
type(f.querySelector('input'), '2026/2027');
type(view.querySelector('[data-field="schoolName"] input'), 'Bright Future School');
[...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Profile').click();
await until(() => view.querySelector('.sk-home'), 'home after setup');
const { createProfile } = await import('../../../kit/profile.js');
const { schema } = await import('../generated/schema.js');
report('the typed first session is stored', createProfile(schema).load().session === '2026/2027');
document.querySelector('.app-header__disc').click();
await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden, 'disc menu');
[...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Profile').click();
await until(() => view.querySelectorAll('[data-field="session"] .sk-option').length === 1, 'chooser with one row');
const row = view.querySelector('[data-field="session"] .sk-option');
report('afterwards Profile lists it in the chooser, marked, with no text box',
  row.getAttribute('aria-current') === 'true' && row.textContent.startsWith('2026/2027') && !view.querySelector('[data-field="session"] input'));
console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
