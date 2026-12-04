/**
 * apps/classregister/tests/grades-table.js
 *
 * Part 13 — grades are one real table at every level. Columns follow the assessment types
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

// --- student page ---
await openPupil('Bola Ahmed');
{
  report('student page: columns are Subject, the configured types in order, Attendance, Overall Score, Grade, Position',
    heads().join('|') === EXPECT_STUDENT.join('|'), heads().join('|'));
  const rows = rowsOf();
  report('student page: one row per subject', rows.map(r => r[0]).join(',') === 'English,Maths,Science', rows.map(r => r[0]).join(','));
  const m = rows.find(r => r[0] === 'Maths');
  report('student page: the score not yet entered shows a dash, never a zero', m[2] === '\u2014' && m[1] === '10' && m[3] === '12' && m[4] === '20', m.join('|'));
  report('student page: Maths overall 52.5%, grade C, 3rd in subject', m[6] === '52.5%' && m[7] === 'C' && m[8] === '3rd', m.join('|'));
  const f = footOf();
  report('student page: footer carries overall percent (55.8), grade C, class position 3rd and the remark',
    f[0][0] === 'Overall Percent' && f[0].includes('55.8%') && f[0].includes('C') && f[0][f[0].length - 1] === '3rd' && f[1].join('|') === 'Remark|Good', JSON.stringify(f));
  report('student page: no attendance marks gives a dash, not 0%', rows[0][5] === '\u2014', rows[0][5]);
  report('student page: the loose-text grade lines are gone', !/Maths: \d+\/\d+ ·/.test(view().textContent));
}

// --- class report ---
await openClassReport();
{
  const root = view();
  report('class report: opens on the current term, stated plainly', root.textContent.includes('Second Term · 2026/2027'));
  report('class report: all-subjects form, one column per subject then Average and Position',
    heads().join('|') === 'Name|English|Maths|Science|Average|Position', heads().join('|'));
  const rows = rowsOf();
  report('class report: ordered by position by default', rows.map(r => r[0]).join(',') === 'Adaeze Obi,Chidi Eze,Bola Ahmed', rows.map(r => r[0]).join(','));
  report('class report: Ada 62/78/100, average 80%, 1st', rows[0].join('|') === 'Adaeze Obi|62%|78%|100%|80%|1st', rows[0].join('|'));
  const f = footOf()[0];
  // hand-computed: (80 + 60 + 55.8) / 3 = 65.27 -> 65.3
  report('class report: footer overall percent equals the hand-computed mean (65.3%)', f[f.length - 2] === '65.3%', f.join('|'));
  report('class report: footer subject means are hand-computed (Maths 63.5%)', f[2] === '63.5%', f.join('|'));
  optionRow('By Name').click();
  await until(() => rowsOf()[0][0] === 'Bola Ahmed', 'name order');
  report('class report: Name order sorts by last name', rowsOf().map(r => r[0]).join(',') === 'Bola Ahmed,Chidi Eze,Adaeze Obi', rowsOf().map(r => r[0]).join(','));
  optionRow('Maths').click();
  await until(() => heads()[0] === 'Name' && heads().includes('Overall Score'), 'subject form');
  report('class report: one subject uses the assessment columns', heads().join('|') === 'Name|CA 1|CA 2|CA 3|Exam|Attendance|Overall Score|Grade|Position', heads().join('|'));
  const bolaRow = rowsOf().find(r => r[0] === 'Bola Ahmed');
  report('class report: the missing CA 2 is a dash in the class view', bolaRow[2] === '\u2014' && bolaRow[1] === '10', bolaRow.join('|'));
  const sf = footOf()[0];
  report('class report: subject footer is the class average overall percent (63.5%)', sf.includes('63.5%'), sf.join('|'));
  const noPast = !/past term/i.test(view().textContent);
  report('report headers never say "past term"', noPast);
  // the print document is the same table
  const pdoc = view().querySelector('.sk-print-doc');
  report('print: the prepared document carries the same headings', !!pdoc && [...pdoc.querySelectorAll('thead th')].map(t => t.textContent.trim()).join('|') === heads().join('|'), pdoc ? heads(pdoc).join('|') : 'no print doc');
}

// --- columns follow Marks Setup: add CA 4 ---
{
  document.querySelector('.app-header__disc').click();
  await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden, 'disc menu');
  [...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Settings').click();
  await until(() => view().textContent.includes('Marks Setup'), 'settings');
  btn('Add Assessment').click();
  await until(() => view().querySelector('.sk-setup-edit'), 'new type editor');
  const ed = view().querySelector('.sk-setup-edit');
  type([...ed.querySelectorAll('input')].find(i => i.type === 'text'), 'CA 4');
  type([...ed.querySelectorAll('input')].find(i => i.type === 'number'), '5');
  [...ed.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save').click();
  await sleep(300);
  await openPupil('Bola Ahmed');
  report('a new type becomes a column with no other change; its unentered scores are dashes',
    heads().join('|') === ['Subject', 'CA 1', 'CA 2', 'CA 3', 'Exam', 'CA 4', 'Attendance', 'Overall Score', 'Grade', 'Position'].join('|')
    && rowsOf().every(r => r[5] === '\u2014'), heads().join('|'));
}

// --- whole session report ---
{
  await goHome();
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Scores')).click();
  await until(() => btn('Class Report'), 'scores view');
  [...view().querySelectorAll('button')].find(b => b.textContent.includes('Term · 2026/2027')).click();
  await until(() => btn('Whole Session Report'), 'session report door');
  btn('Whole Session Report').click();
  await until(() => screenTable(view()), 'session table');
  report('session report: opens on the all-subjects form, one column per subject',
    heads().join('|') === 'Name|English|Maths|Science|Average|Position', heads().join('|'));
  const f = footOf()[0];
  report('session report: footer overall percent equals the hand-computed mean (65.3%)', f[f.length - 2] === '65.3%', f.join('|'));
  optionRow('Science').click();
  await until(() => heads().includes('Overall Score'), 'single subject session form');
  report('session report: a single subject switches to the assessment-column form',
    heads().join('|') === 'Name|CA 1|CA 2|CA 3|Exam|CA 4|Attendance|Overall Score|Grade|Position', heads().join('|'));
  const top = rowsOf()[0];
  report('session report: Science leader is Ada at 100%, A, 1st', top[0] === 'Adaeze Obi' && top[7] === '100%' && top[9] === '1st', top.join('|'));
  report('session report: no header says "past term"', !/past term/i.test(view().textContent));
  await until(() => { const d = view().querySelector('.sk-print-doc'); return d && d.querySelectorAll('thead th').length === heads().length; }, 'session print doc for the chosen subject');
  const pdoc = view().querySelector('.sk-print-doc');
  report('session report print carries the same headings', !!pdoc && [...pdoc.querySelectorAll('thead th')].map(t => t.textContent.trim()).join('|') === heads().join('|'));
  report('the grid table is frame-scrollable, first column held (sticky CSS present)',
    !!view().querySelector('.sk-gt-scroll .sk-gt') && /\.sk-gt th:first-child[^{]*\{[^}]*position: sticky/.test(readFileSync(join(appDir, '..', '..', 'kit', 'shell.css'), 'utf8')));
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
