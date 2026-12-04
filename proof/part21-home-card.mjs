// proof/part21-home-card.mjs
//
// Part 21 — real-browser proof of GbeseBook's Home summary card at 360px.
// Scenario A: an advance of 5,000 from an earlier date plus a payment today that carries a customer
// 2,000 past zero. Asserts: the hero total advances read 7,000; the card reads, in order, Goods Out
// Today, Paid Today, Advances Today (2,000 only); Who Owes Me still totals 7,000.
// Scenario B: no advance movement today (net total advances fall), the card shows 0; hero shows the 4,500 total.
// Scenario C: large figures: the three figures step down together to one size and none clips.
// Layout: three cells of equal width and height on one row, equal figure size, nothing overflowing.
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig node proof/part21-home-card.mjs
// PROOF_SHOTS sets the screenshot folder. Exit code 0 only when every check passes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SHOTS = process.env.PROOF_SHOTS || path.join(os.tmpdir(), 'part21-shots');
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const iso = (d) => d.toISOString().slice(0, 10);
const today = iso(new Date());
const early = '2026-11-01';

const cust = (id, f, l) => ({ id, firstName: f, lastName: l, phone: '080' + id, email: '', notes: '' });
const credit = (id, c, amt, date, o) => ({ id, customer: c, kind: 'credit', item: 'Goods', quantity: 1, unitPrice: amt, amount: amt, date, orderId: 'o' + o, orderNo: 1 });
const pay = (id, c, amt, date, o) => ({ id, customer: c, kind: 'payment', item: 'Payment', quantity: 1, unitPrice: amt, amount: amt, date, orderId: 'o' + o, orderNo: 2 });
const book = (Customer, Entry) => ({ app: 'GbeseBook', version: 1, exportedAt: new Date().toISOString(), profile: { ownerName: 'Ada Owner', shopName: 'Okafor Stores', currency: 'NGN' }, data: { Customer, Entry } });
const scenarios = {
  A: book([cust(1, 'Ada', 'One'), cust(2, 'Bola', 'Two')], [
    pay(1, 1, 5000, early, 1),               // earlier advance: 5,000
    credit(2, 2, 1000, early, 2),
    credit(3, 2, 800, today, 3),             // goods out today 800
    pay(4, 2, 3800, today, 4),               // owes 1,800 -> pays 3,800: 2,000 new advance
  ]),
  B: book([cust(1, 'Ada', 'One')], [pay(1, 1, 5000, early, 1), credit(2, 1, 700, today, 2), pay(3, 1, 200, today, 3)]),
  C: book([cust(1, 'Ada', 'One')], [pay(1, 1, 5000, early, 1), credit(2, 1, 123456789, today, 2), pay(3, 1, 234567890, today, 3)]),
};

const MEASURE = `(() => {
  const R = (e) => e.getBoundingClientRect();
  const panel = document.querySelector('.sk-home-panel');
  const cells = [...panel.querySelectorAll('.sk-home-stat')];
  const pr = R(panel);
  return {
    labels: cells.map((c) => c.querySelector('.sk-home-stat__label').textContent),
    values: cells.map((c) => c.querySelector('.sk-home-stat__value').textContent),
    subs: cells.map((c) => c.querySelectorAll('.sk-home-stat__sub').length),
    rects: cells.map((c) => { const r = R(c); return { l: +r.left.toFixed(1), t: +r.top.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; }),
    fonts: cells.map((c) => parseFloat(getComputedStyle(c.querySelector('.sk-home-stat__value')).fontSize)),
    clip: cells.map((c) => { const v = c.querySelector('.sk-home-stat__value'); return v.scrollWidth > v.clientWidth + 0.5; }),
    labelClip: cells.map((c) => { const v = c.querySelector('.sk-home-stat__label'); return v.scrollWidth > v.clientWidth + 0.5; }),
    cellOverflow: cells.map((c) => c.scrollWidth > c.clientWidth + 0.5),
    panel: { l: +pr.left.toFixed(1), r: +pr.right.toFixed(1), w: +pr.width.toFixed(1) },
    cls: panel.className,
    hero: [...document.querySelectorAll('.app-hero__headline .app-hero__unit')].map((u) => u.textContent),
    docOverflow: document.documentElement.scrollWidth > window.innerWidth,
    panelCount: document.querySelectorAll('.sk-home-panel').length,
  };
})()`;

