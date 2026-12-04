// proof/part20-slimbar-scroll.mjs
//
// Part 20 — real-browser proof that the pinned slim bar stays clean while scrolling and
// after release, in both apps, at 360px. Drives real touch input (CDP touchStart/touchMove/
// touchEnd, plus flings) in headless Chromium, samples the layout at every step, held and
// settled, and asserts from rendered geometry and hit-testing:
//   * no frame shows the hero and the bar visible at the same time
//   * the bar is opaque; every piece of bar text is the topmost thing at its own position
//   * after every release the page rests either at the top (hero shown, bar hidden) or fully
//     collapsed (hero out of view, bar pinned at the top edge): never in between
//   * a short page can still be collapsed (its scroll range reaches the hero's height)
//   * ClassRegister's pinned bar reads "3 of 3 present" over "Today's Attendance" and "3" over "Students"
//
// PROOF_VW sets the width (default 360); PROOF_VH the height (default 740).
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig node proof/part20-slimbar-scroll.mjs [classregister|gbesebook]
// AUDIT_RIG holds lib.mjs (static server + launcher) and ../seeds/*.json. PROOF_SHOTS sets the screenshot folder.
// The ClassRegister seed (3 students, today's attendance 3 of 3, no profile) is generated below.
// Exit code 0 only when every check passes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const SHOTS = process.env.PROOF_SHOTS || path.join(os.tmpdir(), 'part20-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const only = process.argv[2];
const VH = Number(process.env.PROOF_VH || 740);

let passed = 0, failed = 0;
const fails = [];
function report(name, ok, detail = '') {
  if (ok) passed++; else { failed++; fails.push(name + (detail ? ' — ' + detail : '')); }
  if (!ok || process.env.VERBOSE) console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const today = new Date().toISOString().slice(0, 10);
const crSeed = { app: 'ClassRegister', version: 1, exportedAt: new Date().toISOString(), data: {
  Pupil: [['Ada', 'Eze', 'female'], ['Bola', 'Ade', 'male'], ['Chidi', 'Obi', 'male']].map((p, i) => ({ id: i + 1, firstName: p[0], lastName: p[1], gender: p[2], admissionNo: 'A' + i, email: '' })),
  Subject: [], Attendance: [1, 2, 3].map((i) => ({ id: i, pupil: i, date: today, status: 'present' })), Score: [] } };

const server = await startServer();
const browser = await launch();
const sleep = (p, ms) => p.waitForTimeout(ms);

async function session(app, seedFile) {
  const ctx = await browser.newContext({ viewport: { width: Number(process.env.PROOF_VW || 360), height: VH }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await sleep(page, 400); }
  await page.locator('.app-header__disc').first().click(); await sleep(page, 350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(seedFile); await sleep(page, app === 'classregister' ? 4000 : 2000);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-pivot'); await sleep(page, 900);
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp };
}

// In-page sample: scroll offset, hero and bar geometry, bar paint, and whether each piece of bar text is topmost.
const SAMPLE = `(() => {
  const hero = document.querySelector('.app-header'), bar = document.querySelector('.app-slimbar');
  const hb = hero.getBoundingClientRect(), bb = bar.getBoundingClientRect(), cs = getComputedStyle(bar);
  const root = document.scrollingElement;
  const heroBottom = Math.max(0, hb.bottom);
  // Hero text hanging below the hero's own bottom edge, into the bar's visible area (glyph boxes via Range).
  const heroText = [];
  const tw = document.createTreeWalker(hero, NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    if (!n.nodeValue.trim()) continue;
    const el = n.parentElement; const c = getComputedStyle(el);
    if (c.visibility === 'hidden' || c.display === 'none' || el.closest('[hidden], .sk-disc-menu')) continue;
    const rg = document.createRange(); rg.selectNodeContents(n);
    for (const r of rg.getClientRects()) if (r.width > 1 && r.height > 1 && r.bottom > hb.bottom + 1 && r.top < bb.bottom && r.bottom > bb.top) heroText.push(n.nodeValue.trim().slice(0, 24));
  }
  // The bar is "visible" when any part of it is not covered by the hero.
  const barVisible = cs.visibility !== 'hidden' && bb.bottom > Math.max(0, hb.bottom) + 0.5 && bb.top < innerHeight;
  const barShown = barVisible && bb.top <= 0.5; // pinned
  const heroShown = hb.bottom > 0.5;
  const texts = [...bar.querySelectorAll('.app-slimbar__name, .app-slimbar__value, .app-slimbar__label')].filter((e) => e.textContent.trim());
  const covered = [];
  if (barVisible) for (const e of texts) {
    const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (y < Math.max(0, hb.bottom) + 0.5 || y > innerHeight) continue; // under the hero's edge: hidden, not showing through
    const top = document.elementFromPoint(x, y);
    if (!top || !bar.contains(top)) covered.push(e.textContent.trim().slice(0, 30) + ' <- ' + (top ? (top.className || top.tagName) : 'nothing'));
  }
  return { y: Math.round(root.scrollTop * 10) / 10, range: root.scrollHeight - innerHeight, heroBottom: Math.round(hb.bottom * 10) / 10, barTop: Math.round(bb.top * 10) / 10,
    nameBroken: (() => { const n = bar.querySelector('.app-slimbar__name'); return n.scrollWidth > n.clientWidth + 1 ; })(),
    heroShown, barShown, barVisible, heroText, covered, barVis: cs.visibility,
    bg: cs.backgroundColor, bgImg: cs.backgroundImage.slice(0, 40),
    figures: [...bar.querySelectorAll('.app-slimbar__figure')].map((f) => ({ v: f.querySelector('.app-slimbar__value').textContent.trim(), l: (f.querySelector('.app-slimbar__label') || {}).textContent })) };
})()`;
const sample = (page) => page.evaluate(SAMPLE);

async function scrollTop(page) { await page.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; scrollTo(0, 0); }); await sleep(page, 500); await page.evaluate(() => { document.documentElement.style.scrollBehavior = ''; }); }

