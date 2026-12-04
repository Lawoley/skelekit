// proof/part32-students-not-pupils.mjs
//
// Part 32 — real-browser proof that the internal word for a ClassRegister person never reaches the
// owner's eyes. The kit labels a ref field with its target entity's display title (the schema declares
// the title Student); this script renders every ClassRegister view and print view, every GbeseBook
// view and the showcase homepage in headless Chromium and searches what is RENDERED, never the JSON:
//   * document.body.innerText on screen (what the owner reads)
//   * document.body.innerText under print media (what a printout carries)
//   * the full textContent of the page, hidden print documents included
//   * the owner-facing attributes (aria-label, title, placeholder, alt, option and button labels)
// for /pupil/i. The hit count must be zero everywhere.
// It also proves the specific breach is gone: the attendance summary column heading reads Student,
// the Score and Attendance forms label the picker Student with the placeholder "— select Student —",
// and a validation message that names the field says Student.
// GbeseBook is the control: PROOF_DUMP=<file> writes every rendered view text as JSON, so a baseline
// run against the previous kit (AUDIT_REPO pointing at a checkout of the previous commit) can be
// compared byte for byte with a run on the changed kit.
//
// Run (repo root): AUDIT_RIG=/path/to/audit-v2/rig node proof/part32-students-not-pupils.mjs
// PROOF_SHOTS sets the screenshot folder (default proof/part32-shots). Exit code 0 only when every check passes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RIG = process.env.AUDIT_RIG;
if (!RIG) { console.error('set AUDIT_RIG to the rig folder holding lib.mjs'); process.exit(2); }
const { startServer, launch, openApp } = await import(path.join(RIG, 'lib.mjs'));
const SEEDS = process.env.AUDIT_SEEDS || path.join(RIG, '..', 'seeds');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = process.env.PROOF_SHOTS || path.join(HERE, 'part32-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const DUMP = process.env.PROOF_DUMP || '';
const dump = {};

let passed = 0, failed = 0, hits = 0, viewsRendered = 0;
const tally = {};
function report(tag, name, ok, detail = '') {
  if (ok) passed++; else failed++;
  tally[tag] = tally[tag] || { pass: 0, fail: 0 };
  tally[tag][ok ? 'pass' : 'fail']++;
  if (!ok || process.env.VERBOSE) console.log(`${ok ? 'PASS' : 'FAIL'} ${tag}: ${name}${detail ? ' — ' + detail : ''}`);
}

const today = new Date().toISOString().slice(0, 10);
const cr = JSON.parse(fs.readFileSync(path.join(SEEDS, 'classregister-rich.json'), 'utf8'));
// 3 of 3 present pattern of Part 19, scaled to the seed's students: everyone present today.
cr.data.Attendance = cr.data.Pupil.map((p, i) => ({ id: i + 1, pupil: p.id, date: today, status: 'present' }));
const crFile = path.join(os.tmpdir(), 'p32-cr.json');
fs.writeFileSync(crFile, JSON.stringify(cr));
const firstStudent = cr.data.Pupil.slice().sort((a, b) => String(a.lastName).localeCompare(String(b.lastName)))[0];
const firstName = `${firstStudent.firstName} ${firstStudent.lastName}`;
const gb = JSON.parse(fs.readFileSync(path.join(SEEDS, 'gbesebook-p16.json'), 'utf8'));
const firstCustomer = gb.data.Customer.slice().sort((a, b) => String(a.lastName).localeCompare(String(b.lastName)))[0];
const firstCust = `${firstCustomer.firstName} ${firstCustomer.lastName}`;

// What the page shows: three text views and the owner-facing attributes.
const SCAN = `(() => {
  const strip = (root) => { const c = root.cloneNode(true); c.querySelectorAll('script,style,template').forEach((n) => n.remove()); return c.textContent || ''; };
  const attrs = [];
  document.querySelectorAll('[aria-label],[title],[placeholder],[alt]').forEach((n) => {
    for (const a of ['aria-label', 'title', 'placeholder', 'alt']) { const v = n.getAttribute(a); if (v) attrs.push(v); }
  });
  document.querySelectorAll('option').forEach((o) => attrs.push(o.textContent || ''));
  return { inner: document.body.innerText, full: strip(document.body), attrs: attrs.join('\\n'), title: document.title };
})()`;

async function scan(page, tag, view, { printLetterhead = null } = {}) {
  const screenT = await page.evaluate(SCAN);
  const blank = screenT.inner.trim().length < 40;
  report(tag, `${view}: view rendered (not blank)`, !blank, `${screenT.inner.length} chars`);
  const re = /pupil/i;
  const screenHits = (screenT.inner.match(/pupil/gi) || []).length + (screenT.attrs.match(/pupil/gi) || []).length + (re.test(screenT.title) ? 1 : 0);
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(250);
  const printT = await page.evaluate(SCAN);
  await page.emulateMedia({ media: 'screen' });
  const printHits = (printT.inner.match(/pupil/gi) || []).length;
  const fullHits = (screenT.full.match(/pupil/gi) || []).length;
  hits += screenHits + printHits + fullHits;
  report(tag, `${view}: no "pupil" in rendered screen text or attributes`, screenHits === 0, `hits=${screenHits}`);
  report(tag, `${view}: no "pupil" in print-media text`, printHits === 0, `hits=${printHits}`);
  report(tag, `${view}: no "pupil" anywhere in the page text, hidden print documents included`, fullHits === 0, `hits=${fullHits}`);
  if (printLetterhead) {
    report(tag, `${view}: print document is real (letterhead and generated footer present in print media)`,
      printT.inner.includes(printLetterhead) && /Generated/.test(printT.inner), `${printT.inner.length} print chars`);
  }
  viewsRendered++;
  dump[tag + ' | ' + view] = screenT.inner;
  return screenT;
}
async function shot(page, tag, view) {
  const f = (tag + '-' + view).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+$/, '') + '.png';
  await page.screenshot({ path: path.join(SHOTS, f), fullPage: false });
}

