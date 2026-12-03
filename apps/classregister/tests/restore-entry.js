/**
 * apps/classregister/tests/restore-entry.js
 *
 * Stage D — the first-run setup screen offers a quiet restore route:
 * "Already have a backup? Restore your register". It starts the Drive restore directly, says so plainly when
 * no backup exists (and stays on the setup screen), restores the profile
 * and records when one does, and never displaces registration as the
 * primary action or gates it.
 *
 * Run in Node:
 *   node apps/classregister/tests/restore-entry.js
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


// Mock Google Identity Services and the Drive REST calls.
let driveFiles = [];
let payload = null;
const calls = [];
globalThis.google = { accounts: { oauth2: { initTokenClient: (cfg) => ({
  requestAccessToken: () => setTimeout(() => cfg.callback({ access_token: 'tok' }), 0),
}) } } };
dom.window.google = globalThis.google;
globalThis.fetch = async (url) => {
  calls.push(String(url));
  if (String(url).includes('alt=media')) return { ok: true, json: async () => payload };
  return { ok: true, json: async () => ({ files: driveFiles }) };
};

await import('../app.js');
const view = document.getElementById('view');
await until(() => view.querySelector('.sk-profile-form'), 'setup form on fresh boot');

const btns = () => [...view.querySelectorAll('button')];
const entry = btns().find(b => b.textContent.trim() === 'Already have a backup? Restore your register');
report('the setup screen offers the restore route with the app-specific wording', !!entry);
report('the restore route is a quiet text action, not a filled button',
  entry.classList.contains('btn-text') && !entry.classList.contains('btn-primary'));
const primaries = btns().filter(b => b.classList.contains('btn-primary'));
report('registration stays the one primary action', primaries.length === 1 && primaries[0].textContent.trim() === 'Save Profile');
report('registration is ungated: the form is present and enabled before any restore',
  !primaries[0].disabled && !!view.querySelector('.sk-profile-form') && !entry.disabled);
report('the Skip route is still there', btns().some(b => b.textContent.trim() === 'Skip for now'));
report('nothing touched Drive before the tap', calls.length === 0);

// No backup in Drive: plain message, setup screen stays.
entry.click();
await until(() => (view.querySelector('.sk-restore-entry__status') || {}).textContent
  && /No backup found/.test(view.querySelector('.sk-restore-entry__status').textContent), 'no-backup message');
report('with no backup, a plain message says so', /No backup found in this Drive/.test(view.querySelector('.sk-restore-entry__status').textContent));
report('with no backup, the setup screen is still showing and usable',
  !!view.querySelector('.sk-profile-form') && !view.querySelector('.sk-home') && !entry.disabled);
report('the lookup used this app\'s own backup file name', calls.some(u => decodeURIComponent(u.replace(/\+/g, ' ')).includes("ClassRegister Backup.json")));

// Backup present: restores the profile and records, replacing the empty state.
driveFiles = [{ id: 'f1', name: 'ClassRegister Backup.json', modifiedTime: '2026-12-01T10:00:00Z' }];
payload = { app: 'classregister', version: 1, exportedAt: '2026-12-01T10:00:00Z',
  profile: { teacherName: 'Mrs Bello' }, data: {} };
entry.click();
await until(() => !view.querySelector('.sk-profile-form'), 'leaves the setup screen after restore');
const { createProfile } = await import('../../../kit/profile.js');
const { schema } = await import('../generated/schema.js');
const probe = createProfile(schema);
report('the restored profile is stored and the setup is not offered again',
  probe.load().teacherName === 'Mrs Bello' && probe.seen() === true && probe.shouldOfferSetup(false) === false);
report('the app moves on from setup to its working view', !view.querySelector('.sk-profile-setup'));

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
