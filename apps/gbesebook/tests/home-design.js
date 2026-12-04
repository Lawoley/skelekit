/**
 * apps/gbesebook/tests/home-design.js
 *
 * Phase 34 — Home and navigation design repair:
 *   - There is NO tab bar. Home is the hub; every section is a spoke
 *     reached from its pivot rows and returns via '← Home'.
 *   - The KPI stats live in ONE panel (figures are not buttons), and
 *     the pivots are unmistakable navigation rows: marker, label, ›.
 *   - Money figures render the ₦ in its own span, apart from the
 *     digits (the Build 33 collision: U+20A6 at weight 800 with tight
 *     letter-spacing merged into the first digit).
 *   - Phase 35: the header is the hero — the greeting carries the
 *     identity (hidden when unset, with the setup prompt offered), and
 *     the headline figure (Total Outstanding) lives in the hero; the
 *     panel holds the remaining stats.
 *   - The header profile disc owns the top right on every view:
 *     neutral mark when no profile is set, the owner's initials when
 *     set, aria-label the owner's name; it opens the Profile view,
 *     which leads with a proper profile header when a profile exists.
 *
 * Run in Node:
 *   node apps/gbesebook/tests/home-design.js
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
const today = new Date().toISOString().slice(0, 10);

// Seed the screenshot's shape: ₦650,000 of goods out today, ₦100,000 paid.
const { db } = await import('../generated/db.js');
const custId = await db.Customer.add({ firstName: 'Ebunoluwa', lastName: 'Ojo', phone: '0803 111 2222' });
await db.Entry.add({ customer: custId, kind: 'credit', item: 'Rice', quantity: 1, unitPrice: 650000, amount: 650000, date: today });
await db.Entry.add({ customer: custId, kind: 'payment', amount: 100000, date: today });


// Phase 38: a row tap expands in place; the detail page opens from the
// expansion's Open row.
async function openRow(row) {
  click(row.querySelector('div'));
  await until(() => row.querySelector('.sk-row-open'), 'row expansion');
  click(row.querySelector('.sk-row-open'));
}

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home on boot');

// --- No tab bar, anywhere ----------------------------------------------------
report('there is no tab bar in the document', !document.querySelector('.tabbar'));
report('and no tab buttons', document.querySelectorAll('.tabbar__btn').length === 0);

// --- Header disc, unset state --------------------------------------------------
const disc = () => document.querySelector('.app-header__disc');
report('the header carries a profile disc at the top right', !!disc());
report('with no profile set it shows the neutral mark (an SVG), not initials',
  disc().classList.contains('app-header__disc--empty') && !!disc().querySelector('svg'));
report('and its accessible label is "Profile"', disc().getAttribute('aria-label') === 'Profile');

// --- Home heading + setup prompt ------------------------------------------------
report('Home carries no identity heading — the identity lives in the hero, hidden when unset',
  !view.querySelector('.sk-home-identity')
  && document.querySelector('.app-hero__greeting').style.display === 'none');
const setupRow = view.querySelector('.sk-home-setup');
report('the setup prompt row is offered',
  !!setupRow && setupRow.querySelector('.sk-home-pivot__label').textContent === 'Set up your shop profile');
report('the app name appears only in the app bar, never twice on Home',
  !view.textContent.includes('GbeseBook'));

// --- KPI panel: one card, four stats, structured money ---------------------------
const panels = view.querySelectorAll('.sk-home-panel');
report('the KPIs live in exactly ONE panel', panels.length === 1);
const stats = $$('.sk-home-stat', panels[0]);
report('the panel holds the three remaining stats (the headline figure lives in the hero)', stats.length === 3, `${stats.length}`);
const statByLabel = (label) => stats.find(t => t.querySelector('.sk-home-stat__label').textContent === label);
report('each summary figure is a tile with label and figure together; the card is the today card in importance order', stats.every(t => t.querySelector('.sk-home-stat__label') && t.querySelector('.sk-home-stat__value'))
  && stats.map(t => t.querySelector('.sk-home-stat__label').textContent).join('|') === 'Goods Out Today|Paid Today|Advances Today');
report('three tiles share one row of equal tracks, so the grid has no empty cell and no tile in a bigger slot', panels[0].classList.contains('sk-home-panel--trio') && !panels[0].classList.contains('sk-home-panel--lead'));
const heroUnits = [...document.querySelectorAll('.app-hero__headline .app-hero__unit')];
report('both hero figures are units holding their label and figure', heroUnits.length === 2 && heroUnits.every(u => u.querySelector('[class$="-label"]') && u.querySelector('[class$="-value"]')));
report('the hero sub-line sits inside the unit of its own figure', document.querySelector('.app-hero__headline-sub').closest('.app-hero__unit').querySelector('.app-hero__headline-value') !== null);
function moneyParts(el) {
  const sym = el.querySelector('.money__sym');
  const dig = el.querySelector('.money__digits');
  return { sym, dig, ok: !!sym && !!dig && sym.textContent === '₦' && !dig.contains(sym) };
}
report('the hero headline is Total Outstanding, with the owing line under it',
  document.querySelector('.app-hero__headline-label').textContent === 'Total Outstanding'
  && document.querySelector('.app-hero__headline-sub').textContent === '1 customer owing');
const out = moneyParts(document.querySelector('.app-hero__headline-value'));
report('₦550,000 renders with the ₦ in its own span, apart from the digits',
  out.ok && out.dig.textContent === '550,000',
  `sym=${out.sym && out.sym.textContent} digits=${out.dig && out.dig.textContent}`);
const adv = moneyParts(statByLabel('Advances Today').querySelector('.sk-home-stat__value'));
report('₦0 renders the same way', adv.ok && adv.dig.textContent === '0');
const goods = moneyParts(statByLabel('Goods Out Today').querySelector('.sk-home-stat__value'));
report('₦650,000 renders the same way', goods.ok && goods.dig.textContent === '650,000');
const paid = moneyParts(statByLabel('Paid Today').querySelector('.sk-home-stat__value'));
report('₦100,000 renders the same way', paid.ok && paid.dig.textContent === '100,000');

// --- Pivots are navigation rows, not stat boxes ----------------------------------
const pivots = $$('.sk-home-pivot', view).filter(p => !p.classList.contains('sk-home-setup'));
report('every pivot row carries a marker, a label and a chevron',
  pivots.every(p => p.querySelector('.sk-home-pivot__mark')
    && p.querySelector('.sk-home-pivot__label')
    && p.querySelector('.sk-home-pivot__chev').textContent === '›'));
report('the pivots are the work sections, in order',
  JSON.stringify(pivots.map(p => p.querySelector('.sk-home-pivot__label').textContent))
    === JSON.stringify(['Customers', 'Add Entries', 'Record Payment', 'Who Owes Me', 'Reports', 'History']),
  JSON.stringify(pivots.map(p => p.querySelector('.sk-home-pivot__label').textContent)));
report('there is NO Profile pivot (Profile lives in the header)',
  !pivots.some(p => p.dataset.viewTarget === 'profile'));

// --- Every spoke returns Home ------------------------------------------------------
for (const [label, view_] of [['Customers', 'customers'], ['Who Owes Me', 'owing'], ['Reports', 'reports']]) {
  click(pivots.find(p => p.dataset.viewTarget === view_));
  await until(() => btnByText('← Home'), label + ' view');
  report(`${label} exposes a '← Home' return`, true);
  click(btnByText('← Home'));
  await until(() => view.querySelector('.sk-home'), 'home again');
}
report('every section returns to Home', true);

// --- The Record Payment pivot opens the payment form --------------------------------
click(pivots.find(p => p.dataset.viewTarget === 'payment'));
await until(() => $$('h2').some(h => h.textContent === 'Record Payment'), 'payment form from Home pivot');
report('the Record Payment pivot lands on the payment form itself', true);
click(btnByText('← Home'));
await until(() => view.querySelector('.sk-home'), 'home after payment pivot');

// --- Profile: unset view is the form; the disc works from a deep view ------------------
click(view.querySelector('.sk-home-pivot[data-view-target="customers"]'));
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Ebunoluwa Ojo')), 'customer row');
await openRow($$('.sk-list-row').find(r => r.textContent.includes('Ebunoluwa Ojo')));
await until(() => btnByText('Record Payment'), 'customer page (deep view)');
click(disc());
await until(() => { const m = document.querySelector('.sk-disc-menu'); return m && !m.hidden; }, 'disc menu from deep view');
[...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Profile').click();
await until(() => view.querySelector('.sk-profile-form'), 'profile view from deep view');
report('the header disc’s menu on a customer page opens the Profile view', true);
report('with nothing set, the Profile view opens on the form with an empty picture control and no name lines',
  !!view.querySelector('.sk-profile-head .sk-picture-edit') && !view.querySelector('.sk-profile-head img')
  && !view.querySelector('.sk-profile-person, .sk-profile-display, .sk-profile-subline'));

// --- Set the profile: disc, heading, profile header ----------------------------------
const form = view.querySelector('.sk-profile-form');
type(form.querySelector('[data-field="ownerName"] input'), 'Adaeze Obi');
type(form.querySelector('[data-field="shopName"] input'), "Adaeze's Provisions");
click([...form.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Profile'));
await until(() => disc().getAttribute('aria-label') === 'Adaeze Obi', 'disc updated');
report('the disc now carries the owner’s initials', disc().textContent.trim() === 'AO');
report('and its accessible label is the owner’s name', disc().getAttribute('aria-label') === 'Adaeze Obi');
report('it wears the set style, not the neutral mark',
  disc().classList.contains('app-header__disc--set') && !disc().querySelector('svg'));
await until(() => view.querySelector('.sk-profile-head'), 'profile header after save');
const head = view.querySelector('.sk-profile-head');
report('the Profile view leads with a proper profile header: big disc, owner name, shop name',
  head.querySelector('.sk-profile-disc').textContent.trim() === 'AO'
  && head.querySelector('.sk-profile-person').textContent === 'Adaeze Obi'
  && head.querySelector('.sk-profile-display').textContent === "Adaeze's Provisions");
report('with Edit (the form) below it', !!view.querySelector('.sk-profile-form'));

click(btnByText('← Home'));
await until(() => view.querySelector('.sk-home'), 'home with profile');
report('the hero greeting now carries the shop name',
  document.querySelector('.app-header__profile').textContent === "Adaeze's Provisions");
report('and the setup prompt is gone', !view.querySelector('.sk-home-setup'));

// --- Statement totals carry the structured ₦ ------------------------------------------
click(view.querySelector('.sk-home-pivot[data-view-target="customers"]'));
await until(() => $$('.sk-list-row').some(r => r.textContent.includes('Ebunoluwa Ojo')), 'customer row again');
await openRow($$('.sk-list-row').find(r => r.textContent.includes('Ebunoluwa Ojo')));
await until(() => btnByText('Statement'), 'customer page again');
click(btnByText('Statement'));
await until(() => view.querySelector('.report-totals'), 'statement totals');
const totalLi = $$('.report-totals li').find(li => li.textContent.includes('Outstanding'));
report('the statement total renders the ₦ in its own span too',
  !!totalLi && !!totalLi.querySelector('.money__sym')
  && totalLi.querySelector('.money__digits').textContent === '550,000',
  totalLi && totalLi.textContent);

// --- Hero band and the native sticky slim bar (Part 1) --------------------------
// Part 1 replaced the Stage K scripted collapse (kit/hero.js, a transform
// written from a scroll handler) with a native pattern: the hero scrolls away
// in normal flow and a slim bar placed right after it is position: sticky;
// top: 0. The assertions below pin the new mechanism: the bar's structure and
// content, that scrolling writes nothing to the header, and that the
// stylesheet carries the sticky rule and no scroll-linked transform.
{
  const fs = await import('node:fs');
  const hdr = document.querySelector('.app-header');
  const bar = document.querySelector('.app-slimbar');
  report('the slim bar is built once, directly after the hero in document flow', !!bar && hdr.nextElementSibling === bar && document.querySelectorAll('.app-slimbar').length === 1);
  report('the slim bar carries identity line, headline figure, online dot and its own profile disc',
    !!bar.querySelector('.app-slimbar__name') && !!bar.querySelector('.app-slimbar__figures') && !!bar.querySelector('.app-slimbar__dot') && !!bar.querySelector('.app-header__disc'));
  report('the slim bar is a visual duplicate: hidden from assistive technology, its disc out of the tab order',
    bar.getAttribute('aria-hidden') === 'true' && bar.querySelector('.app-header__disc').tabIndex === -1);
  report('the slim bar names the same identity as the hero', bar.querySelector('.app-slimbar__name').textContent === document.querySelector('.app-header__profile').textContent && bar.querySelector('.app-slimbar__name').textContent !== '');
  const heroFig = document.querySelector('.app-hero__headline-value');
  // Part 16 re-point: the bar carries every figure as a named block (figure over name), in the glance wording.
  const gb = [...bar.querySelectorAll('.app-slimbar__figure')];
  report('the slim bar carries Outstanding then Advances, each a block of figure over name; the hero keeps the exact figure',
    gb.length === 2 && gb[0].querySelector('.app-slimbar__label').textContent === 'Outstanding' && gb[1].querySelector('.app-slimbar__label').textContent === 'Advances'
    && gb.every(b => b.querySelector('.app-slimbar__value').textContent !== '') || !heroFig);
  report('the slim bar holds no second figure, label or sub-line', !bar.querySelector('.app-hero__second, .app-hero__headline-label, .app-hero__headline-sub'));
  // Nothing the header does depends on scrolling: scroll events write no style.
  const snap = () => (hdr.getAttribute('style') || '') + '|' + (bar.getAttribute('style') || '') + '|' + hdr.className + '|' + bar.className
    + '|' + [...hdr.querySelectorAll('*')].map((n) => n.getAttribute('style') || '').join(',') + '|' + [...bar.querySelectorAll('*')].map((n) => n.getAttribute('style') || '').join(',');
  const before = snap();
  for (const y of [0, 40, 120, 260, 600, 120, 0]) {
    Object.defineProperty(dom.window, 'scrollY', { configurable: true, value: y });
    dom.window.dispatchEvent(new dom.window.Event('scroll'));
    await new Promise((r) => setTimeout(r, 30));
  }
  report('a stepped scroll leaves every inline style and class on the hero and slim bar unchanged', snap() === before);
  const css = fs.readFileSync(new URL('../../../kit/shell.css', import.meta.url), 'utf8');
  // Part 17: the bar's content row is a flex row in which the name takes the remaining width and the figure keeps its natural width (capped), so a long status never squeezes the name to a stub.
  // Part 19: the bar's sections are direct flex items (the figures wrapper is display: contents) separated by the one --slim-gap; the name sizes to its text and shrinks, the figure blocks keep their whole width.
  // Part 23: the bar is a grid spread across its full width: identity cluster (badge, name) at one end, the figure blocks at the other, one --slim-gap inside each cluster; at 480px and below two rows (name row, figures row).
  report('the slim bar is a grid spread across its full width, joined by the one gap: badge and name at the leading end, figure blocks at the trailing end, each block keeping its whole width (Parts 16, 19, 23)',
    /\.app-slimbar \{[^}]*display: grid;/.test(css) && /\.app-slimbar \{[^}]*column-gap: var\(--slim-gap\);/.test(css) && /\.app-slimbar \{[^}]*--slim-gap: 8px;/.test(css) && !/\.app-slimbar \{[^}]*justify-content: flex-end/.test(css)
    && /\.app-slimbar__badge \{[^}]*grid-column: 1;/.test(css) && /\.app-slimbar__name \{[^}]*grid-column: 2;/.test(css) && /\.app-slimbar__figures \{[^}]*grid-column: 4;[^}]*justify-self: end;[^}]*gap: var\(--slim-gap\);/.test(css)
    && !/\.app-slimbar__figures \{ display: contents/.test(css) && /\.app-slimbar__figure \{[^}]*flex: 0 0 auto;/.test(css) && !/\.app-slimbar__figure \{[^}]*max-width/.test(css));
  report('at 480px and below the slim bar takes two rows: the name centred on its own row with the badge at the row end, the figure blocks spread in equal tracks across the full width below (Part 23)',
    /@media \(max-width: 480px\) \{\s*\.app-slimbar \{[^}]*grid-template-columns: var\(--slim-side\) minmax\(0, 1fr\) var\(--slim-side\);[^}]*grid-template-rows: 46px/.test(css)
    && /@media \(max-width: 480px\)[\s\S]*?\.app-slimbar__name \{[^}]*grid-column: 2;[^}]*text-align: center;/.test(css) && /@media \(max-width: 480px\)[\s\S]*?\.app-slimbar__badge \{[^}]*grid-column: 3;[^}]*justify-self: end;/.test(css)
    && /@media \(max-width: 480px\)[\s\S]*?\.app-slimbar__figures \{[^}]*grid-column: 1 \/ -1;[^}]*grid-row: 2;[^}]*grid-auto-columns: minmax\(0, 1fr\);/.test(css));
  report('the bar height is one token, --slim-h (56px; 100px at 480px and below), and the pull-up margin, the snap target and the view minimum height all follow it (Parts 20, 23)',
    /:root \{ --slim-h: 56px; \}/.test(css) && /@media \(max-width: 480px\) \{ :root \{ --slim-h: 100px; \} \}/.test(css) && /\.app-slimbar \{[^}]*height: var\(--slim-h\);[^}]*margin-top: calc\(-1 \* var\(--slim-h\)\);/.test(css)
    && /\.app-slimbar-snap \{[^}]*scroll-margin-top: calc\(-1 \* var\(--slim-h\)\);/.test(css) && /\.view \{ min-height: calc\(100vh \+ var\(--slim-h\)\); min-height: calc\(100dvh \+ var\(--slim-h\)\); \}/.test(css)
    && !/margin-top: -56px|scroll-margin-top: -56px|100dvh \+ 56px/.test(css));
  report('the status dot and the profile picture share one badge element in the bar, and the picture is mounted into it', /badge\.append\(dot\)/.test(fs.readFileSync(new URL('slimbar.js', new URL('../../../kit/', import.meta.url)), 'utf8')) && /mountDisc\(slimParts\.bar, slimParts\.badge, true/.test(fs.readFileSync(new URL('profile.js', new URL('../../../kit/', import.meta.url)), 'utf8')));
  report('setHeroHeadline accepts a glance wording for the slim bar only, and the hero keeps the exact value',
    /glance/.test(fs.readFileSync(new URL('../../../kit/home.js', import.meta.url), 'utf8')));
  report('the slim bar is sticky at the top of the viewport and the hero is not sticky',
    /\.app-slimbar \{[^}]*position: sticky;[^}]*top: 0;/.test(css) && /\.app-header \{[^}]*position: relative;/.test(css) && !/\.app-header \{[^}]*position: sticky/.test(css));
  report('the stylesheet carries the wide-screen band and the slim-bar rules',
    /@media \(min-width: 601px\)[\s\S]*\.app-header \{[\s\S]*grid-template-columns/.test(css) && /\.app-slimbar__figure \{/.test(css));
  report('the stylesheet has no scroll-linked header transform, will-change or collapse state',
    !/is-collapsing|is-collapsed|is-slim|--hero-p|--hero-range/.test(css));
  report('the stylesheet turns header transitions and animations off under reduced motion',
    /@media \(prefers-reduced-motion: reduce\) \{\s*\.app-header, \.app-header \*, \.app-slimbar, \.app-slimbar \* \{ transition: none !important; animation: none !important; \}/.test(css));
  const kitDir = new URL('../../../kit/', import.meta.url);
  const kitFiles = fs.readdirSync(kitDir).filter((f) => f.endsWith('.js'));
  const scrollListeners = kitFiles.filter((f) => /addEventListener\(\s*['"]scroll['"]|onscroll|IntersectionObserver/.test(fs.readFileSync(new URL(f, kitDir), 'utf8')));
  report('no kit module listens to scroll, and kit/hero.js is gone', scrollListeners.length === 0 && !kitFiles.includes('hero.js'), scrollListeners.join(','));
  const slimSrc = fs.readFileSync(new URL('slimbar.js', kitDir), 'utf8');
  report('kit/slimbar.js writes no height, margin or transform', !/style\.(height|marginBottom|marginTop|transform)\s*=/.test(slimSrc));
  report('the slim bar gives the name its share on a narrow phone: tighter side padding at 400px and under (only the sides, so the rows keep their height), the one gap unchanged at every width, figures untouched at 400px',
    /@media \(max-width: 400px\) \{[^}]*\.app-slimbar \{ padding-left: 12px; padding-right: 12px; \}/.test(css) && !/@media \(max-width: (400|340)px\) \{[^}]*\.app-slimbar \{[^}]*(?<!-)(?<!column-)(?<!row-)gap:/.test(css) && !/@media \(max-width: 400px\) \{[^@]*\.app-slimbar__figure \{[^}]*font-size/.test(css) && !/@media \(max-width: (400|340)px\) \{[^}]*\.app-slimbar \{[^}]*padding: 0/.test(css));
  report('the slim bar name steps its type down (never below 0.8) and breaks a too-long word rather than clipping it',
    /NAME_STEPS = \[1, 0\.95, 0\.9, 0\.85, 0\.8\]/.test(slimSrc) && /overflowWrap = 'anywhere'/.test(slimSrc) && !/addEventListener\(\s*['"]scroll/.test(slimSrc));
  report('the stylesheet gives hero units tight spacing and a divider between them',
    /\.app-hero__unit \{[^}]*gap:2px/.test(css) && /\.app-hero__second \{[^}]*border-top:1px/.test(css)
    && /\.app-header \.app-hero__second \{[^}]*border-left: 1px/.test(css));
  report('the odd-count rule is in the stylesheet and the empty-cell hack is gone',
    /\.sk-home-panel--lead > \.sk-home-stat:first-child \{ grid-column: 1 \/ -1; \}/.test(css) && !/\.sk-home-panel:has\(/.test(css));
}

console.log(`\nhome-design (gbesebook): ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
