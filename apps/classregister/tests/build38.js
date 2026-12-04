/**
 * apps/classregister/tests/build38.js
 *
 * Phase 38 consolidated proofs for ClassRegister: list summaries
 * (Item 3), split names + migration + email (Item 4), the three-layer
 * row (Item 8), typed assessments with bases, basis-weighted percentages,
 * editable grade bands and score migration (Item 9), the two separate
 * print documents (Item 10), the logo seams (Item 11) and Google Drive
 * backup with its daily stamp (Item 14, mocked Drive).
 *
 * Run in Node:
 *   node apps/classregister/tests/build38.js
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
const dom = new JSDOM(html, { url: 'http://localhost/apps/classregister/', pretendToBeVisual: true });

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
dom.window.print = () => {};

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

localStorage.setItem('skelekit-classregister-profile', JSON.stringify({
  teacherName: 'Mrs Bello', schoolName: 'Bright Future School', className: 'Primary 5',
  classArm: 'A', session: '2026/2027', term: 'First',
}));

const { db } = await import('../generated/db.js');
const { schema } = await import('../generated/schema.js');

// Legacy rows (pre-Build-38 shapes), raw-written as an old install holds them.
await db._dexie.Pupil.add({ fullName: 'Funmi Ade', gender: 'female', createdAt: 1000 });

const ada = await db.Pupil.add({ firstName: 'Adaeze', lastName: 'Obi', gender: 'female', email: 'adaeze@example.com' });
const bola = await db.Pupil.add({ firstName: 'Bola', lastName: 'Ahmed', gender: 'male' });
const chidi = await db.Pupil.add({ firstName: 'Chidi', lastName: 'Eze', gender: 'male' });
const bA = await db.Pupil.add({ firstName: 'Boundary', lastName: 'Alpha', gender: 'male' });
const bB = await db.Pupil.add({ firstName: 'Boundary', lastName: 'Beta', gender: 'male' });
const maths = await db.Subject.add({ name: 'Maths' });
await db.Subject.add({ name: 'English', description: 'Language arts' });

// Adaeze: 18/20 (CA 1) + 45/60 (Exam) = 63/80 = 78.8%, basis-weighted.
await db.Score.add({ pupil: ada, subject: maths, assessment: 'CA 1', score: 18, maxScore: 20 });
await db.Score.add({ pupil: ada, subject: maths, assessment: 'Exam', score: 45, maxScore: 60 });
// Grade boundaries: one 70/100 → 70.0; nine 70s and a 69 over ten 100s → 699/1000 = 69.9.
await db.Score.add({ pupil: bA, subject: maths, assessment: 'Exam', score: 70, maxScore: 100 });
for (let i = 0; i < 9; i++) await db.Score.add({ pupil: bB, subject: maths, assessment: 'Exam', score: 70, maxScore: 100 });
await db.Score.add({ pupil: bB, subject: maths, assessment: 'Exam', score: 69, maxScore: 100 });
// Legacy scores for Bola: 'ca 1' matches a default type; 'Quiz' matches none.
await db._dexie.Score.add({ pupil: bola, subject: maths, assessment: 'ca 1', score: 10, createdAt: 1000 });
await db._dexie.Score.add({ pupil: bola, subject: maths, assessment: 'Quiz', score: 50, createdAt: 1001 });
await db.Attendance.add({ pupil: ada, date: today, status: 'present' });

await import('../app.js');
const view = document.getElementById('view');
await until(() => view.querySelector('.sk-home'), 'home on boot');

// --- Item 4: migration, names, computed maths and grades ---
{
  const all = await db.Pupil.list();
  const funmi = all.find(p => p.lastName === 'Ade');
  report('pupil migration: legacy fullName split at the last space',
    !!funmi && funmi.firstName === 'Funmi' && !('fullName' in funmi), JSON.stringify(funmi));
  const adaC = await db.Pupil.withComputed(await db.Pupil.get(ada));
  report('basis-weighted percentage: 18/20 + 45/60 = 78.8%',
    adaC.averageScore === 78.8, String(adaC.averageScore));
  report('grade from the declared bands: 78.8% is an A', adaC.gradeBand === 'A', String(adaC.gradeBand));
  const aC = await db.Pupil.withComputed(await db.Pupil.get(bA));
  const bC = await db.Pupil.withComputed(await db.Pupil.get(bB));
  report('grade boundary: 70.0 → A', aC.averageScore === 70 && aC.gradeBand === 'A', `${aC.averageScore} ${aC.gradeBand}`);
  report('grade boundary: 69.9 → B', bC.averageScore === 69.9 && bC.gradeBand === 'B', `${bC.averageScore} ${bC.gradeBand}`);
  const bolaScores = await db.Score.list({ pupil: bola });
  const ca = bolaScores.find(s => s.assessment === 'ca 1');
  const quiz = bolaScores.find(s => s.assessment === 'Quiz');
  report('score migration: a matching type takes its default max (ca 1 → 20)',
    !!ca && Number(ca.maxScore) === 20, JSON.stringify(ca));
  report('score migration: an unknown assessment is recorded out of 100',
    !!quiz && Number(quiz.maxScore) === 100, JSON.stringify(quiz));
}

// --- Item 3: list summaries ---
async function gotoView(target, what) {
  const pivot = document.querySelector(`.sk-home-pivot[data-view-target="${target}"]`);
  if (pivot) { pivot.click(); await until(() => view.textContent.includes(what), target + ' view'); return; }
  await until(() => view.textContent.includes(what), target + ' view');
}
await gotoView('pupils', 'Students');
// Wait for the strip's populated text, not the element: the summary node is
// appended when the list shell renders, before the records are painted.
await until(() => view.querySelector('.sk-list-summary')?.textContent.trim() === '6 students · 4 boys · 2 girls', 'pupils strip');
report('pupils strip: count with the boy/girl split from the records',
  view.querySelector('.sk-list-summary').textContent.trim() === '6 students · 4 boys · 2 girls',
  view.querySelector('.sk-list-summary').textContent.trim());
{
  const search = view.querySelector('.sk-list-search');
  type(search, 'Obi');
  await until(() => view.querySelector('.sk-list-summary')?.textContent.includes('1 of 6'), 'filtered strip');
  report('surname-only search finds the pupil; the strip follows the filter',
    view.querySelector('.sk-list-summary').textContent.trim().startsWith('1 of 6'), view.querySelector('.sk-list-summary').textContent.trim());
  type(search, '');
  await until(() => view.querySelector('.sk-list-summary')?.textContent.startsWith('6 students'), 'strip restored');
}

// --- Item 8: three-layer pupil rows; Item 4: email on the detail page ---
const rowFor = (name) => [...view.querySelectorAll('.sk-list-row')].find(r => r.textContent.includes(name));
report('no pupil row carries an inline Delete',
  ![...view.querySelectorAll('.sk-list-row button')].some(b => b.textContent.trim() === 'Delete'));
{
  // Wait for the row itself: after the search is cleared the list re-paints,
  // and the strip text can settle before the rows are appended.
  await until(() => rowFor('Adaeze Obi'), 'Adaeze row');
  const row = rowFor('Adaeze Obi');
  row.querySelector('div').click();
  await until(() => row.querySelector('.sk-row-open'), 'pupil expansion');
  report('the expansion shows gender and the basis average',
    row.textContent.includes('Gender: Female') && row.textContent.includes('78.8'), row.textContent.replace(/\s+/g, ' ').slice(0, 200));
  row.querySelector('.sk-row-open').click();
  await until(() => view.querySelector('h1.detail-name'), 'pupil detail');
  report('the pupil page shows the email when set', view.textContent.includes('adaeze@example.com'));
  const back = [...view.querySelectorAll('button')].find(b => b.textContent.trim() === '← Back');
  back.click();
  await until(() => view.querySelector('h1')?.textContent === 'Students', 'back at pupils');
}
{
  await until(() => rowFor('Bola Ahmed'), 'Bola row');
  const row = rowFor('Bola Ahmed');
  row.querySelector('.sk-row-actions').click();
  await until(() => document.querySelector('.sk-row-menu'), 'pupil menu');
  const labels = [...document.querySelectorAll('.sk-row-menu__row')].map(b => b.textContent.trim());
  report('pupil menu: Open, Edit Student, Delete Student (last)',
    JSON.stringify(labels) === JSON.stringify(['Open', 'Edit Student', 'Delete Student']), labels.join(' | '));
  document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(60);
}

// --- Item 10: Class Summary print lives on the Pupils page only ---
{
  report('the Pupils page offers Print Class Summary and not the attendance print',
    [...view.querySelectorAll('button')].some(b => b.textContent.trim() === 'Print Class Summary')
    && ![...view.querySelectorAll('button')].some(b => b.textContent.trim() === 'Print Attendance Summary'));
  [...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Print Class Summary').click();
  await until(() => view.querySelector(':scope > .sk-print-doc'), 'class summary doc');
  const doc = view.querySelector(':scope > .sk-print-doc');
  report('the class summary is a direct child of the view, letterhead first',
    !!doc.querySelector('.sk-letterhead') && doc.textContent.includes('Bright Future School'));
  report('class summary rows carry the average and grade, and no day register',
    doc.textContent.includes('Adaeze Obi') && doc.textContent.includes('78.8%') && doc.textContent.includes('A')
    && !doc.textContent.includes('Unmarked'), doc.textContent.replace(/\s+/g, ' ').slice(0, 240));
  // Stage C print standard: letterhead, title, details (Class/Term/Session/Date),
  // bordered table with header row, totals row, footer with app name and date.
  {
    const dts = [...doc.querySelectorAll('.sk-pd-details dt')].map(d => d.textContent);
    report('the class summary meets the print standard: letterhead, title, details block naming Class, Term, Session and Date',
      !!doc.querySelector('.sk-letterhead') && doc.querySelector('.sk-print-title')?.textContent === 'Class Summary'
      && ['Class', 'Term', 'Session', 'Date'].every(k => dts.includes(k)), dts.join(','));
    report('the class summary meets the print standard: standard table with a header row and a totals row, footer names the app and the generated date',
      !!doc.querySelector('table.sk-pd-table thead th') && !!doc.querySelector('table.sk-pd-table tfoot td')
      && /^ClassRegister · Generated \d{1,2} [A-Z][a-z]{2} \d{4}$/.test(doc.querySelector('.sk-pd-foot')?.textContent || ''),
      doc.querySelector('.sk-pd-foot')?.textContent || 'NO FOOTER');
  }
  doc.remove();
}

// --- Item 9 (Phase 40, Item 12): the class entry sheet — types from Settings,
// basis beside every box, over-max refused at the row and at Save ---
{
  const homeBtn = [...view.querySelectorAll('button')].find(b => b.textContent.trim() === '← Home');
  homeBtn.click();
  await until(() => view.querySelector('.sk-home'), 'home');
  await gotoView('scores', 'Scores');
  await until(() => [...view.querySelectorAll('button')].some(b => b.textContent.trim() === 'Add Scores'), 'add scores door');
  [...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Add Scores').click();
  await until(() => view.querySelector('.sk-form .sk-option-list'), 'entry sheet');
  const sheet = view.querySelector('.sk-form');
  const [subjSel, typeSel] = sheet.querySelectorAll('.sk-option-list');
  report('the assessment picker offers the five configured types (the Settings list, no second copy)',
    [...typeSel.querySelectorAll('.sk-option')].map(o => o.textContent.trim()).join(',') === 'CA 1,CA 2,Test,Assignment,Exam',
    [...typeSel.querySelectorAll('.sk-option')].map(o => o.textContent.trim()).join(','));
  const pickByText = (sel, text) => {
    const opt = [...sel.querySelectorAll('.sk-option')].find(o => o.textContent.trim() === text);
    opt.click();
  };
  pickByText(subjSel, 'Maths');
  const chidiRow = () => [...sheet.querySelectorAll('.sk-list-row')].find(r => r.textContent.includes('Chidi Eze'));
  await until(() => chidiRow() && chidiRow().querySelector('input'), 'class list for Maths + CA 1');
  report('every entry box carries the type\u2019s basis beside it (/20 for CA 1)',
    chidiRow().textContent.includes('/20'), chidiRow().textContent.replace(/\s+/g, ' ').slice(0, 120));
  const inp = chidiRow().querySelector('input');
  type(inp, '25');
  await until(() => chidiRow().textContent.includes('More than 20 for CA 1'), 'row over-max error');
  report('a value above the maximum is flagged plainly at the row', true);
  [...sheet.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save Scores').click();
  await sleep(200);
  report('the over-max set cannot be committed — the refusal names the pupil',
    sheet.textContent.includes('Chidi') && (await db.Score.list({ pupil: chidi })).length === 0);
  const homeBtn2 = [...view.querySelectorAll('button')].find(b => b.textContent.trim() === '← Home');
  homeBtn2.click();
  await until(() => view.querySelector('.sk-home'), 'home again');
}

// --- Item 10: Attendance Summary print lives on the Attendance page only ---
{
  const homeBtn = [...view.querySelectorAll('button')].find(b => ['← Home', '← Back'].includes(b.textContent.trim()));
  if (homeBtn) { homeBtn.click(); await sleep(150); }
  await gotoView('attendance', 'Attendance');
  await until(() => view.querySelector('#attendanceDate'), 'attendance view');
  await until(() => view.querySelector('.sk-list-summary') && view.querySelectorAll('.sk-list-row').length >= 6, 'roster painted');
  report('the attendance counts line carries the shared summary strip',
    !!view.querySelector('.sk-list-summary') && view.querySelector('.sk-list-summary').textContent.includes('Present: 1'),
    (view.querySelector('.sk-list-summary')?.textContent || 'NO STRIP') + ' || ' + view.textContent.replace(/\s+/g, ' ').slice(0, 200));
  report('the Attendance page offers Print Attendance Summary and not the class print',
    [...view.querySelectorAll('button')].some(b => b.textContent.trim() === 'Print Attendance Summary')
    && ![...view.querySelectorAll('button')].some(b => b.textContent.trim() === 'Print Class Summary'));
  [...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Print Attendance Summary').click();
  await until(() => view.querySelector(':scope > .sk-print-doc'), 'attendance doc');
  const doc = view.querySelector(':scope > .sk-print-doc');
  report('the attendance summary carries the day\u2019s marks and running totals, letterhead first',
    !!doc.querySelector('.sk-letterhead') && doc.textContent.includes('Adaeze Obi') && doc.textContent.includes('Present'),
    doc.textContent.replace(/\s+/g, ' ').slice(0, 240));
  report('the attendance summary holds no scores or grades',
    !doc.textContent.includes('Grade') && !doc.textContent.includes('78.8'), doc.textContent.replace(/\s+/g, ' ').slice(0, 240));
  // Stage C print standard: letterhead, title, details (Class/Term/Session/Date),
  // bordered table with header row, totals row, footer with app name and date.
  {
    const dts = [...doc.querySelectorAll('.sk-pd-details dt')].map(d => d.textContent);
    report('the attendance summary meets the print standard: letterhead, title, details block naming Class, Term, Session and Date',
      !!doc.querySelector('.sk-letterhead') && doc.querySelector('.sk-print-title')?.textContent === 'Attendance Summary'
      && ['Class', 'Term', 'Session', 'Date'].every(k => dts.includes(k)), dts.join(','));
    report('the attendance summary meets the print standard: standard table with a header row and a totals row, footer names the app and the generated date',
      !!doc.querySelector('table.sk-pd-table thead th') && !!doc.querySelector('table.sk-pd-table tfoot td')
      && /^ClassRegister · Generated \d{1,2} [A-Z][a-z]{2} \d{4}$/.test(doc.querySelector('.sk-pd-foot')?.textContent || ''),
      doc.querySelector('.sk-pd-foot')?.textContent || 'NO FOOTER');
  }
  report('the attendance summary prints both tables (register and totals so far) in the standard form',
    doc.querySelectorAll('table.sk-pd-table').length === 2 && doc.textContent.includes('Totals so far'));
  doc.remove();
}

// --- Subjects: description rides the expansion (Item 9.4) ---
{
  const homeBtn = [...view.querySelectorAll('button')].find(b => ['← Home', '← Back'].includes(b.textContent.trim()));
  if (homeBtn) { homeBtn.click(); await sleep(150); }
  await gotoView('subjects', 'Subjects');
  await until(() => view.querySelector('.sk-list-summary') && view.querySelectorAll('.sk-list-row').length >= 2, 'subjects painted');
  report('subjects strip states its count',
    view.querySelector('.sk-list-summary').textContent.trim() === '2 subjects', view.querySelector('.sk-list-summary').textContent.trim() + ' || ' + view.textContent.replace(/\s+/g, ' ').slice(0, 150));
  const row = rowFor('English');
  row.querySelector('div').click();
  await until(() => row.querySelector('.sk-row-expand, .sk-row-open') || row.textContent.includes('Language arts'), 'subject expansion');
  report('the subject expansion shows its description', row.textContent.includes('Language arts'), row.textContent.replace(/\s+/g, ' ').slice(0, 160));
}

// --- Item 9.3 (Phase 40, Item 11): bands edit inside the one Marks Setup edit mode ---
{
  document.querySelector('.app-header__disc').click();
  await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden, 'disc menu');
  [...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Settings').click();
  await until(() => view.textContent.includes('Marks Setup') && view.textContent.includes('Grade Bands'), 'settings with bands');
  report('view mode shows the bands plainly, with remarks, and no inputs',
    view.textContent.includes('Excellent') && !view.querySelector('input[data-band-min]'));
  // Part 8: each band edits in its own row, through its ⋮ menu.
  const bandRowA = view.querySelector('.sk-band-row');
  bandRowA.querySelector('.sk-row-actions').click();
  await until(() => document.querySelector('.sk-row-menu'), 'band row menu');
  [...document.querySelectorAll('.sk-row-menu__row')].find(b => b.textContent.trim() === 'Edit').click();
  await until(() => view.querySelector('.sk-setup-edit'), 'band row editor');
  const minInput = [...view.querySelectorAll('.sk-setup-edit input')].find(i => i.type === 'number');
  type(minInput, '80');
  [...view.querySelectorAll('.sk-setup-edit button')].find(b => b.textContent.trim() === 'Save').click();
  await sleep(200);
  const adaC2 = await db.Pupil.withComputed(await db.Pupil.get(ada));
  report('editing band A to 80 moves 78.8% from A to B', adaC2.gradeBand === 'B', String(adaC2.gradeBand));
}

// --- Item 14: the Settings surface — per-app Drive state, stamp lines ---
{
  await until(() => view.querySelector('.sk-drive-status') || view.textContent.includes('Backup & Restore'), 'settings surface');
  const text = view.textContent;
  report('the guidance line states the owner\u2019s close-of-day practice', text.includes('Close of day is the best time to back up.'));
  report('Drive rows render live now that this app\u2019s own ID is in its config (no set-up line)',
    !text.includes('Drive backup is being set up.')
    && [...view.querySelectorAll('button')].find(b => b.textContent.trim() === 'Back up to Google Drive')?.disabled === false);
  report('the word SkeleKit appears nowhere on the app\u2019s Drive surface', !text.includes('SkeleKit'));
  localStorage.setItem('skelekit-classregister-last-backup', new Date(Date.now() - 86400000).toISOString());
  document.querySelector('.app-header__disc').click();
  await sleep(80);
  const prof = [...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Profile');
  if (prof) prof.click();
  await sleep(150);
  document.querySelector('.app-header__disc').click();
  await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden, 'disc menu again');
  [...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Settings').click();
  await until(() => view.querySelector('.sk-last-backup'), 'settings again');
  await sleep(250);
  report('an old stamp shows the last-backed-up line and the not-yet-today line',
    view.querySelector('.sk-last-backup').textContent.startsWith('Last backed up:')
    && view.textContent.includes('Not backed up yet today.'),
    view.querySelector('.sk-last-backup').textContent);
  localStorage.removeItem('skelekit-classregister-last-backup');
}

// --- Items 11/14: logo + Drive seams through the kit modules ---
{
  const { createProfile } = await import('../../../kit/profile.js');
  const profile = createProfile(schema);
  const url = 'data:image/png;base64,' + 'B'.repeat(200);
  profile.setLogo(url);
  report('the letterhead includes the school logo when set',
    !!profile.renderLetterhead().querySelector('.sk-letterhead__logo'));
  profile.clearLogo();
  report('the letterhead omits the logo cleanly when none is set',
    !profile.renderLetterhead().querySelector('.sk-letterhead__logo'));

  const { createDrive } = await import('../../../kit/drive.js');
  const { createBackup } = await import('../../../kit/backup.js');
  const bk = createBackup(db, schema, 'classregister');
  const payload = await bk.exportData();
  report('the backup payload carries the split names and the email',
    payload.data.Pupil.some(p => p.firstName === 'Adaeze' && p.lastName === 'Obi' && p.email === 'adaeze@example.com')
    && payload.data.Subject.some(s => s.description === 'Language arts'));
  let files = [];
  let created = 0;
  const fetchFn = async (url, opts = {}) => {
    if (url.includes('uploadType=multipart')) { created++; const id = 'cr-file-1'; files = [{ id, name: 'ClassRegister Backup.json' }]; return { ok: true, json: async () => ({ id }) }; }
    if (url.includes('uploadType=media')) return { ok: true, json: async () => ({}) };
    if (url.includes('alt=media')) return { ok: true, json: async () => payload };
    if (/\/drive\/v3\/files\/[^?]+\?fields=/.test(url)) { const id = url.match(/files\/([^?]+)/)[1]; return { ok: true, json: async () => ({ id, name: 'ClassRegister Backup.json', modifiedTime: '2026-12-03T00:00:00.000Z' }) }; }
    if (url.includes('/drive/v3/files?')) return { ok: true, json: async () => ({ files }) };
    throw new Error('unexpected url ' + url);
  };
  const drive = createDrive({ clientId: 'cr-test-client', fileName: 'ClassRegister Backup.json', fetchFn, requestToken: async () => 'tok' });
  const r1 = await drive.backupToDrive(payload);
  const r2 = await drive.backupToDrive(payload);
  report('two backups in a row: one create, then an overwrite of the same file',
    r1.status === 'created' && r2.status === 'updated' && r2.id === 'cr-file-1' && created === 1,
    JSON.stringify([r1, r2, created]));
  const got = await drive.restoreFromDrive();
  report('restore hands back the payload for the existing restore path',
    got.status === 'ok' && got.payload.app === 'classregister');
  const crCfg = await import('../config.js');
  report('ClassRegister declares its own Drive client ID in its own config', 'DRIVE_CLIENT_ID' in crCfg);
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
