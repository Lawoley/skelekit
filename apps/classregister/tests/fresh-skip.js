/**
 * apps/classregister/tests/fresh-skip.js
 *
 * Phase 32 — skipping the one-time setup lands on a working Home with
 * the generic app name, zero figures and an unmarked attendance tile;
 * the setup is not offered again.
 *
 * Run in Node:
 *   node apps/classregister/tests/fresh-skip.js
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

await import('../app.js');
const view = document.getElementById('view');

await until(() => view.querySelector('.sk-profile-form'), 'setup form on fresh boot');
[...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Skip for now').click();

await until(() => view.querySelector('.sk-home'), 'home after skip');
report('skipping the setup lands on Home', true);
report('with no profile set, Home has no identity heading and the setup prompt is offered',
  !view.querySelector('.sk-home-identity')
  && document.querySelector('.app-hero__greeting').style.display === 'none'
  && !!view.querySelector('.sk-home-setup'));
const stat = (label) => [...view.querySelectorAll('.sk-home-stat')]
  .find(t => t.querySelector('.sk-home-stat__label').textContent === label)
  .querySelector('.sk-home-stat__value').textContent;
report('a fresh Home shows zero pupils and subjects', stat('Students') === '0' && stat('Subjects') === '0');
report('today’s attendance reads Not marked yet — the hero headline',
  document.querySelector('.app-hero__headline-label').textContent === "Today's Attendance"
  && document.querySelector('.app-hero__headline-value').textContent === 'Not marked yet');
const headerLine = document.querySelector('.app-header__profile');
report('no profile line shows in the header when nothing is set',
  !!headerLine && headerLine.style.display === 'none');

const { createProfile } = await import('../../../kit/profile.js');
const { schema } = await import('../generated/schema.js');
const probe = createProfile(schema);
report('skipping still counts as seen — the setup is not offered again',
  probe.seen() === true && probe.shouldOfferSetup(false) === false);
report('skipping stores no profile values', probe.displayName() === '');

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
