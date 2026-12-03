/**
 * apps/classregister/tests/settings-theme.js
 *
 * Phase 37 — Settings placement and theme.
 * Placement (Joseph's correction): "Settings can fall under same menu
 * where profile is chosen from. Not that you go give it some giant
 * bubble on the main page again." So:
 *   - the Home view contains NO Settings element at all;
 *   - Settings is reached only through the top-right disc's compact
 *     menu (identity at top, then Profile and Settings rows), which
 *     dismisses on tap-away;
 *   - Backup & Restore lives in Settings and nowhere else.
 * Theme: Light / Dark / Follow device, applied instantly via the
 * data-theme attribute on Build 35's token system; the preference is
 * the device's (localStorage, its own key) and is NOT book data.
 * Contrast: the suite computes WCAG ratios from kit/shell.css's actual
 * hex tokens — figures and labels keep their pairs in BOTH themes.
 *
 * Run in Node:
 *   node apps/classregister/tests/settings-theme.js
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
const css = readFileSync(join(appDir, '..', '..', 'kit', 'shell.css'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/apps/classregister/', pretendToBeVisual: true });

globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.Option = dom.window.Option;
globalThis.Node = dom.window.Node;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.localStorage = dom.window.localStorage;
globalThis.Event = dom.window.Event;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.CustomEvent = dom.window.CustomEvent;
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
async function until(fn, what, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return true;
    await sleep(25);
  }
  throw new Error('timeout waiting for: ' + what);
}
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function click(elm) { elm.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); }
const view = document.getElementById('view');
const menu = () => document.querySelector('.sk-disc-menu');
const menuOpen = () => !!menu() && !menu().hidden;

// --- Contrast, computed from the stylesheet's own tokens ----------------------
function tokenBlock(selectorRe) {
  const m = css.match(selectorRe);
  const out = {};
  if (m) for (const t of m[1].matchAll(/--([\w-]+):\s*(#[0-9A-Fa-f]{6})\s*;/g)) out[t[1]] = t[2];
  return out;
}
const light = tokenBlock(/:root \{(.*?)\n\}/s);
const dark = { ...light, ...tokenBlock(/\[data-theme="dark"\] \{(.*?)\n\}/s) };
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
for (const [name, tokens] of [['light', light], ['dark', dark]]) {
  for (const [fg, bg] of [['color-text', 'color-surface'], ['color-text', 'color-bg'],
    ['color-text-secondary', 'color-surface'], ['color-danger', 'color-surface'],
    ['color-accent-dark', 'color-surface']]) {
    const r = ratio(tokens[fg], tokens[bg]);
    report(`${name} theme: ${fg} on ${bg} keeps contrast`, r >= 4.5, r.toFixed(2));
  }
}
const heroStop = (css.match(/--hero-grad:\s*linear-gradient\(165deg,\s*(#[0-9A-Fa-f]{6})/) || [])[1];
report('hero text (white) on the hero’s deep end keeps contrast in both themes',
  ratio('#FFFFFF', heroStop) >= 4.5, ratio('#FFFFFF', heroStop).toFixed(2));

// --- Boot ----------------------------------------------------------------------
const { db } = await import('../generated/db.js');
await db.Pupil.add({ firstName: 'Theme', lastName: 'Pupil', gender: 'female' });
await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home on boot');

report('the Home view contains NO Settings element, tile, bubble or row',
  !view.textContent.includes('Settings') && !view.querySelector('[data-view-target="settings"]'));
report('the theme starts on Follow device: no data-theme attribute',
  !document.documentElement.hasAttribute('data-theme'));
report('the disc menu is closed by default', !menuOpen());

// --- The disc menu ---------------------------------------------------------------
const disc = document.querySelector('.app-header__disc');
disc.click();
await until(menuOpen, 'menu opens on disc tap');
report('the menu shows the identity and the Profile + Settings rows',
  menu().textContent.includes('Profile') && menu().textContent.includes('Settings'));
report('the disc reports aria-expanded while open', disc.getAttribute('aria-expanded') === 'true');
disc.click();
await until(() => !menuOpen(), 'menu closes on second disc tap');
report('the menu toggles closed', true);
disc.click();
await until(menuOpen, 'menu reopens');
document.body.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true }));
await until(() => !menuOpen(), 'menu dismisses on tap-away');
report('the menu dismisses on tap-away', true);

// --- Settings via the menu ---------------------------------------------------------
disc.click();
await until(menuOpen, 'menu opens again');
[...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Settings').click();
await until(() => view.querySelector('.sk-settings'), 'settings view');
report('Settings is reached through the disc menu', true);
report('Settings holds Backup & Restore, with the phone-only line above it',
  view.textContent.includes('Download Backup') && view.textContent.includes('Restore Backup')
  && view.textContent.includes('Your book lives in this browser on this phone only. Use Backup to keep a copy.'));
report('ClassRegister Settings has NO currency section (the app has no money)',
  !view.querySelector('.sk-settings select') && !view.textContent.includes('Currency'));

// --- Theme switching ------------------------------------------------------------------
const themeRow = (label) => $$('.sk-theme-row').find(r => r.textContent.includes(label));
click(themeRow('Dark'));
report('Dark applies instantly (data-theme="dark")',
  document.documentElement.getAttribute('data-theme') === 'dark');
report('the preference persists on the device',
  dom.window.localStorage.getItem('skelekit-classregister-theme') === 'dark');
report('the Dark row is marked current', themeRow('Dark').classList.contains('sk-theme-row--current'));
click(themeRow('Follow device'));
report('Follow device removes the attribute (the system decides)',
  !document.documentElement.hasAttribute('data-theme')
  && dom.window.localStorage.getItem('skelekit-classregister-theme') === 'device');
click(themeRow('Light'));
report('Light applies instantly', document.documentElement.getAttribute('data-theme') === 'light');

// --- Backup lives nowhere else ---------------------------------------------------------
click($$('#view button').find(b => b.textContent.trim() === '← Home'));
await until(() => view.querySelector('.sk-home'), 'home again');
click(view.querySelector('.sk-home-pivot[data-view-target="summary"]'));
await until(() => view.textContent.includes('Class summary'), 'summary view');
report('the Summary view no longer carries Backup', !view.textContent.includes('Download Backup'));

console.log(`\nsettings-theme (classregister): ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
