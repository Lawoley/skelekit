/**
 * apps/classregister/tests/structured-sweep.js
 *
 * Part 14 — no loose-text data anywhere. Every ClassRegister screen that displays records, scores,
 * totals or summaries is rendered with seeded data and scanned: outside the table component and the
 * kit's structured pieces (stat strip, fact list, list rows), no text element may run two values
 * together. Summaries and expanded rows are asserted to be stat cells and ruled fact rows.
 *
 * Run: node apps/classregister/tests/structured-sweep.js
 * (Seeded as in grades-table.js.) Grades screens follow Part 13: columns follow the assessment types
 * configured in Marks Setup (counted, in setup order); a score not yet entered is a dash; the
 * student page, Class Report and Whole Session Report render the same component; the all-subjects
 * form has one column per subject; the footer carries the hand-computed overall percent; no report
 * header says "past term"; the printed document carries the same headings.
 *
 * Run: node apps/classregister/tests/grades-table.js
 */
try { await import('fake-indexeddb/auto'); } catch (_) { console.error('needs fake-indexeddb'); process.exit(2); }
let JSDOM;
try { ({ JSDOM } = await import('jsdom')); } catch (_) { console.error('needs jsdom'); process.exit(2); }
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(appDir, 'index.html'), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/apps/classregister/', pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
for (const k of ['Option', 'Node', 'HTMLElement', 'localStorage', 'history', 'Event', 'MouseEvent', 'CustomEvent', 'KeyboardEvent']) globalThis[k] = dom.window[k];
globalThis.confirm = () => true; globalThis.alert = (m) => console.log('ALERT', m);
dom.window.confirm = globalThis.confirm; dom.window.alert = globalThis.alert; dom.window.print = () => {};

let passed = 0, failed = 0;
function report(name, ok, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, what, timeout = 10000) {
  const t0 = performance.now();
  while (performance.now() - t0 < timeout) { try { if (await fn()) return; } catch (_) {} await sleep(50); }
  throw new Error('timeout waiting for: ' + what);
}
const view = () => document.getElementById('view');
const btn = (text, root = view()) => [...root.querySelectorAll('button')].find(b => b.textContent.trim() === text);
function type(elm, value) {
  elm.value = String(value);
  elm.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  elm.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}
async function goHome() {
  for (let i = 0; i < 6 && !view().querySelector('.sk-home'); i++) {
    const b = btn('← Home') || btn('← Back');
    if (!b) break;
    b.click();
    await sleep(200);
  }
  await until(() => view().querySelector('.sk-home'), 'home');
}
// The prepared print document sits in the view beside the screen table: screen helpers skip it.
const screenTable = (root) => root.classList && root.classList.contains('sk-print-doc') ? root : [...root.querySelectorAll('.sk-gt')].find(t => !t.closest('.sk-print-doc'));
const heads = (root = view()) => [...screenTable(root).querySelectorAll('thead th')].map(th => th.textContent.trim());
const rowsOf = (root = view()) => [...screenTable(root).querySelectorAll('tbody tr')].map(r => [...r.children].map(c => c.textContent.trim()));
const footOf = (root = view()) => [...screenTable(root).querySelectorAll('tfoot tr')].map(r => [...r.children].map(c => c.textContent.trim()));
const optionRow = (label, root = view()) => [...root.querySelectorAll('.sk-option')].find(o => o.textContent.trim().startsWith(label));

