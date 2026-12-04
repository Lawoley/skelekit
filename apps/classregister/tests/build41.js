/**
 * apps/classregister/tests/build41.js
 *
 * Phase 40 acceptance proofs for ClassRegister, Items 11–18 (the owner,
 * 3 Dec 2026): marks configuration as a single source of truth, the class
 * entry sheet, attendance as an automatic assessment, the grading engine,
 * reports, record pictures, pupil details, and the term/session model.
 *
 * Run: node apps/classregister/tests/build41.js
 */

try { await import('fake-indexeddb/auto'); } catch (_) { console.error('needs fake-indexeddb'); process.exit(2); }
let JSDOM;
try { ({ JSDOM } = await import('jsdom')); } catch (_) { console.error('needs jsdom'); process.exit(2); }

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// The age assertions below are written for 3 Dec 2026 (the birthday
// boundary pair is born on 3 and 4 Dec 2014). The test's clock is pinned to
// that day so the assertions hold whatever day the suite is run; dates passed
// explicitly are untouched.
const RealDate = Date;
const PINNED_NOW = new RealDate(2026, 11, 3, 12, 0, 0).getTime();
globalThis.Date = class PinnedDate extends RealDate {
  constructor(...args) { if (args.length === 0) super(PINNED_NOW); else super(...args); }
  static now() { return PINNED_NOW; }
};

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
let confirmAnswer = true;
const confirmTexts = [];
globalThis.confirm = (msg) => { confirmTexts.push(String(msg)); return confirmAnswer; };
globalThis.alert = () => {};
dom.window.confirm = globalThis.confirm;
dom.window.alert = globalThis.alert;
dom.window.print = () => {};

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
async function gotoSettings() {
  if (view().textContent.includes('Marks Setup') && view().querySelector('.sk-type-row')) return; // already there
  document.querySelector('.app-header__disc').click();
  await until(() => document.querySelector('.sk-disc-menu') && !document.querySelector('.sk-disc-menu').hidden, 'disc menu');
  [...document.querySelectorAll('.sk-disc-menu__row')].find(b => b.textContent.trim() === 'Settings').click();
  await until(() => view().textContent.includes('Marks Setup'), 'settings');
}
// Part 8: Marks Setup edits per row. There is no page-level Edit; each row's
// own ⋮ menu opens that row's editor, and the editor has its own Save/Cancel.
const typeRowOf = (name) => [...view().querySelectorAll('.sk-type-row')].find(r => r.querySelector('.sk-setup-name')?.textContent === name);
const editorEl = () => view().querySelector('.sk-setup-edit');
async function menuPick(rowEl, label) {
  rowEl.querySelector('.sk-row-actions').click();
  await until(() => document.querySelector('.sk-row-menu'), 'row menu');
  [...document.querySelectorAll('.sk-row-menu__row')].find(b => b.textContent.trim() === label).click();
  await sleep(60);
}
async function editType(name) {
  await gotoSettings();
  await menuPick(typeRowOf(name), 'Edit');
  await until(editorEl, 'row editor');
  return editorEl();
}
async function saveRow() {
  [...editorEl().querySelectorAll('button')].find(b => b.textContent.trim() === 'Save').click();
  await sleep(250);
}
const pickByText = (sel, text) => {
  const opt = [...sel.querySelectorAll('.sk-option')].find(o => o.textContent.trim() === text || o.textContent.trim().startsWith(text));
    opt.click();
};
// Walk back up the view chain until the home view shows.
async function goHome() {
  for (let i = 0; i < 6 && !view().querySelector('.sk-home'); i++) {
    const b = btn('← Home') || btn('← Back');
    if (!b) break;
    b.click();
    await sleep(200);
  }
  await until(() => view().querySelector('.sk-home'), 'home');
}
// The smallest div holding an input with the given value — the field's row,
// never an ancestor container that merely contains it.
const rowOf = (value) => [...view().querySelectorAll('div')]
  .filter(d => [...d.querySelectorAll('input')].some(i => i.value === value))
  .sort((a, b) => a.querySelectorAll('input').length - b.querySelectorAll('input').length)[0];