const server = await startServer();
const browser = await launch();
for (const [key, data] of Object.entries(scenarios)) {
  const file = path.join(os.tmpdir(), `p21-${key}.json`);
  fs.writeFileSync(file, JSON.stringify(data));
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await openApp(ctx, '/apps/gbesebook/');
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await page.waitForTimeout(400); }
  await page.locator('.app-header__disc').first().click(); await page.waitForTimeout(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(file); await page.waitForTimeout(2000);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-panel'); await page.waitForTimeout(900);
  const m = await page.evaluate(MEASURE);
  const t = `scenario ${key}`;
  console.log('   ', JSON.stringify({ labels: m.labels, values: m.values, fonts: m.fonts, rects: m.rects, hero: m.hero }));
  report(`${t}: one card, three cells in the order Goods Out Today, Paid Today, Advances Today`, m.panelCount === 1 && m.labels.join('|') === 'Goods Out Today|Paid Today|Advances Today');
  report(`${t}: no repeated all-time advance total on the card`, !m.labels.includes('Total in Advance'));
  report(`${t}: one shared row, equal width and height, panel filled edge to edge`,
    m.rects.every((r) => r.t === m.rects[0].t && Math.abs(r.w - m.rects[0].w) <= 1 && Math.abs(r.h - m.rects[0].h) <= 1)
    && Math.abs((m.rects[2].l + m.rects[2].w) - (m.panel.r - 1)) <= 1.5 && m.rects[0].l - m.panel.l <= 2 && m.cls.includes('sk-home-panel--trio'), JSON.stringify(m.rects));
  report(`${t}: the three figures are one size`, m.fonts.every((f) => Math.abs(f - m.fonts[0]) < 0.05), m.fonts.join(' / '));
  report(`${t}: no figure, label or cell clips; the page does not scroll sideways`, !m.clip.some(Boolean) && !m.labelClip.some(Boolean) && !m.cellOverflow.some(Boolean) && !m.docOverflow);
  report(`${t}: no sub-line leaves a cell lopsided`, m.subs.every((n) => n === 0));
  const hero = m.hero.join(' ');
  if (key === 'A') {
    report('A: the hero shows the full advance total, 7,000', /Customer Advances/i.test(hero) && /7,000/.test(hero), hero);
    report('A: Advances Today shows 2,000 only', m.values[2] === '₦2,000' && m.values[0] === '₦800' && m.values[1] === '₦3,800', m.values.join(' | '));
  }
  if (key === 'B') {
    report('B: a day whose net advance movement is nil shows ₦0 (a ₦700 purchase and ₦200 payment against a held advance), the hero keeps the 4,500 total', m.values[2] === '₦0' && /4,500/.test(hero), m.values.join(' | ') + ' / ' + hero);
  }
  if (key === 'C') {
    report('C: large figures stay whole and step down together', m.values[0] === '₦123,456,789' && m.values[1] === '₦234,567,890' && m.fonts[0] < 20.8, m.values.join(' | ') + ' @' + m.fonts[0]);
  }
  await page.locator('.sk-home-panel').screenshot({ path: path.join(SHOTS, `card-${key}-360.png`) });
  await page.screenshot({ path: path.join(SHOTS, `home-${key}-360.png`) });
  if (key === 'A') {
    await page.locator('.sk-home-pivot', { hasText: 'Who Owes Me' }).click();
    await page.waitForSelector('.sk-advance-heading'); await page.waitForTimeout(300);
    const txt = await page.evaluate(() => document.querySelector('#view').textContent);
    report('A: Who Owes Me still totals 7,000 in advance', /Total in advance:?\s*₦?\s*7,000/i.test(txt.replace(/\s+/g, ' ')), (txt.match(/Total in advance[^A-Z]{0,20}/i) || [''])[0]);
  }
  await ctx.close();
}
// ClassRegister sweep: the Home tiles carry counts only, no figure repeated from the hero, equal tiles.
{
  const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await openApp(ctx, '/apps/classregister/');
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await page.waitForTimeout(400); }
  await page.locator('.app-header__disc').first().click(); await page.waitForTimeout(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(path.join(SEEDS, 'classregister-rich.json')); await page.waitForTimeout(4000);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-panel'); await page.waitForTimeout(900);
  const m = await page.evaluate(MEASURE);
  console.log('   ', JSON.stringify({ labels: m.labels, values: m.values, fonts: m.fonts, rects: m.rects, hero: m.hero }));
  const heroLabels = m.hero.join(' ');
  report('ClassRegister: tiles are Students then Subjects, counts only, none repeating a hero figure', m.labels.join('|') === 'Students|Subjects' && m.labels.every((l) => !heroLabels.includes(l)), heroLabels);
  report('ClassRegister: two equal tiles on one row, equal figure size, no lead span, nothing clipped',
    m.rects.length === 2 && m.rects[0].t === m.rects[1].t && Math.abs(m.rects[0].w - m.rects[1].w) <= 1 && Math.abs(m.rects[0].h - m.rects[1].h) <= 1
    && m.fonts[0] === m.fonts[1] && !m.cls.includes('--lead') && !m.clip.some(Boolean) && !m.docOverflow, JSON.stringify(m.rects));
  await page.locator('.sk-home-panel').screenshot({ path: path.join(SHOTS, 'classregister-card-360.png') });
  await ctx.close();
}
await browser.close(); server.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
