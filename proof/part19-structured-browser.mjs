// proof/part19-structured-browser.mjs
//
// Part 19 — real-browser proof of the Part 14 structured-data sweep.
// Renders every screen Part 14 changed, in headless Chromium, at 360px and 1366px, in the light
// and dark themes, and asserts from rendered geometry and computed style (not from jsdom):
//   * the data sits in structured components (stat strip cells, ruled fact rows, tables, pair rows)
//   * no leaf text carries two values run together
//   * no hidden separator leaks into view, no clipped text, no element past the viewport edge,
//     no sideways scroll
//   * in the dark theme the same structure renders and its text keeps >= 4.5:1 contrast
//
// Run (from the repo root; needs playwright-core and a Chromium build, see the audit rig):
//   AUDIT_RIG=/path/to/audit-v2/rig node proof/part19-structured-browser.mjs [gbesebook|classregister]
// AUDIT_RIG holds lib.mjs (static server + launcher); ../seeds/classregister-rich.json is the
// ClassRegister seed. The GbeseBook seed is generated below. Exit code 0 only when every check passes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp, BASE } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const SHOTS = process.env.PROOF_SHOTS || path.join(os.tmpdir(), 'part19-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const only = process.argv[2];

let passed = 0, failed = 0;
const fails = [];
function report(name, ok, detail = '') {
  if (ok) passed++; else { failed++; fails.push(name + (detail ? ' — ' + detail : '')); }
  if (!ok || process.env.VERBOSE) console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

// ---------- seeds ----------
function gbeseSeed() {
  const d = (n) => { const t = new Date(); t.setDate(t.getDate() - n); return t.toISOString().slice(0, 10); };
  const customers = [
    { id: 1, firstName: 'Adaeze', lastName: 'Okonkwo-Martins', phone: '08030000001', email: 'ada@example.com', notes: 'Pays on Fridays and prefers WhatsApp reminders' },
    { id: 2, firstName: 'Bola', lastName: 'Ahmed', phone: '08040000002', email: '', notes: '' },
    { id: 3, firstName: 'Chidi', lastName: 'Eze', phone: '08050000003', email: '', notes: '' },
    { id: 4, firstName: 'Ngozi', lastName: 'Adebimpe-Ogunlesi', phone: '08060000004', email: '', notes: '' },
  ];
  const e = [];
  let id = 1;
  const add = (o) => e.push({ id: id++, ...o });
  add({ customer: 1, kind: 'credit', item: 'Cement (50kg bag, Dangote)', quantity: 100, unitPrice: 27000, amount: 2700000, date: d(30), orderId: 'o1', orderNo: 1 });
  add({ customer: 1, kind: 'credit', item: 'Iron rods 12mm', quantity: 40, unitPrice: 18500, amount: 740000, date: d(30), orderId: 'o1', orderNo: 1 });
  add({ customer: 1, kind: 'payment', amount: 500000, date: d(30), orderId: 'o1', orderNo: 1 });
  add({ customer: 2, kind: 'credit', item: 'Oil', quantity: 1, unitPrice: 2500, amount: 2500, date: d(0) });
  add({ customer: 3, kind: 'payment', amount: 150000, date: d(0), orderId: 'o3', orderNo: 1 });
  add({ customer: 3, kind: 'credit', item: 'Rice', quantity: 2, unitPrice: 5000, amount: 10000, date: d(6), orderId: 'o4', orderNo: 2 });
  return { app: 'GbeseBook', version: 1, exportedAt: new Date().toISOString(),
    profile: { ownerName: 'Ngozi Eze', shopName: 'Ngozi Building Supplies', businessType: 'Provisions', shopAddress: '12 Market Road, Onitsha', businessPhone: '08011112222', currency: 'NGN' },
    data: { Customer: customers, Entry: e } };
}

// ---------- in-page measurement ----------
const MEASURE = `(() => {
  const vw = innerWidth;
  const view = document.getElementById('view');
  const visible = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
  const ALLOWED = '.sk-entry-date, .sk-sep, table, .sk-print-doc, script, style, .sk-pd-foot, .sk-term-banner, .sk-setup-note, button, .sk-letterhead, .sk-print-title, .sk-profile-subline, .sk-doc-subline';
  const out = { runon: [], clipped: [], past: [], sep: [], lowContrast: [], sideways: document.documentElement.scrollWidth > vw + 1, docW: document.documentElement.scrollWidth, vw };
  const pc = (s) => { const m = s.match(/[\\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const bgOf = (el) => { let n = el; while (n) { if (getComputedStyle(n).backgroundImage !== 'none') return null; const c = pc(getComputedStyle(n).backgroundColor); if (c.a > 0.95) return c; n = n.parentElement; } return { r: 255, g: 255, b: 255, a: 1 }; };
  const contrast = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
  out.bodyLum = lum(bgOf(document.body) || { r: 255, g: 255, b: 255 });
  out.theme = document.documentElement.getAttribute('data-theme');
  const scope = [view, document.querySelector('.app-header')].filter(Boolean);
  for (const root of scope) for (const e of root.querySelectorAll('*')) {
    if (!visible(e)) continue;
    if (e.closest('.sk-slimbar, [aria-hidden="true"]') && !e.closest('#view')) continue;
    const leaf = e.children.length === 0;
    const t = e.textContent.trim();
    if (leaf && t && !e.closest(ALLOWED) && e.closest('#view')) {
      const pairs = (t.match(/[A-Za-z][A-Za-z ]*: \\S/g) || []).length >= 2;
      if (/ · /.test(t) || pairs) out.runon.push(t.slice(0, 70));
    }
    if (e.classList.contains('sk-sep')) { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); if (cs.display !== 'none' && r.width > 1 && cs.clip === 'auto') out.sep.push(t); }
    const cs = getComputedStyle(e);
    if (leaf && t && (cs.overflow !== 'visible' || cs.textOverflow === 'ellipsis') && (e.scrollWidth > e.clientWidth + 1) && !e.closest('table') && e.closest('#view')) out.clipped.push(e.className + ':' + t.slice(0, 40) + ' ' + e.scrollWidth + '>' + e.clientWidth);
    let scroller = false; for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) { const o = getComputedStyle(n).overflowX; if (o === 'auto' || o === 'scroll') { scroller = true; break; } }
    const r = e.getBoundingClientRect();
    if (!scroller && (r.right > vw + 1 || r.left < -1) && !e.closest('.sk-print-doc')) out.past.push((e.className || e.tagName) + ' ' + Math.round(r.left) + '..' + Math.round(r.right) + ':' + t.slice(0, 30));
    if (leaf && t && e.closest('#view') && !e.closest('.sk-sep')) {
      const cc = pc(cs.color); const bg = bgOf(e); const fs = parseFloat(cs.fontSize);
      // WCAG large text (>= 24px, or >= 18.66px bold) needs 3:1; everything else 4.5:1. A gradient surface (filled buttons) is not sampled here.
      const need = (fs >= 24 || (fs >= 18.66 && parseInt(cs.fontWeight, 10) >= 700)) ? 3 : 4.5;
      const k = bg ? contrast(cc, bg) : 21;
      if (k < need && cs.opacity !== '0') out.lowContrast.push(e.className + ':' + t.slice(0, 30) + ' ' + k.toFixed(2));
    }
  }
  out.scrollers = [...view.querySelectorAll('*')].filter(e => { const o = getComputedStyle(e).overflowX; return (o === 'auto' || o === 'scroll') && e.scrollWidth > e.clientWidth + 1 && visible(e) && !e.classList.contains('sk-gt-scroll'); }).map(e => e.className + ' ' + e.scrollWidth + '>' + e.clientWidth);
  return out;
})()`;

const STRIP = `(sel) => [...document.querySelectorAll(sel)].map(strip => {
  const sr = strip.getBoundingClientRect();
  const cells = [...strip.querySelectorAll('.sk-stat')].map(c => {
    const r = c.getBoundingClientRect(); const l = c.querySelector('.sk-stat__label'), v = c.querySelector('.sk-stat__value');
    const lr = l && l.getBoundingClientRect(), vr = v && v.getBoundingClientRect();
    return { inside: r.left >= sr.left - 1 && r.right <= sr.right + 1 && r.width > 40, labelAbove: !!(lr && vr && lr.bottom <= vr.top + 1), valueWhole: !!(v && v.scrollWidth <= v.clientWidth + 1), text: c.textContent.trim().slice(0, 40) };
  });
  return { n: cells.length, ok: cells.length > 0 && cells.every(c => c.inside && c.labelAbove && c.valueWhole), bad: cells.filter(c => !(c.inside && c.labelAbove && c.valueWhole)).map(c => c.text), within: sr.right <= innerWidth + 1 && sr.left >= -1 };
})`;
const FACTS = `(root) => [...document.querySelectorAll(root + ' .sk-fact')].map(f => {
  const fr = f.getBoundingClientRect(); const l = f.querySelector('.sk-fact__label'), v = f.querySelector('.sk-fact__value');
  const lr = l.getBoundingClientRect(); const vr = v && v.getBoundingClientRect();
  const sideBySide = !v || vr.left >= lr.right - 1 || vr.top >= lr.bottom - 1;
  return { ok: sideBySide && lr.left >= fr.left - 1 && (!vr || vr.right <= fr.right + 1) && fr.right <= innerWidth + 1, text: f.textContent.trim().slice(0, 50) };
})`;

// ---------- harness ----------
const server = await startServer();
const browser = await launch();

async function session(app, vp, theme, seedFile) {
  const ctx = await browser.newContext({
    viewport: { width: vp, height: vp < 600 ? 740 : 900 }, deviceScaleFactor: 1,
    isMobile: vp < 600, hasTouch: vp < 600, serviceWorkers: 'block', colorScheme: theme === 'dark' ? 'dark' : 'light',
  });
  await ctx.addInitScript(([a, th]) => { try { localStorage.setItem(`skelekit-${a}-theme`, th); } catch (_) {} }, [app, theme]);
  const page = await openApp(ctx, `/apps/${app}/`);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await page.waitForTimeout(400); }
  await page.locator('.app-header__disc').first().click(); await page.waitForTimeout(350);
  await page.getByText('Settings', { exact: true }).first().click(); await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(seedFile); await page.waitForTimeout(app === 'classregister' ? 6000 : 1800);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForSelector('.sk-home-pivot'); await page.waitForTimeout(900);
  return { ctx, page, errs };
}

