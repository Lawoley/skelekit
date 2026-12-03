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

// --- Stage G, reworked in Stage K: the hero band and the collapsing header -----
// Stage K re-pointed these assertions from the height-and-margin mechanism to
// the transform mechanism: the collapse is a translation of the sticky hero,
// progress is a pure function of scrollY, and no layout property is written.
{
  const { initHeroCollapse, computeHeroState, reducedMotionProgress, easeOut, indicatorOpacity, COLLAPSE_AT, EXPAND_AT } = await import('../../../kit/hero.js');
  const hdr = document.querySelector('.app-header');
  report('the hero is bound to the scroll-collapse behaviour on boot', !!initHeroCollapse(hdr) && initHeroCollapse(hdr) === initHeroCollapse(hdr));
  const s0 = computeHeroState(0, 262, 56);
  report('at scroll 0 the hero is expanded: no offset, no progress', s0.p === 0 && s0.offset === 0 && !s0.slim && !s0.collapsing);
  const s1 = computeHeroState(100, 262, 56);
  report('partway the collapse is a 100px translation at progress 100/206, and the state carries no height or margin',
    s1.offset === 100 && s1.p === 100 / 206 && s1.collapsing && !s1.slim && !('height' in s1) && !('gap' in s1));
  const s2 = computeHeroState(900, 262, 56);
  report('past the range the hero rests fully slim, translated by the whole range',
    s2.offset === 206 && s2.slim && s2.p === 1);
  report('a hero with no range to collapse never moves', computeHeroState(500, 56, 56).offset === 0 && computeHeroState(500, 56, 56).p === 0);
  let mono = true; let prev = -1;
  for (let y = 0; y <= 300; y += 0.5) { const p = computeHeroState(y, 262, 56).p; if (p < prev) mono = false; prev = p; }
  for (let y = 300; y >= 0; y -= 0.5) { const p = computeHeroState(y, 262, 56).p; if (p > prev) mono = false; prev = p; }
  report('progress is monotonic in scrollY both ways, in half-pixel steps (no oscillation)', mono);
  report('reduced motion snaps with hysteresis: collapses only past the upper threshold, expands only below the lower one',
    COLLAPSE_AT > EXPAND_AT
    && reducedMotionProgress(COLLAPSE_AT, 0) === 0 && reducedMotionProgress(COLLAPSE_AT + 1, 0) === 1
    && reducedMotionProgress(EXPAND_AT + 1, 1) === 1 && reducedMotionProgress(EXPAND_AT, 1) === 1
    && reducedMotionProgress(EXPAND_AT - 1, 1) === 0 && reducedMotionProgress((COLLAPSE_AT + EXPAND_AT) / 2, 0) === 0
    && reducedMotionProgress((COLLAPSE_AT + EXPAND_AT) / 2, 1) === 1);
  report('the easing and the indicator fade are bounded and start and end where they should',
    easeOut(0) === 0 && easeOut(1) === 1 && easeOut(0.5) === 0.75 && indicatorOpacity(0) === 1 && indicatorOpacity(0.6) === 0 && indicatorOpacity(1) === 1);
  const ctl = initHeroCollapse(hdr);
  // jsdom has no layout: a hero reports 262px expanded and 56px in the slim
  // layout (the measuring clone carries .is-collapsed).
  Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetHeight', { configurable: true, get() {
    return this.classList.contains('app-header') ? (this.classList.contains('is-collapsed') ? 56 : 262) : 0; } });
  ctl.measure();
  const setY = (y) => { Object.defineProperty(dom.window, 'scrollY', { configurable: true, value: y }); return ctl.apply(); };
  // The translation the hero carries, read back from its inline transform.
  const ty = () => { const m = /translate3d\(0(?:px)?,\s*(-?[\d.]+)px/.exec(hdr.style.transform); return m ? Number(m[1]) : null; };
  const noLayoutWrites = () => hdr.style.height === '' && hdr.style.marginBottom === '' && !hdr.classList.contains('is-collapsed') && document.querySelectorAll('.app-header').length === 1;
  setY(0);
  report('in the DOM, scroll 0 leaves the hero expanded and untransformed', !hdr.classList.contains('is-collapsing') && hdr.style.transform === '' && noLayoutWrites());
  setY(100);
  report('partway the hero is translated up by 100px with no height or margin written', hdr.classList.contains('is-collapsing') && ty() === -100 && noLayoutWrites());
  setY(400);
  report('scrolled far the hero is the slim bar, translated by the whole 206px range, layout untouched', hdr.classList.contains('is-slim') && ty() === -206 && noLayoutWrites());
  setY(0);
  report('scrolling back to the top expands it again', !hdr.classList.contains('is-slim') && !hdr.classList.contains('is-collapsing') && hdr.style.transform === '' && noLayoutWrites());
  // Scroll events are coalesced into one write per animation frame.
  await new Promise((r) => setTimeout(r, 60)); // let any pending real frame run first
  const realRaf = dom.window.requestAnimationFrame;
  let rafCalls = 0; let queued = null;
  dom.window.requestAnimationFrame = (f) => { rafCalls += 1; queued = f; return 1; };
  for (let i = 0; i < 20; i++) dom.window.dispatchEvent(new dom.window.Event('scroll'));
  const oneFrame = rafCalls === 1;
  Object.defineProperty(dom.window, 'scrollY', { configurable: true, value: 50 });
  if (queued) queued(0);
  const appliedInFrame = ty() === -50;
  dom.window.dispatchEvent(new dom.window.Event('scroll'));
  report('twenty scroll events in one frame schedule one animation frame, which applies the latest scrollY', oneFrame && appliedInFrame && rafCalls === 2, `raf calls ${rafCalls}`);
  if (queued) { Object.defineProperty(dom.window, 'scrollY', { configurable: true, value: 0 }); queued(0); }
  dom.window.requestAnimationFrame = realRaf;
  const css = (await import('node:fs')).readFileSync(new URL('../../../kit/shell.css', import.meta.url), 'utf8');
  report('the stylesheet carries the wide-screen band and the slim-bar rules',
    /@media \(min-width: 601px\)[\s\S]*\.app-header:not\(\.is-collapsed\)[\s\S]*grid-template-columns/.test(css)
    && /\.app-header\.is-collapsed \.app-hero__headline-value/.test(css));
  report('the stylesheet animates nothing in the collapse and turns all hero motion off under reduced motion',
    !/sk-hero-settle/.test(css)
    && /@media \(prefers-reduced-motion: reduce\) \{\s*\.app-header, \.app-header \* \{ transition: none !important; animation: none !important; \}/.test(css));
  const heroSrc = (await import('node:fs')).readFileSync(new URL('../../../kit/hero.js', import.meta.url), 'utf8');
  report('kit/hero.js writes no height or margin to the hero', !/style\.(height|marginBottom|marginTop)\s*=/.test(heroSrc));
  // KPI units: each figure is one defined block (label, figure, own sub-line), units divided, no empty cell.
  const units = [...document.querySelectorAll('.app-hero__headline .app-hero__unit')];
  report('every hero figure is one unit holding its label and figure', units.length >= 1 && units.every(u => u.querySelector('[class$="-label"]') && u.querySelector('[class$="-value"]')));
  report('a hero sub-line sits inside the unit of its own figure', [...document.querySelectorAll('.app-hero__headline-sub')].every(s => s.closest('.app-hero__unit') && s.closest('.app-hero__unit').querySelector('.app-hero__headline-value')));
  report('the stylesheet gives hero units tight spacing and a divider between them',
    /\.app-hero__unit \{[^}]*gap:2px/.test(css) && /\.app-hero__second \{[^}]*border-top:1px/.test(css)
    && /\.app-header:not\(\.is-collapsed\) \.app-hero__second \{[^}]*border-left: 1px/.test(css));
  const kpiPanel = document.querySelector('.sk-home-panel');
  const kpiTiles = kpiPanel ? [...kpiPanel.querySelectorAll('.sk-home-stat')] : [];
  report('each summary figure is a tile with label, figure and its own sub-line together', kpiTiles.length > 0 && kpiTiles.every(t => t.querySelector('.sk-home-stat__label') && t.querySelector('.sk-home-stat__value')));
  report('an odd tile count makes the first tile span the row (no empty cell); an even count does not',
    (kpiTiles.length % 2 === 1) === kpiPanel.classList.contains('sk-home-panel--lead')
    && /\.sk-home-panel--lead > \.sk-home-stat:first-child \{ grid-column: 1 \/ -1; \}/.test(css) && !/\.sk-home-panel:has\(/.test(css));
}

console.log(`\nhome-design (classregister): ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
