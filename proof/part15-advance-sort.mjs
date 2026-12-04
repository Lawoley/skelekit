// proof/part15-advance-sort.mjs
//
// Part 15 — real-browser proof that GbeseBook's Who Owes Me screen gives the
// Advance Payments section its own Sort by control, at 360px.
// Seed: three owing customers and three advances of differing amounts and dates,
// chosen so Biggest, Oldest Debt and Name give three different advance orders.
// Asserts: two controls of the same look and options; each advance option renders
// the advance cards in the correct order; changing one section's sort leaves the
// other section's order and choice untouched; the advance total is the sum over
// every advance; the section hides when there are no advances.
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig node proof/part15-advance-sort.mjs
// PROOF_SHOTS sets the screenshot folder. Exit code 0 only when every check passes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SHOTS = process.env.PROOF_SHOTS || path.join(os.tmpdir(), 'part15-shots');
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const cust = (id, f, l) => ({ id, firstName: f, lastName: l, phone: '080' + id, email: '', notes: '' });
const credit = (id, c, amt, date) => ({ id, customer: c, kind: 'credit', item: 'Goods', quantity: 1, unitPrice: amt, amount: amt, date, orderId: 'o' + id, orderNo: id });
const pay = (id, c, amt, date) => ({ id, customer: c, kind: 'payment', item: 'Payment', quantity: 1, unitPrice: amt, amount: amt, date, orderId: 'o' + id, orderNo: id });
const book = (Customer, Entry) => ({ app: 'GbeseBook', version: 1, exportedAt: new Date().toISOString(), profile: { ownerName: 'Ada Owner', shopName: 'Okafor Stores', currency: 'NGN' }, data: { Customer, Entry } });

const seeds = {
  mixed: book(
    [cust(1, 'Zainab', 'Bello'), cust(2, 'Bola', 'Ahmed'), cust(3, 'Adaeze', 'Obi'),
      cust(4, 'Chidi', 'Eze'), cust(5, 'Ngozi', 'Dike'), cust(6, 'Femi', 'Ade')],
    [
      credit(1, 1, 5000, '2026-09-01'),   // Zainab owes 5,000, oldest debt
      credit(2, 2, 3000, '2026-10-01'),   // Bola owes 3,000
      credit(3, 3, 9000, '2026-11-01'),   // Adaeze owes 9,000, biggest debt
      pay(4, 4, 4000, '2026-11-20'),      // Chidi 4,000 ahead, newest advance
      pay(5, 5, 7000, '2026-10-15'),      // Ngozi 7,000 ahead, biggest advance
      pay(6, 6, 2000, '2026-08-10'),      // Femi 2,000 ahead, oldest advance
    ]),
  noAdvance: book([cust(1, 'Zainab', 'Bello')], [credit(1, 1, 5000, '2026-09-01')]),
};

const READ = `(() => {
  const ctrls = [...document.querySelectorAll('#view .sk-sort-control')];
  const adv = [...document.querySelectorAll('.sk-advance-card .balance-card__name')].map((n) => n.textContent.trim());
  const owing = [...document.querySelectorAll('.balance-card:not(.sk-advance-card) .balance-card__name')].map((n) => n.textContent.trim());
  const heading = document.querySelector('.sk-advance-heading');
  const cs = (e) => { const s = getComputedStyle(e); return [s.height, s.borderTopWidth, s.borderTopColor, s.backgroundColor, s.fontSize, s.borderRadius].join(','); };
  const advCtrl = ctrls[1];
  return {
    count: ctrls.length,
    labels: ctrls.map((c) => c.querySelector('.sk-sort-button').textContent),
    visible: ctrls.map((c) => c.offsetParent !== null),
    styles: ctrls.map((c) => cs(c.querySelector('.sk-sort-button'))),
    adv, owing,
    advCtrlBetween: !!(advCtrl && heading && (heading.compareDocumentPosition(advCtrl) & 4) && (advCtrl.compareDocumentPosition(document.querySelector('.sk-advance-cards')) & 4)),
    headingShown: !!heading && heading.style.display !== 'none',
    view: document.querySelector('#view').textContent.replace(/\\s+/g, ' '),
    docOverflow: document.documentElement.scrollWidth > window.innerWidth,
  };
})()`;

async function load(browser, key) {
  const file = path.join(os.tmpdir(), `p15-${key}.json`);
  fs.writeFileSync(file, JSON.stringify(seeds[key]));
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await openApp(ctx, '/apps/gbesebook/');
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await page.waitForTimeout(400); }
  await page.locator('.app-header__disc').first().click(); await page.waitForTimeout(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(file); await page.waitForTimeout(2000);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-panel'); await page.waitForTimeout(600);
  await page.locator('.sk-home-pivot', { hasText: 'Who Owes Me' }).click();
  await page.waitForSelector('.sk-advance-heading', { state: 'attached' }); await page.waitForTimeout(400);
  fs.unlinkSync(file);
  return { ctx, page };
}
async function choose(page, idx, label) {
  const ctrl = page.locator('#view .sk-sort-control').nth(idx);
  await ctrl.locator('.sk-sort-button').click(); await page.waitForTimeout(150);
  await ctrl.locator('.sk-sort-option', { hasText: label }).first().click(); await page.waitForTimeout(300);
}
const J = JSON.stringify;