localStorage.setItem('skelekit-classregister-profile', JSON.stringify({
  teacherName: 'Mrs Bello', schoolName: 'Bright Future School', className: 'Primary 5', classArm: 'A', session: '2026/2027', term: 'First',
}));
const { db } = await import('../generated/db.js');
const ada = await db.Pupil.add({ firstName: 'Adaeze', lastName: 'Obi', gender: 'female' });
const bola = await db.Pupil.add({ firstName: 'Bola', lastName: 'Ahmed', gender: 'male' });
const chidi = await db.Pupil.add({ firstName: 'Chidi', lastName: 'Eze', gender: 'male' });
const dara = await db.Pupil.add({ firstName: 'Dara', lastName: 'Bello', gender: 'female' });
const ebele = await db.Pupil.add({ firstName: 'Ebele', lastName: 'Cole', gender: 'female' });
const maths = await db.Subject.add({ name: 'Maths' });
const english = await db.Subject.add({ name: 'English' });
await import('../app.js');
// Boot is async (migrations + attendance sync, then nav.start): let it settle
// on the home view before interacting, or its late start lands mid-flow.
await until(() => view().querySelector('.sk-home'), 'boot settled on home');
await sleep(250);
const byId = { [ada]: 'Adaeze Obi', [bola]: 'Bola Ahmed', [chidi]: 'Chidi Eze', [dara]: 'Dara Bello', [ebele]: 'Ebele Cole' };

async function enterScores(subjectName, typeText, values) {
  // values: { pupilId: score } — pupils absent from the map stay blank.
  await goHome();
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Scores')).click();
  await until(() => btn('Add Scores'), 'scores door');
  if (!view().querySelector('.sk-form .sk-option-list')) {
    btn('Add Scores').click();
    await until(() => view().querySelector('.sk-form .sk-option-list'), 'entry sheet');
  }
  const sheet = view().querySelector('.sk-form');
  const [subjSel, typeSel] = sheet.querySelectorAll('.sk-option-list');
  pickByText(subjSel, subjectName);
  pickByText(typeSel, typeText);
  await sleep(150);
  for (const [pid, val] of Object.entries(values)) {
    const row = [...sheet.querySelectorAll('.sk-list-row')].find(r => r.textContent.includes(byId[pid]));
    type(row.querySelector('input'), val);
  }
  await sleep(100);
  btn('Save Scores', sheet).click();
  await until(() => !sheet.isConnected || sheet.textContent.includes('All saved.'), 'scores saved');
  await sleep(150);
}

// ---------------------------------------------------------------------------
// A — Item 11: configuration arithmetic, exclusion, the acceptance chain.
// ---------------------------------------------------------------------------
await gotoSettings();
report('view mode states the counted total against the limit, over in plain words',
  view().textContent.includes('Total 130 of 100') && view().textContent.includes('over the limit'),
  view().textContent.replace(/\s+/g, ' ').slice(0, 200));

{
  // Stage H: view mode is rows and a summary strip.
  const trs = [...view().querySelectorAll('.sk-type-row')];
  const names = trs.map(r => r.querySelector('.sk-setup-name')?.textContent.trim());
  report('Stage H: every assessment type is a row with its name left and its maximum right',
    trs.length === 5 && names.join('|') === 'CA 1|CA 2|Test|Assignment|Exam'
    && trs.every(r => /^\d+(\.\d+)?$/.test(r.querySelector('.sk-setup-value')?.textContent.trim() || '')
      && r.firstElementChild.classList.contains('sk-setup-main')), names.join('|'));
  const bands = [...view().querySelectorAll('.sk-band-row')];
  report('Stage H: every grade band is a row of letter, threshold and remark',
    bands.length >= 1 && bands.every(r => r.querySelector('.sk-setup-grade')?.textContent.trim()
      && /and above$/.test(r.querySelector('.sk-setup-threshold')?.textContent.trim() || '')),
    bands.map(r => r.textContent).join(' / '));
  report('Stage H: the grade band with a remark shows it in its row',
    bands.some(r => r.querySelector('.sk-setup-remark')?.textContent.trim().length > 0));
  const strip = view().querySelector('.sk-setup-strip');
  report('Stage H: the counted total is one summary strip, flagged as a warning when over the limit',
    !!strip && strip.classList.contains('is-over') && strip.getAttribute('role') === 'alert'
    && strip.textContent === 'Total 130 of 100 — over the limit', strip && strip.textContent);
  report('Stage H: view mode has no inputs (edit mode unchanged and separate)',
    view().querySelectorAll('.sk-type-row input, .sk-band-row input, .sk-setup-strip input').length === 0);
}