const touch = (cdp, type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 180, y }] });

// Hold-drag: finger down at y0, move by `total` px (negative = page scrolls down), sampling every step; optional release.
async function drag(page, cdp, tag, total, { step = 12, release = true, shots = [] } = {}, frames) {
  let y = total < 0 ? VH - 120 : 140;
  await touch(cdp, 'touchStart', y);
  let moved = 0;
  while (Math.abs(moved) < Math.abs(total)) {
    const d = Math.sign(total) * Math.min(step, Math.abs(total) - Math.abs(moved));
    y += d; moved += d;
    await touch(cdp, 'touchMove', y); await sleep(page, 40);
    const s = await sample(page); s.tag = `${tag} held ${moved}`; s.state = 'held'; frames.push(s);
    if (shots.includes(Math.abs(moved))) await page.screenshot({ path: path.join(SHOTS, `${tag}-held-${Math.abs(moved)}.png`) });
  }
  await sleep(page, 160);
  if (release) {
    await touch(cdp, 'touchEnd', y); await sleep(page, 1100);
    const s = await sample(page); s.tag = `${tag} settled`; s.state = 'settled'; frames.push(s);
    await page.screenshot({ path: path.join(SHOTS, `${tag}-settled.png`) });
  }
}
async function fling(page, cdp, tag, dist, frames) {
  await cdp.send('Input.synthesizeScrollGesture', { x: 180, y: dist < 0 ? VH - 140 : 200, yDistance: dist, speed: 1500, gestureSourceType: 'touch', preventFling: false });
  await sleep(page, 1300);
  const s = await sample(page); s.tag = `${tag} settled`; s.state = 'settled'; frames.push(s);
  await page.screenshot({ path: path.join(SHOTS, `${tag}-settled.png`) });
}