localStorage.setItem('skelekit-classregister-profile', JSON.stringify({
  teacherName: 'Mrs Bello', schoolName: 'Bright Future School', className: 'Primary 5', classArm: 'A', session: '2026/2027', term: 'Second',
}));
localStorage.setItem('skelekit-classregister-settings', JSON.stringify({
  types: [
    { id: 'ca1', name: 'CA 1', max: 20, counts: true },
    { id: 'ca2', name: 'CA 2', max: 20, counts: true },
    { id: 'ca3', name: 'CA 3', max: 20, counts: true },
    { id: 'exam', name: 'Exam', max: 40, counts: true },
  ],
  bands: [{ grade: 'A', min: 70, remark: 'Excellent' }, { grade: 'B', min: 60, remark: 'Very Good' }, { grade: 'C', min: 50, remark: 'Good' }, { grade: 'F', min: 0, remark: 'Fail' }],
  limit: 100,
}));
const { db } = await import('../generated/db.js');
const ada = await db.Pupil.add({ firstName: 'Adaeze', lastName: 'Obi', gender: 'female' });
const bola = await db.Pupil.add({ firstName: 'Bola', lastName: 'Ahmed', gender: 'male' });
const chidi = await db.Pupil.add({ firstName: 'Chidi', lastName: 'Eze', gender: 'male' });
const maths = await db.Subject.add({ name: 'Maths' });
const english = await db.Subject.add({ name: 'English' });
const science = await db.Subject.add({ name: 'Science' });
const TYPES = [['ca1', 'CA 1', 20], ['ca2', 'CA 2', 20], ['ca3', 'CA 3', 20], ['exam', 'Exam', 40]];
const stamp = { session: '2026/2027', term: 'Second' };
async function put(p, s, vals) {   // vals aligned to TYPES; null = not entered
  for (let i = 0; i < TYPES.length; i++) {
    if (vals[i] == null) continue;
    await db.Score.add({ pupil: p, subject: s, assessment: TYPES[i][1], typeId: TYPES[i][0], score: vals[i], maxScore: TYPES[i][2], ...stamp });
  }
}
await put(ada, maths, [18, 16, 14, 30]);     // 78
await put(ada, english, [10, 12, 15, 25]);   // 62
await put(ada, science, [20, 20, 20, 40]);   // 100   -> overall 80
await put(bola, maths, [10, null, 12, 20]);  // CA 2 missing: 42 of 80 = 52.5
await put(bola, english, [15, 15, 15, 30]);  // 75
await put(bola, science, [8, 8, 8, 16]);     // 40    -> overall 55.8
await put(chidi, maths, [12, 12, 12, 24]);   // 60
await put(chidi, english, [14, 14, 14, 28]); // 70
await put(chidi, science, [10, 10, 10, 20]); // 50    -> overall 60
await import('../app.js');
await until(() => view().querySelector('.sk-home'), 'boot settled on home');
await sleep(250);

async function openPupil(namePart) {
  await goHome();
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Students')).click();
  await until(() => [...view().querySelectorAll('.sk-list-row')].some(r => r.textContent.includes(namePart)), 'pupil row');
  [...view().querySelectorAll('.sk-list-row')].find(r => r.textContent.includes(namePart)).querySelector('div').click();
  await until(() => view().querySelector('.sk-row-open'), 'row expansion');
  view().querySelector('.sk-row-open').click();
  await until(() => document.querySelector('h1.detail-name'), 'pupil detail');
}
async function openClassReport() {
  await goHome();
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Scores')).click();
  await until(() => btn('Class Report'), 'class report door');
  btn('Class Report').click();
  await until(() => screenTable(view()), 'class report table');
}
const EXPECT_STUDENT = ['Subject', 'CA 1', 'CA 2', 'CA 3', 'Exam', 'Attendance', 'Overall Score', 'Grade', 'Position'];


// A loose-text offender: a leaf text element (outside tables) that runs two values together.
// Allowed: identity and context captions (letterhead, profile subline, document title, term switcher) and control labels; they name a context, they are not records.
const ALLOWED = '.sk-sep, table, .sk-print-doc, script, style, .sk-pd-foot, .sk-term-banner, .sk-setup-note, button, .sk-letterhead, .sk-print-title, .sk-profile-subline, .sk-doc-subline';
function offenders(root = view()) {
  const bad = [];
  for (const e of root.querySelectorAll('*')) {
    if (e.children.length) continue;
    if (e.closest(ALLOWED)) continue;
    const t = e.textContent.trim();
    if (!t) continue;
    if (process.env.SWEEP_DEBUG && / · /.test(t)) console.log('  ·', e.tagName, e.className, '|', e.parentElement.className, '|', t.slice(0, 60));
    if (/ · /.test(t) || (t.match(/[A-Za-z][A-Za-z ]*: \S/g) || []).length >= 2) bad.push(t.slice(0, 80));
  }
  return bad;
}
const audited = [];
function audit(screen, root = view()) {
  const bad = offenders(root);
  audited.push(screen);
  report(`${screen}: no run-on text`, bad.length === 0, bad.join(' | '));
}
async function pivot(label) { await goHome(); [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes(label)).click(); await sleep(450); }
async function discRow(label) { await goHome(); document.querySelector('.app-header__disc').click(); await sleep(80); [...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === label).click(); await sleep(450); }

// Add one attendance mark so attendance screens hold data
const { db: _db } = await import('../generated/db.js');
await _db.Attendance.add({ pupil: ada, date: '2026-12-01', status: 'present', ...stamp });
await _db.Attendance.add({ pupil: bola, date: '2026-12-01', status: 'absent', ...stamp });