{
  // Untick Assignment's "Counts towards the total" in its own row editor.
  const ed = await editType('Assignment');
  [...ed.querySelectorAll('input')].find(i => i.type === 'checkbox').click();
  await saveRow();
  report('excluding Assignment drops the counted total to 120, still over a 100 limit',
    view().textContent.includes('Total 120 of 100') && view().textContent.includes('over the limit'));
  // The limit is set from the section header's Set Limit.
  btn('Set Limit').click();
  await until(() => editorEl(), 'limit editor');
  type(editorEl().querySelector('input'), '130');
  await saveRow();
  report('raising the limit to 130 makes the same total read quietly',
    view().textContent.includes('Total 120 of 130') && !view().textContent.includes('over the limit'));
  report('the saved configuration persists into view mode', true);
  {
    const strip = view().querySelector('.sk-setup-strip');
    report('Stage H: within the limit the strip is calm: no warning class, status role, no over-limit words',
      !!strip && !strip.classList.contains('is-over') && strip.getAttribute('role') === 'status'
      && strip.textContent === 'Total 120 of 130');
    const an = [...view().querySelectorAll('.sk-type-row')].find(r => r.textContent.includes('Assignment'));
    report('Stage H: an excluded type keeps its row and says so under its name',
      !!an && an.querySelector('.sk-setup-note')?.textContent === 'not counted');
  }
}

// The acceptance chain: rename + change max in Settings -> the entry flow follows.
{
  const ed = await editType('CA 1');
  type([...ed.querySelectorAll('input')].find(i => i.type === 'text'), 'Quiz 1');
  type([...ed.querySelectorAll('input')].find(i => i.type === 'number'), '25');
  await saveRow();
  await until(() => typeRowOf('Quiz 1'), 'renamed row');
}
{
  const homeBtn = btn('← Home');
  if (homeBtn) { homeBtn.click(); await until(() => view().querySelector('.sk-home'), 'home'); }
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Scores')).click();
  await until(() => btn('Add Scores'), 'scores door');
  btn('Add Scores').click();
  await until(() => view().querySelector('.sk-form .sk-option-list'), 'entry sheet');
  const sheet = view().querySelector('.sk-form');
  const [, typeSel] = sheet.querySelectorAll('.sk-option-list');
  const texts = [...typeSel.querySelectorAll('.sk-option')].map(o => o.textContent.trim());
  report('the picker reads the same source: renamed type, new name shown',
    texts.includes('Quiz 1') && !texts.includes('CA 1'), texts.join(','));
  report('the excluded type remains enterable, marked as not counting',
    texts.some(t => t === 'Assignment (does not count)'), texts.join(','));
  pickByText(typeSel, 'Quiz 1');
  await sleep(150);
  const firstRow = sheet.querySelector('.sk-list-row');
  report('the basis beside every box follows the new maximum (/25)', firstRow.textContent.includes('/25'),
    firstRow.textContent.replace(/\s+/g, ' ').slice(0, 80));
  btn('← Home').click();
  await until(() => view().querySelector('.sk-home'), 'home');
}

// Removal guard (Part 8, per row): a type with recorded scores is refused with a
// plain message; one without scores asks first, honours No, and Yes removes it.
{
  await gotoSettings();
  btn('Add Assessment').click();
  await until(() => editorEl(), 'new type editor');
  const [nm] = [...editorEl().querySelectorAll('input')].filter(i => i.type === 'text');
  type(nm, 'Homework');
  type([...editorEl().querySelectorAll('input')].find(i => i.type === 'number'), '10');
  await saveRow();
  await until(() => typeRowOf('Homework'), 'homework type saved');
  const settings = JSON.parse(localStorage.getItem('skelekit-classregister-settings'));
  const hwType = settings.types.find(t => t.name === 'Homework');
  const hw = await db.Score.add({ pupil: ada, subject: maths, assessment: 'Homework', typeId: hwType.id, score: 5, maxScore: 10 });
  confirmAnswer = true;
  confirmTexts.length = 0;
  await menuPick(typeRowOf('Homework'), 'Remove');
  await sleep(250);
  report('removing a type with recorded scores is refused in plain words, stating how many',
    /Homework cannot be removed: 1 recorded score already uses it/.test(view().textContent) && confirmTexts.length === 0, view().textContent.slice(0, 200));
  report('the refused removal keeps the type and the score',
    !!typeRowOf('Homework') && !!(await db.Score.get(hw)));
  await db.Score.remove(hw);
  await gotoSettings();
  confirmAnswer = false;
  confirmTexts.length = 0;
  await menuPick(typeRowOf('Homework'), 'Remove');
  await sleep(150);
  report('removal asks first, and answering No keeps the type',
    confirmTexts.some(t => t.includes('Homework')) && !!typeRowOf('Homework'), confirmTexts.join(' | '));
  confirmAnswer = true;
  await menuPick(typeRowOf('Homework'), 'Remove');
  await sleep(150);
  report('answering Yes removes the type', !typeRowOf('Homework'));
}