function judge(label, frames) {
  for (const f of frames) {
    const id = `${label} · ${f.tag} (scrollY ${f.y}, hero bottom ${f.heroBottom}, bar top ${f.barTop})`;
    report(`${id}: no hero text overlaps the bar's visible area`, !(f.barVisible && f.heroText.length), f.heroText.join(' | '));
    report(`${id}: every piece of bar text is topmost`, f.covered.length === 0, f.covered.join('; '));
    if (f.barShown) report(`${id}: the identity line is whole (nothing cut sideways; a very long name ends in its designed three-line ellipsis)`, !f.nameBroken);
    if (f.state === 'settled') {
      const atTop = f.y <= 0.5 && f.heroShown && !f.barVisible;
      const collapsed = !f.heroShown && f.barShown && Math.abs(f.barTop) < 0.5;
      report(`${id}: rests at the top or fully collapsed, never between`, atTop || collapsed);
    }
  }
}

async function run(app, seedFile, label) {
  const { ctx, page, cdp } = await session(app, seedFile);
  const frames = [];
  await scrollTop(page);
  const first = await sample(page);
  report(`${label}: opaque bar paint`, /^rgb\(/.test(first.bg) || /gradient/.test(first.bgImg), `${first.bg} ${first.bgImg}`);
  report(`${label}: at rest the hero is shown and the bar is not`, first.heroShown && !first.barVisible);
  report(`${label}: the page's scroll range reaches the hero's collapse (range ${first.range}, hero ${first.heroBottom})`, first.range >= first.heroBottom - 0.5);
  fs.writeFileSync(path.join(SHOTS, `${label}-start.json`), JSON.stringify(first));
  await page.screenshot({ path: path.join(SHOTS, `${label}-0-rest.png`) });

  // 1. hold-drag all the way down, release; hold-drag all the way back up, release
  await drag(page, cdp, `${label}-1-down-full`, -320, { shots: [60, 120, 180, 240] }, frames);
  await drag(page, cdp, `${label}-2-up-full`, 320, { shots: [60, 120, 200] }, frames);
  // 2. partial drags released in the middle of the hero's band
  for (const n of [30, 70, 110, 150]) {
    await scrollTop(page);
    await drag(page, cdp, `${label}-3-down-${n}-release`, -n, {}, frames);
  }
  // 3. from collapsed, partial drag up and release
  for (const n of [40, 90]) {
    await scrollTop(page);
    await drag(page, cdp, `${label}-4-prep`, -320, {}, []);
    await drag(page, cdp, `${label}-4-up-${n}-release`, n, {}, frames);
  }
  // 4. flings
  await scrollTop(page);
  await fling(page, cdp, `${label}-5-fling-down`, -400, frames);
  await fling(page, cdp, `${label}-5-fling-up`, 400, frames);
  judge(label, frames);
  const pinned = frames.find((f) => f.tag.includes('1-down-full settled'));
  await ctx.close();
  return { frames, pinned };
}

const gbSeed = path.join(SEEDS, 'gbesebook-rich.json');
fs.writeFileSync(path.join(os.tmpdir(), 'p20-cr.json'), JSON.stringify(crSeed));

if (!only || only === 'classregister') {
  const { pinned, frames } = await run('classregister', path.join(os.tmpdir(), 'p20-cr.json'), 'CR');
  const figs = (pinned && pinned.figures) || [];
  report('CR: pinned bar shows "3 of 3 present" over "Today\'s Attendance" first', figs[0] && figs[0].v === '3 of 3 present' && figs[0].l === "Today's Attendance", JSON.stringify(figs));
  report('CR: pinned bar shows "3" over "Students" second', figs[1] && figs[1].v === '3' && figs[1].l === 'Students', JSON.stringify(figs));
  report('CR: exactly two blocks on the bar', figs.length === 2, String(figs.length));
  fs.writeFileSync(path.join(SHOTS, 'CR-frames.json'), JSON.stringify(frames, null, 1));
}
if (!only || only === 'gbesebook') {
  const { frames } = await run('gbesebook', gbSeed, 'GB');
  fs.writeFileSync(path.join(SHOTS, 'GB-frames.json'), JSON.stringify(frames, null, 1));
}

await browser.close(); server.close();
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log(fails.slice(0, 40).join('\n')); process.exit(1); }
