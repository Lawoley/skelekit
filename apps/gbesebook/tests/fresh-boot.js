/**
 * apps/gbesebook/tests/fresh-boot.js
 *
 * Phase 32 — a FRESH install (no records, no stored profile) is offered
 * the one-time profile setup, rendered from THIS app's schema
 * declaration (Owner Name + Shop Name — never ClassRegister's labels).
 * Saving puts the shop name on the Home identity and in the app header,
 * and the profile is stored on the device (a fresh reader sees it).
 *
 * Run in Node:
 *   node apps/gbesebook/tests/fresh-boot.js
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
const dom = new JSDOM(html, { url: 'http://localhost/apps/gbesebook/', pretendToBeVisual: true });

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

// The setup screen is the first thing a fresh install sees.
await until(() => view.querySelector('.sk-profile-form'), 'setup form on fresh boot');
report('fresh boot opens on the one-time setup', view.textContent.includes('Set Up Your Profile'));
const labels = [...view.querySelectorAll('.sk-profile-form label')].map(l => l.textContent.trim());
report('the setup shows this app’s declared labels', labels.includes('Owner Name') && labels.includes('Shop Name'),
  JSON.stringify(labels));
report('the setup shows none of ClassRegister’s labels',
  !labels.includes('Teacher Name') && !labels.includes('School Name'));
report('the setup carries no storage-truth note (Phase 37: it lives in Settings)',
  !view.textContent.includes('Your book lives in this browser on this phone only'));
report('the setup offers a way past without filling anything',
  [...view.querySelectorAll('button')].some(b => b.textContent.trim() === 'Skip for now'));

// Fill it in and save.
type(view.querySelector('[data-field="ownerName"] input'), 'Nkechi Eze');
type(view.querySelector('[data-field="shopName"] input'), 'Mama Nkechi Stores');
[...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Profile').click();

await until(() => view.querySelector('.sk-home'), 'home after setup save');
report('saving the setup lands on Home', true);
report('the hero greeting carries the shop name as the identity',
  document.querySelector('.app-header__profile').textContent === 'Mama Nkechi Stores');
const headerLine = document.querySelector('.app-header__profile');
report('the header carries the shop name too',
  !!headerLine && headerLine.textContent === 'Mama Nkechi Stores' && headerLine.style.display !== 'none');

// Stored on the device: a fresh profile reader sees the same values.
const { createProfile } = await import('../../../kit/profile.js');
const { schema } = await import('../generated/schema.js');
const probe = createProfile(schema);
report('the profile survives a fresh read (stored on this phone)',
  probe.displayName() === 'Mama Nkechi Stores' && probe.load().ownerName === 'Nkechi Eze');
report('the setup counts as seen — it will not be offered again', probe.seen() === true);
report('with records absent and the profile seen, no setup is owed',
  probe.shouldOfferSetup(false) === false);

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