const sleep = (p, ms = 450) => p.waitForTimeout(ms);
async function goHome(page) {
  for (let i = 0; i < 6; i++) {
    if (await page.locator('#view .sk-home').count()) break;
    const b = page.locator('#view button', { hasText: /^← (Home|Back)$/ }).first();
    if (!(await b.count())) break; await b.click(); await sleep(page, 250);
  }
  await page.waitForSelector('#view .sk-home');
}
async function pivot(page, label) { await goHome(page); await page.locator('.sk-home-pivot', { hasText: label }).first().click(); await sleep(page, 650); }
async function discRow(page, label) { await goHome(page); await page.locator('.app-header__disc').first().click(); await sleep(page, 150); await page.locator('.sk-disc-menu__row', { hasText: label }).first().click(); await sleep(page, 600); }
const btn = (page, text) => page.locator('#view button', { hasText: new RegExp('^\\s*' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$') }).first();

// One screen: generic geometry/structure checks + app-specific expectations via `extra(page)`.
async function check(page, ctxName, screen, extra) {
  await sleep(page, 200);
  const tag = `${ctxName} | ${screen}`;
  const m = await page.evaluate(MEASURE);
  report(`${tag}: no run-on text`, m.runon.length === 0, m.runon.join(' | '));
  report(`${tag}: hidden separators do not show`, m.sep.length === 0, m.sep.join(' | '));
  report(`${tag}: no sideways scroll (document ${m.docW} <= viewport ${m.vw})`, !m.sideways);
  report(`${tag}: nothing past the viewport edge`, m.past.length === 0, m.past.slice(0, 4).join(' | '));
  report(`${tag}: no clipped text`, m.clipped.length === 0, m.clipped.slice(0, 4).join(' | '));
  report(`${tag}: no inner scroller wider than its box`, m.scrollers.length === 0, m.scrollers.slice(0, 3).join(' | '));
  if (ctxName.includes('dark')) {
    report(`${tag}: dark theme applied`, m.theme === 'dark' && m.bodyLum < 0.2, `theme=${m.theme} lum=${m.bodyLum.toFixed(3)}`);
  } else report(`${tag}: light theme applied`, m.bodyLum > 0.5, `lum=${m.bodyLum.toFixed(3)}`);
  report(`${tag}: text contrast >= 4.5:1`, m.lowContrast.length === 0, m.lowContrast.slice(0, 5).join(' | '));
  if (extra) await extra(tag);
  if (process.env.PROOF_SHOT_ALL) await page.screenshot({ path: path.join(SHOTS, (tag).replace(/[^a-z0-9]+/gi, '_') + '.png') });
}
// Structure helpers
async function strips(page, tag, sel, expectCells, label) {
  const r = await page.evaluate(`(${STRIP})(${JSON.stringify(sel)})`);
  const s = r[0];
  report(`${tag}: ${label} is a stat strip of ${expectCells} cells, label over value, inside the panel`, !!s && s.n === expectCells && s.ok && s.within, JSON.stringify(r));
}
async function facts(page, tag, root, min, label) {
  const r = await page.evaluate(`(${FACTS})(${JSON.stringify(root)})`);
  report(`${tag}: ${label} are ${min}+ ruled fact rows, label and value whole inside the row`, r.length >= min && r.every(x => x.ok), `${r.length} rows ` + r.filter(x => !x.ok).map(x => x.text).join(' | '));
}
async function count(page, sel) { return page.locator(sel).count(); }
async function tableOk(page, tag, label) {
  const info = await page.evaluate(() => {
    const t = [...document.querySelectorAll('#view table')].find(x => !x.closest('.sk-print-doc') && x.getBoundingClientRect().width > 0);
    const ledger = !!document.querySelector('#view .sk-stacked, #view [data-stacked], #view .sk-gt--stacked');
    if (!t) return { found: false, ledger };
    // A wide grid scrolls inside its own bordered wrapper (.sk-gt-scroll); the wrapper, not the grid, must sit inside the viewport.
    const box = t.closest('.sk-gt-scroll') || t;
    const r = box.getBoundingClientRect();
    return { found: true, ledger, wrapped: box !== t, right: r.right, left: r.left, w: innerWidth, rows: t.querySelectorAll('tbody tr').length, th: t.querySelectorAll('thead th').length };
  });
  report(`${tag}: ${label} renders as a real table inside the viewport`, info.found && info.right <= info.w + 1 && info.left >= -1 && info.rows > 0, JSON.stringify(info));
}

// ---------- GbeseBook ----------
async function gbese(vp, theme) {
  const name = `GbeseBook ${vp}px ${theme}`;
  const seedFile = path.join(os.tmpdir(), 'part19-gbesebook-seed.json');
  fs.writeFileSync(seedFile, JSON.stringify(gbeseSeed()));
  const { ctx, page, errs } = await session('gbesebook', vp, theme, seedFile);
  await check(page, name, 'Home', async (tag) => {
    report(`${tag}: stats sit in one panel of cells`, (await count(page, '.sk-home-stat')) >= 2);
  });
  await discRow(page, 'Profile'); await check(page, name, 'Profile');
  await discRow(page, 'Settings'); await check(page, name, 'Settings');
  await pivot(page, 'Customers');
  await check(page, name, 'Customers list', (tag) => strips(page, tag, '.sk-list-summary .sk-stats', 3, 'customers summary'));
  const row = page.locator('#view .sk-list-row', { hasText: 'Adaeze' }).first();
  await row.locator('div').first().click(); await sleep(page, 400);
  await check(page, name, 'Customers list, row expanded', async (tag) => {
    await facts(page, tag, '#view .sk-list-row .sk-facts', 7, 'customer profile facts');
  });
  await row.locator('.sk-row-open').click(); await page.waitForSelector('h1.detail-name'); await sleep(page, 500);
  await check(page, name, 'Customer detail', async (tag) => {
    await strips(page, tag, '#view .sk-list-summary .sk-stats', 3, 'entries summary');
    report(`${tag}: entries render as order cards or rows`, (await count(page, '#view .sk-order-card, #view .sk-entry-card, #view .sk-list-row')) > 0);
  });
  // an order card expanded: fact rows inside an entry
  const card = page.locator('#view .sk-order-card, #view .sk-entry-card').first();
  if (await card.count()) { await card.click().catch(() => {}); await sleep(page, 350); await check(page, name, 'Customer detail, order opened'); }
  await btn(page, 'Add Entries').click(); await sleep(page, 700);
  await check(page, name, 'Add Entries form');
  await goHome(page);
  // Statement
  await pivot(page, 'Customers');
  const r2 = page.locator('#view .sk-list-row', { hasText: 'Adaeze' }).first();
  await r2.locator('div').first().click(); await sleep(page, 300); await r2.locator('.sk-row-open').click(); await page.waitForSelector('h1.detail-name');
  await btn(page, 'Statement').click(); await page.waitForSelector('#view .statement-head'); await sleep(page, 600);
  await check(page, name, 'Statement (in-app)', async (tag) => {
    const meta = await page.locator('#view .statement-head__meta').allTextContents();
    report(`${tag}: letterhead gives Customer and Date as separate lines`, meta.some(m => m.trim().startsWith('Customer: ')) && meta.some(m => /^Date: \d{1,2} \w{3} \d{4}$/.test(m.trim())), meta.join(' | '));
    await tableOk(page, tag, 'statement figures');
  });
  await pivot(page, 'Entries');
  await check(page, name, 'Entries', async (tag) => {
    await strips(page, tag, '#view .sk-list-summary .sk-stats', 3, 'entries summary');
  });
  const oil = page.locator('#view .sk-list-row', { hasText: 'Oil' }).first();
  if (await oil.count()) {
    await oil.locator('div').first().click(); await sleep(page, 350);
    await check(page, name, 'Entries, row expanded', (tag) => facts(page, tag, '#view .sk-list-row .sk-facts', 3, 'entry facts'));
  } else report(`${name} | Entries, row expanded: single entry row present`, false, 'no Oil row');
  await pivot(page, 'Who Owes Me');
  await check(page, name, 'Who Owes Me', async (tag) => {
    await strips(page, tag, '#view .sk-section-total .sk-stats', 1, 'section total');
    const subs = await page.locator('#view .balance-card__sub').allTextContents();
    report(`${tag}: owing cards give "Owing since" and the days on separate lines`, subs.some(t => t.startsWith('Owing since')) && subs.some(t => /day/.test(t) && !t.includes('·')), subs.join(' | '));
  });
  await pivot(page, 'Reports');
  await check(page, name, 'Reports');
  await pivot(page, 'History');
  await check(page, name, 'History', async (tag) => {
    const n = await page.locator('#view .sk-stats .sk-stat').count();
    report(`${tag}: period and totals are stat cells`, n >= 3, String(n));
    const r = await page.evaluate(`(${STRIP})('#view .sk-stats')`);
    report(`${tag}: every History strip lays out cleanly`, r.length > 0 && r.every(s => s.ok && s.within), JSON.stringify(r));
  });
  await pivot(page, 'Record Payment');
  await check(page, name, 'Record Payment form');
  report(`${name}: no page errors`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}

// ---------- ClassRegister ----------
async function classreg(vp, theme) {
  const name = `ClassRegister ${vp}px ${theme}`;
  const { ctx, page, errs } = await session('classregister', vp, theme, path.join(SEEDS, 'classregister-rich.json'));
  await check(page, name, 'Home');
  await discRow(page, 'Profile'); await check(page, name, 'Profile');
  await discRow(page, 'Settings');
  await check(page, name, 'Settings (session, marks setup, grade bands)', (tag) => facts(page, tag, '#view .sk-settings .sk-facts, #view .sk-facts', 2, 'current session and term'));
  await pivot(page, 'Students');
  await check(page, name, 'Students list', (tag) => strips(page, tag, '#view .sk-list-summary .sk-stats', 3, 'students summary'));
  const row = page.locator('#view .sk-list-row').nth(0);
  await row.locator('div').first().click(); await sleep(page, 400);
  await check(page, name, 'Students list, row expanded', (tag) => facts(page, tag, '#view .sk-list-row .sk-facts', 4, 'student profile facts'));
  await row.locator('.sk-row-open').click(); await page.waitForSelector('h1.detail-name'); await sleep(page, 700);
  await check(page, name, 'Student detail', async (tag) => {
    const metas = await page.locator('#view .detail-meta').allTextContents();
    report(`${tag}: each header fact has its own line`, metas.length >= 2 && metas.every(m => !m.includes(' · ')), metas.join(' | '));
    const pairs = await page.evaluate(() => [...document.querySelectorAll('#view .sk-pair-row')].map(r => { const a = r.children[0].getBoundingClientRect(), b = r.children[1].getBoundingClientRect(), rr = r.getBoundingClientRect(); return r.children.length === 2 && b.left >= a.right - 1 && rr.right <= innerWidth + 1; }));
    report(`${tag}: attendance records are two-cell rows, date left and status right`, pairs.length >= 1 && pairs.every(Boolean), String(pairs.length));
    const titles = await page.locator('#view .sk-row-title').allTextContents();
    report(`${tag}: score rows keep assessment and subject on separate lines`, titles.length > 0 && titles.every(t => !t.includes('·')), titles.slice(0, 3).join(' | '));
    await tableOk(page, tag, 'grades');
  });
  await pivot(page, 'Subjects');
  await check(page, name, 'Subjects list', async (tag) => { report(`${tag}: summary is a stat cell`, (await count(page, '#view .sk-list-summary .sk-stat')) === 1); });
  await pivot(page, 'Attendance');
  await check(page, name, 'Attendance', (tag) => strips(page, tag, '#view .sk-list-summary .sk-stats', 3, 'present/absent/unmarked counts'));
  await pivot(page, 'Scores');
  await check(page, name, 'Scores list', async (tag) => {
    const t = await page.locator('#view .sk-row-title').allTextContents();
    report(`${tag}: name, assessment, subject are separate lines`, t.every(x => !x.includes('·')), t.slice(0, 3).join(' | '));
  });
  await btn(page, 'Add Scores').click(); await sleep(page, 800);
  await check(page, name, 'Add Scores flow');
  await pivot(page, 'Reports');
  await check(page, name, 'Summary (class and attendance)', (tag) => tableOk(page, tag, 'summary figures'));
  await pivot(page, 'Scores');
  await btn(page, 'Class Report').click(); await sleep(page, 900);
  await check(page, name, 'Class Report', (tag) => tableOk(page, tag, 'class report'));
  await pivot(page, 'Scores');
  const sess = page.locator('#view button', { hasText: /Term ·/ }).first();
  if (await sess.count()) {
    await sess.click(); await sleep(page, 500);
    const w = btn(page, 'Whole Session Report');
    if (await w.count()) { await w.click(); await sleep(page, 900); await check(page, name, 'Whole Session Report', (tag) => tableOk(page, tag, 'whole session report')); }
    else report(`${name} | Whole Session Report: reachable`, false);
  } else report(`${name} | Whole Session Report: term switcher present`, false);
  await pivot(page, 'Students');
  const r2 = page.locator('#view .sk-list-row').nth(0);
  await r2.locator('div').first().click(); await sleep(page, 300); await r2.locator('.sk-row-open').click(); await page.waitForSelector('h1.detail-name');
  await btn(page, 'View Report').click(); await sleep(page, 900);
  await check(page, name, 'Student report', (tag) => tableOk(page, tag, 'student report'));
  report(`${name}: no page errors`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}

try {
  for (const vp of [360, 1366]) for (const theme of ['light', 'dark']) {
    if (!only || only === 'gbesebook') await gbese(vp, theme);
    if (!only || only === 'classregister') await classreg(vp, theme);
  }
} catch (e) { failed++; fails.push('rig error: ' + (e && e.stack || e)); console.error(e); }
await browser.close(); server.close();
console.log(`\n${failed ? 'FAIL' : 'PASS'} part19 structured browser proof: ${passed} passed, ${failed} failed`);
if (failed) console.log(fails.slice(0, 80).join('\n'));
process.exit(failed ? 1 : 0);