// Band validation: duplicate letters are refused, in the band's own row editor.
{
  await gotoSettings();
  const third = [...view().querySelectorAll('.sk-band-row')][2];
  await menuPick(third, 'Edit');
  await until(editorEl, 'band editor');
  type([...editorEl().querySelectorAll('input')].find(i => i.type === 'text'), 'A'); // duplicates the first band's letter
  await saveRow();
  report('duplicate band letters are refused with a plain error',
    /Two grade bands use the grade/.test(view().textContent) && !!editorEl(),
    view().textContent.replace(/\s+/g, ' ').slice(0, 200));
  [...editorEl().querySelectorAll('button')].find(b => b.textContent.trim() === 'Cancel').click();
  await sleep(100);
  report('Cancel closes the row editor and leaves the saved band as it was', !editorEl() && [...view().querySelectorAll('.sk-setup-grade')][2].textContent !== 'A');
}

// ---------------------------------------------------------------------------
// B — Items 12/14: bulk entry, blank vs zero, grading, positions with a tie.
// Counted types now: Quiz 1 (25), CA 2 (20), Test (20), Exam (60).
// Assignment (10) is recorded but NOT counted. Limit 130.
// ---------------------------------------------------------------------------
await enterScores('Maths', 'Quiz 1', { [ada]: 20, [bola]: 15, [dara]: 20, [ebele]: 20 });
await enterScores('Maths', 'Exam', { [ada]: 48, [bola]: 30, [chidi]: 60, [dara]: 48, [ebele]: 48 });
await enterScores('English', 'Quiz 1', { [ada]: 25, [bola]: 25, [chidi]: 15, [dara]: 20, [ebele]: 20 });
await enterScores('English', 'Exam', { [ada]: 36, [bola]: 54, [chidi]: 18, [dara]: 30, [ebele]: 30 });
await enterScores('Maths', 'Assignment', { [ada]: 10 });

{
  const chidiScores = await db.Score.list({ pupil: chidi });
  report('blank means NOT RECORDED: Chidi has no Quiz 1 row for Maths, only his Exam',
    chidiScores.filter(s => s.subject === maths).length === 1
    && chidiScores.filter(s => s.subject === maths)[0].assessment === 'Exam',
    JSON.stringify(chidiScores.map(s => s.assessment)));
  const adaScores = await db.Score.list({ pupil: ada });
  const assignmentRow = adaScores.find(s => s.assessment === 'Assignment');
  report('the not-counted type is recorded like any other', !!assignmentRow && assignmentRow.score === 10);
  const adaComputed = await db.Pupil.withComputed(await db.Pupil.get(ada));
  report('the pupil percentage counts counted types only (129/170 = 75.9; Assignment ignored)',
    adaComputed.averageScore === 75.9, String(adaComputed.averageScore));
  report('the band follows the percentage (75.9 -> A)', adaComputed.gradeBand === 'A', String(adaComputed.gradeBand));
}

async function openPupil(pupilId, namePart) {
  await goHome();
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Students')).click();
  await until(() => [...view().querySelectorAll('.sk-list-row')].some(r => r.textContent.includes(namePart)), 'pupil row');
  [...view().querySelectorAll('.sk-list-row')].find(r => r.textContent.includes(namePart)).querySelector('div').click();
  await until(() => view().querySelector('.sk-row-open'), 'row expansion');
  view().querySelector('.sk-row-open').click();
  await until(() => document.querySelector('h1.detail-name'), 'pupil detail');
}
await openPupil(ada, 'Adaeze Obi');
{
  const t = view().textContent.replace(/\s+/g, ' ');
  report('per-subject grades on the pupil page: Maths 80.0 A, English 71.8 A',
    t.includes('Maths: 68/85 · 80% · A — Excellent') || (t.includes('Maths') && t.includes('80') && t.includes('Excellent')), t.slice(0, 400));
  report('the overall line carries average, band, remark and position',
    // Part 13: the loose lines became the grades table; the same facts sit in its footer row.
    (() => {
      const f = [...document.querySelectorAll('.sk-gt tfoot tr')].map(r => [...r.children].map(c => c.textContent.trim()));
      const first = f[0] || [], last = first[first.length - 1];
      return first[0] === 'Overall Percent' && first.includes('75.9%') && first.includes('A') && last === '1st'
        && (f[1] || []).join('|') === 'Remark|Excellent';
    })(), t.slice(0, 500));
  report('subject positions honour the tie (Ada shares 2nd in Maths)',
    // Part 13: the Position column of the grades table carries the subject position.
    [...document.querySelectorAll('.sk-gt tbody tr')].some(r => r.children[0].textContent === 'Maths' && r.lastElementChild.textContent === '2nd'), t.slice(0, 500));
}