async function view(page, tag, name, fn, opts) {
  try {
    await fn();
    await page.waitForTimeout(700);
    const t = await scan(page, tag, name, opts);
    await shot(page, tag, name);
    return t;
  } catch (e) {
    report(tag, `${name}: view could not be rendered`, false, String(e).split('\n')[0].slice(0, 200));
    return null;
  }
}

async function freshHome(page, sel) {
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.sk-home-pivot');
  await page.waitForTimeout(600);
}
const pivot = (page, label) => page.locator('.sk-home-pivot').filter({ hasText: label }).first().click();
const menu = async (page, label) => {
  await page.locator('.app-header__disc').first().click(); await page.waitForTimeout(300);
  await page.getByText(label, { exact: true }).first().click(); await page.waitForTimeout(500);
};

async function setUp(browser, app, seed, vw, theme) {
  const phone = vw <= 480;
  const ctx = await browser.newContext({ viewport: { width: vw, height: phone ? 740 : 800 }, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, serviceWorkers: 'block' });
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) {} }, [`skelekit-${app}-theme`, theme]);
  const page = await openApp(ctx, `/apps/${app}/`);
  page.on('dialog', (d) => d.accept());
  const skip = page.getByText('Skip for now').first();
  if (await skip.count()) { await skip.click(); await page.waitForTimeout(400); }
  await menu(page, 'Settings');
  await page.waitForSelector('.sk-settings');
  await page.locator('input[type="file"]').first().setInputFiles(seed);
  await page.waitForTimeout(app === 'classregister' ? 4000 : 2500);
  await freshHome(page);
  return { ctx, page };
}

const server = await startServer();
const browser = await launch();
const SCHOOL = (cr.profile && (cr.profile.schoolName || cr.profile.displayName)) || "St. Augustine's";

