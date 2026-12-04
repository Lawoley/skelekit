/**
 * apps/gbesebook/tests/build38.js
 *
 * Phase 38 consolidated proofs for GbeseBook: list summaries (Item 3),
 * split names + migration + email + remind channels (Item 4), the button
 * and print stylesheet (Items 5/7), the statement picker (Item 6), the
 * three-layer row (Item 8), customer notes visibility (Item 12), the
 * logo seams (Item 11) and Google Drive backup with its daily stamp
 * (Item 14, mocked Drive — jsdom has no Google).
 *
 * Run in Node:
 *   node apps/gbesebook/tests/build38.js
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
const repoRoot = join(appDir, '..', '..');
const html = readFileSync(join(appDir, 'index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/apps/gbesebook/', pretendToBeVisual: true });

globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.Option = dom.window.Option;
globalThis.Node = dom.window.Node;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.localStorage = dom.window.localStorage;
globalThis.history = dom.window.history;
globalThis.Event = dom.window.Event;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.KeyboardEvent = dom.window.KeyboardEvent;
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
async function until(fn, what, timeout = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return true;
    await sleep(25);
  }
  throw new Error('timeout waiting for: ' + what);
}
function type(input, value) {
  input.value = value;
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}
const today = new Date().toISOString().slice(0, 10);

// Profile first (statement letterhead + remind subject read it).
localStorage.setItem('skelekit-gbesebook-profile', JSON.stringify({
  ownerName: 'Adaeze Trader', shopName: 'Ada Stores', currency: 'NGN',
  businessType: 'Provisions', shopAddress: '12 Market Road', businessPhone: '08039998888',
}));

const { db } = await import('../generated/db.js');
const { schema } = await import('../generated/schema.js');

// Legacy one-field names, written under the old shape (boot migration food).
await db._dexie.Customer.add({ fullName: 'Mary Ann Smith', phone: '08011111111', createdAt: 1000 });
await db._dexie.Customer.add({ fullName: 'Madonna', phone: '08022222222', createdAt: 1001 });

const ada = await db.Customer.add({
  firstName: 'Adaeze', lastName: 'Obi', phone: '08030000000',
  email: 'adaeze@example.com', notes: 'Prefers evening delivery',
});
const bola = await db.Customer.add({ firstName: 'Bola', lastName: 'Ahmed', phone: '08040000000' });
await db.Entry.add({ customer: ada, kind: 'credit', item: 'Rice', amount: 5000, date: today });
await db.Entry.add({ customer: bola, kind: 'payment', amount: 3000, date: today });

await import('../app.js');
const view = document.getElementById('view');
await until(() => view.querySelector('.sk-home'), 'home on boot');

// --- Item 4: boot migration split the legacy names at the last space ---
{
  const all = await db.Customer.list();
  const mary = all.find(c => c.phone === '08011111111');
  const mad = all.find(c => c.phone === '08022222222');
  report('migration: three tokens split at the last space',
    !!mary && mary.firstName === 'Mary Ann' && mary.lastName === 'Smith' && !('fullName' in mary),
    JSON.stringify(mary));
  report('migration: a single token goes wholly to First Name',
    !!mad && mad.firstName === 'Madonna' && (mad.lastName === '' || mad.lastName == null) && !('fullName' in mad),
    JSON.stringify(mad));
}

// --- Item 3: the Customers list states its own summary ---
async function gotoCustomers() {
  const pivot = document.querySelector('.sk-home-pivot[data-view-target="customers"]');
  if (pivot) { pivot.click(); await until(() => view.querySelector('.sk-list-summary'), 'customers list'); return; }
  await until(() => view.querySelector('.sk-list-summary'), 'customers list');
}
await gotoCustomers();
const strip = () => view.querySelector('.sk-list-summary')?.textContent.trim();
// The strip element mounts before its totals are computed; wait for its text (same race as Part 8).
await until(() => strip(), 'customers strip text').catch(() => {});
report('customers strip: count, outstanding, advance from the book',
  strip() === '4 customers · ₦5,000 outstanding · ₦3,000 advance', strip());
{
  const search = view.querySelector('.sk-list-search');
  type(search, 'Obi');
  await until(() => strip() && strip().startsWith('1 of 4'), 'filtered strip');
  report('surname-only search finds the customer and the strip keeps the book totals',
    strip() === '1 of 4 customer · ₦5,000 outstanding · ₦3,000 advance', strip());
  type(search, '');
  await until(() => strip() && strip().startsWith('4 customers'), 'strip restored');
}

// --- Item 8: three-layer rows on the Customers list ---
const rowFor = (name) => [...view.querySelectorAll('.sk-list-row')].find(r => r.textContent.includes(name));
report('no list row carries an inline Delete',
  ![...view.querySelectorAll('.sk-list-row button')].some(b => b.textContent.trim() === 'Delete'));
async function menuLabels(row) {
  row.querySelector('.sk-row-actions').click();
  await until(() => document.querySelector('.sk-row-menu'), 'row menu');
  const labels = [...document.querySelectorAll('.sk-row-menu__row')].map(b => b.textContent.trim());
  const dangerLast = document.querySelector('.sk-row-menu__row:last-child');
  document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(60);
  return { labels, dangerLast };
}
{
  const { labels, dangerLast } = await menuLabels(rowFor('Adaeze Obi'));
  report('customer menu lists every action, Delete last',
    JSON.stringify(labels) === JSON.stringify(['Open', 'Add Entries', 'Record Payment', 'Statement', 'Remind on WhatsApp', 'Remind by Email', 'Edit Customer', 'Delete Customer']),
    labels.join(' | '));
  report('menu Delete is the danger row', !!dangerLast && dangerLast.className.includes('danger'));
  const row = rowFor('Adaeze Obi');
  row.querySelector('.sk-row-actions').click();
  await until(() => document.querySelector('.sk-row-menu'), 'menu again');
  report('tapping the dots does not expand the row', !row.querySelector('.sk-row-open'));
  document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(60);
}
{
  const row = rowFor('Adaeze Obi');
  row.querySelector('div').click();
  await until(() => row.querySelector('.sk-row-open'), 'expansion');
  const expText = row.textContent;
  report('expansion shows profile and stats: phone, totals, notes',
    expText.includes('Phone: 08030000000') && expText.includes('Total taken: ₦5,000')
    && expText.includes('Notes: Prefers evening delivery'), expText.replace(/\s+/g, ' ').slice(0, 200));
  const other = rowFor('Bola Ahmed');
  other.querySelector('div').click();
  await until(() => other.querySelector('.sk-row-open') && !row.querySelector('.sk-row-open'), 'accordion switch');
  report('opening a second row collapses the first', true);
  row.querySelector('div').click();
  await until(() => row.querySelector('.sk-row-open'), 'expansion again');
  row.querySelector('.sk-row-open').click();
  await until(() => view.querySelector('h1.detail-name'), 'customer detail');
}

// --- Items 4/12: the customer page — email, notes, remind channels ---
{
  const text = view.textContent;
  report('detail header composes First Last', view.querySelector('h1.detail-name')?.textContent.trim() === 'Adaeze Obi');
  report('email shows on the detail page when set', text.includes('adaeze@example.com'));
  report('the initials disc takes the first letters of each part',
    (view.querySelector('.sk-disc, .detail-disc, [class*="disc"]')?.textContent || '').includes('AO')
    || text.includes('AO'));
  const notes = view.querySelector('.sk-detail-notes');
  report('customer notes are visible on the customer page (Item 12)',
    !!notes && notes.textContent.includes('Prefers evening delivery'));
  const anchors = [...view.querySelectorAll('a')];
  const mail = anchors.find(a => (a.getAttribute('href') || '').startsWith('mailto:'));
  report('Remind offers Email when an email is recorded, subject names the shop',
    !!mail && decodeURIComponent(mail.getAttribute('href')).includes('Your balance at Ada Stores'),
    mail ? mail.getAttribute('href').slice(0, 80) : 'no mailto');
  report('Remind still offers WhatsApp via the phone',
    anchors.some(a => (a.getAttribute('href') || '').includes('wa.me')));
  const actions = view.querySelector('.detail-actions');
  report('the four actions sit in a 2x2 grid of equal cells',
    !!actions && actions.children.length >= 4, actions ? actions.className + ' x' + actions.children.length : 'missing');
}

// --- Item 6: the statement picker lists everyone with entries ---
{
  const back = [...view.querySelectorAll('button')].find(b => b.textContent.trim() === '← Back');
  back.click();
  await until(() => view.querySelector('h1')?.textContent === 'Customers', 'back at customers');
  const homeBtn = [...view.querySelectorAll('button')].find(b => b.textContent.trim() === '← Home');
  homeBtn.click();
  await until(() => document.querySelector('.sk-home-pivot[data-view-target="reports"]'), 'home with reports pivot');
  document.querySelector('.sk-home-pivot[data-view-target="reports"]').click();
  await until(() => view.textContent.includes('Customer statement'), 'reports view');
  const pickerNames = () => [...view.querySelectorAll('button')].map(b => b.textContent.trim());
  report('the picker lists every customer who has entries, before any statement opens',
    pickerNames().some(t => t.includes('Adaeze Obi')) && pickerNames().some(t => t.includes('Bola Ahmed')),
    pickerNames().join(' | ').slice(0, 200));
  report('the daily summary covers the whole book for the day',
    view.textContent.includes('Adaeze Obi') && view.textContent.includes('Bola Ahmed'));
  report('reports carry the print-only letterhead with the shop identity',
    !!view.querySelector('.sk-letterhead') && view.querySelector('.sk-letterhead').textContent.includes('Ada Stores'));
  [...view.querySelectorAll('button')].find(b => b.textContent.trim().includes('Adaeze Obi')).click();
  await until(() => view.querySelector('.statement-wrap'), 'statement opens');
  const stmt = view.querySelector('.statement-wrap');
  report('the statement letterhead carries address and business phone when set',
    stmt.textContent.includes('12 Market Road') && stmt.textContent.includes('08039998888'),
    stmt.textContent.replace(/\s+/g, ' ').slice(0, 220));
  report('the statement stays note-free (the trader\u2019s notes are internal)',
    !stmt.textContent.includes('Prefers evening delivery'));
  // Stage C print standard
  {
    const dts = [...stmt.querySelectorAll('.sk-pd-details dt')].map(d => d.textContent);
    report('the statement meets the print standard: details name the customer and the period covered',
      ['Customer', 'Period Covered', 'Date'].every(k => dts.includes(k))
      && stmt.querySelector('.sk-pd-details dd')?.textContent === 'Adaeze Obi', dts.join(','));
    report('the statement meets the print standard: standard table, totals block, footer naming the app and date',
      !!stmt.querySelector('table.sk-pd-table thead th') && !!stmt.querySelector('.report-totals')
      && /^GbeseBook · Generated /.test(stmt.querySelector('.sk-pd-foot')?.textContent || ''));
    const css38 = readFileSync(join(repoRoot, 'kit', 'shell.css'), 'utf8');
    const pb = css38.slice(css38.indexOf('@media print'));
    report('the print stylesheet sets deliberate page margins and full-width standard tables with an accent header row',
      /@page\s*\{\s*margin:\s*18mm/.test(pb) && /\.sk-pd-table[^{]*\{[^}]*width:\s*100%/.test(pb)
      && /\.sk-pd-table thead th\s*\{[^}]*background:\s*#005C2E/.test(pb));
  }
  report('the picker still lists everyone after a statement opened',
    [...view.querySelectorAll('button')].some(b => b.textContent.trim().includes('Bola Ahmed')));
}

// --- Items 5/7: stylesheet proofs (jsdom cannot measure layout) ---
{
  const css = readFileSync(join(repoRoot, 'kit', 'shell.css'), 'utf8');
  const btnBlock = css.slice(css.indexOf('.btn {'), css.indexOf('}', css.indexOf('.btn {')));
  report('the button spec: single-line labels, standard height, outlined secondary',
    btnBlock.includes('white-space: nowrap') && btnBlock.includes('min-height: 40px')
    && btnBlock.includes('border: 1px solid var(--color-border-strong)'), btnBlock.replace(/\s+/g, ' ').slice(0, 200));
  report('detail actions are a two-column grid', /\.detail-actions\s*\{[^}]*display:\s*grid/.test(css)
    && /\.detail-actions\s*\{[^}]*grid-template-columns:\s*1fr 1fr/.test(css));
  const printBlock = css.slice(css.indexOf('@media print'));
  report('print hides chrome and every interactive control',
    ['.app-header', 'button', 'input', '.sk-no-print'].every(s => printBlock.includes(s)));
  report('print tables: names wrap at word boundaries, figures and dates never break',
    printBlock.includes('word-break: normal') && printBlock.includes('white-space: nowrap'));
  report('wide reports drop to the stacked labelled-line form in print',
    printBlock.includes('.report--wide'));
  const printBtn = [...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Print');
  report('Print is a Secondary button (full outline treatment)',
    !!printBtn && printBtn.classList.contains('btn') && !printBtn.classList.contains('btn-primary'));
}

// --- Item 11: logo seams through the kit profile module ---
{
  const { createProfile } = await import('../../../kit/profile.js');
  const profile = createProfile(schema);
  const url = 'data:image/png;base64,' + 'A'.repeat(200);
  report('setLogo accepts a small image', profile.setLogo(url) === null || profile.setLogo(url) === undefined || profile.getLogo() === url);
  report('the logo round-trips through the profile store', profile.getLogo() === url);
  const big = 'data:image/png;base64,' + 'A'.repeat(200000);
  const err = profile.setLogo(big);
  report('an oversized image is refused with the plain error, profile unchanged',
    err === 'That image is too large to keep in this book. Try a smaller one.' && profile.getLogo() === url, String(err));
  const head = profile.renderLetterhead();
  report('the letterhead includes the logo when set', !!head.querySelector('.sk-letterhead__logo'));
  profile.clearLogo();
  const head2 = profile.renderLetterhead();
  report('the letterhead omits the logo cleanly when none is set', !head2.querySelector('.sk-letterhead__logo'));
  profile.setLogo(url);
  const { createBackup } = await import('../../../kit/backup.js');
  const bk = createBackup(db, schema, 'gbesebook');
  const payload = await bk.exportData();
  report('the logo travels inside the backup payload', !!payload.profile && payload.profile.logo === url);
  profile.clearLogo();
  await bk.importData(payload);
  report('restore applies the logo', profile.getLogo() === url);
  profile.clearLogo();
}

// --- Item 14: Drive backup, mocked (jsdom has no Google) ---
{
  const { createDrive } = await import('../../../kit/drive.js');
  const { createBackup } = await import('../../../kit/backup.js');
  const bk = createBackup(db, schema, 'gbesebook');
  const payload = await bk.exportData();

  const calls = [];
  let files = [];
  let created = 0;
  const fetchFn = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body });
    if (url.includes('uploadType=multipart')) { created++; const id = 'drive-file-1'; files = [{ id, name: 'GbeseBook Backup.json' }]; return { ok: true, json: async () => ({ id }) }; }
    if (url.includes('uploadType=media')) return { ok: true, json: async () => ({}) };
    if (url.includes('alt=media')) return { ok: true, json: async () => payload };
    if (/\/drive\/v3\/files\/[^?]+\?fields=/.test(url)) { const id = url.match(/files\/([^?]+)/)[1]; return { ok: true, json: async () => ({ id, name: 'GbeseBook Backup.json', modifiedTime: '2026-12-03T00:00:00.000Z' }) }; }
    if (url.includes('/drive/v3/files?')) return { ok: true, json: async () => ({ files }) };
    throw new Error('unexpected url ' + url);
  };
  const drive = createDrive({ clientId: 'gb-test-client', fileName: 'GbeseBook Backup.json', fetchFn, requestToken: async () => 'tok' });
  report('a configured drive reports itself configured', drive.configured() === true);
  report('an unconfigured drive (empty per-app ID) reports itself unconfigured',
    createDrive({ clientId: '', fileName: 'GbeseBook Backup.json', fetchFn }).configured() === false);

  const r1 = await drive.backupToDrive(payload);
  const r2 = await drive.backupToDrive(payload);
  report('first backup creates the file; the second overwrites the same file',
    r1.status === 'created' && r2.status === 'updated' && r2.id === 'drive-file-1' && created === 1,
    JSON.stringify([r1, r2, created]));
  const patch = calls.find(c => c.method === 'PATCH');
  report('the overwrite sends the same payload the file backup builds',
    !!patch && patch.body === JSON.stringify(payload));

  const got = await drive.restoreFromDrive();
  report('restore downloads the app\u2019s own file', got.status === 'ok' && got.payload.app === payload.app);
  files = [{ id: 'other-1', name: 'ClassRegister Backup.json' }];
  const wrong = await drive.restoreFromDrive();
  report('a backup from the other app is never picked up', wrong.status === 'absent');
  files = [];
  const absent = await drive.restoreFromDrive();
  report('no file yet reads as absent (the plain line case)', absent.status === 'absent');
  const dismissed = await createDrive({ clientId: 'x', fileName: 'GbeseBook Backup.json', fetchFn, requestToken: async () => null }).backupToDrive(payload);
  report('a cancelled sign-in is quiet, not an error', dismissed.status === 'cancelled');
  let netErr = '';
  try {
    await createDrive({ clientId: 'x', fileName: 'GbeseBook Backup.json', fetchFn: async () => { throw new Error('offline'); }, requestToken: async () => 'tok' }).backupToDrive(payload);
  } catch (e) { netErr = e.message; }
  report('no network gives the plain error', netErr === 'No connection — your book is unchanged.', netErr);
}

// --- Item 14: per-app config + the Settings surface ---
{
  const gbCfg = await import('../config.js');
  const crCfg = await import('../../classregister/config.js');
  report('each app declares its own Drive client ID in its own config',
    'DRIVE_CLIENT_ID' in gbCfg && 'DRIVE_CLIENT_ID' in crCfg);
  const gbSrc = readFileSync(join(appDir, 'app.js'), 'utf8');
  const crSrc = readFileSync(join(appDir, '..', 'classregister', 'app.js'), 'utf8');
  report('each app wires its own config and its own fixed backup filename',
    gbSrc.includes("from './config.js'") && gbSrc.includes("'GbeseBook Backup.json'")
    && crSrc.includes("from './config.js'") && crSrc.includes("'ClassRegister Backup.json'"));

  const { formatLastBackup, readLastBackup, stampLastBackup } = await import('../../../kit/settings.js');
  report('the last-backup line format is plain: weekday, day, month, time',
    formatLastBackup('2026-12-02T21:41:00').includes('2 Dec') && formatLastBackup('2026-12-02T21:41:00').includes('9:41 pm'),
    formatLastBackup('2026-12-02T21:41:00'));
  localStorage.setItem('skelekit-gbesebook-last-backup', '2026-12-02T21:41:00');
  report('the stamp reads back from the book\u2019s meta', readLastBackup(schema) === '2026-12-02T21:41:00');
  localStorage.removeItem('skelekit-gbesebook-last-backup');
  stampLastBackup(schema);
  report('stamping writes a fresh timestamp', !!readLastBackup(schema));
  localStorage.removeItem('skelekit-gbesebook-last-backup');
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