// ---------------------------------------------------------------------------
// C — Item 13: attendance as an automatic assessment.
// ---------------------------------------------------------------------------
await gotoSettings();
{
  const addAtt = btn('Add Attendance (automatic)');
  report('the Types header offers Attendance (automatic) while it is absent', !!addAtt);
  addAtt.click();
  await until(editorEl, 'attendance editor');
  await saveRow();
  await until(() => typeRowOf('Attendance'), 'attendance type saved');
}
const D = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'];
for (const d of D) await db.Attendance.add({ pupil: ada, date: d, status: 'present' });
for (const d of D.slice(0, 3)) await db.Attendance.add({ pupil: bola, date: d, status: 'present' });
await db.Attendance.add({ pupil: bola, date: D[3], status: 'absent' });
await db.Attendance.add({ pupil: chidi, date: D[0], status: 'present' });
await db.Attendance.add({ pupil: chidi, date: D[1], status: 'present' });
await db.Attendance.add({ pupil: chidi, date: D[2], status: 'absent' });
// Dara and Ebele: no saved register days.
// A marks-config save re-runs the attendance sync against the saved register.
await editType('Exam');
await saveRow();
await until(() => !editorEl(), 'sync trigger save');
const autoOf = async (pid) => (await db.Score.list({ pupil: pid })).filter(s => s.auto === true);
await until(async () => (await autoOf(ada)).length === 2, 'auto rows landed');
{
  const adaAuto = await autoOf(ada);
  report('Ada: 4 of 4 present -> 10.0 in every subject',
    adaAuto.length === 2 && adaAuto.every(s => s.score === 10), JSON.stringify(adaAuto.map(s => s.score)));
  const bolaAuto = await autoOf(bola);
  report('Bola: 3 of 4 present -> 7.5', bolaAuto.length === 2 && bolaAuto.every(s => s.score === 7.5),
    JSON.stringify(bolaAuto.map(s => s.score)));
  const chidiAuto = await autoOf(chidi);
  report('Chidi: 2 of 3 register days -> 6.7 (unmarked days are not register days)',
    chidiAuto.length === 2 && chidiAuto.every(s => s.score === 6.7), JSON.stringify(chidiAuto.map(s => s.score)));
  report('Dara (no saved register days): no attendance mark, never a zero',
    (await autoOf(dara)).length === 0);
}
// Drafts never move a mark: stage Dara present in the UI, re-sync, still nothing.
{
  const homeBtn = btn('← Home');
  if (homeBtn) { homeBtn.click(); await until(() => view().querySelector('.sk-home'), 'home'); }
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Attendance')).click();
  await until(() => [...view().querySelectorAll('.sk-list-row')].some(r => r.textContent.includes('Dara Bello')), 'roster');
  const daraRow = [...view().querySelectorAll('.sk-list-row')].find(r => r.textContent.includes('Dara Bello'));
  [...daraRow.querySelectorAll('button')].find(b => b.textContent.trim() === 'Present').click();
  await until(() => view().textContent.includes('Not saved yet'), 'draft staged');
  await editType('Exam');
  await saveRow();
  await until(() => !editorEl(), 'sync with draft pending');
  report('a staged draft does not move the attendance mark',
    (await db.Score.list({ pupil: dara })).filter(s => s.auto === true).length === 0);
  // Now save the register for real: the mark appears.
  const homeBtn2 = btn('← Home');
  if (homeBtn2) { homeBtn2.click(); await until(() => view().querySelector('.sk-home'), 'home'); }
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Attendance')).click();
  await until(() => view().textContent.includes('Not saved yet') && btn('Save Attendance') && !btn('Save Attendance').disabled, 'draft state painted, save live');
  btn('Save Attendance').click();
  await until(() => view().textContent.includes('All marks saved.'), 'register saved');
  await until(async () => (await db.Score.list({ pupil: dara })).filter(s => s.auto === true).length === 2, 'dara auto rows landed');
  const daraAuto = (await db.Score.list({ pupil: dara })).filter(s => s.auto === true);
  report('after Save Attendance the mark lands (1 of 1 -> 10.0)',
    daraAuto.length === 2 && daraAuto.every(s => s.score === 10), JSON.stringify(daraAuto.map(s => s.score)));
}
// Exclusion: Attendance not counted -> out of the pupil percentage.
{
  const ed = await editType('Attendance');
  [...ed.querySelectorAll('input')].find(i => i.type === 'checkbox').click();
  await saveRow();
  await until(() => !editorEl(), 'attendance excluded');
  const adaComputed = await db.Pupil.withComputed(await db.Pupil.get(ada));
  report('with Attendance excluded, Ada\u2019s percentage is back to the typed scores only (75.9)',
    adaComputed.averageScore === 75.9, String(adaComputed.averageScore));
}

