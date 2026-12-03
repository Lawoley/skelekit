/**
 * apps/gbesebook/tests/profile-fields.js
 *
 * Phase 38, Item 1 extension — the GbeseBook profile carries real fields:
 * Owner Name, Shop Name (display), Business Type, Shop Address and
 * Business Phone (tel). The profile form renders them all, Business Type
 * becomes the quiet second identity line (header + Home), and every field
 * travels in the backup payload.
 *
 * Run in Node:
 *   node apps/gbesebook/tests/profile-fields.js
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

const { db } = await import('../generated/db.js');
const { schema } = await import('../generated/schema.js');
const today = new Date().toISOString().slice(0, 10);
const adaeze = await db.Customer.add({ firstName: 'Adaeze', lastName: 'Obi', phone: '08031112222' });
await db.Entry.add({ customer: adaeze, kind: 'credit', item: 'Rice', amount: 5000, date: today });

await import('../app.js');
const view = document.getElementById('view');
await until(() => view.querySelector('.sk-home'), 'home on boot');
report('an install with records boots to Home, not the setup', !view.querySelector('.sk-profile-form'));

// --- The Profile form carries every declared field ---
document.querySelector('.app-header__disc').click();
await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden, 'disc menu');
[...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Profile').click();
await until(() => view.querySelector('.sk-profile-form'), 'profile form');
const form = view.querySelector('.sk-profile-form');
const labels = [...form.querySelectorAll('label')].map(l => l.textContent.trim());
for (const want of ['Owner Name', 'Shop Name', 'Business Type', 'Shop Address', 'Business Phone']) {
  report(`the profile form renders ${want}`, labels.includes(want), labels.join(' | '));
}
report('Business Phone is a tel input',
  form.querySelector('[data-field="businessPhone"] input')?.type === 'tel');
report('the currency select stays out of the profile form (it is a Settings field)',
  !form.querySelector('[data-field="currency"]'));

type(form.querySelector('[data-field="ownerName"] input'), 'Adaeze Obi');
type(form.querySelector('[data-field="shopName"] input'), "Adaeze's Provisions");
type(form.querySelector('[data-field="businessType"] input'), 'Provisions Store');
type(form.querySelector('[data-field="shopAddress"] input'), '12 Market Road, Akure');
type(form.querySelector('[data-field="businessPhone"] input'), '08039998888');
[...form.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Profile').click();
await until(() => document.querySelector('.app-header__profile')?.textContent === "Adaeze's Provisions", 'header updated');
report('saving puts the shop name in the header', true);
report('the header identity second line is the Business Type',
  document.querySelector('.app-hero__subline')?.textContent === 'Provisions Store',
  document.querySelector('.app-hero__subline')?.textContent || 'no subline');

// --- The Profile view's identity head carries the second line too ---
document.querySelector('.app-header__disc').click();
await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden, 'disc menu again');
[...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Profile').click();
await until(() => view.querySelector('.sk-profile-head'), 'profile head');
report('the Profile view identity second line is the Business Type',
  view.querySelector('.sk-profile-subline')?.textContent === 'Provisions Store',
  view.querySelector('.sk-profile-subline')?.textContent || 'no subline');

// --- Backup payload carries every field ---
const { createBackup } = await import('../../../kit/backup.js');
const backup = createBackup(db, schema, 'gbesebook');
const payload = await backup.exportData();
report('the backup payload carries the full profile',
  payload.profile?.ownerName === 'Adaeze Obi'
  && payload.profile?.shopName === "Adaeze's Provisions"
  && payload.profile?.businessType === 'Provisions Store'
  && payload.profile?.shopAddress === '12 Market Road, Akure'
  && payload.profile?.businessPhone === '08039998888',
  JSON.stringify(payload.profile));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
