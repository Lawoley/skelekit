// proof/part20-hero-detail.mjs
//
// Part 20 hero detail — real-browser proof (360px) that the ClassRegister hero carries the
// Attendance Rate block and the term attendance line, with no absent figure anywhere in the hero,
// and that the pinned slim bar and GbeseBook's hero are unchanged.
//
// Scenarios (3 students; registers are seeded by restoring a backup file):
//   A  today 3 of 3 present, one earlier register 3 of 3      -> "3 of 3 present", Attendance Rate 100%, "This term: 100%"
//   B  today 2 present + 1 absent, same earlier register       -> "2 of 3 present", 67%, "This term: 83%" (5 of 6)
//   C  today's register cleared, earlier register kept        -> "Not marked yet", no rate block, term line still shows
//   D  no register saved at all                               -> "Not marked yet", no term line
// Always: no absent wording or count in the hero; the pinned bar shows only the headline figure
// ("3 of 3 present" over "Today's Attendance") and "3" over "Students", and never the rate.
// GbeseBook: its hero is the same three-line shape as before (Total Outstanding + Customer Advances).
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig node proof/part20-hero-detail.mjs
// PROOF_SHOTS sets the screenshot folder. Exit code 0 only when every check passes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SHOTS = process.env.PROOF_SHOTS || path.join(os.tmpdir(), 'part20-hero-shots');
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const today = new Date().toISOString().slice(0, 10);
const earlier = '2026-11-02';
const pupils = [[1, 'Ada', 'One', 'female'], [2, 'Bola', 'Two', 'male'], [3, 'Chi', 'Three', 'female']]
  .map(([id, f, l, g]) => ({ id, firstName: f, lastName: l, gender: g, admissionNo: 'A/' + id, email: '' }));
const att = (rows) => rows.map(([pupil, date, status], i) => ({ id: i + 1, pupil, date, status }));
const book = (Attendance) => ({
  app: 'ClassRegister', version: 1, exportedAt: new Date().toISOString(),
  profile: { teacherName: 'Mrs Test', schoolName: 'Test School', className: 'JSS 2', classArm: 'A', session: '2026/2027', term: 'First' },
  data: { Pupil: pupils, Subject: [{ id: 1, name: 'Maths' }], Attendance, Score: [] },
});
const early = [[1, earlier, 'present'], [2, earlier, 'present'], [3, earlier, 'present']];
const scenarios = {
  A: book(att([...early, [1, today, 'present'], [2, today, 'present'], [3, today, 'present']])),
  B: book(att([...early, [1, today, 'present'], [2, today, 'present'], [3, today, 'absent']])),
  C: book(att(early)),
  D: book([]),
};

const MEASURE = `(() => {
  const hero = document.querySelector('.app-header');
  const slot = document.querySelector('.app-hero__headline');
  const R = (e) => e.getBoundingClientRect();
  const bar = document.querySelector('.app-slimbar');
  const hr = R(hero);
  const inside = [...slot.querySelectorAll('*')].every((e) => { const r = R(e); return r.right <= hr.right + 0.5 && r.left >= hr.left - 0.5; });
  return {
    heroText: hero.innerText.replace(/\\s+/g, ' ').trim(),
    slotUnits: [...slot.querySelectorAll('.app-hero__unit')].map((u) => u.textContent.replace(/\\s+/g, ' ').trim()),
    note: (slot.querySelector('.app-hero__note') || {}).textContent || null,
    sub: (slot.querySelector('.app-hero__headline-sub') || {}).textContent || null,
    identity: (hero.querySelector('.app-hero__subline') || {}).textContent || null,
    clip: [...slot.querySelectorAll('*')].some((e) => e.scrollWidth > e.clientWidth + 0.5),
    inside, docOverflow: document.documentElement.scrollWidth > innerWidth,
    barFigures: [...bar.querySelectorAll('.app-slimbar__figure')].map((f) => ({ v: f.querySelector('.app-slimbar__value').textContent.trim(), l: (f.querySelector('.app-slimbar__label') || {}).textContent.trim() })),
  };
})()`;

async function restore(browser, appPath, file, theme) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', colorScheme: theme || 'light' });
  const page = await openApp(ctx, appPath);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await page.waitForTimeout(400); }
  await page.locator('.app-header__disc').first().click(); await page.waitForTimeout(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(file); await page.waitForTimeout(2500);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-panel'); await page.waitForTimeout(900);
  return { ctx, page };
}