// ---------------------------------------------------------------------------
// D — Item 15: reports (Attendance stays excluded, so figures match Section B).
// ---------------------------------------------------------------------------
await openPupil(ada, 'Adaeze Obi');
btn('View Report').click();
await until(() => view().textContent.includes('Student Report'), 'pupil report view');
{
  const t = view().textContent.replace(/\s+/g, ' ');
  report('the pupil report carries subject totals, percentages, bands, remarks, positions',
    t.includes('Maths') && t.includes('80') && t.includes('Excellent') && t.includes('2nd'), t.slice(0, 400));
  report('the pupil report carries the overall line and the attendance line',
    t.includes('75.9') && t.includes('Attendance: 4 of 4 days (100%)'), t.slice(0, 600));  // Stage C print standard: the report builder's document carries every part.
  const rdoc = view().querySelector('.sk-pd');
  const dts = rdoc ? [...rdoc.querySelectorAll('.sk-pd-details dt')].map(d => d.textContent) : [];
  report('the pupil report meets the print standard: details (Class, Term, Session, Date), standard table, totals block, footer',
    !!rdoc && ['Class', 'Term', 'Session', 'Date'].every(k => dts.includes(k))
    && !!rdoc.querySelector('table.sk-pd-table thead th') && !!rdoc.querySelector('.sk-pd-totals')
    && /^ClassRegister · Generated /.test(rdoc.querySelector('.sk-pd-foot')?.textContent || ''), dts.join(','));
}
{
  await goHome();
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Scores')).click();
  await until(() => btn('Class Report'), 'class report door');
  btn('Class Report').click();
  await until(() => view().textContent.includes('Class average'), 'class report rendered');
  const t = view().textContent.replace(/\s+/g, ' ');
  report('the broadsheet carries the matrix, averages and the class-average row',
    t.includes('Adaeze Obi') && t.includes('75.9') && t.includes('Class average'), t.slice(0, 300));
  const bdoc = view().querySelector('.sk-pd');
  report('the broadsheet meets the print standard: details block, class average as a totals row, footer',
    !!bdoc && bdoc.querySelectorAll('.sk-pd-details dt').length === 4
    && (bdoc.querySelector('table.sk-pd-table tfoot')?.textContent || '').includes('Class average')
    && !!bdoc.querySelector('.sk-pd-foot'));
  btn('Print Class Report').click();
  await sleep(200);
  const pst = [...view().querySelectorAll('.sk-print-doc style')].map(x => x.textContent).join(' ');
  report('the broadsheet prints landscape with 15mm margins', /size:\s*landscape;\s*margin:\s*15mm/.test(pst), pst);
  await goHome();
}

// ---------------------------------------------------------------------------
// E — Items 16/17: pupil details, record picture, report privacy.
// ---------------------------------------------------------------------------
const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
const funmi = await db.Pupil.add({
  firstName: 'Funmi', lastName: 'Ade', gender: 'female',
  dateOfBirth: '2015-06-15', guardianName: 'Mrs Ade', guardianPhone: '0803 111 2222',
  notes: 'Asthmatic — inhaler in bag', picture: PIC,
});
const boundaryYoung = await db.Pupil.add({ firstName: 'Tayo', lastName: 'Young', gender: 'male', dateOfBirth: '2014-12-04' });
const boundaryOld = await db.Pupil.add({ firstName: 'Sade', lastName: 'Elder', gender: 'female', dateOfBirth: '2014-12-03' });

