/**
 * apps/gbesebook/tests/header-advances.js
 *
 * Stage I — the GbeseBook header carries a second figure beside Total
 * Outstanding: Customer Advances, the total of every balance past zero.
 *   - it is the all-time figure, not repeated on the Home card, and equals the Who Owes Me
 *     view's "Total in advance" line (one source of truth);
 *   - it sits in the header's own palette (no red or green on the blue);
 *   - the slim bar keeps the outstanding figure only (the stylesheet hides
 *     the second figure when the header is collapsed);
 *   - the kit stays app-agnostic: a headline without a secondary draws none.
 *
 * Run in Node:  node apps/gbesebook/tests/header-advances.js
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

let passed = 0;
let failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, timeout = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await fn()) return true; await sleep(25); }
  throw new Error('timeout waiting for: ' + what);
}
const view = document.getElementById('view');
const today = new Date().toISOString().slice(0, 10);
const txt = (sel) => (document.querySelector(sel) || {}).textContent || '';

const { db } = await import('../generated/db.js');
const a = await db.Customer.add({ firstName: 'Ada', lastName: 'Okoro', phone: '0803 111 2222' });
const b = await db.Customer.add({ firstName: 'Bola', lastName: 'Ade', phone: '0803 333 4444' });
const c = await db.Customer.add({ firstName: 'Chidi', lastName: 'Eze', phone: '0803 555 6666' });
await db.Entry.add({ customer: a, kind: 'credit', item: 'Rice', quantity: 1, unitPrice: 5000, amount: 5000, date: today });
await db.Entry.add({ customer: b, kind: 'payment', amount: 3000, date: today });   // advance 3,000
await db.Entry.add({ customer: c, kind: 'credit', item: 'Oil', quantity: 1, unitPrice: 1000, amount: 1000, date: today });
await db.Entry.add({ customer: c, kind: 'payment', amount: 3500, date: today });   // advance 2,500

await import('../app.js');
await until(() => view.querySelector('.sk-home'), 'home on boot');

const second = document.querySelector('.app-hero__second');
report('the header carries a Customer Advances figure', !!second && txt('.app-hero__second-label') === 'Customer Advances');
report('it totals every advance balance (3,000 + 2,500 = 5,500)', txt('.app-hero__second-value').replace(/\D/g, '') === '5500', txt('.app-hero__second-value'));
report('Total Outstanding stays the first figure, ₦5,000', txt('.app-hero__headline-label') === 'Total Outstanding' && txt('.app-hero__headline-value').replace(/\D/g, '') === '5000');
report('the second figure is inside the same header', !!document.querySelector('.app-header .app-hero__second'));
// Part 1 re-point: the slim bar is now its own sticky element, so the check
// reads the DOM instead of the retired .is-collapsed CSS rules. It asserts the
// same behaviour (outstanding figure kept, advances absent) from the rendered bar.
// Part 16 re-point: the bar now carries BOTH figures, each named, in the glance wording
// (5,000 -> 5K, 5,500 -> 5.50K). It still holds no hero second-figure element.
const slimBlocks = [...document.querySelectorAll('.app-slimbar__figure')].map(b => [b.querySelector('.app-slimbar__value').textContent, b.querySelector('.app-slimbar__label').textContent]);
report('the slim bar (read on Home, while the header is populated) names both figures: Outstanding then Advances, shortened at glance level',
  slimBlocks.length === 2 && slimBlocks[0][1] === 'Outstanding' && slimBlocks[0][0].replace(/\D/g, '') === '5' && /K$/.test(slimBlocks[0][0])
  && slimBlocks[1][1] === 'Advances' && slimBlocks[1][0] === slimBlocks[1][0].replace(/,/g, '') && /^.5\.50K$/.test(slimBlocks[1][0])
  && !document.querySelector('.app-slimbar .app-hero__second') && document.querySelector('.app-hero__headline-value').textContent.replace(/\D/g, '') === '5000',
  JSON.stringify(slimBlocks));

report('the Home card no longer repeats the all-time advance total (its cell is Advances Today)',
  ![...document.querySelectorAll('.sk-home-stat')].some(s => s.textContent.includes('Total in Advance'))
  && [...document.querySelectorAll('.sk-home-stat')].some(s => s.textContent.includes('Advances Today')));

// Who Owes Me: the Advance Payments total is the same figure.
const owingBtn = [...document.querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Who Owes Me'));
owingBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
await until(() => document.querySelector('.sk-advance-heading'), 'owing view');
await sleep(100);
const owingTotal = [...document.querySelectorAll('.sk-section-total')].map(e => e.textContent).find(t => t.startsWith('Total in advance'));
report('the Who Owes Me "Total in advance" line shows the same amount', !!owingTotal && owingTotal.replace(/\D/g, '') === '5500', owingTotal);

// Palette: the header figures draw no red or green.
const css = readFileSync(join(appDir, '..', '..', 'kit', 'shell.css'), 'utf8');
const rule = (re) => (css.match(re) || [''])[0];
const secondRules = [rule(/\.app-hero__second-value \{[^}]*\}/), rule(/\.app-hero__second-label \{[^}]*\}/)].join(' ');
report('the second figure colours are white-family or the hero muted token',
  /color: rgba\(255,255,255,\.82\)/.test(secondRules) && /var\(--hero-muted\)/.test(secondRules)
  && !/(red|green|--color-(debt|owe|pay|danger|success)|#[0-9a-f]{3,6})/i.test(secondRules), secondRules);
// Kit stays generic: no secondary, none drawn.
const { setHeroHeadline } = await import('../../../kit/home.js');
setHeroHeadline({ label: 'X', value: '1' });
report('a headline without a secondary draws no second figure', !document.querySelector('.app-hero__second'));

console.log(`\nheader-advances (gbesebook): ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