const server = await startServer();
const browser = await launch();
{
  const { ctx, page } = await load(browser, 'mixed');
  let m = await page.evaluate(READ);
  const OWING_BIG = ['Adaeze Obi', 'Zainab Bello', 'Bola Ahmed'];
  const ADV_BIG = ['Ngozi Dike', 'Chidi Eze', 'Femi Ade'];
  const ADV_OLD = ['Femi Ade', 'Ngozi Dike', 'Chidi Eze'];
  const ADV_NAME = ['Chidi Eze', 'Femi Ade', 'Ngozi Dike'];
  const OWING_NAME = ['Adaeze Obi', 'Bola Ahmed', 'Zainab Bello'];
  console.log('   ', J({ labels: m.labels, owing: m.owing, adv: m.adv }));
  report('two Sort by controls, both visible, the advance one between the Advance Payments heading and its cards', m.count === 2 && m.visible.every(Boolean) && m.advCtrlBetween);
  report('both controls render identically (height, border, fill, type, radius)', m.styles[0] === m.styles[1], m.styles.join(' | '));
  report('defaults: both read "Sort by: Biggest ▾"', m.labels[0] === 'Sort by: Biggest ▾' && m.labels[1] === 'Sort by: Biggest ▾');
  report('owing default order is biggest debt first', J(m.owing) === J(OWING_BIG), m.owing.join(', '));
  report('advance Biggest: largest advance first (7,000, 4,000, 2,000)', J(m.adv) === J(ADV_BIG), m.adv.join(', '));
  report('advance total is the sum over every advance (13,000)', /Total in advance:?\s*₦?\s*13,000/i.test(m.view));
  const opts = await page.evaluate(() => [...document.querySelectorAll('#view .sk-sort-control')].map((c) => [...c.querySelectorAll('.sk-sort-option')].map((o) => o.textContent.replace(/^✓ /, ''))));
  report('both menus offer Biggest, Oldest Debt, Name', J(opts[0]) === J(['Biggest', 'Oldest Debt', 'Name']) && J(opts[1]) === J(opts[0]));
  await page.locator('#view .sk-sort-control').nth(1).locator('.sk-sort-button').click(); await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(SHOTS, 'advance-menu-open-360.png'), fullPage: true });
  await page.locator('#view .sk-sort-control').nth(1).locator('.sk-sort-button').click(); await page.waitForTimeout(150);

  await choose(page, 1, 'Oldest Debt'); m = await page.evaluate(READ);
  report('advance Oldest Debt: longest-standing advance first (Aug, Oct, Nov)', J(m.adv) === J(ADV_OLD), m.adv.join(', '));
  report('after the advance change, owing order and choice are untouched', J(m.owing) === J(OWING_BIG) && m.labels[0] === 'Sort by: Biggest ▾' && m.labels[1] === 'Sort by: Oldest Debt ▾', m.labels.join(' / '));
  const ticks = await page.evaluate(() => { const c = document.querySelectorAll('#view .sk-sort-control')[1]; c.querySelector('.sk-sort-button').click(); return [...c.querySelectorAll('.sk-sort-option')].filter((o) => o.textContent.startsWith('✓')).map((o) => o.textContent); });
  report('advance menu ticks exactly the current choice', J(ticks) === J(['✓ Oldest Debt']), ticks.join());
  await page.mouse.click(5, 700); await page.waitForTimeout(150);

  await choose(page, 1, 'Name'); m = await page.evaluate(READ);
  report('advance Name: by customer name', J(m.adv) === J(ADV_NAME), m.adv.join(', '));
  await page.screenshot({ path: path.join(SHOTS, 'advance-by-name-360.png'), fullPage: true });

  await choose(page, 0, 'Oldest Debt'); m = await page.evaluate(READ);
  report('owing Oldest Debt changes the owing list only; advance order and choice untouched',
    J(m.owing) === J(['Zainab Bello', 'Bola Ahmed', 'Adaeze Obi']) && J(m.adv) === J(ADV_NAME) && m.labels[1] === 'Sort by: Name ▾', m.owing.join(', ') + ' / ' + m.labels.join(' / '));
  await choose(page, 0, 'Name'); m = await page.evaluate(READ);
  report('owing Name; advance still by Name and in name order', J(m.owing) === J(OWING_NAME) && J(m.adv) === J(ADV_NAME));
  await choose(page, 1, 'Biggest'); m = await page.evaluate(READ);
  report('advance back to Biggest; owing still by Name', J(m.adv) === J(ADV_BIG) && J(m.owing) === J(OWING_NAME) && m.labels.join('|') === 'Sort by: Name ▾|Sort by: Biggest ▾');

  await page.locator('.sk-owing-search').fill('di'); await page.waitForTimeout(300); m = await page.evaluate(READ);
  report('search narrows the advance cards within the chosen order; the total still covers every advance',
    J(m.adv) === J(['Ngozi Dike', 'Chidi Eze']) && /Total in advance:?\s*₦?\s*13,000/i.test(m.view), m.adv.join(', '));
  report('no sideways scroll at 360px', !m.docOverflow);
  await page.screenshot({ path: path.join(SHOTS, 'who-owes-me-360.png'), fullPage: true });
  await ctx.close();
}
{
  const { ctx, page } = await load(browser, 'noAdvance');
  const m = await page.evaluate(READ);
  report('with no advances the section hides entirely, its Sort by included', !m.headingShown && m.count === 2 && m.visible[0] && !m.visible[1], J({ visible: m.visible }));
  await ctx.close();
}
await browser.close(); server.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