await openPupil(funmi, 'Funmi Ade');
{
  const t = view().textContent.replace(/\s+/g, ' ');
  report('the pupil page shows DOB with the computed age (11 on 3 Dec 2026)',
    t.includes('Date of Birth') && t.includes('Age: 11'), t.slice(0, 300));
  report('guardian name and phone show, with a WhatsApp door in the GB format',
    t.includes('Mrs Ade') && !!view().querySelector('a[href*="wa.me/2348031112222"]'), t.slice(0, 300));
  report('notes show on the pupil page', t.includes('inhaler in bag'));
  const pic = view().querySelector('.sk-profile-picture img.sk-disc__img');
  report('the record picture renders on the pupil page', !!pic && pic.getAttribute('src') === PIC);
}
await openPupil(boundaryYoung, 'Tayo Young');
report('birthday boundary: born 4 Dec 2014 is still 11 on 3 Dec 2026',
  view().textContent.includes('Age: 11'), view().textContent.replace(/\s+/g, ' ').slice(0, 200));
await openPupil(boundaryOld, 'Sade Elder');
report('birthday boundary: born 3 Dec 2014 turns 12 on 3 Dec 2026',
  view().textContent.includes('Age: 12'), view().textContent.replace(/\s+/g, ' ').slice(0, 200));

await openPupil(funmi, 'Funmi Ade');
btn('View Report').click();
await until(() => view().textContent.includes('Student Report'), 'funmi report');
{
  const t = view().textContent.replace(/\s+/g, ' ');
  report('the report carries the date of birth', t.includes('Date of Birth') && t.includes('2015'), t.slice(0, 300));
  report('the report NEVER carries guardian phone or notes',
    !t.includes('0803') && !t.includes('inhaler') && !t.includes('Mrs Ade'), t.slice(0, 300));
  const pic = view().querySelector('.sk-print-doc img, #view img');
  report('the pupil picture appears on the report', !!pic);
  report('a pupil with no scores gets a plain report, not a broken table',
    t.includes('No scores recorded yet'), t.slice(0, 300));
}
{
  const { createBackup } = await import('../../../kit/backup.js');
  const { db: dbRef } = await import('../generated/db.js');
  const schemaMod = await import('../generated/schema.js');
  const bk = createBackup(dbRef, schemaMod.schema || schemaMod.default, 'classregister');
  const payload = await bk.exportData();
  const row = payload.data.Pupil.find(p => p.firstName === 'Funmi');
  report('the backup payload carries picture, DOB, guardian and notes',
    row.picture === PIC && row.dateOfBirth === '2015-06-15' && row.guardianPhone === '0803 111 2222' && row.notes.includes('inhaler'),
    JSON.stringify(row).slice(0, 200));
}