const server = await startServer();
const browser = await launch();
for (const [key, data] of Object.entries(scenarios)) {
  const file = path.join(os.tmpdir(), `p20h-${key}.json`);
  fs.writeFileSync(file, JSON.stringify(data));
  const { ctx, page } = await restore(browser, '/apps/classregister/', file);
  const m = await page.evaluate(MEASURE);
  console.log('   ', key, JSON.stringify({ units: m.slotUnits, note: m.note, sub: m.sub, identity: m.identity, bar: m.barFigures }));
  const t = `ClassRegister ${key}`;
  const hero = m.heroText;
  report(`${t}: no absent wording or count anywhere in the hero`, !/absent/i.test(hero));
  report(`${t}: nothing in the hero clips or leaves it; no sideways scroll`, !m.clip && m.inside && !m.docOverflow);
  report(`${t}: the profile identity line is kept and carries no rate`, /JSS 2A/.test(m.identity || hero) && !/%/.test(m.identity || ''), m.identity || '');
  if (key === 'A') {
    report('A: headline reads "3 of 3 present"', /3 of 3 present/.test(m.slotUnits[0]), m.slotUnits[0]);
    report('A: Attendance Rate block reads 100%', m.slotUnits.some((u) => /^Attendance Rate\s*100%$/i.test(u)), m.slotUnits.join(' | '));
    report('A: term line reads "This term: 100%"', m.note === 'This term: 100%', m.note);
    report('A: no "unmarked" sub-line when all three are marked', m.sub === null);
  }
  if (key === 'B') {
    report('B: headline reads "2 of 3 present"', /2 of 3 present/.test(m.slotUnits[0]), m.slotUnits[0]);
    report('B: Attendance Rate block reads 67%', m.slotUnits.some((u) => /^Attendance Rate\s*67%$/i.test(u)), m.slotUnits.join(' | '));
    report('B: term line is the running term rate over all saved registers, 83% (5 of 6)', m.note === 'This term: 83%', m.note);
  }
  if (key === 'C') {
    report('C: headline reads "Not marked yet", with no Attendance Rate block', /Not marked yet/.test(m.slotUnits[0]) && m.slotUnits.length === 1, m.slotUnits.join(' | '));
    report('C: term line still shows ("This term: 100%")', m.note === 'This term: 100%', m.note);
  }
  if (key === 'D') {
    report('D: "Not marked yet" and no term line when no register is saved', /Not marked yet/.test(m.slotUnits[0]) && m.note === null, m.slotUnits.join(' | ') + ' / ' + m.note);
  }
  // Pinned slim bar: scroll the hero away and read the bar.
  await page.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; scrollTo(0, 2000); });
  await page.waitForTimeout(500);
  const bar = await page.evaluate(() => { const b = document.querySelector('.app-slimbar'); return { top: Math.round(b.getBoundingClientRect().top), text: b.innerText.replace(/\s+/g, ' ').trim() }; });
  report(`${t}: pinned bar sits at the top and never carries the rate or an absent figure`, bar.top === 0 && !/Attendance Rate|%|absent/i.test(bar.text), JSON.stringify(bar));
  const figs = m.barFigures.map((f) => f.v + ' over ' + f.l);
  if (key === 'A') report('A: bar shows "3 of 3 present" over "Today\'s Attendance" and "3" over "Students"', figs.join(' | ') === "3 of 3 present over Today's Attendance | 3 over Students", figs.join(' | '));
  if (key === 'B') report('B: bar shows "2 of 3 present" over "Today\'s Attendance" and "3" over "Students"', figs.join(' | ') === "2 of 3 present over Today's Attendance | 3 over Students", figs.join(' | '));
  if (key === 'C' || key === 'D') report(`${key}: bar keeps its words ("Not marked" over "Today's Attendance") and "3" over "Students"`, figs.join(' | ') === "Not marked over Today's Attendance | 3 over Students", figs.join(' | '));
  await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(500);
  await page.locator('.app-header').screenshot({ path: path.join(SHOTS, `classregister-hero-${key}-360.png`) });
  if (key === 'A' || key === 'B') {
    // The same hero in dark.
    await page.evaluate(() => { localStorage.setItem('skelekit-classregister-theme', 'dark'); });
    await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-panel'); await page.waitForTimeout(700);
    await page.locator('.app-header').screenshot({ path: path.join(SHOTS, `classregister-hero-${key}-dark-360.png`) });
    const md = await page.evaluate(MEASURE);
    report(`${t} (dark): hero unchanged and nothing clips`, md.heroText === hero && !md.clip && md.inside);
  }
  await ctx.close();
}

// GbeseBook: hero unchanged — Total Outstanding + Customer Advances, no note, no attendance wording.
{
  const iso = (d) => d.toISOString().slice(0, 10);
  const data = { app: 'GbeseBook', version: 1, exportedAt: new Date().toISOString(),
    profile: { ownerName: 'Ada Owner', shopName: 'Martins Stores', currency: 'NGN' },
    data: { Customer: [{ id: 1, firstName: 'Ada', lastName: 'One', phone: '0801', email: '', notes: '' }, { id: 2, firstName: 'Bola', lastName: 'Two', phone: '0802', email: '', notes: '' }],
      Entry: [{ id: 1, customer: 1, kind: 'credit', item: 'Rice', quantity: 1, unitPrice: 4000, amount: 4000, date: iso(new Date()), orderId: 'o1', orderNo: 1 },
        { id: 2, customer: 2, kind: 'payment', item: 'Payment', quantity: 1, unitPrice: 1500, amount: 1500, date: iso(new Date()), orderId: 'o2', orderNo: 1 }] } };
  const file = path.join(os.tmpdir(), 'p20h-gb.json');
  fs.writeFileSync(file, JSON.stringify(data));
  const { ctx, page } = await restore(browser, '/apps/gbesebook/', file);
  const m = await page.evaluate(MEASURE);
  console.log('    GbeseBook', JSON.stringify({ units: m.slotUnits, note: m.note, bar: m.barFigures }));
  report('GbeseBook: hero is Total Outstanding then Customer Advances, nothing else', m.slotUnits.length === 2 && /^Total Outstanding\s*₦\s?4,000\s*1 customer owing$/i.test(m.slotUnits[0]) && /^Customer Advances\s*₦\s?1,500$/i.test(m.slotUnits[1]), m.slotUnits.join(' | '));
  report('GbeseBook: no term line, no attendance wording, no clipping', m.note === null && !/attendance|term/i.test(m.heroText) && !m.clip && m.inside && !m.docOverflow, m.heroText);
  report('GbeseBook: pinned bar is as before (Outstanding ₦4K and Advances ₦1.50K, glance wording)', m.barFigures.map((f) => f.v + ' ' + f.l).join('|') === '₦4K Outstanding|₦1.50K Advances', JSON.stringify(m.barFigures));
  await page.locator('.app-header').screenshot({ path: path.join(SHOTS, 'gbesebook-hero-360.png') });
  await ctx.close();
}
await browser.close(); server.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