// ------------------------------- ClassRegister -------------------------------
for (const vw of [360, 1280]) for (const theme of ['light', 'dark']) {
  const tag = `classregister ${vw}px ${theme}`;
  const { ctx, page } = await setUp(browser, 'classregister', crFile, vw, theme);
  const themeNow = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  report(tag, 'theme applied', theme === 'light' ? themeNow !== 'dark' : themeNow === 'dark', `data-theme=${themeNow}`);
  const home = () => freshHome(page);

  await view(page, tag, 'Home', async () => { await home(); });
  await view(page, tag, 'Students list', async () => { await home(); await pivot(page, 'Students'); await page.getByText('Print Class Summary', { exact: true }).first().waitFor(); });
  await view(page, tag, 'Print Class Summary', async () => { await page.getByText('Print Class Summary', { exact: true }).first().waitFor(); }, { printLetterhead: SCHOOL });
  await view(page, tag, 'Student detail', async () => {
    await home(); await pivot(page, 'Students'); await page.waitForTimeout(600);
    await page.getByText(firstName, { exact: false }).first().click(); await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Open', exact: true }).first().click();
    await page.getByText('View Report', { exact: true }).first().waitFor();
  });
  // the student detail view carries the attendance records and the annual report route
  await view(page, tag, 'Student Report', async () => {
    await page.getByText('View Report', { exact: true }).first().click();
    await page.getByText('Print Report', { exact: true }).first().waitFor();
  }, { printLetterhead: SCHOOL });
  await view(page, tag, 'Attendance roster', async () => { await home(); await pivot(page, 'Attendance'); await page.getByText('Print Attendance Summary', { exact: true }).first().waitFor(); });
  await view(page, tag, 'Print Attendance Summary', async () => { await page.getByText('Print Attendance Summary', { exact: true }).first().waitFor(); }, { printLetterhead: SCHOOL });
  await view(page, tag, 'Scores', async () => { await home(); await pivot(page, 'Scores'); await page.getByText('Add Scores', { exact: true }).first().waitFor(); });
  await view(page, tag, 'Scores (Add Scores open)', async () => { await page.getByText('Add Scores', { exact: true }).first().click(); await page.waitForTimeout(500); });
  const sum = await view(page, tag, 'Summary (class summary and attendance summary)', async () => {
    await home(); await pivot(page, 'Reports');
    await page.getByText('Attendance summary', { exact: true }).first().waitFor();
  });
  // the breached table: its column heading must read Student
  try {
    const heads = await page.evaluate(() => [...document.querySelectorAll('th')].map((h) => h.textContent.trim()));
    const ok = heads.includes('Student') && !heads.some((h) => /pupil/i.test(h));
    report(tag, 'attendance summary report heads its person column "Student"', ok, 'th: ' + heads.join(' | ').slice(0, 160));
  } catch (e) { report(tag, 'attendance summary heading read', false, String(e)); }
  await view(page, tag, 'Class Report', async () => {
    await home(); await pivot(page, 'Scores'); await page.getByText('Class Report', { exact: true }).first().click();
    await page.getByText('Print Class Report', { exact: true }).first().waitFor();
  }, { printLetterhead: SCHOOL });
  await view(page, tag, 'Whole Session Report', async () => {
    await home(); await pivot(page, 'Scores');
    await page.getByRole('button', { name: /Term/ }).first().click(); await page.waitForTimeout(500);
    await page.getByText('Whole Session Report', { exact: true }).first().click();
    await page.getByText('Individual annual reports').first().waitFor();
  }, { printLetterhead: SCHOOL });
  await view(page, tag, 'Annual Report', async () => {
    await page.getByText(/— Annual Report$/).first().click();
    await page.getByText('Print Annual Report', { exact: true }).first().waitFor();
  }, { printLetterhead: SCHOOL });
  await view(page, tag, 'Subjects', async () => { await home(); await pivot(page, 'Subjects'); });
  await view(page, tag, 'Settings (marks setup, backup)', async () => { await home(); await menu(page, 'Settings'); await page.waitForSelector('.sk-settings'); });
  await view(page, tag, 'Profile', async () => { await home(); await menu(page, 'Profile'); });
  await view(page, tag, 'Fresh-install setup', async () => {
    const c2 = await browser.newContext({ viewport: { width: vw, height: 740 }, serviceWorkers: 'block' });
    const p2 = await openApp(c2, '/apps/classregister/');
    await p2.getByText('Skip for now').first().waitFor();
    const t = await p2.evaluate(SCAN);
    const n = (t.inner.match(/pupil/gi) || []).length + (t.full.match(/pupil/gi) || []).length + (t.attrs.match(/pupil/gi) || []).length;
    hits += n;
    report(tag, 'Fresh-install setup: no "pupil" rendered', n === 0, `hits=${n}`);
    await c2.close();
  });

  // The Score and Attendance forms are the kit's generated forms; rendered in the live page (real module graph).
  await home();
  for (const ent of ['Score', 'Attendance']) {
    try {
      const out = await page.evaluate(async (entity) => {
        const { formFor } = await import('/apps/classregister/generated/forms.js');
        const host = document.createElement('div'); host.id = 'p32-form-host';
        document.body.prepend(host);
        const form = formFor(entity, {});
        host.appendChild(form);
        await new Promise((r) => setTimeout(r, 400));
        const field = form.querySelector('[data-field="pupil"]');
        const label = field ? field.querySelector('label').textContent.trim() : null;
        const picker = field ? field.innerText : '';
        form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
        await new Promise((r) => setTimeout(r, 500));
        const msg = [...form.querySelectorAll('[role="alert"], .sk-field-error, .sk-error-summary')].map((n) => n.innerText).join(' | ');
        const text = host.innerText;
        window.scrollTo(0, 0);
        return { label, picker, msg, text };
      }, ent);
      report(tag, `${ent} form: person picker is labelled "Student"`, out.label === 'Student', `label=${out.label}`);
      report(tag, `${ent} form: picker placeholder reads "— select Student —"`, out.picker.includes('— select Student —'), JSON.stringify(out.picker));
      report(tag, `${ent} form: validation message names Student, never Pupil`, /Student/.test(out.msg) && !/pupil/i.test(out.msg), out.msg.slice(0, 160));
      const n = (out.text.match(/pupil/gi) || []).length; hits += n;
      report(tag, `${ent} form: no "pupil" in the whole rendered form`, n === 0, `hits=${n}`);
      await shot(page, tag, `${ent} form`);
      await page.evaluate(() => document.getElementById('p32-form-host')?.remove());
      viewsRendered++;
    } catch (e) { report(tag, `${ent} form could not be rendered`, false, String(e).split('\n')[0].slice(0, 200)); }
  }
  await ctx.close();
}