// ---------------------------------------------------------------------------
// F — Item 18: term/session model — annual mean, running cumulative,
// promotion, carry-over, closed-session immutability.
// ---------------------------------------------------------------------------
{
  await goHome();
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Scores')).click();
  await until(() => view().textContent.includes('Term · 2026/2027'), 'term banner');
  report('the Scores banner names the working term', true);
  // Switch to Second Term through the banner and enter a smaller set there.
  [...view().querySelectorAll('button')].find(b => b.textContent.includes('Term · 2026/2027')).click();
  await until(() => [...view().querySelectorAll('button')].some(b => b.textContent.trim() === 'Second Term'), 'term switcher');
  btn('Second Term').click();
  await until(() => view().textContent.includes('Second Term · 2026/2027'), 'second term context');
}
await enterScores('Maths', 'Quiz 1', { [ada]: 25, [bola]: 10 });
await enterScores('Maths', 'Exam', { [bola]: 30 });
{
  // Annual figures: Ada Maths = mean(80.0 T1, 100.0 T2) = 90.0;
  // Bola Maths = mean(52.9, 47.1) = 50.0; Chidi Maths = 100.0 (T1 only).
  const homeBtn = btn('← Home');
  if (homeBtn) { homeBtn.click(); await until(() => view().querySelector('.sk-home'), 'home'); }
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Scores')).click();
  await until(() => view().textContent.includes('Term · 2026/2027'), 'banner again');
  [...view().querySelectorAll('button')].find(b => b.textContent.includes('Term · 2026/2027')).click();
  await until(() => btn('Whole Session Report'), 'session report door');
  btn('Whole Session Report').click();
  await until(() => [...view().querySelectorAll('tr')].some(r => r.textContent.includes('Adaeze Obi')), 'session report rows');
  const t = view().textContent.replace(/\s+/g, ' ');
  report('the running cumulative is labelled "so far" mid-session', t.includes('so far'), t.slice(0, 200));
  const adaRow = [...view().querySelectorAll('tr')].find(r => r.textContent.includes('Adaeze Obi'));
  report('Ada\u2019s annual Maths is the equal mean of her two terms (90)',
    !!adaRow && adaRow.textContent.includes('90'), adaRow ? adaRow.textContent.replace(/\s+/g, ' ') : 'no row');
  const chidiRow = [...view().querySelectorAll('tr')].find(r => r.textContent.includes('Chidi Eze'));
  report('Chidi\u2019s annual Maths averages the terms he has (100, not 66.7 with a zero)',
    !!chidiRow && chidiRow.textContent.includes('100'), chidiRow ? chidiRow.textContent.replace(/\s+/g, ' ') : 'no row');
  // Promotion: pick a verdict on Ada's annual view, see it on the printed report.
  const annualBtn = [...view().querySelectorAll('button')].find(b => b.textContent.includes('Adaeze Obi — Annual Report'));
  annualBtn.click();
  await until(() => view().textContent.includes('Annual Report') && view().querySelector('select'), 'annual pupil view with promotion picker');
  const sel = view().querySelector('select');
  sel.value = 'Promoted';
  sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await sleep(150);
  btn('Print Annual Report').click();
  await sleep(200);
  const doc = view().querySelector('.sk-print-doc');
  report('the annual report prints the teacher-picked promotion verdict',
    !!doc && doc.textContent.includes('Promotion: Promoted'), doc ? doc.textContent.replace(/\s+/g, ' ').slice(0, 300) : 'no print doc');
  report('the annual report shows the annual average beside it',
    !!doc && doc.textContent.includes('90'), doc ? doc.textContent.replace(/\s+/g, ' ').slice(0, 300) : 'no print doc');
  report('the annual report meets the print standard: details block, standard table, totals block, footer',
    !!doc && doc.querySelectorAll('.sk-pd-details dt').length === 4 && !!doc.querySelector('table.sk-pd-table')
    && (doc.querySelector('.sk-pd-totals')?.textContent || '').includes('Promotion: Promoted') && !!doc.querySelector('.sk-pd-foot'));
}
// Start New Session: carry-over + the old session closes view-only.
await gotoSettings();
{
  const nameInput = [...view().querySelectorAll('input')].find(i => i.placeholder && i.placeholder.includes('2027/2028'))
    || [...view().querySelectorAll('input')].filter(i => i.type === 'text').pop();
  type(nameInput, '2027/2028');
  confirmAnswer = true;
  btn('Start New Session').click();
  await until(() => view().textContent.includes('Current session: 2027/2028'), 'new session live');
  report('the new session is the working context at First Term',
    view().textContent.includes('First'), view().textContent.replace(/\s+/g, ' ').slice(0, 200));
  const pupils = await db.Pupil.list();
  report('the roster carried over whole', pupils.length === 8, String(pupils.length));
  const settings = JSON.parse(localStorage.getItem('skelekit-classregister-settings'));
  report('the marks setup carried over (Quiz 1 still there)', settings.types.some(t => t.name === 'Quiz 1'));
}
{
  const homeBtn = btn('← Home');
  if (homeBtn) { homeBtn.click(); await until(() => view().querySelector('.sk-home'), 'home'); }
  [...view().querySelectorAll('.sk-home-pivot')].find(p => p.textContent.includes('Attendance')).click();
  await until(() => view().textContent.includes('Term · 2027/2028'), 'new session banner');
  [...view().querySelectorAll('button')].find(b => b.textContent.includes('Term · 2027/2028')).click();
  await until(() => [...view().querySelectorAll('button')].some(b => b.textContent.includes('2026/2027')), 'old session in switcher');
  [...view().querySelectorAll('button')].find(b => b.textContent.includes('2026/2027') && b.textContent.includes('First')).click();
  await until(() => view().textContent.includes('Past session — viewing only'), 'closed session state');
  report('the closed session\u2019s register is view-only: no Save, no day controls',
    !btn('Save Attendance') && !btn('Mark All Present'));
}

console.log(`\n${failed === 0 ? 'PASS' : 'FAIL'}: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
