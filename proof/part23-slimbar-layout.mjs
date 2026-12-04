// proof/part23-slimbar-layout.mjs
//
// Part 23 — real-browser proof that the pinned slim bar distributes its contents across its
// full width at every width, in both apps, light and dark, at 360px, 320px and 1280px.
// The bar is pinned by scrolling past the hero and the SETTLED bar is measured after release.
// From rendered boxes it asserts:
//   * every gap between neighbouring sections of a cluster equals the bar's --slim-gap (1px)
//   * no two bar elements overlap (pairwise rectangle intersection)
//   * nothing overflows the bar (every element inside the bar's box, no sideways scroll)
//   * a figure and its name share one edge (left for the first block, right for the last on a
//     phone; right at 1280px)
//   * at 480px and below: two rows. Row 1: name centred on the bar, picture at the row's end,
//     dot beside the picture, all on one centre line. Row 2: figure blocks spread across the full
//     width (first at the left padding, last at the right padding, equal tracks, one gap).
//   * at 1280px: one row; identity cluster (dot, picture, name) at the leading end, figures at the
//     trailing end, the free space between them, one gap inside each cluster
//   * the bar's real height follows --slim-h, and the Part 20 couplings (pull-up margin, snap
//     scroll-margin, view minimum height) follow it
// Supersedes the single-row equal-gap assertions of proof/part19-slimbar-gaps.mjs; the checks that
// remain valid there (shared edge, centring within a row, no overflow) are folded in here.
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig node proof/part23-slimbar-layout.mjs
// PROOF_SHOTS sets the screenshot folder (default proof/part23-shots). Exit code 0 only when every check passes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part23-shots');
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
const tally = {};
function report(tag, name, ok, detail = '') {
  if (ok) passed++; else failed++;
  tally[tag] = tally[tag] || { pass: 0, fail: 0 };
  tally[tag][ok ? 'pass' : 'fail']++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${tag}: ${name}${detail ? ' — ' + detail : ''}`);
}

const today = new Date().toISOString().slice(0, 10);
const cr = JSON.parse(fs.readFileSync(path.join(SEEDS, 'classregister-rich.json'), 'utf8'));
cr.data.Attendance = cr.data.Pupil.map((p, i) => ({ id: i + 1, pupil: p.id, date: today, status: 'present' }));
const crFile = path.join(os.tmpdir(), 'p23-cr.json');
fs.writeFileSync(crFile, JSON.stringify(cr));
const apps = [
  ['gbesebook', path.join(SEEDS, 'gbesebook-p16.json')],
  ['classregister', crFile],
];

const MEASURE = `(() => {
  const bar = document.querySelector('.app-slimbar');
  const cs = getComputedStyle(bar);
  const bb = bar.getBoundingClientRect();
  const R = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; };
  const name = bar.querySelector('.app-slimbar__name');
  const figs = [...bar.querySelectorAll('.app-slimbar__figure')];
  const dot = bar.querySelector('.app-slimbar__dot');
  const disc = bar.querySelector('.app-header__disc');
  const snap = document.querySelector('.app-slimbar-snap');
  const view = document.querySelector('.view');
  const edges = figs.map((f) => [...f.children].map((c) => { const r = c.getBoundingClientRect(); return { l: r.left, r: r.right, cx: r.left + r.width / 2 }; }));
  return {
    gap: parseFloat(cs.getPropertyValue('--slim-gap')), slimH: cs.getPropertyValue('--slim-h') || getComputedStyle(document.documentElement).getPropertyValue('--slim-h'),
    padL: parseFloat(cs.paddingLeft), padR: parseFloat(cs.paddingRight), marginTop: parseFloat(cs.marginTop),
    snapMargin: parseFloat(getComputedStyle(snap).scrollMarginTop), viewMin: parseFloat(getComputedStyle(view).minHeight),
    vh: window.innerHeight,
    bar: { l: bb.left, r: bb.right, t: bb.top, b: bb.bottom, w: bb.width, h: bb.height }, sw: bar.scrollWidth, cw: bar.clientWidth, sh: bar.scrollHeight, ch: bar.clientHeight,
    name: R(name), figs: figs.map(R), dot: R(dot), disc: R(disc), edges,
    nameClip: name.scrollWidth > name.clientWidth + 1, nameTall: name.scrollHeight > name.clientHeight + 2,
    nameText: name.textContent, texts: figs.map((f) => f.textContent), ariaHidden: bar.getAttribute('aria-hidden'), discTab: disc.tabIndex,
    nameAlign: getComputedStyle(name).textAlign,
  };
})()`;

const server = await startServer();
const browser = await launch();
const rows = [];
for (const vw of [360, 320, 1280]) for (const [app, seed] of apps) for (const theme of ['light', 'dark']) {
  const phone = vw <= 480;
  const ctx = await browser.newContext({ viewport: { width: vw, height: phone ? 740 : 800 }, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, theme]);
  const page = await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await page.waitForTimeout(400); }
  await page.locator('.app-header__disc').first().click(); await page.waitForTimeout(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(seed); await page.waitForTimeout(app === 'classregister' ? 4000 : 2000);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-pivot'); await page.waitForTimeout(900);
  const t = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  await page.evaluate(() => window.scrollTo(0, document.querySelector('.app-header').offsetHeight + 120));
  await page.waitForTimeout(900);
  const m = await page.evaluate(MEASURE);
  const tag = `${app} ${vw}px ${theme}`;
  const g = m.gap, near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
  const els = [['name', m.name], ...m.figs.map((f, i) => ['figure' + (i + 1), f]), ['dot', m.dot], ['disc', m.disc]];
  const overlaps = [];
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const a = els[i][1], b = els[j][1];
    if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) overlaps.push(els[i][0] + '×' + els[j][0]);
  }
  const within = els.every(([, r]) => r.l >= m.bar.l - 0.5 && r.r <= m.bar.r + 0.5 && r.t >= m.bar.t - 0.5 && r.b <= m.bar.b + 0.5);
  const expectH = phone ? 100 : 56;

  report(tag, 'theme applied', theme === 'light' ? t !== 'dark' : t === 'dark', `data-theme=${t}`);
  report(tag, 'bar pinned at the top after release', near(m.bar.t, 0), `top=${m.bar.t}`);
  report(tag, `bar height follows --slim-h (${expectH}px) and the Part 20 couplings follow it`,
    near(m.bar.h, expectH) && near(m.marginTop, -expectH) && near(m.snapMargin, -expectH) && near(m.viewMin, m.vh + expectH, 1.5),
    `h=${m.bar.h} margin-top=${m.marginTop} snap=${m.snapMargin} view-min=${m.viewMin} (vh ${m.vh})`);
  report(tag, 'no two bar elements overlap', overlaps.length === 0, overlaps.join(', ') || 'none');
  report(tag, 'nothing overflows the bar', within && m.sw <= m.cw + 1 && !m.nameClip, `scrollWidth ${m.sw} / clientWidth ${m.cw}`);
  report(tag, 'bar stays aria-hidden and the disc out of the tab order', m.ariaHidden === 'true' && m.discTab === -1);
  // A school name of 77 characters can need more lines than the bar holds at 320px even at the smallest step: it then ends in an ellipsis
  // (the full name stays on the hero and the Profile view), as accepted in Part 19. Never cut sideways, never taller than its row.
  report(tag, 'name inside its row, no sideways cut (an over-long name ends in an ellipsis)', !m.nameClip && (phone ? m.name.h <= 46.5 : m.name.h <= m.bar.h), `${m.name.h.toFixed(1)}px tall${m.nameTall ? ', ends in an ellipsis' : ''}`);
  const dotGap = +(m.disc.l - m.dot.r).toFixed(2);
  report(tag, `dot sits beside the picture, ${g}px away`, near(dotGap, g) && near(m.dot.t + m.dot.h / 2, m.disc.t + m.disc.h / 2, 1.5), `gap=${dotGap}`);
  if (app === 'gbesebook') report(tag, "owner's figures shown", m.texts.some((x) => x.includes('2.70M')) && m.texts.some((x) => x.includes('199.75B')), m.texts.join(' | '));
  else report(tag, 'two blocks', m.texts.length === 2, m.texts.join(' | '));

  let summary;
  if (phone) {
    const [f1, f2] = m.figs;
    const rowMid = m.name.t + m.name.h / 2;
    const barMid = (m.bar.l + m.bar.r) / 2;
    report(tag, 'two rows: both figure blocks sit below the name row', f1.t >= Math.max(m.name.b, m.disc.b, m.dot.b) - 0.5 && f2.t >= Math.max(m.name.b, m.disc.b) - 0.5 && m.disc.t >= m.bar.t - 0.5, `name row bottom=${Math.max(m.name.b, m.disc.b).toFixed(1)} figures top=${f1.t.toFixed(1)}`);
    report(tag, 'row 1: name centred on the bar', near(m.name.l + m.name.w / 2, barMid) && m.nameAlign === 'center', `name centre=${(m.name.l + m.name.w / 2).toFixed(1)} bar centre=${barMid.toFixed(1)}`);
    report(tag, "row 1: picture at the row's end", near(m.disc.r, m.bar.r - m.padR), `disc right=${m.disc.r.toFixed(1)} expected=${(m.bar.r - m.padR).toFixed(1)}`);
    report(tag, 'row 1: name, dot and picture on one centre line', [m.disc, m.dot].every((r) => near(r.t + r.h / 2, rowMid, 2)), `name=${rowMid.toFixed(1)} disc=${(m.disc.t + m.disc.h / 2).toFixed(1)} dot=${(m.dot.t + m.dot.h / 2).toFixed(1)}`);
    report(tag, 'row 1: name clear of the picture cluster by at least one gap', m.dot.l - m.name.r >= g - 1 && m.name.l - m.bar.l >= m.padL - 1, `name→dot=${(m.dot.l - m.name.r).toFixed(2)}`);
    report(tag, 'row 2: figures span the full width (first at the left padding, last at the right padding)', near(f1.l, m.bar.l + m.padL) && near(f2.r, m.bar.r - m.padR), `left=${f1.l.toFixed(1)} right=${f2.r.toFixed(1)} bar=${m.bar.l}..${m.bar.r}`);
    const fg = +(f2.l - f1.r).toFixed(2);
    report(tag, `row 2: one even gap (${g}px) between equal tracks`, near(fg, g) && near(f1.w, f2.w), `gap=${fg} widths=${f1.w.toFixed(1)}/${f2.w.toFixed(1)}`);
    const e1 = m.edges[0], e2 = m.edges[m.edges.length - 1];
    report(tag, 'row 2: figure over its name, edges aligned (left edge first block, right edge last block)', e1.every((e) => near(e.l, e1[0].l)) && e2.every((e) => near(e.r, e2[0].r)), JSON.stringify([e1.map((e) => +e.l.toFixed(1)), e2.map((e) => +e.r.toFixed(1))]));
    const fc = [f1, f2].map((f) => f.t + f.h / 2);
    report(tag, 'row 2: figure blocks centred on one line', near(fc[0], fc[1], 1.5), JSON.stringify(fc.map((x) => +x.toFixed(1))));
    summary = { name: m.nameText, dotGap, figGap: fg, nameCentre: +(m.name.l + m.name.w / 2 - barMid).toFixed(2) };
  } else {
    const first = els.map(([, r]) => r.l).reduce((a, b) => Math.min(a, b));
    const last = els.map(([, r]) => r.r).reduce((a, b) => Math.max(a, b));
    const fg = m.figs.length > 1 ? +(m.figs[1].l - m.figs[0].r).toFixed(2) : g;
    const discToName = +(m.name.l - m.disc.r).toFixed(2);
    const mid = m.bar.t + m.bar.h / 2;
    report(tag, 'one row: every element centred on the bar centre line', els.every(([, r]) => near(r.t + r.h / 2, mid, 1.5)), JSON.stringify(els.map(([n, r]) => [n, +(r.t + r.h / 2 - mid).toFixed(1)])));
    report(tag, 'identity cluster at the leading end (dot at the left padding)', near(m.dot.l, m.bar.l + m.padL), `dot left=${m.dot.l.toFixed(1)}`);
    report(tag, 'figures at the trailing end (last block at the right padding)', near(m.figs[m.figs.length - 1].r, m.bar.r - m.padR), `right=${m.figs[m.figs.length - 1].r.toFixed(1)}`);
    report(tag, 'identity then figures: the name sits left of the figures with free space between', m.name.r < m.figs[0].l - 200, `free space=${(m.figs[0].l - m.name.r).toFixed(0)}px`);
    report(tag, `one gap rhythm (${g}px): picture→name and between figure blocks`, near(discToName, g) && near(fg, g), `disc→name=${discToName} figures=${fg}`);
    report(tag, 'figure and its name share one right edge', m.edges.every((e) => e.every((x) => near(x.r, e[0].r))), JSON.stringify(m.edges.map((e) => e.map((x) => +x.r.toFixed(1)))));
    summary = { name: m.nameText, dotGap, discToName, figGap: fg, span: [+first.toFixed(1), +last.toFixed(1)] };
  }
  console.log('   ', JSON.stringify(summary));
  await page.screenshot({ path: path.join(SHOTS, `${app}-${theme}-${vw}.png`), clip: { x: 0, y: 0, width: vw, height: phone ? 120 : 80 } });
  await ctx.close();
}
await browser.close(); server.close();
console.log('\nPer width, app and theme:');
for (const [k, v] of Object.entries(tally)) console.log(`  ${k}: ${v.pass} passed, ${v.fail} failed`);
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