audit('Home');
await discRow('Profile'); audit('Profile');
await discRow('Settings'); audit('Settings (Session, Marks Setup, Grade Bands)');
{
  const f = view().querySelectorAll('.sk-facts .sk-fact');
  report('Settings: the current session and term are fact rows', f.length >= 2 && /Current session/.test(f[0].textContent), [...f].map(x => x.textContent).join(' | '));
}
await pivot('Students');
await until(() => view().querySelector('.sk-list-row'), 'student rows');
audit('Students list');
{
  const cells = [...view().querySelectorAll('.sk-list-summary .sk-stats .sk-stat')].map(c => c.textContent.trim());
  report('Students summary is a stat strip: count, boys, girls', cells.length === 3, cells.join(' | '));
}
const bolaRow = [...view().querySelectorAll('.sk-list-row')].find(r => r.textContent.includes('Bola'));
bolaRow.querySelector('div').click();
await until(() => bolaRow.querySelector('.sk-row-open'), 'expansion');
audit('Students list, row expanded');
report('Student expansion is ruled fact rows (gender, attendance, scores, average)', bolaRow.querySelectorAll('.sk-facts .sk-fact').length >= 4, String(bolaRow.querySelectorAll('.sk-fact').length));
bolaRow.querySelector('.sk-row-open').click();
await until(() => document.querySelector('h1.detail-name'), 'detail');
await sleep(500);
audit('Student detail (header, scores, attendance records)');
{
  const metas = [...view().querySelectorAll('.detail-meta')].map(m => m.textContent.trim());
  report('Student header gives each fact its own line', metas.includes('Male') && metas.some(m => m.startsWith('Attendance:')), metas.join(' | '));
  const attRows = [...view().querySelectorAll('.sk-pair-row')];
  report('Attendance records are two-cell rows (date, status)', attRows.length >= 1 && attRows.every(r => r.children.length === 2), attRows.map(r => r.textContent).join(' | '));
  const sc = [...view().querySelectorAll('.sk-row-title')].map(r => r.textContent);
  report('Score rows keep the assessment and the subject on separate lines', sc.length > 0 && sc.every(t => !t.includes('·')), sc.join(' | '));
}
await pivot('Subjects');
await until(() => view().querySelector('.sk-list-row'), 'subject rows');
audit('Subjects list');
report('Subjects summary is a stat cell', view().querySelectorAll('.sk-list-summary .sk-stat').length === 1);
await pivot('Attendance');
await sleep(500);
audit('Attendance');
{
  const cells = [...view().querySelectorAll('.sk-list-summary .sk-stat')].map(c => c.textContent.trim());
  report('Attendance counts are stat cells: Present, Absent, Unmarked', cells.length === 3, cells.join(' | '));
}
await pivot('Scores');
await until(() => btn('Class Report'), 'scores view');
audit('Scores (list)');
{
  const t = [...view().querySelectorAll('.sk-row-title')].map(r => r.textContent);
  report('Scores list rows: name, assessment and subject on separate lines', t.length > 0 && t.every(x => !x.includes('·')), t.slice(0, 3).join(' | '));
}
btn('Add Scores').click();
await sleep(500);
audit('Scores, Add Scores flow');
await pivot('Reports');
await sleep(600);
audit('Summary (class summary and attendance summary)');
report('Summary figures are tables', view().querySelectorAll('table').length >= 1);
await openClassReport(); audit('Class Report');
report('Class Report is a table', !!screenTable(view()));
{
  await goHome();
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Scores')).click();
  await until(() => btn('Class Report'), 'scores view');
  [...view().querySelectorAll('button')].find(b => b.textContent.includes('Term · 2026/2027')).click();
  await until(() => btn('Whole Session Report'), 'session report door');
  btn('Whole Session Report').click();
  await until(() => screenTable(view()), 'session table');
  audit('Whole Session Report');
  report('Whole Session Report is a table', !!screenTable(view()));
}
await openPupil('Bola Ahmed');
btn('View Report').click();
await until(() => view().querySelector('.sk-pd-title, .sk-print-doc, table'), 'student report');
await sleep(500);
audit('Student report');
report('Student report is a table', !!view().querySelector('table'));

console.log('\nAudited ' + audited.length + ' screens: ' + audited.join(', '));
console.log(`\n${failed ? 'FAIL' : 'PASS'} structured-sweep (classregister): ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
