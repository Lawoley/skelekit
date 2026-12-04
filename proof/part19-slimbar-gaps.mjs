// proof/part19-slimbar-gaps.mjs
//
// SUPERSEDED IN PART (Part 23): the single-row equal-gap assertions below describe the bar's old layout (every section packed
// to the right in one row). The bar now spreads across its full width and takes two rows at 480px and below; those checks are
// carried by proof/part23-slimbar-layout.mjs, which also folds in the still-valid ones (figure and name sharing one edge, centring
// within a row, no overflow). This file is kept as the record of Part 19 and is not expected to pass against the current layout.
//
// Part 19 — real-browser proof that the pinned slim bar's sections are separated by ONE gap,
// in both apps, light and dark, at 360px (and 320px). The bar is pinned by scrolling, then the
// horizontal distance between every pair of neighbouring sections (name, each figure block,
// status dot, picture) is measured from rendered boxes and asserted equal to the bar's --slim-gap
// within a pixel. Also asserts: each figure block's figure and name share one right edge; the name
// is vertically centred on the bar's centre line, as are the figure blocks; the dot sits the gap
// from the picture; nothing overflows the bar.
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig node proof/part19-slimbar-gaps.mjs
// PROOF_SHOTS sets the screenshot folder. Exit code 0 only when every check passes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const SHOTS = process.env.PROOF_SHOTS || path.join(os.tmpdir(), 'part19-shots');
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const today = new Date().toISOString().slice(0, 10);
const cr = JSON.parse(fs.readFileSync(path.join(SEEDS, 'classregister-rich.json'), 'utf8'));
cr.data.Attendance = cr.data.Pupil.map((p, i) => ({ id: i + 1, pupil: p.id, date: today, status: 'present' }));
const crFile = path.join(os.tmpdir(), 'p19-cr.json');
fs.writeFileSync(crFile, JSON.stringify(cr));
const apps = [
  ['gbesebook', path.join(SEEDS, 'gbesebook-p16.json')],
  ['classregister', crFile],
];

const MEASURE = `(() => {
  const bar = document.querySelector('.app-slimbar');
  const bb = bar.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(bar).getPropertyValue('--slim-gap'));
  const R = (e) => e.getBoundingClientRect();
  const name = bar.querySelector('.app-slimbar__name');
  const figs = [...bar.querySelectorAll('.app-slimbar__figure')];
  const dot = bar.querySelector('.app-slimbar__dot');
  const disc = bar.querySelector('.app-header__disc');
  const secs = [['name', name], ...figs.map((f, i) => ['figure' + (i + 1), f]), ['dot', dot], ['disc', disc]];
  const rects = secs.map(([n, e]) => [n, R(e)]);
  const gaps = [];
  for (let i = 1; i < rects.length; i++) gaps.push([rects[i - 1][0] + '→' + rects[i][0], +(rects[i][1].left - rects[i - 1][1].right).toFixed(2)]);
  const mid = bb.top + bb.height / 2;
  const centre = (e) => { const r = R(e); return +(r.top + r.height / 2 - mid).toFixed(2); };
  const edges = figs.map((f) => [...f.children].map((c) => { const r = R(c), cs = getComputedStyle(c); return +(r.right).toFixed(2); }));
  const figRight = figs.map((f) => +R(f).right.toFixed(2));
  return { gap, gaps, top: +bb.top.toFixed(2), width: bb.width, centres: { name: centre(name), figs: figs.map(centre), dot: centre(dot), disc: centre(disc) },
    edges, figRight, nameLines: Math.round(R(name).height / parseFloat(getComputedStyle(name).lineHeight)), nameClip: name.scrollWidth > name.clientWidth + 1, nameFits: R(name).height <= bb.height, ellipsised: name.scrollHeight > name.clientHeight + 2,
    discRight: +R(disc).right.toFixed(2), padRight: parseFloat(getComputedStyle(bar).paddingRight), barRight: bb.right,
    texts: figs.map((f) => f.textContent), name: name.textContent, nameSize: getComputedStyle(name).fontSize };
})()`;

const server = await startServer();
const browser = await launch();
for (const vw of [360, 320]) for (const [app, seed] of apps) for (const theme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: vw, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, theme]);
  const page = await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await page.waitForTimeout(400); }
  await page.locator('.app-header__disc').first().click(); await page.waitForTimeout(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(seed); await page.waitForTimeout(app === 'classregister' ? 4000 : 2000);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-pivot'); await page.waitForTimeout(900);
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', document.documentElement.getAttribute('data-theme') || ''));
  const t = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  await page.evaluate(() => window.scrollTo(0, document.querySelector('.app-header').offsetHeight + 40));
  await page.waitForTimeout(700);
  const m = await page.evaluate(MEASURE);
  const tag = `${app} ${vw}px ${theme}`;
  report(`${tag}: theme applied`, theme === 'light' ? t !== 'dark' : t === 'dark', `data-theme=${t}`);
  report(`${tag}: bar pinned at top`, Math.abs(m.top) < 1, `top=${m.top}`);
  report(`${tag}: every gap equals ${m.gap}px`, m.gaps.length >= 3 && m.gaps.every(([, g]) => Math.abs(g - m.gap) <= 1), JSON.stringify(m.gaps));
  report(`${tag}: figure and its name share one right edge`, m.edges.every((e) => e.every((x, i) => Math.abs(x - e[0]) <= 1)) , JSON.stringify(m.edges));
  const c = [m.centres.name, ...m.centres.figs, m.centres.dot, m.centres.disc];
  report(`${tag}: name, figure blocks, dot and picture centred on the bar's centre line`, c.every((x) => Math.abs(x) <= 1.5), JSON.stringify(m.centres));
  report(`${tag}: picture sits at the bar's right padding`, Math.abs(m.barRight - m.padRight - m.discRight) <= 1);
  // A school name of 77 characters needs more than the bar's three lines at the smallest step: it ends in an ellipsis (the full name stays on the hero and Profile). Never cut mid-word sideways, never taller than the bar.
  report(`${tag}: name inside the bar, no sideways cut`, !m.nameClip && m.nameFits, `${m.nameLines} line(s), ${m.nameSize}${m.ellipsised ? ', ends in an ellipsis' : ''}`);
  if (app === 'gbesebook') report(`${tag}: owner's figures shown`, m.texts.some((x) => x.includes('2.70M')) && m.texts.some((x) => x.includes('199.75B')), m.texts.join(' | '));
  else report(`${tag}: two blocks`, m.texts.length === 2, m.texts.join(' | '));
  console.log('   ', JSON.stringify({ name: m.name, gaps: m.gaps }));
  if (vw === 360) await page.screenshot({ path: path.join(SHOTS, `${app}-${theme}-360.png`), clip: { x: 0, y: 0, width: 360, height: 90 } });
  await ctx.close();
}
await browser.close(); server.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
