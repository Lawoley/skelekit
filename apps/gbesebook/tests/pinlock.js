/**
 * apps/gbesebook/tests/pinlock.js
 *
 * Phase 38, Item 15 — the optional PIN lock, kit seams and Settings UI:
 * a salted hash on-device (never the PIN), set/change/off all demanding
 * the current PIN, the 5-try 30-second throttle, and the guarantee that
 * no PIN material ever enters a backup payload and a restore never
 * touches the device's lock.
 *
 * Run in Node:
 *   node apps/gbesebook/tests/pinlock.js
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
const { schema } = await import('../generated/schema.js');
const { createLock } = await import('../../../kit/lock.js');
const { createBackup } = await import('../../../kit/backup.js');

await db.Customer.add({ firstName: 'Adaeze', lastName: 'Obi', phone: '08030000000' });

// --- The seams ---
const lock = createLock({ app: 'gbesebook', db, schema });
report('a fresh install has no lock', lock.isSet() === false);
report('a malformed PIN is refused in plain words', lock.setPin('12') === 'Enter a 4-digit PIN.');
lock.setPin('1234');
report('setting a PIN turns the lock on', lock.isSet() === true);
{
  const stored = JSON.parse(localStorage.getItem('skelekit-gbesebook-lock'));
  report('what is stored is a salt and a hash, never the PIN itself',
    !!stored.salt && !!stored.hash && stored.hash !== '1234' && !JSON.stringify(stored).includes('"1234"'),
    JSON.stringify(stored).slice(0, 120));
}
report('the correct PIN opens', lock.tryUnlock('1234').ok === true);
for (let i = 0; i < 4; i++) lock.tryUnlock('9999');
const fifth = lock.tryUnlock('9999');
report('four wrong tries stay a plain refusal; the fifth starts the wait',
  fifth.ok === false && fifth.reason === 'wait' && fifth.seconds > 0 && fifth.seconds <= 30, JSON.stringify(fifth));
report('even the correct PIN waits out the throttle', lock.tryUnlock('1234').reason === 'wait');
{
  const stored = JSON.parse(localStorage.getItem('skelekit-gbesebook-lock'));
  stored.waitUntil = Date.now() - 1000;
  localStorage.setItem('skelekit-gbesebook-lock', JSON.stringify(stored));
}
report('after the wait, the correct PIN opens again', lock.tryUnlock('1234').ok === true);
report('changing the PIN demands the current one',
  lock.changePin('0000', '5678').ok === false && lock.changePin('0000', '5678').error === 'Current PIN is incorrect.');
report('with the current PIN, the change lands', lock.changePin('1234', '5678').ok === true
  && lock.tryUnlock('5678').ok === true && lock.tryUnlock('1234').ok === false);
report('turning the lock off demands the current PIN too',
  lock.removePin('1234').ok === false && lock.removePin('5678').ok === true && lock.isSet() === false);

// --- No PIN material in a backup; a restore never touches the lock ---
lock.setPin('4321');
const bk = createBackup(db, schema, 'gbesebook');
const payload = await bk.exportData();
{
  const stored = JSON.parse(localStorage.getItem('skelekit-gbesebook-lock'));
  const text = JSON.stringify(payload);
  report('the backup payload contains no PIN material',
    !text.includes(stored.hash) && !text.includes(stored.salt) && !('lock' in payload),
    text.slice(0, 120));
}
await bk.importData(payload);
report('a restore leaves the device\u2019s lock exactly as it was',
  lock.isSet() === true && lock.tryUnlock('4321').ok === true);
lock.removePin('4321');

// --- The Settings UI: set, change, off ---
await import('../app.js');
const view = document.getElementById('view');
await until(() => view.querySelector('.sk-home'), 'home on boot (no PIN set at boot)');
document.querySelector('.app-header__disc').click();
await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden, 'disc menu');
[...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Settings').click();
await until(() => [...view.querySelectorAll('h2')].some(h => h.textContent === 'App Lock'), 'app lock section');
const section = () => view.querySelector('.sk-lock-section');
const status = () => section().querySelector('.sk-lock-status')?.textContent || '';
const pinInputs = () => [...section().querySelectorAll('input[type="password"]')];
const btn = (label) => [...section().querySelectorAll('button')].find(b => b.textContent.trim() === label);
report('the section states plainly what the lock is',
  section().textContent.includes('keeps casual hands out of your book'));
type(pinInputs()[0], '2468');
type(pinInputs()[1], '2469');
btn('Set PIN').click();
await sleep(80);
report('mismatched PINs are refused in plain words', status() === 'Those PINs do not match.', status());
type(pinInputs()[1], '2468');
btn('Set PIN').click();
await until(() => status().includes('PIN set'), 'pin set via UI');
report('setting through the UI turns the lock on', lock.isSet() === true && lock.tryUnlock('2468').ok === true);
type(pinInputs()[0], '0000');
type(pinInputs()[1], '1357');
type(pinInputs()[2], '1357');
btn('Change PIN').click();
await sleep(80);
report('the UI names a wrong current PIN', status() === 'Current PIN is incorrect.', status());
type(pinInputs()[0], '2468');
btn('Change PIN').click();
await until(() => status() === 'PIN changed.', 'pin changed via UI');
report('the changed PIN is the one that opens', lock.tryUnlock('1357').ok === true);
type(pinInputs()[0], '1357');
btn('Turn Off App Lock').click();
await until(() => status() === 'App Lock is off.', 'lock off via UI');
report('turning it off through the UI clears the lock', lock.isSet() === false);

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
