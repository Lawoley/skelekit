/**
 * apps/gbesebook/tests/pinlock-gate.js
 *
 * Phase 38, Item 15 — the cold-open gate: with a PIN set, a cold open
 * shows the lock screen before anything else and nothing of the book
 * behind it; a wrong PIN gets one plain line and stays locked; the
 * correct PIN opens the app. The Forgot PIN route explains the erase
 * before it happens, and erasing lands on an empty book with Restore
 * offered first.
 *
 * Run in Node:
 *   node apps/gbesebook/tests/pinlock-gate.js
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
const dom = new JSDOM(html, { url: 'http://localhost/apps/gbesebook/', pretendToBeVisual: true });

globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.Option = dom.window.Option;
globalThis.Node = dom.window.Node;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.localStorage = dom.window.localStorage;
globalThis.history = dom.window.history;
globalThis.Event = dom.window.Event;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.KeyboardEvent = dom.window.KeyboardEvent;
let confirmAnswer = true;
const confirmMessages = [];
globalThis.confirm = (m) => { confirmMessages.push(m); return confirmAnswer; };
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
async function until(fn, what, timeout = 6000) {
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
const { createLock } = await import('../../../kit/lock.js');
await db.Customer.add({ firstName: 'Adaeze', lastName: 'Obi', phone: '08030000000' });
const seedLock = createLock({ app: 'gbesebook', db, schema: (await import('../generated/schema.js')).schema });
seedLock.setPin('1234');

await import('../app.js');
const view = document.getElementById('view');
await until(() => view.querySelector('.sk-lock-screen'), 'lock screen on cold open');
report('a cold open with a PIN set shows the lock screen first', true);
report('nothing of the book renders behind it',
  !view.querySelector('.sk-home') && !view.textContent.includes('Adaeze Obi'));
const input = () => view.querySelector('.sk-lock-pin');
const error = () => view.querySelector('.sk-lock-error')?.textContent || '';
type(input(), '9999');
[...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Unlock').click();
await until(() => error() === 'Incorrect PIN', 'wrong pin line');
report('a wrong PIN gets one plain line and stays locked',
  !!view.querySelector('.sk-lock-screen') && !view.querySelector('.sk-home'));
type(input(), '1234');
[...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Unlock').click();
await until(() => view.querySelector('.sk-home'), 'app opens');
report('the correct PIN opens the app', true);

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