// -------------------------------- GbeseBook (control) --------------------------------
for (const vw of [360, 1280]) for (const theme of ['light', 'dark']) {
  const tag = `gbesebook ${vw}px ${theme}`;
  const { ctx, page } = await setUp(browser, 'gbesebook', path.join(SEEDS, 'gbesebook-p16.json'), vw, theme);
  const home = () => freshHome(page);
  await view(page, tag, 'Home', async () => { await home(); });
  await view(page, tag, 'Customers', async () => { await home(); await pivot(page, 'Customers'); });
  await view(page, tag, 'Customer detail', async () => {
    await home(); await pivot(page, 'Customers'); await page.waitForTimeout(500);
    await page.getByText(firstCust, { exact: false }).first().click(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Open', exact: true }).first().click();
    await page.getByText('Statement', { exact: true }).first().waitFor();
  });
  await view(page, tag, 'Statement', async () => { await page.getByText('Statement', { exact: true }).first().click(); await page.getByRole('button', { name: 'Print', exact: true }).first().waitFor(); });
  await view(page, tag, 'Entries', async () => { await home(); await pivot(page, 'Add Entries'); });
  await view(page, tag, 'Record Payment', async () => { await home(); await pivot(page, 'Record Payment'); });
  await view(page, tag, 'Who Owes Me', async () => { await home(); await pivot(page, 'Who Owes Me'); });
  await view(page, tag, 'Reports', async () => { await home(); await pivot(page, 'Reports'); });
  await view(page, tag, 'History', async () => { await home(); await pivot(page, 'History'); });
  await view(page, tag, 'Settings', async () => { await home(); await menu(page, 'Settings'); await page.waitForSelector('.sk-settings'); });
  await view(page, tag, 'Profile', async () => { await home(); await menu(page, 'Profile'); });
  await ctx.close();
}

// -------------------------------- Showcase homepage --------------------------------
for (const vw of [360, 1280]) for (const theme of ['light', 'dark']) {
  const tag = `showcase ${vw}px ${theme}`;
  const phone = vw <= 480;
  const ctx = await browser.newContext({ viewport: { width: vw, height: phone ? 740 : 800 }, isMobile: phone, hasTouch: phone, serviceWorkers: 'block', colorScheme: theme });
  const page = await openApp(ctx, '/index.html');
  await view(page, tag, 'Homepage', async () => { await page.waitForTimeout(300); });
  await ctx.close();
}

await browser.close();
server.close();

if (DUMP) fs.writeFileSync(DUMP, JSON.stringify(dump, null, 1));
console.log('\n--- tally (pass/fail per app, width, theme) ---');
for (const [k, v] of Object.entries(tally)) console.log(`${k}: ${v.pass} pass, ${v.fail} fail`);
console.log(`\nviews rendered: ${viewsRendered}`);
console.log(`rendered "pupil" hits (screen, print, hidden documents, attributes): ${hits}`);
console.log(`checks passed: ${passed}, failed: ${failed}`);
if (hits !== 0) failed++;
process.exit(failed === 0 ? 0 : 1);
