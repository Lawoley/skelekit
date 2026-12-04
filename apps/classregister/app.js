/**
 * ClassRegister — app wiring (hand-written).
 *
 * All data access flows through generated/db.js and generated/forms.js.
 * Reports render through kit/reports.js. No direct Dexie imports.
 * This app never imports anything from apps/gbesebook.
 * Fully offline: IndexedDB only, no fetch of app data.
 */

import { db } from './generated/db.js';
import { formFor, listFor, forms } from './generated/forms.js';
import { schema } from './generated/schema.js';
import { createFormEngine } from '../../kit/forms.js';
import { createBackup } from '../../kit/backup.js';
import { createReportEngine, formatDateDisplay } from '../../kit/reports.js';
import { createProfile } from '../../kit/profile.js';
import { createTheme } from '../../kit/theme.js';
import { createSettings } from '../../kit/settings.js';
import { createAutoBackup } from '../../kit/autobackup.js';
import { createDrive } from '../../kit/drive.js';
import { createLock, renderLockScreen } from '../../kit/lock.js';
import { DRIVE_CLIENT_ID } from './config.js';
import { renderHome, setHeroHeadline, clearHeroHeadline } from '../../kit/home.js';
import { createNav, registerDirtyCheck, DISCARD_MESSAGE } from '../../kit/nav.js';
import { composePersonName, migratePersonNames } from '../../kit/person.js';
import { createRecordPicture } from '../../kit/record-picture.js';
import { completeActionRows } from '../../kit/actions.js';
import { statStrip, factList } from '../../kit/structured.js';
import { createPreparedPrint } from '../../kit/printnow.js';
import { buildPrintDoc, printTable, printTotals, pdAdd, gridTable } from '../../kit/printdoc.js';


// Ask the browser to keep this phone's data after the first successful save.
(function requestPersistOnFirstSave() {
  try {
    let asked = false;
    const askOnce = () => {
      if (asked) return;
      asked = true;
      try {
        if (navigator.storage && navigator.storage.persist) {
          Promise.resolve(navigator.storage.persist()).catch(() => {});
        }
      } catch (e) { /* never break the app */ }
    };
    for (const entity of schema.entities) {
      const accessor = db[entity.name];
      if (!accessor) continue;
      for (const method of ['add', 'update']) {
        const original = accessor[method];
        if (typeof original !== 'function') continue;
        accessor[method] = async (...args) => {
          const result = await original.apply(accessor, args);
          askOnce();
          return result;
        };
      }
    }
  } catch (e) { /* never break the app */ }
})();

const BUILD = 'v2.0 · 3 Dec 2026';

const reports = createReportEngine(db);
const profile = createProfile(schema);

const viewEl = document.getElementById('view');
const indicatorEl = document.getElementById('offlineIndicator');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const personName = (r) => composePersonName(r);
const byPersonName = (a, b) => personName(a).localeCompare(personName(b), undefined, { sensitivity: 'base' });
const byLastName = (a, b) => String(a.lastName || '').localeCompare(String(b.lastName || ''), undefined, { sensitivity: 'base' }) || String(a.firstName || '').localeCompare(String(b.firstName || ''), undefined, { sensitivity: 'base' });
const plural = (n, one, many) => (n === 1 ? one : many);
const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
const byRecent = (a, b) => b.id - a.id;
const byAvgDesc = (a, b) => (((b.averageScore ?? -1)) - ((a.averageScore ?? -1))) || byPersonName(a, b);
const byOldest = (a, b) => a.id - b.id;

// Subjects order: one remembered choice per app, used by the Subjects list and
// by the subject chooser in class scores entry.
const SUBJECT_SORT_KEY = 'skelekit-classregister-subject-sort';
const SUBJECT_SORTS = [
  { key: 'name-asc', label: 'Name A to Z', compare: byName },
  { key: 'name-desc', label: 'Name Z to A', compare: (a, b) => byName(b, a) },
  { key: 'added', label: 'Order added', compare: byOldest },
];
function subjectSortKey() {
  let k = null;
  try { k = localStorage.getItem(SUBJECT_SORT_KEY); } catch (_) { /* storage blocked */ }
  return SUBJECT_SORTS.some(x => x.key === k) ? k : 'name-asc';
}
function setSubjectSortKey(k) { try { localStorage.setItem(SUBJECT_SORT_KEY, k); } catch (_) { /* storage blocked */ } }
function subjectComparator() { return SUBJECT_SORTS.find(x => x.key === subjectSortKey()).compare; }

const CR_SETTINGS_KEY = 'skelekit-classregister-settings';
const DEFAULT_TYPES = [
  { id: 'ca1', name: 'CA 1', max: 20, counts: true },
  { id: 'ca2', name: 'CA 2', max: 20, counts: true },
  { id: 'test', name: 'Test', max: 20, counts: true },
  { id: 'assignment', name: 'Assignment', max: 10, counts: true },
  { id: 'exam', name: 'Exam', max: 60, counts: true },
];
const DEFAULT_BANDS = [
  { grade: 'A', min: 70, remark: 'Excellent' }, { grade: 'B', min: 60, remark: 'Very Good' },
  { grade: 'C', min: 50, remark: 'Good' }, { grade: 'D', min: 45, remark: 'Fair' },
  { grade: 'E', min: 40, remark: 'Pass' }, { grade: 'F', min: 0, remark: 'Fail' },
];
const DEFAULT_LIMIT = 100;

const slugOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'type';
function freshTypeId(name, taken) {
  const base = 't-' + slugOf(name);
  let id = base;
  for (let n = 2; taken.has(id); n++) id = base + n;
  taken.add(id);
  return id;
}

function loadCRSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(CR_SETTINGS_KEY) || 'null');
    if (raw && Array.isArray(raw.types) && raw.types.length && Array.isArray(raw.bands) && raw.bands.length) {
      const taken = new Set(raw.types.filter(t => t && t.id).map(t => String(t.id)));
      const types = raw.types.map(t => {
        const out = { ...t };
        if (!out.id) out.id = freshTypeId(out.name, taken);
        if (out.counts === undefined) out.counts = true;
        return out;
      });
      const bands = raw.bands.map(b => {
        const out = { ...b };
        if (out.remark === undefined || out.remark === null) {
          const d = DEFAULT_BANDS.find(x => x.grade === out.grade);
          out.remark = d ? d.remark : '';
        }
        return out;
      });
      const limit = Number.isFinite(Number(raw.limit)) && Number(raw.limit) > 0 ? Number(raw.limit) : DEFAULT_LIMIT;
      return { types, bands, limit };
    }
  } catch (_) {}
  return { types: DEFAULT_TYPES.map(t => ({ ...t })), bands: DEFAULT_BANDS.map(b => ({ ...b })), limit: DEFAULT_LIMIT };
}
let crSettings = loadCRSettings();

function saveCRSettings() {
  try { localStorage.setItem(CR_SETTINGS_KEY, JSON.stringify(crSettings)); } catch (_) {}
  applyAssessmentConfig();
}

let originalAverageRule = null;
let originalAttendanceRule = null;
function applyAssessmentConfig() {
  const pupil = schema.entities.find(e => e.name === 'Pupil');
  if (!pupil || !Array.isArray(pupil.computed)) return;
  const def = pupil.computed.find(c => c.name === 'gradeBand');
  if (def) {
    const bands = [...crSettings.bands].sort((a, b) => b.min - a.min);
    const parts = bands.map((b, i) => {
      const hi = i === 0 ? 100 : Math.round((bands[i - 1].min - 0.1) * 10) / 10;
      return b.grade + ' = ' + b.min + '-' + hi;
    });
    def.rule = 'from averageScore: ' + parts.join(', ') + '; empty if the student has no scores';
  }
  const avg = pupil.computed.find(c => c.name === 'averageScore');
  if (avg) {
    if (originalAverageRule === null) originalAverageRule = avg.rule;
    const counted = crSettings.types.filter(t => t.counts !== false);
    avg.rule = counted.length === crSettings.types.length
      ? originalAverageRule
      : originalAverageRule + '; counting type ids: ' + counted.map(t => t.id).join(', ');
    avg.rule += contextSuffix();
  }
  const att = pupil.computed.find(c => c.name === 'attendancePercent');
  if (att) {
    if (originalAttendanceRule === null) originalAttendanceRule = att.rule;
    att.rule = originalAttendanceRule + contextSuffix();
  }
}
function contextSuffix() {
  const v = ctxNow(), h = termStamp();
  return '; context: view=' + v.session + '|' + v.term + '; home=' + h.session + '|' + h.term;
}

const scoreHasTypeId = () => {
  const sc = schema.entities.find(e => e.name === 'Score');
  return !!(sc && sc.fields.some(f => f.name === 'typeId'));
};

async function migrateScores() {
  const types = crSettings.types;
  const canType = scoreHasTypeId();
  for (const s of await db.Score.list()) {
    const t = types.find(t => String(t.name).toLowerCase() === String(s.assessment || '').toLowerCase());
    const patch = {};
    if (s.maxScore === undefined || s.maxScore === null) patch.maxScore = t ? t.max : 100;
    if (canType && !s.typeId && t) patch.typeId = t.id;
    if (Object.keys(patch).length) await db.Score.update(s.id, patch);
  }
}

// ---- Term keying ----
function termStamp() {
  let v = {};
  try { v = profile.load() || {}; } catch (_) {}
  return { session: String(v.session || '').trim(), term: String(v.term || '').trim() };
}
const SESSIONS_KEY = 'skelekit-classregister-sessions';
const TERM_NAMES = ['First', 'Second', 'Third'];
let viewCtx = null; // null = follow the profile
function ctxNow() { return viewCtx || termStamp(); }
// A report opens on the current term; the term control on the report can still look back.
function resetToCurrentTerm() {
  if (!viewCtx) return;
  viewCtx = null;
  applyAssessmentConfig();
}
function sameCtx(a, b) { return a.session === b.session && a.term === b.term; }
function closedSessions() {
  try {
    const o = JSON.parse(localStorage.getItem(SESSIONS_KEY) || '{}');
    return o && Array.isArray(o.closed) ? o.closed.map(String) : [];
  } catch (_) { return []; }
}
// Every session ever started is recorded by name, open or closed.
function startedSessions() {
  try {
    const o = JSON.parse(localStorage.getItem(SESSIONS_KEY) || '{}');
    return o && Array.isArray(o.all) ? o.all.map(String) : [];
  } catch (_) { return []; }
}
function isClosedSession(sess) {
  return closedSessions().includes(sess) && sess !== termStamp().session;
}
function ctxEditable() { return ctxNow().session === termStamp().session; }
function inCtx(row, ctx) {
  const home = termStamp();
  const s = row.session || home.session, t = row.term || home.term;
  return s === ctx.session && t === ctx.term;
}
// The kit list only takes an equality filter, which hides unstamped rows. This engine reads
// Score through the same inCtx test the computed figures use, so an unstamped record shows
// where it is counted.
const ctxForms = createFormEngine({
  ...db,
  Score: { ...db.Score, list: async (f) => (await db.Score.list(f)).filter(r => inCtx(r, ctxNow())) },
});
function ctxListFor(entityName, options) {
  return ctxForms.renderList(schema, entityName, options);
}
async function knownSessions() {
  const set = new Set();
  const home = termStamp().session;
  if (home) set.add(home);
  for (const x of closedSessions()) if (x) set.add(x);
  for (const x of startedSessions()) if (x) set.add(x);
  for (const r of [...(await db.Score.list()), ...(await db.Attendance.list())]) if (r.session) set.add(r.session);
  return [...set];
}
function setViewCtx(ctx) {
  viewCtx = ctx && !sameCtx(ctx, termStamp()) ? { session: ctx.session, term: ctx.term } : null;
  applyAssessmentConfig();
  const cur = nav.current();
  if (cur) navigate(cur.view, cur.params || {});
}
async function migrateTermKeys() {
  const stamp = termStamp();
  for (const table of [db.Score, db.Attendance]) {
    for (const r of await table.list()) {
      if (!r.session && !r.term) await table.update(r.id, { ...stamp });
    }
  }
}
applyAssessmentConfig();

function autoSuffix() {
  const m = document.createElement('span');
  m.className = 'sk-muted-text';
  m.textContent = ' · automatic';
  return m;
}

// ---- Attendance as an automatic assessment ----
async function syncAttendanceAssessment(ctx = termStamp()) {
  const type = crSettings.types.find(t => t.auto === 'attendance');
  const scores = await db.Score.list();
  if (!type) {
    for (const r of scores) if (r.auto === true && inCtx(r, ctx)) await db.Score.remove(r.id);
    return;
  }
  const nameLc = String(type.name).toLowerCase();
  const mine = scores.filter(r => inCtx(r, ctx) && (r.typeId
    ? r.typeId === type.id
    : (r.auto === true && String(r.assessment || '').toLowerCase() === nameLc)));
  const counts = new Map();
  for (const a of (await db.Attendance.list()).filter(r => inCtx(r, ctx))) {
    const c = counts.get(a.pupil) || { present: 0, days: 0 };
    if (a.status === 'present' || a.status === 'absent') {
      c.days++;
      if (a.status === 'present') c.present++;
    }
    counts.set(a.pupil, c);
  }
  const subjects = await db.Subject.list();
  const pupils = await db.Pupil.list();
  const stamp = { session: ctx.session, term: ctx.term };
  for (const p of pupils) {
    const c = counts.get(p.id);
    const pupilRows = mine.filter(r => r.pupil === p.id);
    if (!c || c.days === 0) {
      for (const r of pupilRows) await db.Score.remove(r.id);
      continue;
    }
    const mark = Math.round((c.present / c.days) * type.max * 10) / 10;
    for (const subj of subjects) {
      const rows = pupilRows.filter(r => r.subject === subj.id);
      const values = {
        pupil: p.id, subject: subj.id, assessment: type.name, typeId: type.id,
        score: mark, maxScore: type.max, auto: true, ...stamp,
      };
      if (rows.length) {
        await db.Score.update(rows[0].id, values);
        for (const extra of rows.slice(1)) await db.Score.remove(extra.id);
      } else {
        await db.Score.add(values);
      }
    }
    for (const r of pupilRows) if (!subjects.some(x => x.id === r.subject)) await db.Score.remove(r.id);
  }
  const pupilIds = new Set(pupils.map(p => p.id));
  for (const r of mine) if (!pupilIds.has(r.pupil)) await db.Score.remove(r.id);
}
async function syncAllAttendanceTerms() {
  const home = termStamp();
  const seen = new Map();
  const add = (c) => seen.set(c.session + '|' + c.term, c);
  add(home);
  for (const a of await db.Attendance.list()) {
    add({ session: a.session || home.session, term: a.term || home.term });
  }
  for (const c of seen.values()) await syncAttendanceAssessment(c);
}
let attendanceSyncChain = Promise.resolve();
function queueAttendanceSync(ctx = null) {
  attendanceSyncChain = attendanceSyncChain
    .then(() => (ctx ? syncAttendanceAssessment(ctx) : syncAllAttendanceTerms()))
    .catch(() => {});
  return attendanceSyncChain;
}
window.addEventListener('skelekit:marks-config-saved', () => { queueAttendanceSync(); });

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

/** Tiny string hash (djb2) — enough to detect schema changes. */
function hashString(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  }
  return String(h >>> 0);
}

function clearView() {
  viewEl.innerHTML = '';
  viewEl.classList.remove('view-enter');
  void viewEl.offsetWidth;
  viewEl.classList.add('view-enter');
}

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function viewHeader(title, onBack, backLabel = '← Back') {
  const box = el('div');
  if (onBack) {
    const back = el('button', 'btn-text back-btn', backLabel);
    back.addEventListener('click', onBack);
    box.appendChild(back);
  }
  box.appendChild(el('h1', null, title));
  return box;
}

/** Build a .band-chip element for a grade band letter (A–F). */
function bandChip(band) {
  const letter = String(band || '').trim().toLowerCase();
  if (!/^[a-f]$/.test(letter)) return el('span', null, band || '—');
  const chip = el('span', `band-chip band-${letter}`, String(band).trim().toUpperCase());
  chip.title = 'Grade band';
  return chip;
}

/** Map of pupil id -> pupil, for name lookups in score rows. */
async function pupilMap() {
  const map = new Map();
  for (const p of await db.Pupil.list()) map.set(p.id, p);
  return map;
}

/** Map of subject id -> subject. */
async function subjectMap() {
  const map = new Map();
  for (const s of await db.Subject.list()) map.set(s.id, s);
  return map;
}

// ---------------------------------------------------------------------------
// Offline indicator — always visible, never scary
// ---------------------------------------------------------------------------

function updateIndicator() {
  if (navigator.onLine) {
    indicatorEl.className = 'offline-indicator is-online';
    indicatorEl.textContent = 'Online';
  } else {
    indicatorEl.className = 'offline-indicator is-offline';
    indicatorEl.textContent = 'Offline — records are saved in this browser';
  }
}
window.addEventListener('online', updateIndicator);
window.addEventListener('offline', updateIndicator);
updateIndicator();

// ---------------------------------------------------------------------------
// Schema hash — the regeneration shimmer
// ---------------------------------------------------------------------------

const SCHEMA_HASH_KEY = 'classregister-schema-hash';

function readStoredHash() {
  try { return window.localStorage.getItem(SCHEMA_HASH_KEY); }
  catch (_) { return null; }
}

function storeHash(h) {
  try { window.localStorage.setItem(SCHEMA_HASH_KEY, h); }
  catch (_) { /* private mode must never break the app */ }
}

function showRegenerationShimmer() {
  clearView();
  const line = el('p', 'sk-shimmer-line', 'Rebuilt from its schema');
  line.style.margin = '0 0 16px 0';
  viewEl.appendChild(line);
  for (let i = 0; i < 3; i++) {
    viewEl.appendChild(el('div', 'sk-skeleton-card'));
  }
}

// ---------------------------------------------------------------------------
// Tab bar / view router
// ---------------------------------------------------------------------------

async function renderView(viewName, params = {}) {
  clearHeroHeadline();
  clearView();
  switch (viewName) {
    case 'home':        return renderHomeView();
    case 'profile':     return renderProfileView();
    case 'settings':    return renderSettingsView();
    case 'setup':       return renderSetupView();
    case 'pupils':      return renderPupilsView();
    case 'pupil':       return renderPupilDetailView(params.pupilId, params);
    case 'subjects':    return renderSubjectsView();
    case 'attendance':  return renderAttendanceView();
    case 'scores':      return renderScoresView(params);
    case 'summary':     return renderSummaryView();
    case 'session-report': return renderSessionReportView();
    case 'pupil-annual-report': return renderPupilAnnualReportView(params.pupilId, params.session);
    case 'pupil-report': return renderPupilReportView(params.pupilId);
    case 'class-report': return renderClassReportView();
    default:            return renderPupilsView();
  }
}

const nav = createNav({ render: (view, params) => renderView(view, params) });
function navigate(viewName, params = {}) { nav.go(viewName, params); }

// ---- Term banner + switcher ----
function termBannerLabel(ctx, { plain = false } = {}) {
  const home = termStamp();
  let label = ctx.term + ' Term' + (ctx.session ? ' · ' + ctx.session : '');
  // A report states the term and session it covers and nothing else; the view-only note
  // belongs to the working screens where editing happens.
  if (plain) return label;
  if (ctx.session !== home.session) label += ' — past session, viewing only';
  else if (ctx.term !== home.term) label += ' — past term';
  return label;
}
function renderTermBanner({ plain = false } = {}) {
  const box = el('div');
  box.style.marginBottom = '16px';
  const btn = el('button', 'btn btn-block', termBannerLabel(ctxNow(), { plain }));
  btn.setAttribute('aria-expanded', 'false');
  const panel = el('div', 'sk-list');
  panel.hidden = true;
  btn.addEventListener('click', async () => {
    if (!panel.hidden) { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); return; }
    panel.innerHTML = '';
    const home = termStamp();
    const choose = (c) => { panel.hidden = true; setViewCtx(c); };
    const opts = [];
    const addRow = (label, value, handler) => opts.push({ value, label, handler });
    const now = ctxNow();
    for (const t of TERM_NAMES) addRow(t + ' Term', home.session + '|' + t, () => choose({ session: home.session, term: t }));
    for (const sess of (await knownSessions()).filter(x => x !== home.session).sort()) {
      for (const t of TERM_NAMES) addRow(t + ' Term · ' + sess + ' — viewing only', sess + '|' + t, () => choose({ session: sess, term: t }));
    }
    panel.appendChild(forms.createOptionList({
      options: opts,
      current: now.session + '|' + now.term,
      ariaLabel: 'Term',
      onChoose: (v, o) => o.handler(),
    }));
    const wholeList = forms.createOptionList({
      options: [{ value: 'session-report', label: 'Whole Session Report' }],
      ariaLabel: 'Reports',
      onChoose: () => { panel.hidden = true; navigate('session-report'); },
    });
    panel.appendChild(wholeList);
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
  });
  box.append(btn, panel);
  return box;
}

// ---------------------------------------------------------------------------
// Whole-session layer: annual engine, class annual report, individual annual report
// ---------------------------------------------------------------------------
const PROMOTIONS_KEY = 'skelekit-classregister-promotions';
const PROMOTION_VERDICTS = ['Promoted', 'Promoted on Trial', 'Advised to Repeat'];
function loadPromotions() {
  try {
    const o = JSON.parse(localStorage.getItem(PROMOTIONS_KEY) || '{}');
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  } catch (_) { return {}; }
}
function promotionFor(session, pupilId) {
  const m = loadPromotions()[session];
  const v = m && typeof m === 'object' ? m[pupilId] : '';
  return PROMOTION_VERDICTS.includes(v) ? v : '';
}
function savePromotion(session, pupilId, verdict) {
  const all = loadPromotions();
  const m = all[session] && typeof all[session] === 'object' ? all[session] : {};
  if (verdict) m[pupilId] = verdict; else delete m[pupilId];
  all[session] = m;
  try { localStorage.setItem(PROMOTIONS_KEY, JSON.stringify(all)); } catch (_) { /* storage blocked */ }
}
const round2 = (v) => Math.round(Number(v) * 100) / 100;
const round1 = (v) => Math.round(Number(v) * 10) / 10;

async function annualSubjectGrades(pupilId, session) {
  const byTerm = {};
  for (const term of TERM_NAMES) byTerm[term] = await subjectGrades(pupilId, { session, term });
  return annualGradesFrom(byTerm);
}
function annualGradesFrom(byTerm) {
  const ids = new Map();
  for (const term of TERM_NAMES) for (const g of byTerm[term]) ids.set(g.subjectId, g.subjectName);
  const out = [];
  for (const [subjectId, subjectName] of ids) {
    const terms = {};
    const have = [];
    for (const term of TERM_NAMES) {
      const g = byTerm[term].find(x => x.subjectId === subjectId);
      terms[term] = g ? g.percentage : null;
      if (g) have.push(g.percentage);
    }
    if (!have.length) continue;
    const annual = round2(have.reduce((s, v) => s + v, 0) / have.length);
    const band = bandFor(annual);
    out.push({ subjectId, subjectName, terms, annual, band, remark: band ? band.remark : '' });
  }
  out.sort((x, y) => x.subjectName.localeCompare(y.subjectName));
  return out;
}
async function annualOverall(pupilId, session) {
  const grades = await annualSubjectGrades(pupilId, session);
  if (!grades.length) return null;
  const average = round2(grades.reduce((s, g) => s + g.annual, 0) / grades.length);
  const band = bandFor(average);
  return { average, band, remark: band ? band.remark : '' };
}
// Annual figures for every pupil from three term tables (one pass per term).
async function computeAnnualTable(session) {
  const tables = {};
  for (const term of TERM_NAMES) tables[term] = await computeClassTable({ session, term });
  const pupils = await db.Pupil.list();
  const grades = new Map(), overall = new Map();
  const subjEntries = new Map(), overallEntries = [];
  for (const p of pupils) {
    const byTerm = {};
    for (const term of TERM_NAMES) byTerm[term] = tables[term].grades.get(p.id) || [];
    const out = annualGradesFrom(byTerm);
    grades.set(p.id, out);
    let ov = null;
    if (out.length) {
      const average = round2(out.reduce((s, g) => s + g.annual, 0) / out.length);
      const band = bandFor(average);
      ov = { average, band, remark: band ? band.remark : '' };
      overallEntries.push({ pupilId: p.id, value: average });
    }
    overall.set(p.id, ov);
    for (const g of out) {
      if (!subjEntries.has(g.subjectId)) subjEntries.set(g.subjectId, []);
      subjEntries.get(g.subjectId).push({ pupilId: p.id, value: g.annual });
    }
  }
  const subjectPositions = new Map();
  for (const [id, entries] of subjEntries) subjectPositions.set(id, positionsFor(entries));
  return { grades, overall, subjectPositions, overallPositions: positionsFor(overallEntries) };
}
async function annualSubjectPositions(subjectId, session) {
  const entries = [];
  for (const p of await db.Pupil.list()) {
    const g = (await annualSubjectGrades(p.id, session)).find(x => x.subjectId === subjectId);
    if (g) entries.push({ pupilId: p.id, value: g.annual });
  }
  return positionsFor(entries);
}
async function annualOverallPositions(session) {
  const entries = [];
  for (const p of await db.Pupil.list()) {
    const o = await annualOverall(p.id, session);
    if (o) entries.push({ pupilId: p.id, value: o.average });
  }
  return positionsFor(entries);
}
async function cumulativeAttendance(pupilId, session) {
  const home = termStamp().session;
  const rows = (await db.Attendance.list({ pupil: pupilId })).filter(r => (r.session || home) === session);
  let present = 0, days = 0;
  for (const r of rows) {
    if (r.status === 'present') { present++; days++; }
    else if (r.status === 'absent') days++;
  }
  return { present, days, pct: days ? Math.round(1000 * present / days) / 10 : null };
}
async function termsWithGradedData(session) {
  let n = 0;
  for (const term of TERM_NAMES) {
    const t = await computeClassTable({ session, term });
    for (const g of t.grades.values()) if (g.length) { n++; break; }
  }
  return n;
}

// --- Print standard: every document opens with the same details block (Class, Term, Session, Date) ---
const APP_NAME = 'ClassRegister';
function crDetails(ctx, dateISO, termLabel) {
  let v = {};
  try { v = profile.load() || {}; } catch (_) {}
  const cls = [v.className, v.classArm].map(x => String(x || '').trim()).filter(Boolean).join(' ');
  return [
    ['Class', cls],
    ['Term', termLabel || (ctx.term ? ctx.term + ' Term' : '')],
    ['Session', ctx.session],
    ['Date', formatDateDisplay(dateISO || todayISO())],
  ];
}
function crDoc(title, details, opts = { letterheadOnScreen: true }) {
  return buildPrintDoc(profile, APP_NAME, title, details, [], opts);
}

async function buildSessionReport(session, { subject = 'all', order = 'position' } = {}) {
  const doc = crDoc('Whole Session Report \u2014 ' + session, crDetails({ session, term: '' }, null, 'All terms'));
  const model = await sessionGradeModel(session);
  if (!gradeSubjectNames(model).length) {
    pdAdd(doc, el('p', null, 'No scores recorded yet for this session.'));
    return doc;
  }
  pdAdd(doc, gradeTableFor(model, subject, order));
  return doc;
}

async function buildAnnualPupilReport(pupil, session) {
  const doc = crDoc('Annual Report — ' + session, crDetails({ session, term: '' }, null, 'All terms'));

  const idRow = el('div');
  idRow.style.cssText = 'display:flex;gap:16px;align-items:center;margin:12px 0;';
  if (pupil.picture) {
    const img = el('img');
    img.src = pupil.picture;
    img.alt = personName(pupil);
    img.style.cssText = 'width:84px;height:84px;object-fit:cover;border-radius:12px;';
    idRow.appendChild(img);
  }
  const block = el('div');
  block.appendChild(el('h2', null, personName(pupil)));
  const second = profile.secondLine();
  if (second) block.appendChild(el('div', 'sk-doc-subline', second));
  if (pupil.dateOfBirth) {
    const age = ageFromISO(pupil.dateOfBirth);
    block.appendChild(el('div', null, 'Date of Birth: ' + formatDateDisplay(pupil.dateOfBirth)));
    if (age != null) block.appendChild(el('div', null, 'Age: ' + age));
  }
  idRow.appendChild(block);
  pdAdd(doc, idRow);

  const table = await computeAnnualTable(session);
  const grades = table.grades.get(pupil.id) || [];
  if (grades.length) {
    const pct = (v) => v == null ? '—' : v + '%';
    const rows = [];
    for (const g of grades) {
      const pos = (table.subjectPositions.get(g.subjectId) || new Map()).get(pupil.id);
      rows.push([g.subjectName, pct(g.terms.First), pct(g.terms.Second), pct(g.terms.Third),
        round1(g.annual) + '%', g.band ? g.band.grade : '', g.remark || '', pos ? ordinal(pos) : '']);
    }
    pdAdd(doc, reportTable(['Subject', 'First', 'Second', 'Third', 'Annual', 'Grade', 'Remark', 'Position'], rows));
  } else {
    pdAdd(doc, el('p', null, 'No scores recorded yet for this session.'));
  }
  const totalsCells = [];
  const ov = table.overall.get(pupil.id) || null;
  if (ov) {
    const opos = table.overallPositions.get(pupil.id);
    let line = `Annual Average: ${round1(ov.average)}%`;
    if (ov.band) line += ` · ${ov.band.grade} — ${ov.remark}`;
    if (opos) line += ` · ${ordinal(opos)} in class`;
    totalsCells.push(['', line]);
  }
  const att = await cumulativeAttendance(pupil.id, session);
  totalsCells.push(['', att.days === 0
    ? 'Attendance for the session: no register days yet'
    : `Attendance for the session: ${att.present} of ${att.days} days (${att.pct}%)`]);
  const verdict = promotionFor(session, pupil.id);
  totalsCells.push(['', 'Promotion: ' + (verdict || 'not recorded')]);
  pdAdd(doc, printTotals(totalsCells));
  return doc;
}

async function renderSessionReportView() {
  viewEl.appendChild(viewHeader('Whole Session Report', () => nav.backTo('home'), '← Home'));
  const sessions = (await knownSessions()).sort();
  let shown = termStamp().session;
  const gstate = { subject: 'all', order: 'position' };
  const body = el('div');
  viewEl.appendChild(body);
  async function draw() {
    body.innerHTML = '';
    if (sessions.length > 1) {
      body.appendChild(el('div', 'sk-picker-title', 'Session'));
      body.appendChild(forms.createOptionList({
        options: sessions.map(x => ({ value: x, label: x })),
        current: shown,
        ariaLabel: 'Session',
        onChoose: (x) => { shown = x; gstate.subject = 'all'; draw(); },
      }));
    }
    const partial = shown === termStamp().session && (await termsWithGradedData(shown)) < 3;
    const title = 'Whole Session Report — ' + shown + (partial ? ' (so far)' : '');
    const h = el('h2', null, title);
    h.style.margin = '8px 0 12px 0';
    body.appendChild(h);
    const model = await sessionGradeModel(shown);
    if (gradeSubjectNames(model).length) body.appendChild(gradeControls(model, gstate, draw));
    const report = await buildSessionReport(shown, gstate);
    const printed = report.querySelector('.sk-print-title');
    if (printed) printed.textContent = title;
    body.appendChild(report);

    const pupils = [...(await db.Pupil.list())].sort(byLastName);
    body.appendChild(el('div', 'sk-picker-title', 'Individual annual reports'));
    body.appendChild(forms.createOptionList({
      options: pupils.map(p => ({ value: p.id, label: personName(p) + ' — Annual Report' })),
      ariaLabel: 'Individual annual reports',
      onChoose: (id) => navigate('pupil-annual-report', { pupilId: id, session: shown }),
    }));

    const printBtn = el('button', 'btn btn-primary', 'Print Class Annual Report');
    printBtn.type = 'button';
    printBtn.style.marginTop = '16px';
    const sess = shown;
    body.appendChild(printBtn);
    // The printed title matches the one on screen, "(so far)" included.
    wirePrint(printBtn, async () => {
      const d = await buildSessionReport(sess, gstate);
      const t = d.querySelector('.sk-print-title');
      if (t) t.textContent = title;
      return d;
    }, '@page { size: landscape; margin: 15mm; }');
  }
  await draw();
}

async function renderPupilAnnualReportView(pupilId, session) {
  const pupil = await db.Pupil.get(pupilId);
  if (!pupil) {
    viewEl.appendChild(viewHeader('Student not found', () => nav.backTo('session-report')));
    return;
  }
  session = session || ctxNow().session;
  viewEl.appendChild(viewHeader('Annual Report', () => nav.backTo('session-report'), '← Back'));
  const holder = el('div');
  viewEl.appendChild(holder);
  holder.appendChild(await buildAnnualPupilReport(pupil, session));
  let annualPrint = null;

  if (session === termStamp().session) {
    const ov = await annualOverall(pupil.id, session);
    const row = el('div');
    row.style.cssText = 'display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:16px;';
    row.appendChild(el('span', null, 'Annual average: ' + (ov ? round1(ov.average) + '%' : '—')));
    const sel = el('select', 'sk-input');
    sel.setAttribute('aria-label', 'Promotion');
    const opts = [['', 'Choose…'], ...PROMOTION_VERDICTS.map(v => [v, v])];
    for (const [value, label] of opts) {
      const o = el('option', null, label);
      o.value = value;
      sel.appendChild(o);
    }
    sel.value = promotionFor(session, pupil.id);
    sel.addEventListener('change', async () => {
      savePromotion(session, pupil.id, sel.value);
      holder.innerHTML = '';
      holder.appendChild(await buildAnnualPupilReport(pupil, session));
      // The verdict is part of the printed report: prepare the document again.
      if (annualPrint) await annualPrint.prepare();
    });
    row.appendChild(sel);
    viewEl.appendChild(row);
  }
  const printBtn = el('button', 'btn btn-primary', 'Print Annual Report');
  printBtn.type = 'button';
  printBtn.style.marginTop = '16px';
  viewEl.appendChild(printBtn);
  annualPrint = wirePrint(printBtn, () => buildAnnualPupilReport(pupil, session));
}

function renderSessionSettingsSection() {
  const wrap = el('div');
  wrap.style.marginTop = '24px';
  viewEl.appendChild(wrap);
  const stamp = termStamp();
  wrap.appendChild(el('h2', null, 'Session'));
  wrap.appendChild(factList([['Current session', stamp.session || '(not set)'], ['Term', (stamp.term || 'First') + ' Term']]));
  const inp = el('input', 'sk-input');
  inp.type = 'text';
  inp.placeholder = 'New session, e.g. 2026/2027';
  inp.setAttribute('aria-label', 'New session name');
  const msg = el('p', null, '');
  msg.style.cssText = 'color:var(--color-danger);font-weight:600;display:none;';
  const btn = el('button', 'btn', 'Start New Session');
  btn.type = 'button';
  btn.style.marginTop = '12px';
  const fail = (t) => { msg.textContent = t; msg.style.display = ''; };
  btn.addEventListener('click', () => {
    msg.style.display = 'none';
    const name = inp.value.trim();
    const cur = termStamp();
    if (!name) return fail('Enter a name for the new session.');
    if (/[;|]/.test(name)) return fail('A session name cannot contain ; or |.');
    if (name === cur.session) return fail('That is already the current session. Enter a new name.');
    if (!window.confirm(`Start ${name}? ${cur.session || 'The current session'} will close and become viewing-only — its records stay, printable, never deleted. Students, subjects and the marks setup carry over.`)) return;
    let o = {};
    try { o = JSON.parse(localStorage.getItem(SESSIONS_KEY) || '{}') || {}; } catch (_) { o = {}; }
    const closed = Array.isArray(o.closed) ? o.closed.map(String) : [];
    if (cur.session && !closed.includes(cur.session)) closed.push(cur.session);
    const all = Array.isArray(o.all) ? o.all.map(String) : [];
    for (const x of [cur.session, name]) if (x && !all.includes(x)) all.push(x);
    try { localStorage.setItem(SESSIONS_KEY, JSON.stringify({ ...o, closed, all })); } catch (_) { /* storage blocked */ }
    profile.save({ ...profile.load(), session: name, term: 'First' });
    viewCtx = null;
    applyAssessmentConfig();
    profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') });
    navigate('settings');
  });
  wrap.append(inp, msg, btn);
}

// ---------------------------------------------------------------------------
// Pupils view — the roster
// ---------------------------------------------------------------------------

async function renderHomeView() {
  const pupils = await db.Pupil.list();
  const subjects = await db.Subject.list();
  const marks = await db.Attendance.list({ date: todayISO() });
  const present = marks.filter(m => m.status === 'present').length;
  const unmarked = pupils.length - marks.length;
  const stats = [
    { label: 'Students', value: String(pupils.length) },
    { label: 'Subjects', value: String(subjects.length) },
  ];
  const attendanceSub = marks.length > 0 && unmarked > 0 ? `${unmarked} unmarked` : '';
  // Term running rate: same saved register rows and present/absent counting as the attendance
  // assessment (inCtx on the current session + term), whole-percent like the Attendance summary.
  const termRows = (await db.Attendance.list()).filter(r => inCtx(r, termStamp()) && (r.status === 'present' || r.status === 'absent'));
  const termPresent = termRows.filter(r => r.status === 'present').length;
  const termNote = termRows.length ? `This term: ${Math.round(100 * termPresent / termRows.length)}%` : undefined;
  setHeroHeadline({
    label: "Today's Attendance",
    value: marks.length === 0 ? 'Not marked yet' : `${present} of ${marks.length} present`,
    sub: attendanceSub || undefined,
    note: termNote,
    secondary: marks.length === 0 ? undefined
      : { label: 'Attendance Rate', value: Math.round(100 * present / marks.length) + '%', inBar: false },
    glance: marks.length === 0 ? 'Not marked' : undefined,
    barExtra: [{ label: 'Students', value: String(pupils.length) }],
  });
  const pivots = [
    { label: 'Students', view: 'pupils', icon: 'people' },
    { label: 'Subjects', view: 'subjects', icon: 'book' },
    { label: 'Attendance', view: 'attendance', icon: 'check' },
    { label: 'Scores', view: 'scores', icon: 'star' },
    { label: 'Reports', view: 'summary', icon: 'chart' },
  ];
  viewEl.appendChild(renderHome({
    identity: profile.displayName(),
    stats,
    pivots,
    notice: autoBackup.renderPrompt(),
    setupPrompt: profile.displayName() ? null : { label: 'Set up your school profile', view: 'profile' },
    onNavigate: (v) => navigate(v),
  }));
}

function renderProfileView() {
  viewEl.appendChild(viewHeader('Profile', () => nav.backTo('home'), '← Home'));
  const profileHead = profile.renderProfileHeader();
  if (profileHead) viewEl.appendChild(profileHead);
  viewEl.appendChild(profile.renderProfileForm({
    onSaved: () => { profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') }); navigate('profile'); },
  }));
}

function renderSettingsView() {
  viewEl.appendChild(viewHeader('Settings', () => nav.backTo('home'), '← Home'));
  viewEl.appendChild(createSettings({
    schema, profile, backup, theme, lock,
    downloadName: 'ClassRegister Backup.json',
    driveClientId: DRIVE_CLIENT_ID,
    appDisplayName: 'ClassRegister',
    hasRecords: () => backup.hasData(),
    autoBackup,
    onRestored: async () => { await migrateTermKeys(); profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') }); navigate('pupils'); },
  }));
  renderCRSettingsSections();
  renderSessionSettingsSection();
}

function renderCRSettingsSections() {
  const wrap = el('div');
  wrap.style.marginTop = '24px';
  viewEl.appendChild(wrap);
  const counted = (types) => types.reduce((n, t) => n + (t.counts !== false && Number.isFinite(Number(t.max)) ? Number(t.max) : 0), 0);
  const rowStyle = 'display:flex;gap:10px;margin-bottom:8px;align-items:center;flex-wrap:wrap;';

  // One row, band or limit is open for editing at a time. `editing` is
  // { kind: 'type'|'band'|'limit', key, draft }; it is a draft until its own Save.
  let editing = null;
  let message = '';
  let editDirty = () => false;
  registerDirtyCheck(() => wrap.isConnected && !!editing && editDirty());

  const persist = () => {
    saveCRSettings();
    window.dispatchEvent(new CustomEvent('skelekit:marks-config-saved'));
  };
  const close = () => { editing = null; message = ''; editDirty = () => false; draw(); };
  const note = (text) => { message = text; draw(); };

  function field(labelText, input) {
    const l = el('label', 'sk-setup-field');
    l.style.cssText = 'display:flex;flex-direction:column;gap:4px;flex:1 1 120px;min-width:0;';
    l.append(el('span', 'sk-muted-text', labelText), input);
    return l;
  }
  function textInput(value, label) {
    const i = el('input', 'sk-input'); i.type = 'text'; i.value = value; i.setAttribute('aria-label', label);
    return i;
  }
  function numInput(value, label) {
    const i = el('input', 'sk-input'); i.type = 'number'; i.value = Number.isFinite(value) ? value : ''; i.setAttribute('aria-label', label);
    return i;
  }
  const numVal = (i) => (i.value === '' ? NaN : Number(i.value));

  // The in-place editor card: fields, an error line, Save and Cancel for this row alone.
  function editorCard(className, fields, onSave, snapshot) {
    const card = el('div', 'sk-setup-row sk-setup-edit ' + className);
    card.style.cssText = 'flex-direction:column;align-items:stretch;';
    const fl = el('div'); fl.style.cssText = rowStyle; fl.append(...fields);
    const cue = el('span', 'sk-muted-text', ''); cue.style.display = 'none';
    cue.textContent = 'Not saved yet';
    const err = el('p', null, ''); err.setAttribute('role', 'alert');
    err.style.cssText = 'color:var(--color-danger);font-weight:600;display:none;margin:0 0 8px;';
    const fail = (m) => { err.textContent = m; err.style.display = ''; };
    const save = el('button', 'btn btn-primary', 'Save'); save.type = 'button';
    const cancel = el('button', 'btn', 'Cancel'); cancel.type = 'button';
    cancel.addEventListener('click', close);
    const btns = el('div'); btns.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;align-items:center;';
    btns.append(save, cancel);
    const clean = snapshot();
    editDirty = () => snapshot() !== clean;
    card.addEventListener('input', () => { cue.style.display = editDirty() ? '' : 'none'; err.style.display = 'none'; });
    save.addEventListener('click', async () => { err.style.display = 'none'; await onSave(fail); });
    btns.appendChild(cue);
    card.append(fl, err, btns);
    return card;
  }

  // ---- Assessment types ----
  function typeEditor(t, isNew) {
    const nm = textInput(t.name, 'Name'); nm.placeholder = 'Name';
    const mx = numInput(t.max, 'Maximum');
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = t.counts !== false;
    const cl = el('label'); cl.style.cssText = 'display:flex;gap:8px;align-items:center;min-height:44px;';
    cl.append(cb, document.createTextNode('Counts towards the total'));
    const snap = () => JSON.stringify([nm.value, mx.value, cb.checked]);
    const card = editorCard('sk-type-row', [field('Name', nm), field('Maximum', mx), cl], async (fail) => {
      const name = nm.value.trim();
      const max = numVal(mx);
      if (!name) return fail('Every assessment needs a name.');
      if (/[,;]/.test(name)) return fail('Assessment names cannot contain commas or semicolons (' + name + ').');
      if (crSettings.types.some(o => o.id !== t.id && String(o.name).trim().toLowerCase() === name.toLowerCase())) return fail('Two assessments are named "' + name + '". Names must be different.');
      if (!Number.isFinite(max) || !(max > 0)) return fail('The maximum for ' + name + ' must be a number above 0.');
      const next = { id: t.id, name, max, counts: cb.checked };
      if (t.auto) next.auto = t.auto;
      crSettings.types = isNew ? [...crSettings.types, next] : crSettings.types.map(o => (o.id === t.id ? next : o));
      persist();
      close();
    }, snap);
    return card;
  }

  async function removeType(t) {
    const scores = await db.Score.list();
    const used = scores.filter(s => (s.typeId ? s.typeId === t.id : String(s.assessment || '').toLowerCase() === String(t.name).toLowerCase()));
    if (used.length) {
      return note(t.name + ' cannot be removed: ' + used.length + ' recorded ' + plural(used.length, 'score', 'scores') + ' already ' + plural(used.length, 'uses', 'use') + ' it. Delete those scores first, or untick "Counts towards the total" to keep them out of the total.');
    }
    if (crSettings.types.length <= 1) return note('At least one assessment type must remain.');
    if (!window.confirm('Remove ' + t.name + ' from the assessment types?')) return;
    crSettings.types = crSettings.types.filter(o => o.id !== t.id);
    persist();
    close();
  }

  function typeRow(t) {
    const row = el('div', 'sk-setup-row sk-type-row');
    const left = el('div', 'sk-setup-main');
    left.appendChild(el('span', 'sk-setup-name', t.name));
    const notes = [];
    if (t.auto === 'attendance') notes.push('automatic, from attendance');
    if (t.counts === false) notes.push('not counted');
    if (notes.length) left.appendChild(el('span', 'sk-setup-note', notes.join(' · ')));
    row.append(left, el('span', 'sk-setup-value', String(t.max)));
    row.appendChild(forms.createMenuButton(() => [
      { label: 'Edit', handler: () => openTypeEditor(t, false) },
      { label: t.counts === false ? 'Count towards total' : 'Stop counting', handler: () => {
        crSettings.types = crSettings.types.map(o => (o.id === t.id ? { ...o, counts: o.counts === false } : o));
        persist(); draw();
      } },
      { label: 'Remove', danger: true, handler: () => removeType(t) },
    ]));
    return row;
  }

  function openTypeEditor(t, isNew) {
    // The editor builds first so its snapshot is the open row's clean state.
    if (editing && editDirty() && !window.confirm(DISCARD_MESSAGE)) return;
    editing = null; editDirty = () => false; message = '';
    const card = typeEditor(t, isNew);
    editing = { kind: 'type', key: t.id, card };
    draw();
  }

  // ---- Grade bands ----
  function bandEditor(idx, isNew) {
    const b = isNew ? { grade: '', min: 0, remark: '' } : crSettings.bands[idx];
    const g = textInput(b.grade, 'Grade'); g.placeholder = 'Grade';
    const m = numInput(b.min, 'Threshold');
    const r = textInput(b.remark || '', 'Remark'); r.placeholder = 'Remark';
    const snap = () => JSON.stringify([g.value, m.value, r.value]);
    return editorCard('sk-band-row', [field('Letter', g), field('Threshold', m), field('Remark', r)], async (fail) => {
      const grade = g.value.trim();
      const min = numVal(m);
      if (!grade) return fail('Every grade band needs a grade.');
      const others = crSettings.bands.filter((_, i) => isNew || i !== idx);
      if (others.some(o => String(o.grade).trim().toLowerCase() === grade.toLowerCase())) return fail('Two grade bands use the grade "' + grade + '". Grades must be different.');
      if (!Number.isFinite(min) || min < 0) return fail('The minimum for grade ' + grade + ' must be 0 or more.');
      if (others.some(o => o.min === min)) return fail('Two grade bands start at ' + min + '. Each minimum must be different.');
      if (!isNew) {
        const above = crSettings.bands[idx - 1];
        const below = crSettings.bands[idx + 1];
        if (above && !(min < above.min)) return fail('Thresholds must run strictly downward: grade ' + grade + ' must start below ' + above.min + ' (grade ' + above.grade + ').');
        if (below && !(min > below.min)) return fail('Thresholds must run strictly downward: grade ' + grade + ' must start above ' + below.min + ' (grade ' + below.grade + ').');
      }
      const next = { grade, min, remark: r.value.trim() };
      const list = isNew ? [...crSettings.bands, next] : crSettings.bands.map((o, i) => (i === idx ? next : o));
      crSettings.bands = list.sort((x, y) => y.min - x.min);
      persist();
      close();
    }, snap);
  }

  function openBandEditor(idx, isNew) {
    if (editing && editDirty() && !window.confirm(DISCARD_MESSAGE)) return;
    editing = null; editDirty = () => false; message = '';
    const card = bandEditor(idx, isNew);
    editing = { kind: 'band', key: isNew ? 'new' : idx, card };
    draw();
  }

  function removeBand(idx) {
    const b = crSettings.bands[idx];
    if (crSettings.bands.length <= 1) return note('At least one grade band must remain, so grade ' + b.grade + ' cannot be removed.');
    if (!window.confirm('Remove grade ' + b.grade + ' (' + b.min + ' and above)?')) return;
    crSettings.bands = crSettings.bands.filter((_, i) => i !== idx);
    persist();
    close();
  }

  function bandRow(b, idx) {
    const row = el('div', 'sk-setup-row sk-band-row');
    row.appendChild(el('span', 'sk-setup-grade', b.grade));
    row.appendChild(el('span', 'sk-setup-threshold', b.min + ' and above'));
    if (b.remark) row.appendChild(el('span', 'sk-setup-remark', b.remark));
    row.appendChild(forms.createMenuButton(() => [
      { label: 'Edit', handler: () => openBandEditor(idx, false) },
      { label: 'Remove', danger: true, handler: () => removeBand(idx) },
    ]));
    return row;
  }

  // ---- Total limit ----
  function limitEditor() {
    const li = numInput(crSettings.limit, 'Total limit');
    const snap = () => li.value;
    return editorCard('sk-limit-row', [field('Total limit', li)], async (fail) => {
      const lim = numVal(li);
      if (!Number.isFinite(lim) || !(lim > 0)) return fail('The total limit must be a number above 0.');
      crSettings.limit = lim;
      persist();
      close();
    }, snap);
  }
  function openLimitEditor() {
    if (editing && editDirty() && !window.confirm(DISCARD_MESSAGE)) return;
    editing = null; editDirty = () => false; message = '';
    const card = limitEditor();
    editing = { kind: 'limit', key: 'limit', card };
    draw();
  }

  function actionBar(buttons) {
    const bar = el('div', 'sk-setup-actions');
    bar.style.cssText = rowStyle;
    for (const [label, handler] of buttons) {
      const b = el('button', 'btn', label); b.type = 'button';
      b.addEventListener('click', handler);
      bar.appendChild(b);
    }
    return bar;
  }

  function draw() {
    wrap.innerHTML = '';
    wrap.appendChild(el('h2', null, 'Marks Setup'));
    if (message) { const m = el('p', null, message); m.setAttribute('role', 'alert'); m.style.cssText = 'color:var(--color-danger);font-weight:600;'; wrap.appendChild(m); }

    wrap.appendChild(el('h3', null, 'Assessment Types'));
    const typeButtons = [
      ['Add Assessment', () => openTypeEditor({ id: freshTypeId('', new Set(crSettings.types.map(x => x.id))), name: '', max: 10, counts: true }, true)],
      ['Set Limit', openLimitEditor],
    ];
    if (!crSettings.types.some(x => x.auto === 'attendance')) {
      typeButtons.push(['Add Attendance (automatic)', () => openTypeEditor({ id: freshTypeId('Attendance', new Set(crSettings.types.map(x => x.id))), name: 'Attendance', max: 10, counts: true, auto: 'attendance' }, true)]);
    }
    wrap.appendChild(actionBar(typeButtons));
    if (editing && editing.kind === 'limit') wrap.appendChild(editing.card);
    const typeList = el('div', 'sk-setup-list');
    if (editing && editing.kind === 'type' && !crSettings.types.some(x => x.id === editing.key)) typeList.appendChild(editing.card);
    for (const t of crSettings.types) {
      typeList.appendChild(editing && editing.kind === 'type' && editing.key === t.id ? editing.card : typeRow(t));
    }
    wrap.appendChild(typeList);
    const totalNum = counted(crSettings.types);
    const over = totalNum > crSettings.limit;
    const total = el('div', 'sk-setup-strip' + (over ? ' is-over' : ''));
    total.setAttribute('role', over ? 'alert' : 'status');
    total.textContent = over ? 'Total ' + totalNum + ' of ' + crSettings.limit + ' — over the limit' : 'Total ' + totalNum + ' of ' + crSettings.limit;
    wrap.appendChild(total);

    wrap.appendChild(el('h3', null, 'Grade Bands'));
    wrap.appendChild(actionBar([['Add Grade Band', () => openBandEditor(-1, true)]]));
    const bandList = el('div', 'sk-setup-list');
    if (editing && editing.kind === 'band' && editing.key === 'new') bandList.appendChild(editing.card);
    crSettings.bands.forEach((b, i) => {
      bandList.appendChild(editing && editing.kind === 'band' && editing.key === i ? editing.card : bandRow(b, i));
    });
    wrap.appendChild(bandList);
  }

  draw();
}

// Academic Session is chosen from every session that exists, never retyped.
// Choosing one switches the whole app view to it; a closed one is view-only.
// Only when no session exists yet (first setup) is a name typed, once.
profile.setFieldRenderer('session', () => {
  const home = termStamp().session;
  // With no session named anywhere yet, the name field is drawn at once; otherwise the list is read.
  if (!home && !closedSessions().length && !startedSessions().length) return firstSessionField();
  return knownSessions().then((all) => {
    const sessions = all.sort();
    return sessions.length ? sessionChooser(sessions, home) : firstSessionField();
  });
});
function firstSessionField() {
  const inp = el('input', 'sk-input');
  inp.type = 'text';
  inp.id = 'profile-session';
  inp.setAttribute('aria-label', 'Academic Session');
  inp.placeholder = 'Name the first session, e.g. 2026/2027';
  inp.getValue = () => inp.value.replace(/[;|]/g, '-').trim();
  return inp;
}
function sessionChooser(sessions, home) {
  const holder = el('div');
  const list = forms.createOptionList({
    options: sessions.map(x => ({ value: x, label: x + (x === home ? ' — open' : ' — closed, viewing only') })),
    current: ctxNow().session,
    ariaLabel: 'Academic Session',
    onChoose: (x) => setViewCtx({ session: x, term: ctxNow().term }),
  });
  holder.appendChild(list);
  holder.getValue = () => home;
  return holder;
}

function renderSetupView() {
  viewEl.appendChild(profile.renderSetupView({
    onDone: () => { profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') }); navigate('home'); },
    restore: {
      label: 'Already have a backup? Restore your register',
      driveClientId: DRIVE_CLIENT_ID,
      downloadName: 'ClassRegister Backup.json',
      backup,
      onRestored: async () => { await migrateTermKeys(); profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') }); navigate('pupils'); },
    },
  }));
}

// Staged record picture for add/edit forms: sits at the top of the form and
// resets with the form's own Clear/Reset button. getValue() is merged into
// the saved values (add: via stamp, before db.add; edit: right after the
// kit form's update, since the kit form owns that call).
function attachFormPicture(formEl, name, initial) {
  let comp = createRecordPicture({ name, picture: initial || null });
  formEl.prepend(comp.el);
  formEl.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button[type="button"]');
    if (!b || !/^(Reset|Clear Form)$/.test(b.textContent.trim())) return;
    const fresh = createRecordPicture({ name, picture: initial || null });
    comp.el.replaceWith(fresh.el);
    comp = fresh;
  });
  return { getValue: () => comp.getValue() };
}

async function renderPupilsView() {
  viewEl.appendChild(viewHeader('Students', () => nav.backTo('home'), '← Home'));

  const pupilActions = el('div', 'sk-btn-stack');
  pupilActions.style.marginBottom = '20px';
  const printBtn = el('button', 'btn', 'Print Class Summary');
  const classSummary = wirePrint(printBtn, async () => {
    const all = [...(await db.Pupil.list())].sort(byLastName);
    const rows = [];
    const atts = [], avgs = [];
    for (const p of all) {
      const e = await db.Pupil.withComputed(p);
      if (e.attendancePercent != null) atts.push(e.attendancePercent);
      if (e.averageScore != null) avgs.push(e.averageScore);
      rows.push([personName(p), e.attendancePercent != null ? e.attendancePercent + '%' : '—',
        e.averageScore != null ? e.averageScore + '%' : '—', e.gradeBand || '—']);
    }
    const mean1 = (a) => a.length ? Math.round(10 * a.reduce((x, y) => x + y, 0) / a.length) / 10 + '%' : '—';
    return buildPrintDoc(profile, APP_NAME, 'Class Summary', crDetails(ctxNow()), [
      printTable(['Student', 'Attendance', 'Average', 'Grade'], rows,
        { footer: [`Class total: ${all.length} student${all.length === 1 ? '' : 's'}`, mean1(atts), mean1(avgs), ''], numeric: [1, 2] }),
    ]);
  });

  let formEl = null;
  const addBtn = el('button', 'btn btn-primary btn-block', 'Add Student');
  addBtn.addEventListener('click', () => {
    if (formEl) { formEl.remove(); formEl = null; addBtn.textContent = 'Add Student'; return; }
    addBtn.textContent = 'Close Form';
    let addPic = null;
    formEl = formFor('Pupil', {
      stamp: () => ({ picture: addPic.getValue() }),
      onSaved: () => navigate('pupils'),
      onCancel: () => { formEl.remove(); formEl = null; addBtn.textContent = 'Add Student'; },
    });
    addPic = attachFormPicture(formEl, 'New Student', null);
    pupilActions.after(formEl);
  });
  const addSeveralBtn = el('button', 'btn', 'Add Several Students');
  let batchEl = null;
  addSeveralBtn.addEventListener('click', () => {
    if (batchEl) { batchEl.remove(); batchEl = null; addSeveralBtn.textContent = 'Add Several Students'; return; }
    addSeveralBtn.textContent = 'Close Form';
    batchEl = forms.renderBatchForm(schema, 'Pupil', {
      mode: 'rows', noun: 'students',
      onSaved: () => navigate('pupils'),
      onCancel: () => { batchEl.remove(); batchEl = null; addSeveralBtn.textContent = 'Add Several Students'; },
    });
    pupilActions.after(batchEl);
  });
  pupilActions.append(printBtn, addBtn, addSeveralBtn);
  viewEl.appendChild(pupilActions);

  const scoreCounts = new Map();
  for (const s of await db.Score.list()) scoreCounts.set(s.pupil, (scoreCounts.get(s.pupil) || 0) + 1);

  const list = listFor('Pupil', {
    sorts: [
      { key: 'lastName', label: 'Last Name', compare: byLastName },
      { key: 'name', label: 'Name', compare: byPersonName },
      { key: 'average', label: 'Highest Average', compare: byAvgDesc },
      { key: 'recent', label: 'Recently Added', compare: byRecent },
    ],
    defaultSort: 'lastName',
    searchFields: ['firstName', 'lastName'],
    searchPlaceholder: 'Search students…',
    summary: (rows, { total, filtered }) => {
      const boys = rows.filter(r => r.gender === 'male').length;
      const girls = rows.filter(r => r.gender === 'female').length;
      const count = filtered ? rows.length + ' of ' + total : String(rows.length);
      return [{ value: count, label: plural(rows.length, 'student', 'students'), valueFirst: true }, { value: boys, label: plural(boys, 'boy', 'boys'), valueFirst: true }, { value: girls, label: plural(girls, 'girl', 'girls'), valueFirst: true }];
    },
    expandContent: (record) => {
      const g = record.gender ? String(record.gender).charAt(0).toUpperCase() + String(record.gender).slice(1) : '';
      const n = scoreCounts.get(record.id) || 0;
      return factList([
        g && 'Gender: ' + g,
        record.email && 'Email: ' + record.email,
        record.attendancePercent != null ? 'Attendance: ' + record.attendancePercent + '%' : 'Attendance: no marks yet',
        n === 0 ? 'No scores yet' : 'Scores: ' + n,
        n === 0 ? null : 'Average: ' + (record.averageScore != null ? record.averageScore + '%' : '—'),
      ]);
    },
    onOpen: (record) => navigate('pupil', { pupilId: record.id }),
    rowActions: (record, helpers) => [
      { label: 'Open', handler: () => navigate('pupil', { pupilId: record.id }) },
      { label: 'Edit Student', handler: () => navigate('pupil', { pupilId: record.id, openEdit: true }) },
      { label: 'Delete Student', danger: true, handler: async () => { if (await deletePupilWithRecords(record)) { await helpers.refresh(); classSummary.prepare(); } } },
    ],
    onEdit: (record) => navigate('pupil', { pupilId: record.id }),
    onRemove: async (record, refresh) => {
      const ok = await deletePupilWithRecords(record);
      if (ok) { await refresh(); classSummary.prepare(); }
      return ok;
    },
    renderItem: (record) => {
      const wrapper = document.createElement('div');
      wrapper.appendChild(el('div', 'sk-row-title', personName(record)));

      if (record.attendancePercent !== undefined && record.attendancePercent !== null) {
        const line = el('div', null, `Attendance: ${record.attendancePercent}%`);
        wrapper.appendChild(line);
      }
      if (record.averageScore !== undefined && record.averageScore !== null) {
        const line = el('div', null, 'Average: ' + record.averageScore + '%');
        wrapper.appendChild(line);
      }
      if (record.gradeBand) {
        const bandRow = el('div');
        bandRow.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:4px;';
        bandRow.appendChild(el('span', null, 'Band:'));
        bandRow.appendChild(bandChip(record.gradeBand));
        wrapper.appendChild(bandRow);
      }
      if (record.attendancePercent == null && record.averageScore == null) {
        const line = el('div', 'sk-faint-line', 'No marks or scores yet');
        wrapper.appendChild(line);
      }
      return wrapper;
    },
  });
  viewEl.appendChild(list);
}

// ---------------------------------------------------------------------------
// Pupil detail view
// ---------------------------------------------------------------------------

async function deletePupilWithRecords(pupil) {
  try {
    const attendance = await db.Attendance.list({ pupil: pupil.id });
    const scores = await db.Score.list({ pupil: pupil.id });
    if (attendance.length === 0 && scores.length === 0) {
      if (!confirm(`Delete "${composePersonName(pupil)}"? This cannot be undone.`)) return false;
    } else {
      const parts = [];
      if (attendance.length > 0) parts.push(`${attendance.length} attendance record${attendance.length === 1 ? '' : 's'}`);
      if (scores.length > 0) parts.push(`${scores.length} score${scores.length === 1 ? '' : 's'}`);
      if (!confirm(`${composePersonName(pupil)} has ${parts.join(' and ')}. Deleting this student will also delete all of them. This cannot be undone.`)) return false;
      for (const row of scores) await db.Score.remove(row.id);
      for (const row of attendance) await db.Attendance.remove(row.id);
    }
    await db.Pupil.remove(pupil.id);
    return true;
  } catch (err) {
    alert(`Delete failed: ${err}`);
    return false;
  }
}

// Confirm, then delete one record from a form's in-form Delete. Returns true on success.
async function confirmRemove(table, record, name) {
  if (!confirm(`Delete "${name}"? This cannot be undone.`)) return false;
  try {
    await table.remove(record.id);
  } catch (err) {
    const msg = Array.isArray(err) ? err.map(String).join(' ') : String((err && err.message) || err);
    alert(msg.startsWith('This ') ? msg : `Delete failed: ${msg}`);
    return false;
  }
  return true;
}

// --- Grading engine: computed from committed rows only, never stored ---
function typeForScore(row) {
  const types = crSettings.types || [];
  if (row && row.typeId) {
    const t = types.find(x => x.id === row.typeId);
    if (t) return t;
  }
  const name = String((row && row.assessment) || '').trim().toLowerCase();
  if (!name) return null;
  return types.find(x => String(x.name || '').trim().toLowerCase() === name) || null;
}
function bandFor(pct) {
  const bands = [...(crSettings.bands || [])].sort((a, b) => b.min - a.min);
  if (!bands.length || pct == null || !Number.isFinite(Number(pct))) return null;
  const b = bands.find(x => pct >= x.min);
  return b ? { grade: b.grade, remark: b.remark || '' } : null;
}
async function subjectGrades(pupilId, ctx) {
  const rows = (await db.Score.list({ pupil: pupilId })).filter(r => inCtx(r, ctx));
  const subjects = await subjectMap();
  const acc = new Map();
  for (const r of rows) {
    const t = typeForScore(r);
    if (!t || t.counts === false) continue;
    const score = Number(r.score), max = Number(r.maxScore);
    if (!Number.isFinite(score) || !Number.isFinite(max)) continue;
    const a = acc.get(r.subject) || { total: 0, maxTotal: 0 };
    a.total += score; a.maxTotal += max;
    acc.set(r.subject, a);
  }
  const out = [];
  for (const [subjectId, a] of acc) {
    if (!(a.maxTotal > 0)) continue;
    const subj = subjects.get(subjectId);
    const percentage = Math.round(1000 * a.total / a.maxTotal) / 10;
    const band = bandFor(percentage);
    out.push({
      subjectId, subjectName: subj ? subj.name : 'subject',
      total: Math.round(a.total * 100) / 100, maxTotal: Math.round(a.maxTotal * 100) / 100,
      percentage, band, remark: band ? band.remark : '',
    });
  }
  out.sort((x, y) => x.subjectName.localeCompare(y.subjectName));
  return out;
}
async function overallFor(pupilId, ctx) {
  const grades = await subjectGrades(pupilId, ctx);
  if (!grades.length) return null;
  const average = Math.round(10 * grades.reduce((s, g) => s + g.percentage, 0) / grades.length) / 10;
  const band = bandFor(average);
  return { average, band, remark: band ? band.remark : '' };
}
function positionsFor(entries) {
  const r2 = (v) => Math.round(Number(v) * 100) / 100;
  const sorted = entries.map(e => ({ pupilId: e.pupilId, v: r2(e.value) })).sort((a, b) => b.v - a.v);
  const map = new Map();
  let pos = 0, prev = null;
  sorted.forEach((e, i) => {
    if (prev === null || e.v !== prev) { pos = i + 1; prev = e.v; }
    map.set(e.pupilId, pos);
  });
  return map;
}
function ordinal(n) {
  const m100 = n % 100;
  if (m100 >= 11 && m100 <= 13) return n + 'th';
  const m10 = n % 10;
  return n + (m10 === 1 ? 'st' : m10 === 2 ? 'nd' : m10 === 3 ? 'rd' : 'th');
}
async function classSubjectPositions(subjectId, ctx) {
  const entries = [];
  for (const p of await db.Pupil.list()) {
    const g = (await subjectGrades(p.id, ctx)).find(x => x.subjectId === subjectId);
    if (g) entries.push({ pupilId: p.id, value: g.percentage });
  }
  return positionsFor(entries);
}
async function classOverallPositions(ctx) {
  const entries = [];
  for (const p of await db.Pupil.list()) {
    const o = await overallFor(p.id, ctx);
    if (o) entries.push({ pupilId: p.id, value: o.average });
  }
  return positionsFor(entries);
}
// One pass for a whole term: reads Score and Subject once, computes every pupil's
// per-subject grades, overall, and the subject/overall positions in memory.
// Same rules as subjectGrades/overallFor (which stay for single-pupil callers).
async function computeClassTable(ctx) {
  const [pupils, scoreRows, subjects] = await Promise.all([db.Pupil.list(), db.Score.list(), subjectMap()]);
  const accByPupil = new Map();
  for (const r of scoreRows) {
    if (!inCtx(r, ctx)) continue;
    const t = typeForScore(r);
    if (!t || t.counts === false) continue;
    const score = Number(r.score), max = Number(r.maxScore);
    if (!Number.isFinite(score) || !Number.isFinite(max)) continue;
    let bySubj = accByPupil.get(r.pupil);
    if (!bySubj) { bySubj = new Map(); accByPupil.set(r.pupil, bySubj); }
    const a = bySubj.get(r.subject) || { total: 0, maxTotal: 0 };
    a.total += score; a.maxTotal += max;
    bySubj.set(r.subject, a);
  }
  const grades = new Map(), overall = new Map();
  const subjEntries = new Map(), overallEntries = [];
  for (const p of pupils) {
    const out = [];
    for (const [subjectId, a] of accByPupil.get(p.id) || []) {
      if (!(a.maxTotal > 0)) continue;
      const subj = subjects.get(subjectId);
      const percentage = Math.round(1000 * a.total / a.maxTotal) / 10;
      const band = bandFor(percentage);
      out.push({
        subjectId, subjectName: subj ? subj.name : 'subject',
        total: Math.round(a.total * 100) / 100, maxTotal: Math.round(a.maxTotal * 100) / 100,
        percentage, band, remark: band ? band.remark : '',
      });
    }
    out.sort((x, y) => x.subjectName.localeCompare(y.subjectName));
    grades.set(p.id, out);
    let ov = null;
    if (out.length) {
      const average = Math.round(10 * out.reduce((s, g) => s + g.percentage, 0) / out.length) / 10;
      const band = bandFor(average);
      ov = { average, band, remark: band ? band.remark : '' };
      overallEntries.push({ pupilId: p.id, value: average });
    }
    overall.set(p.id, ov);
    for (const g of out) {
      if (!subjEntries.has(g.subjectId)) subjEntries.set(g.subjectId, []);
      subjEntries.get(g.subjectId).push({ pupilId: p.id, value: g.percentage });
    }
  }
  const subjectPositions = new Map();
  for (const [id, entries] of subjEntries) subjectPositions.set(id, positionsFor(entries));
  return { grades, overall, subjectPositions, overallPositions: positionsFor(overallEntries) };
}
async function attendanceLine(pupilId, ctx) {
  const rows = (await db.Attendance.list({ pupil: pupilId })).filter(r => inCtx(r, ctx));
  let present = 0, days = 0;
  for (const r of rows) {
    if (r.status === 'present') { present++; days++; }
    else if (r.status === 'absent') days++;
  }
  return { present, days, pct: days ? Math.round(1000 * present / days) / 10 : null };
}

// --- The grades table: ONE component at every level -------------------------------------
// Columns come from the assessment types configured in Marks Setup (counted types, in setup
// order; the automatic attendance type is shown by the Attendance column instead). A score
// not yet entered is a dash, never a zero. Student page, class view, Class Report, Whole
// Session Report and both prints all render through gradeTable* below, so screen and paper match.
const DASH = '\u2014';
function gradeTypeColumns() {
  return (crSettings.types || []).filter(t => t.counts !== false && t.auto !== 'attendance');
}
function pctText(v) { return v == null ? DASH : v + '%'; }
function meanOf(list) { return list.length ? Math.round(10 * list.reduce((s, v) => s + v, 0) / list.length) / 10 : null; }
// Model of one term: the same committed rows the grading engine reads.
async function termGradeModel(ctx) {
  const [table, scoreRows, attRows, pupils] = await Promise.all([computeClassTable(ctx), db.Score.list(), db.Attendance.list(), db.Pupil.list()]);
  const scores = new Map();
  for (const r of scoreRows) {
    if (!inCtx(r, ctx)) continue;
    const t = typeForScore(r);
    const v = Number(r.score);
    if (!t || r.score === '' || r.score == null || !Number.isFinite(v)) continue;
    scores.set(r.pupil + '|' + r.subject + '|' + t.id, v);
  }
  const att = new Map();
  for (const r of attRows) {
    if (!inCtx(r, ctx)) continue;
    const c = att.get(r.pupil) || { present: 0, days: 0 };
    if (r.status === 'present') { c.present++; c.days++; } else if (r.status === 'absent') c.days++;
    att.set(r.pupil, c);
  }
  return {
    table, pupils: [...pupils].sort(byLastName),
    pct: (g) => g.percentage, avg: (o) => o.average,
    score: (p, s, typeId) => scores.has(p + '|' + s + '|' + typeId) ? scores.get(p + '|' + s + '|' + typeId) : null,
    attendance: (p) => { const c = att.get(p); return c && c.days ? Math.round(1000 * c.present / c.days) / 10 : null; },
  };
}
// Model of a whole session: percentages are the equal mean of the term percentages; a score
// column is the mean of that type's scores over the terms it was entered in.
async function sessionGradeModel(session) {
  const [table, scoreRows, attRows, pupils] = await Promise.all([computeAnnualTable(session), db.Score.list(), db.Attendance.list(), db.Pupil.list()]);
  const home = termStamp();
  const acc = new Map();
  for (const r of scoreRows) {
    if ((r.session || home.session) !== session) continue;
    const t = typeForScore(r);
    const v = Number(r.score);
    if (!t || r.score === '' || r.score == null || !Number.isFinite(v)) continue;
    const k = r.pupil + '|' + r.subject + '|' + t.id;
    const a = acc.get(k) || { sum: 0, n: 0 };
    a.sum += v; a.n++;
    acc.set(k, a);
  }
  const att = new Map();
  for (const r of attRows) {
    if ((r.session || home.session) !== session) continue;
    const c = att.get(r.pupil) || { present: 0, days: 0 };
    if (r.status === 'present') { c.present++; c.days++; } else if (r.status === 'absent') c.days++;
    att.set(r.pupil, c);
  }
  return {
    table, pupils: [...pupils].sort(byLastName),
    pct: (g) => round1(g.annual), avg: (o) => round1(o.average),
    score: (p, s, typeId) => { const a = acc.get(p + '|' + s + '|' + typeId); return a ? round1(a.sum / a.n) : null; },
    attendance: (p) => { const c = att.get(p); return c && c.days ? Math.round(1000 * c.present / c.days) / 10 : null; },
  };
}
function gradeHeads(first, types, tail) { return [first, ...types.map(t => t.name), 'Attendance', ...tail]; }
// numeric columns: every figure column; Grade stays left-aligned text.
function gradeNumeric(count, gradeIdx) { return Array.from({ length: count }, (_, i) => i).filter(i => i > 0 && i !== gradeIdx); }
function gradeSubjectNames(model) {
  const names = new Map();
  for (const gs of model.table.grades.values()) for (const g of gs) names.set(g.subjectId, g.subjectName);
  return [...names.entries()].sort((a, b) => a[1].localeCompare(b[1], undefined, { sensitivity: 'base' }));
}
// A student's subjects: rows are subjects. Footer: overall percent, grade, remark, position in class.
function gradeTableStudent(model, pupil) {
  const types = gradeTypeColumns();
  const heads = gradeHeads('Subject', types, ['Overall Score', 'Grade', 'Position']);
  const grades = model.table.grades.get(pupil.id) || [];
  const att = pctText(model.attendance(pupil.id));
  const rows = grades.map(g => {
    const pos = (model.table.subjectPositions.get(g.subjectId) || new Map()).get(pupil.id);
    return [g.subjectName,
      ...types.map(t => { const v = model.score(pupil.id, g.subjectId, t.id); return v == null ? DASH : String(v); }),
      att, pctText(model.pct(g)), g.band ? g.band.grade : DASH, pos ? ordinal(pos) : DASH];
  });
  const ov = model.table.overall.get(pupil.id) || null;
  const blanks = types.length + 1;
  const footer = [];
  if (ov) {
    const opos = model.table.overallPositions.get(pupil.id);
    footer.push(['Overall Percent', ...Array(blanks).fill(''), pctText(model.avg(ov)), ov.band ? ov.band.grade : DASH, opos ? ordinal(opos) : DASH]);
    if (ov.band && ov.remark) footer.push(['Remark', { text: ov.remark, span: heads.length - 1 }]);
  }
  return gridTable(heads, rows, { footer, numeric: gradeNumeric(heads.length, heads.length - 2), label: 'Grades for ' + personName(pupil) });
}
// One subject, the whole class: rows are students, in position order (or by name).
function gradeTableSubject(model, subjectId, order = 'position') {
  const types = gradeTypeColumns();
  const heads = gradeHeads('Name', types, ['Overall Score', 'Grade', 'Position']);
  const posMap = model.table.subjectPositions.get(subjectId) || new Map();
  const list = model.pupils.map(p => ({ p, g: (model.table.grades.get(p.id) || []).find(x => x.subjectId === subjectId) || null, pos: posMap.get(p.id) || null }));
  if (order === 'position') {
    list.sort((a, b) => (a.pos == null) - (b.pos == null) || (a.pos || 0) - (b.pos || 0) || byLastName(a.p, b.p));
  }
  const rows = list.map(({ p, g, pos }) => [personName(p),
    ...types.map(t => { const v = model.score(p.id, subjectId, t.id); return v == null ? DASH : String(v); }),
    pctText(model.attendance(p.id)), g ? pctText(model.pct(g)) : DASH, g && g.band ? g.band.grade : DASH, pos ? ordinal(pos) : DASH]);
  const avg = meanOf(list.filter(x => x.g).map(x => model.pct(x.g)));
  const footer = [['Class average', ...Array(types.length + 1).fill(''), pctText(avg), '', '']];
  return gridTable(heads, rows, { footer, numeric: gradeNumeric(heads.length, heads.length - 2), label: 'Class grades' });
}
// Every subject: one column per subject carrying its overall percentage, then Average and Position.
function gradeTableAll(model, order = 'position') {
  const subjects = gradeSubjectNames(model);
  const heads = ['Name', ...subjects.map(s => s[1]), 'Average', 'Position'];
  const list = model.pupils.map(p => ({
    p, byId: new Map((model.table.grades.get(p.id) || []).map(g => [g.subjectId, g])),
    ov: model.table.overall.get(p.id) || null, pos: model.table.overallPositions.get(p.id) || null,
  }));
  if (order === 'position') {
    list.sort((a, b) => (a.pos == null) - (b.pos == null) || (a.pos || 0) - (b.pos || 0) || byLastName(a.p, b.p));
  }
  const rows = list.map(d => [personName(d.p),
    ...subjects.map(([id]) => { const g = d.byId.get(id); return g ? pctText(model.pct(g)) : DASH; }),
    d.ov ? pctText(model.avg(d.ov)) : DASH, d.pos ? ordinal(d.pos) : DASH]);
  const footer = [['Class average',
    ...subjects.map(([id]) => pctText(meanOf(list.filter(d => d.byId.has(id)).map(d => model.pct(d.byId.get(id)))))),
    pctText(meanOf(list.filter(d => d.ov).map(d => model.avg(d.ov)))), '']];
  return gridTable(heads, rows, { footer, numeric: heads.map((_, i) => i).filter(i => i > 0), label: 'Class grades, all subjects' });
}
// The subject control's options: All subjects first, then the subjects that carry grades.
function gradeSubjectOptions(model) {
  return [{ value: 'all', label: 'All subjects' }, ...gradeSubjectNames(model).map(([id, name]) => ({ value: String(id), label: name }))];
}
function gradeTableFor(model, subject, order) {
  return subject === 'all' ? gradeTableAll(model, order) : gradeTableSubject(model, Number(subject), order);
}

// --- Term reports: built from committed data for a context, shown on screen and printed from the same builder ---
function reportTable(heads, rows, footer = null) {
  return printTable(heads, rows, { footer });
}
function reportTitle(prefix, ctx) {
  return `${prefix} — ${ctx.term} Term` + (ctx.session ? ' · ' + ctx.session : '');
}
function ageFromISO(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return null;
  const now = new Date();
  let age = now.getFullYear() - Number(m[1]);
  const md = (now.getMonth() + 1) - Number(m[2]) || now.getDate() - Number(m[3]);
  if (md < 0) age--;
  return age >= 0 ? age : null;
}
async function buildPupilReport(pupil, ctx) {
  const doc = crDoc(reportTitle('Student Report', ctx), crDetails(ctx));

  const idRow = el('div');
  idRow.style.cssText = 'display:flex;gap:16px;align-items:center;margin:12px 0;';
  if (pupil.picture) {
    const img = el('img');
    img.src = pupil.picture;
    img.alt = personName(pupil);
    img.style.cssText = 'width:84px;height:84px;object-fit:cover;border-radius:12px;';
    idRow.appendChild(img);
  }
  const block = el('div');
  block.appendChild(el('h2', null, personName(pupil)));
  const second = profile.secondLine();
  if (second) block.appendChild(el('div', 'sk-doc-subline', second));
  if (pupil.dateOfBirth) {
    const age = ageFromISO(pupil.dateOfBirth);
    block.appendChild(el('div', null, 'Date of Birth: ' + formatDateDisplay(pupil.dateOfBirth)));
    if (age != null) block.appendChild(el('div', null, 'Age: ' + age));
  }
  idRow.appendChild(block);
  pdAdd(doc, idRow);

  const model = await termGradeModel(ctx);
  if ((model.table.grades.get(pupil.id) || []).length) {
    pdAdd(doc, gradeTableStudent(model, pupil));
  } else {
    pdAdd(doc, el('p', null, 'No scores recorded yet for this term.'));
  }
  const totalsCells = [];
  const att = await attendanceLine(pupil.id, ctx);
  totalsCells.push(['', att.days === 0
    ? 'Attendance: no register days yet'
    : `Attendance: ${att.present} of ${att.days} days (${att.pct}%)`]);
  pdAdd(doc, printTotals(totalsCells));
  return doc;
}
async function buildClassReport(ctx, { subject = 'all', order = 'position' } = {}) {
  const doc = crDoc(reportTitle('Class Report', ctx), crDetails(ctx));
  const model = await termGradeModel(ctx);
  if (!gradeSubjectNames(model).length) {
    pdAdd(doc, el('p', null, 'No scores recorded yet for this term.'));
    return doc;
  }
  pdAdd(doc, gradeTableFor(model, subject, order));
  return doc;
}
// Print buttons: the document is prepared in the page while the view is built
// (and again after the data changes); the tap itself only calls window.print(),
// synchronously, because Safari on iPhone drops a print call that follows an await.
function wirePrint(btn, build, extraStyle = null) {
  const pp = createPreparedPrint({ host: viewEl, build, extraStyle, anchor: btn });
  const prepare = () => pp.prepare().catch((err) => { console.error('Print preparation failed', err); });
  btn.addEventListener('click', () => { pp.print(); });
  prepare();
  return { prepare, pp };
}
async function renderPupilReportView(pupilId) {
  const pupil = await db.Pupil.get(pupilId);
  if (!pupil) {
    viewEl.appendChild(viewHeader('Student not found', () => nav.backTo('pupils')));
    return;
  }
  viewEl.appendChild(viewHeader('Student Report', () => nav.backTo('pupil', { pupilId }), '← Back'));
  viewEl.appendChild(renderTermBanner({ plain: true }));
  const ctx = ctxNow();
  viewEl.appendChild(await buildPupilReport(pupil, ctx));
  const printBtn = el('button', 'btn btn-primary', 'Print Report');
  printBtn.style.marginTop = '16px';
  wirePrint(printBtn, () => buildPupilReport(pupil, ctx));
  viewEl.appendChild(printBtn);
}
// Subject and order controls shared by the class and session report screens.
function gradeControls(model, state, onChange) {
  const box = el('div');
  box.appendChild(el('div', 'sk-picker-title', 'Subject'));
  const subjectList = forms.createOptionList({
    options: gradeSubjectOptions(model),
    current: state.subject,
    ariaLabel: 'Subject',
    onChoose: (v) => { state.subject = String(v); onChange(); },
  });
  subjectList.classList.add('sk-option-list--scroll');
  box.appendChild(subjectList);
  box.appendChild(el('div', 'sk-picker-title', 'Order'));
  box.appendChild(forms.createOptionList({
    options: [{ value: 'position', label: 'By Position' }, { value: 'name', label: 'By Name' }],
    current: state.order,
    ariaLabel: 'Order',
    onChoose: (v) => { state.order = String(v); onChange(); },
  }));
  return box;
}
async function renderClassReportView() {
  viewEl.appendChild(viewHeader('Class Report', () => nav.backTo('scores'), '← Back'));
  viewEl.appendChild(renderTermBanner({ plain: true }));
  const ctx = ctxNow();
  const state = { subject: 'all', order: 'position' };
  const model = await termGradeModel(ctx);
  const holder = el('div');
  const printBtn = el('button', 'btn btn-primary', 'Print Class Report');
  printBtn.style.marginTop = '16px';
  const printer = wirePrint(printBtn, () => buildClassReport(ctx, state), '@page { size: landscape; margin: 15mm; }');
  async function draw() {
    holder.innerHTML = '';
    holder.appendChild(await buildClassReport(ctx, state));
    printer.prepare();
  }
  if (gradeSubjectNames(model).length) viewEl.appendChild(gradeControls(model, state, draw));
  viewEl.appendChild(holder);
  await draw();
  viewEl.appendChild(printBtn);
}

async function renderPupilDetailView(pupilId, params = {}) {
  const pupil = await db.Pupil.get(pupilId);
  if (!pupil) {
    viewEl.appendChild(viewHeader('Student not found', () => nav.backTo('pupils')));
    return;
  }
  const enriched = await db.Pupil.withComputed(pupil);

  // --- Header: a quiet back link, then the name standing alone ---
  const backBtn = el('button', 'btn-text', '← Back');
  backBtn.addEventListener('click', () => nav.backTo('pupils'));
  viewEl.appendChild(backBtn);

  // --- Header unit: disc, name, meta lines, then the figure ---
  const head = el('section', 'detail-head');
  const top = el('div', 'detail-head-top');
  let initials = ((pupil.firstName || '')[0] || '') + ((pupil.lastName || '')[0] || '');
  if (!initials) {
    const words = personName(pupil).split(/\s+/).filter(Boolean);
    initials = (words[0] ? words[0][0] : '') + (words[1] ? words[1][0] : '');
  }
  const picture = createRecordPicture({
    name: personName(pupil),
    picture: pupil.picture || null,
    onCommit: async (pic) => { await db.Pupil.update(pupil.id, { picture: pic }); navigate('pupil', { pupilId }); },
  });
  top.appendChild(picture.el);
  const info = el('div');
  info.appendChild(el('h1', 'detail-name', personName(pupil)));
  const metaParts = [];
  if (pupil.gender) {
    const g = String(pupil.gender);
    metaParts.push(g.charAt(0).toUpperCase() + g.slice(1).toLowerCase());
  }
  if (pupil.admissionNo) metaParts.push(String(pupil.admissionNo));
  for (const part of metaParts) info.appendChild(el('p', 'detail-meta', part));
  info.appendChild(el('p', 'detail-meta',
    enriched.attendancePercent != null
      ? `Attendance: ${enriched.attendancePercent}%`
      : 'Attendance: no marks yet'));
  if (pupil.email) info.appendChild(el('p', 'detail-meta', pupil.email));
  top.appendChild(info);
  head.appendChild(top);
  const figure = el('div', 'detail-figure');
  figure.appendChild(document.createTextNode(enriched.averageScore != null
    ? 'Average ' + enriched.averageScore + '%' : 'No scores yet'));
  if (enriched.gradeBand) {
    figure.appendChild(document.createTextNode(' '));
    figure.appendChild(bandChip(enriched.gradeBand));
  }
  head.appendChild(figure);
  viewEl.appendChild(head);

  // --- Details: date of birth with computed age, guardian, notes (each fact once) ---
  if (pupil.dateOfBirth) {
    const age = ageFromISO(pupil.dateOfBirth);
    info.appendChild(el('p', 'detail-meta', 'Date of Birth: ' + formatDateDisplay(pupil.dateOfBirth)));
    if (age != null) info.appendChild(el('p', 'detail-meta', 'Age: ' + age));
  }
  if (pupil.guardianName) info.appendChild(el('p', 'detail-meta', 'Guardian: ' + pupil.guardianName));
  if (pupil.guardianPhone) {
    info.appendChild(el('p', 'detail-meta', 'Guardian Phone: ' + pupil.guardianPhone));
    let digits = String(pupil.guardianPhone).replace(/\D/g, '');
    if (digits.startsWith('0')) digits = '234' + digits.slice(1);
    const actions = el('div', 'detail-actions');
    const call = el('a', 'btn', 'Call');
    call.href = 'tel:' + String(pupil.guardianPhone).replace(/[^\d+]/g, '');
    const wa = el('a', 'btn', 'WhatsApp');
    wa.href = 'https://wa.me/' + digits;
    wa.target = '_blank';
    wa.rel = 'noopener';
    actions.appendChild(call);
    actions.appendChild(wa);
    completeActionRows(actions);
    info.appendChild(actions);
  }
  if (pupil.notes) {
    const notes = el('section', 'sk-detail-notes');
    notes.appendChild(el('div', 'sk-detail-notes__label', 'Notes'));
    notes.appendChild(el('div', null, pupil.notes));
    viewEl.appendChild(notes);
  }

  // --- Page management: a quiet row of small text buttons ---
  const manageRow = el('div', 'detail-manage');
  manageRow.style.marginTop = '16px';
  const editBtn = el('button', 'btn-text', 'Edit student');
  const deleteBtn = el('button', 'btn-text btn-text-danger', 'Delete student');
  manageRow.appendChild(editBtn);
  manageRow.appendChild(deleteBtn);
  viewEl.appendChild(manageRow);
  const formAnchor = manageRow;

  let editForm = null;
  deleteBtn.addEventListener('click', async () => {
    if (await deletePupilWithRecords(pupil)) navigate('pupils');
  });

  editBtn.addEventListener('click', () => {
    if (editForm) { editForm.remove(); editForm = null; return; }
    let editPic = null;
    editForm = formFor('Pupil', {
      record: pupil,
      onSaved: async () => {
        const pic = editPic.getValue();
        if (pic !== (pupil.picture || null)) await db.Pupil.update(pupilId, { picture: pic });
        navigate('pupil', { pupilId });
      },
      onCancel: () => { editForm.remove(); editForm = null; },
    });
    editPic = attachFormPicture(editForm, personName(pupil), pupil.picture);
    formAnchor.after(editForm);
  });
  if (params.openEdit) editBtn.click();

  // --- Their scores ---
  const h = el('h2', null, 'Scores');
  h.style.margin = '8px 0 12px 0';
  viewEl.appendChild(h);
  const scoreAnchor = el('div');
  viewEl.appendChild(scoreAnchor);
  const scoreActions = el('div', 'detail-actions');
  if (ctxEditable()) {
    const addScoresBtn = el('button', 'btn', 'Add Scores');
    addScoresBtn.type = 'button';
    addScoresBtn.addEventListener('click', () => navigate('scores', { openEntry: true }));
    scoreActions.appendChild(addScoresBtn);
  }
  const viewReportBtn = el('button', 'btn', 'View Report');
  viewReportBtn.type = 'button';
  viewReportBtn.addEventListener('click', () => { resetToCurrentTerm(); navigate('pupil-report', { pupilId }); });
  scoreActions.appendChild(viewReportBtn);
  completeActionRows(scoreActions);
  scoreAnchor.appendChild(scoreActions);

  const subjects = await subjectMap();

  const scoreList = ctxListFor('Score', {
    sorts: [
      { key: 'newest', label: 'Newest', compare: byRecent },
      { key: 'oldest', label: 'Oldest', compare: byOldest },
    ],
    defaultSort: 'newest',
    filter: { pupil: pupilId },
    renderItem: (record) => {
      const wrapper = document.createElement('div');
      const subj = subjects.get(record.subject);
      wrapper.appendChild(el('div', 'sk-row-title', record.assessment));
      wrapper.appendChild(el('div', 'sk-muted-line', subj ? subj.name : 'subject'));
      const scoreLine = el('div', 'money', record.maxScore != null ? record.score + '/' + record.maxScore : String(record.score));
      if (record.auto === true) scoreLine.appendChild(autoSuffix());
      wrapper.appendChild(scoreLine);
      if (ctxEditable()) wrapper.appendChild(scoreDeleteBtn(record, () => navigate('pupil', { pupilId })));
      return wrapper;
    },
  });
  viewEl.appendChild(scoreList);

  // --- Grades (computed from saved rows in the viewed term) ---
  const gradeCtx = ctxNow();
  const gradeModel = await termGradeModel(gradeCtx);
  if ((gradeModel.table.grades.get(pupilId) || []).length) {
    const gh = el('h2', null, 'Grades');
    gh.style.margin = '8px 0 12px 0';
    viewEl.appendChild(gh);
    viewEl.appendChild(gradeTableStudent(gradeModel, pupil));
  }

  // --- Their attendance marks ---
  const ah = el('h2', null, 'Attendance');
  ah.style.margin = '8px 0 12px 0';
  viewEl.appendChild(ah);
  const attAnchor = el('div');
  viewEl.appendChild(attAnchor);
  const attHolder = el('div');
  viewEl.appendChild(attHolder);

  async function deleteMark(mark) {
    if (!confirm(`Delete the attendance mark for ${formatDateDisplay(mark.date)}? This cannot be undone.`)) return;
    try {
      await db.Attendance.remove(mark.id);
    } catch (err) {
      alert(`Delete failed: ${err}`);
      return;
    }
    navigate('pupil', { pupilId });
  }

  const attMarks = [...(await db.Attendance.list({ pupil: pupilId })).filter(r => inCtx(r, ctxNow()))].sort((x, y) => {
    if (x.date !== y.date) return x.date < y.date ? 1 : -1;
    return x.id < y.id ? 1 : x.id > y.id ? -1 : 0;
  });
  if (attMarks.length === 0) {
    const none = el('p', 'sk-muted-text', 'No attendance marks yet.');
    attHolder.appendChild(none);
  }
  let attForm = null;
  function openMarkForm(mark) {
    if (attForm) { attForm.remove(); attForm = null; }
    const f = formFor('Attendance', {
      record: mark,
      onSaved: () => navigate('pupil', { pupilId }),
      onCancel: () => { f.remove(); if (attForm === f) attForm = null; },
      onDelete: (rec) => deleteMark(rec),
      deleteLabel: 'Delete attendance record',
    });
    attForm = f;
    attAnchor.appendChild(f);
  }
  for (const mark of attMarks) {
    const row = el('div', 'sk-list-row');
    row.style.display = 'flex';
    row.style.alignItems = 'center';
    const text = el('div', 'sk-pair-row');
    text.appendChild(el('span', 'sk-pair-row__main', formatDateDisplay(mark.date)));
    text.appendChild(el('span', 'sk-pair-row__side', mark.status === 'present' ? 'Present' : 'Absent'));
    text.style.flex = '1';
    row.append(text, forms.createMenuButton(() => [
      { label: 'Edit', handler: () => openMarkForm(mark) },
      { label: 'Delete', danger: true, handler: () => deleteMark(mark) },
    ]));
    attHolder.appendChild(row);
  }
}

// ---------------------------------------------------------------------------
// Subjects view
// ---------------------------------------------------------------------------

async function renderSubjectsView() {
  viewEl.appendChild(viewHeader('Subjects', () => nav.backTo('home'), '← Home'));

  let formEl = null;
  const addBtn = el('button', 'btn btn-primary btn-block', 'Add Subject');
  addBtn.style.marginBottom = '20px';
  addBtn.addEventListener('click', () => {
    if (formEl) { formEl.remove(); formEl = null; addBtn.textContent = 'Add Subject'; return; }
    addBtn.textContent = 'Close Form';
    formEl = formFor('Subject', {
      onSaved: () => navigate('subjects'),
      onCancel: () => { formEl.remove(); formEl = null; addBtn.textContent = 'Add Subject'; },
    });
    addBtn.after(formEl);
  });
  const addSeveralBtn = el('button', 'btn btn-block', 'Add Several Subjects');
  addSeveralBtn.style.marginBottom = '20px';
  let batchEl = null;
  addSeveralBtn.addEventListener('click', () => {
    if (batchEl) { batchEl.remove(); batchEl = null; addSeveralBtn.textContent = 'Add Several Subjects'; return; }
    addSeveralBtn.textContent = 'Close Form';
    batchEl = forms.renderBatchForm(schema, 'Subject', {
      mode: 'lines', noun: 'subjects',
      onSaved: () => navigate('subjects'),
      onCancel: () => { batchEl.remove(); batchEl = null; addSeveralBtn.textContent = 'Add Several Subjects'; },
    });
    addSeveralBtn.after(batchEl);
  });
  viewEl.append(addBtn, addSeveralBtn);

  function openSubjectForm(record) {
    if (formEl) { formEl.remove(); formEl = null; }
    addBtn.textContent = 'Add Subject';
    const f = formFor('Subject', {
      record,
      onSaved: () => navigate('subjects'),
      onCancel: () => { f.remove(); if (formEl === f) formEl = null; },
      onDelete: async (rec) => {
        if (await confirmRemove(db.Subject, rec, rec.name)) navigate('subjects');
      },
      deleteLabel: 'Delete subject',
    });
    formEl = f;
    addBtn.after(f);
    f.scrollIntoView && f.scrollIntoView({ block: 'nearest' });
  }

  const list = listFor('Subject', {
    sorts: SUBJECT_SORTS,
    defaultSort: subjectSortKey(),
    onSortChange: setSubjectSortKey,
    summary: (rows, { total, filtered }) => [{ value: filtered ? rows.length + ' of ' + total : String(rows.length), label: plural(rows.length, 'subject', 'subjects'), valueFirst: true }],
    expandContent: (record) => record.description ? record.description : 'No description.',
    rowActions: (record, helpers) => [
      { label: 'Edit', handler: () => openSubjectForm(record) },
      { label: 'Delete', danger: true, handler: () => helpers.remove(record) },
    ],
    onEdit: (record) => openSubjectForm(record),
    renderItem: (record) => {
      const wrapper = document.createElement('div');
      wrapper.appendChild(el('div', 'sk-row-title', record.name));
      return wrapper;
    },
  });
  viewEl.appendChild(list);
}

// ---------------------------------------------------------------------------
// Attendance view — the heart
// ---------------------------------------------------------------------------

async function renderAttendanceView() {
  viewEl.appendChild(viewHeader('Attendance', () => nav.backTo('home'), '← Home'));
  viewEl.appendChild(renderTermBanner());
  const editable = ctxEditable();

  // --- Date picker, defaults to today ---
  const dateRow = el('div');
  dateRow.style.cssText = 'display:flex;gap:10px;align-items:center;margin-bottom:16px;flex-wrap:wrap;';
  const dateLabel = el('label', null, 'Date:');
  dateLabel.setAttribute('for', 'attendanceDate');
  dateLabel.className = 'sk-date-label';
  const dateInput = el('input');
  dateInput.id = 'attendanceDate';
  dateInput.type = 'date';
  dateInput.value = todayISO();
  dateInput.className = 'sk-input';
  dateInput.style.cssText = 'flex:1;min-width:160px;';
  dateRow.append(dateLabel, dateInput);
  viewEl.appendChild(dateRow);

  const printAttRow = el('div');
  printAttRow.style.cssText = 'margin-bottom:16px;';
  const printAttBtn = el('button', 'btn', 'Print Attendance Summary');
  const attPrint = wirePrint(printAttBtn, async () => {
    const chosen = dateInput.value;
    const pupilsAll = [...(await db.Pupil.list())].sort(byLastName);
    const dayMarks = (await db.Attendance.list({ date: chosen })).filter(r => inCtx(r, ctxNow()));
    const statusBy = new Map();
    for (const m of dayMarks) statusBy.set(m.pupil, m.status);
    let P = 0, A = 0, U = 0;
    for (const p of pupilsAll) {
      const st = statusBy.get(p.id);
      if (st === 'present') P++; else if (st === 'absent') A++; else U++;
    }
    const regRows = pupilsAll.map(p => {
      const st = statusBy.get(p.id);
      return [personName(p), st === 'present' ? 'Present' : st === 'absent' ? 'Absent' : 'Unmarked'];
    });
    const tot = new Map();
    for (const m of (await db.Attendance.list()).filter(r => inCtx(r, ctxNow()))) {
      const t = tot.get(m.pupil) || { present: 0, recorded: 0 };
      t.recorded++;
      if (m.status === 'present') t.present++;
      tot.set(m.pupil, t);
    }
    let sumP = 0, sumR = 0;
    const totRows = pupilsAll.map(p => {
      const t = tot.get(p.id) || { present: 0, recorded: 0 };
      sumP += t.present; sumR += t.recorded;
      return [personName(p), String(t.present), String(t.recorded), t.recorded ? Math.round(100 * t.present / t.recorded) + '%' : '—'];
    });
    const h3 = (t) => el('h3', null, t);
    const inner = buildPrintDoc(profile, APP_NAME, 'Attendance Summary', crDetails(ctxNow(), chosen), [
      h3('Register'),
      printTable(['Student', 'Status'], regRows,
        { footer: [`Present: ${P} · Absent: ${A} · Unmarked: ${U}`, `${pupilsAll.length} students`] }),
      h3('Totals so far'),
      printTable(['Student', 'Days Present', 'Days Recorded', 'Rate'], totRows,
        { footer: ['Class total', String(sumP), String(sumR), sumR ? Math.round(100 * sumP / sumR) + '%' : '—'], numeric: [1, 2, 3] }),
    ]);
    return inner;
  });
  printAttRow.appendChild(printAttBtn);
  viewEl.appendChild(printAttRow);

  const dayStack = el('div', 'sk-btn-stack');
  dayStack.style.marginBottom = '16px';
  const saveBtn = el('button', 'btn btn-primary', 'Save Attendance');
  const markAllBtn = el('button', 'btn sk-mark-all-present', 'Mark All Present');
  const clearAllBtn = el('button', 'btn', 'Clear All');
  dayStack.append(saveBtn, markAllBtn, clearAllBtn);
  if (editable) viewEl.appendChild(dayStack);

  const countsLine = el('div', 'sk-list-summary', '');
  countsLine.style.marginBottom = '16px';
  viewEl.appendChild(countsLine);

  const savedLine = el('p', 'sk-attendance-saved sk-muted-line', '');
  savedLine.style.marginBottom = '16px';
  viewEl.appendChild(savedLine);

  let rosterToken = 0;
  const rosterHolder = el('div');
  rosterHolder.className = 'sk-list';
  viewEl.appendChild(rosterHolder);

  // --- Drafts: staged changes in localStorage, per date ---
  const DRAFT_PREFIX = 'skelekit-classregister-attendance-draft-';
  const draftKey = (d) => { const c = ctxNow(); return DRAFT_PREFIX + c.session + '|' + c.term + '|' + d; };
  function readDrafts(d) {
    try {
      const raw = localStorage.getItem(draftKey(d));
      const obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
    } catch (e) { return {}; }
  }
  function writeDrafts(d, obj) {
    try {
      if (Object.keys(obj).length === 0) localStorage.removeItem(draftKey(d));
      else localStorage.setItem(draftKey(d), JSON.stringify(obj));
    } catch (e) { /* storage unavailable: drafts live in memory only */ }
  }

  registerDirtyCheck(() => {
    if (!rosterHolder.isConnected) return false;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(DRAFT_PREFIX)) return true;
      }
    } catch (e) { /* ignore */ }
    return false;
  });

  // Current roster state (set by loadRoster)
  let state = { date: '', pupils: [], markByPupil: new Map(), drafts: {} };

  function persist() { writeDrafts(state.date, state.drafts); paintRoster(); }

  function paintRoster() {
    const { pupils, markByPupil, drafts } = state;
    rosterHolder.innerHTML = '';

    // Counts: SAVED marks only
    let present = 0, absent = 0;
    for (const [, m] of markByPupil) {
      if (m.status === 'present') present++;
      else if (m.status === 'absent') absent++;
    }
    countsLine.textContent = '';
    countsLine.appendChild(statStrip([{ label: 'Present', value: present }, { label: 'Absent', value: absent }, { label: 'Unmarked', value: pupils.length - markByPupil.size }]));

    const nDrafts = Object.keys(drafts).length;
    if (!editable) {
      savedLine.textContent = 'Past session — viewing only.';
    } else if (nDrafts > 0) {
      savedLine.textContent = `Not saved yet — ${nDrafts} ${plural(nDrafts, 'change', 'changes')} waiting. These marks do not count until you save.`;
    } else if (markByPupil.size > 0) {
      savedLine.textContent = 'All marks saved.';
    } else {
      savedLine.textContent = '';
    }
    saveBtn.disabled = nDrafts === 0;

    if (pupils.length === 0) {
      rosterHolder.appendChild(el('div', 'sk-list-empty', 'No students yet. Add students in the Students tab.'));
      return;
    }

    for (const pupil of pupils) {
      const row = el('div', 'sk-list-row');
      row.style.display = 'flex';
      row.style.alignItems = 'center';

      const name = el('div', 'sk-row-title', personName(pupil));
      name.style.flex = '1';
      row.appendChild(name);

      const hasDraft = Object.prototype.hasOwnProperty.call(drafts, pupil.id);
      const saved = markByPupil.get(pupil.id);
      const status = hasDraft ? drafts[pupil.id] : saved?.status;

      const presentBtn = el('button', 'btn', 'Present');
      const absentBtn  = el('button', 'btn', 'Absent');
      for (const b of [presentBtn, absentBtn]) b.style.minWidth = '76px';
      const draftCls = hasDraft ? ' sk-toggle-draft' : '';
      presentBtn.className = 'btn' + (status === 'present' ? ' btn-primary' + draftCls : '');
      absentBtn.className  = 'btn' + (status === 'absent'  ? ' btn-danger' + draftCls : '');

      const clearBtn = el('button', 'btn-text', 'Clear');
      clearBtn.style.display = status && editable ? '' : 'none';
      if (!editable) { presentBtn.disabled = true; absentBtn.disabled = true; }

      function stage(s) {
        if (saved && saved.status === s) delete drafts[pupil.id];
        else drafts[pupil.id] = s;
        persist();
      }
      presentBtn.addEventListener('click', () => stage('present'));
      absentBtn.addEventListener('click',  () => stage('absent'));
      clearBtn.addEventListener('click', () => {
        if (saved) drafts[pupil.id] = null;
        else delete drafts[pupil.id];
        persist();
      });

      const btnGroup = el('div');
      btnGroup.style.cssText = 'display:flex;gap:8px;';
      btnGroup.append(presentBtn, absentBtn);
      row.appendChild(btnGroup);
      row.appendChild(clearBtn);
      rosterHolder.appendChild(row);
    }
  }

  async function loadRoster() {
    const token = ++rosterToken;
    const chosenDate = dateInput.value;
    rosterHolder.innerHTML = '';

    const pupils = [...(await db.Pupil.list())].sort(byLastName);
    if (token !== rosterToken) return;
    const marks = (await db.Attendance.list({ date: chosenDate })).filter(r => inCtx(r, ctxNow()));
    if (token !== rosterToken) return;
    const markByPupil = new Map();
    for (const m of marks) markByPupil.set(m.pupil, m);

    state = { date: chosenDate, pupils, markByPupil, drafts: editable ? readDrafts(chosenDate) : {} };
    paintRoster();
    attPrint.prepare();
  }

  saveBtn.addEventListener('click', async () => {
    const { date, markByPupil, drafts } = state;
    if (!date || Object.keys(drafts).length === 0) return;
    saveBtn.disabled = true;
    try {
      // Re-read saved rows so a pupil+date is never duplicated
      const rows = (await db.Attendance.list({ date })).filter(r => inCtx(r, ctxNow()));
      const stamp = { ...ctxNow() };
      const rowBy = new Map();
      for (const m of rows) rowBy.set(m.pupil, m);
      for (const [pid, st] of Object.entries(drafts)) {
        const pupilId = isNaN(Number(pid)) ? pid : Number(pid);
        const existing = rowBy.get(pupilId) || rowBy.get(pid);
        if (st === null) {
          if (existing) await db.Attendance.remove(existing.id);
        } else if (existing) {
          if (existing.status !== st) await db.Attendance.update(existing.id, { status: st, ...stamp });
        } else {
          await db.Attendance.add({ pupil: pupilId, date, status: st, ...stamp });
        }
      }
      try { localStorage.removeItem(draftKey(date)); } catch (e) { /* ignore */ }
      await queueAttendanceSync(ctxNow());
      await loadRoster();
      window.dispatchEvent(new CustomEvent('skelekit:attendance-saved'));
    } catch (err) {
      alert('Could not save attendance: ' + ((err && err.message) || err));
      paintRoster();
    }
  });

  markAllBtn.addEventListener('click', () => {
    if (!state.date) return;
    for (const p of state.pupils) {
      const saved = state.markByPupil.get(p.id);
      if (saved && saved.status === 'present') delete state.drafts[p.id];
      else state.drafts[p.id] = 'present';
    }
    persist();
  });

  clearAllBtn.addEventListener('click', () => {
    if (!state.date) return;
    if (state.markByPupil.size === 0) {
      state.drafts = {};
    } else {
      if (!window.confirm('The saved register for this date will be erased when you save. Continue?')) return;
      state.drafts = {};
      for (const [pid] of state.markByPupil) state.drafts[pid] = null;
    }
    persist();
  });

  dateInput.addEventListener('change', loadRoster);
  await loadRoster();
}

// ---------------------------------------------------------------------------
// Scores view
// ---------------------------------------------------------------------------

/** Per-row Delete for one saved score (editable contexts only). */
function scoreDeleteBtn(record, onDone) {
  const b = el('button', 'btn-text btn-text-danger', 'Delete');
  b.type = 'button';
  b.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (await confirmRemove(db.Score, record, record.assessment)) onDone();
  });
  return b;
}

const SCORE_DRAFT_PREFIX = 'skelekit-classregister-scoredraft-';

async function renderScoresView(params = {}) {
  viewEl.appendChild(viewHeader('Scores', () => nav.backTo('home'), '← Home'));
  viewEl.appendChild(renderTermBanner());

  // --- Class entry: choose subject and assessment, add for every pupil ---
  let panel = null;
  const addBtn = el('button', 'btn btn-primary btn-block', 'Add Scores');
  const addStack = el('div', 'sk-btn-stack');
  addStack.style.marginBottom = '20px';
  const [pupils, subjects] = await Promise.all([db.Pupil.list(), subjectMap()]);
  const holder = el('div');

  function buildPanel() {
    const box = el('div', 'sk-form');
    const types = crSettings.types.map(t => ({ ...t }));
    const subjectList = [...subjects.values()].sort(subjectComparator());
    if (subjectList.length === 0 || pupils.length === 0 || types.length === 0) {
      const missing = [];
      if (pupils.length === 0) missing.push('a student');
      if (subjectList.length === 0) missing.push('a subject');
      box.appendChild(el('p', 'sk-muted-text', missing.length
        ? 'Add ' + missing.join(' and ') + ' first \u2014 scores need ' + (missing.length === 2 ? 'both.' : 'it.')
        : 'Add an assessment in Settings first.'));
      return box;
    }
    let subjectId = subjectList[0].id;
    let typeId = types[0].id;

    box.appendChild(el('div', 'sk-picker-title', 'Subject'));
    const subjList = forms.createOptionList({
      options: subjectList.map(sj => ({ value: sj.id, label: sj.name })),
      current: subjectId,
      ariaLabel: 'Subject',
      onChoose: (v) => { subjectId = Number(v); paint(); },
    });
    subjList.classList.add('sk-option-list--scroll');
    box.appendChild(subjList);
    box.appendChild(el('div', 'sk-picker-title', 'Assessment'));
    const typeList = forms.createOptionList({
      options: types.map(t => ({ value: t.id, label: t.name + (t.auto === 'attendance' ? ' (automatic)' : t.counts === false ? ' (does not count)' : '') })),
      current: typeId,
      ariaLabel: 'Assessment',
      onChoose: (v) => { typeId = String(v); paint(); },
    });
    typeList.classList.add('sk-option-list--scroll');
    box.appendChild(typeList);

    const body = el('div');
    box.appendChild(body);
    let token = 0;

    const draftKey = () => { const c = ctxNow(); return SCORE_DRAFT_PREFIX + c.session + '|' + c.term + '|' + subjectId + '|' + typeId; };
    const readDrafts = () => {
      try {
        const o = JSON.parse(localStorage.getItem(draftKey()) || '{}');
        return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
      } catch (e) { return {}; }
    };
    const writeDrafts = (o) => {
      try {
        if (Object.keys(o).length === 0) localStorage.removeItem(draftKey());
        else localStorage.setItem(draftKey(), JSON.stringify(o));
      } catch (e) { /* storage unavailable: drafts live in memory only */ }
    };
    registerDirtyCheck(() => {
      if (!box.isConnected) return false;
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith(SCORE_DRAFT_PREFIX)) return true;
        }
      } catch (e) { /* ignore */ }
      return false;
    });

    async function paint() {
      const my = ++token;
      const type = types.find(t => String(t.id) === String(typeId));
      const subject = subjects.get(subjectId);
      const ctx = ctxNow();
      const roster = [...pupils].sort(byLastName);
      const allScores = await db.Score.list();
      if (my !== token) return;
      body.innerHTML = '';

      if (type.auto === 'attendance') {
        body.appendChild(el('p', 'sk-muted-text',
          'Attendance marks work themselves out from the saved register. They update when attendance is saved.'));
        const counts = new Map();
        for (const a of (await db.Attendance.list()).filter(r => inCtx(r, ctx))) {
          const c = counts.get(a.pupil) || { present: 0, days: 0 };
          if (a.status === 'present' || a.status === 'absent') { c.days++; if (a.status === 'present') c.present++; }
          counts.set(a.pupil, c);
        }
        if (my !== token) return;
        const list = el('div', 'sk-list');
        for (const p of roster) {
          const c = counts.get(p.id);
          const row = el('div', 'sk-list-row');
          const name = el('div', null, personName(p));
          name.style.flex = '1';
          const info = el('div', 'sk-pair-row__side', '');
          info.style.textAlign = 'right';
          if (c && c.days > 0) {
            const pct = Math.round((c.present / c.days) * 1000) / 10;
            const mark = Math.round((c.present / c.days) * type.max * 10) / 10;
            info.appendChild(el('div', null, pct + '%'));
            info.appendChild(el('div', 'sk-muted-line', mark + ' / ' + type.max));
          } else {
            info.appendChild(el('div', null, 'Not recorded'));
          }
          row.append(name, info);
          list.appendChild(row);
        }
        body.appendChild(list);
        return;
      }

      const nameLc = String(type.name).toLowerCase();
      const savedBy = new Map();
      for (const r of allScores) {
        if (r.subject !== subjectId || !inCtx(r, ctx)) continue;
        const match = r.typeId ? r.typeId === type.id : String(r.assessment || '').toLowerCase() === nameLc;
        if (match && !savedBy.has(r.pupil)) savedBy.set(r.pupil, r);
      }
      const drafts = readDrafts();
      const savedStr = (pid) => { const r = savedBy.get(pid); return r ? String(r.score) : ''; };
      const currentOf = (pid) => (Object.prototype.hasOwnProperty.call(drafts, pid) ? String(drafts[pid]) : savedStr(pid));
      const problem = (raw) => {
        const v = String(raw).trim();
        if (v === '') return '';
        const n = Number(v);
        if (!Number.isFinite(n)) return 'Enter a number';
        if (n < 0) return 'Score cannot be less than 0';
        if (n > type.max) return 'More than ' + type.max + ' for ' + type.name;
        return '';
      };

      const stateLine = el('p', 'sk-muted-text', '');
      const saveErr = el('p', null, '');
      saveErr.style.cssText = 'color:var(--color-danger);font-weight:600;display:none;';
      body.append(stateLine, saveErr);
      const paintState = () => {
        const n = Object.keys(drafts).length;
        stateLine.textContent = n > 0
          ? 'Not saved yet \u2014 ' + n + ' ' + (n === 1 ? 'entry' : 'entries') + ' waiting. These scores do not count until you save.'
          : (savedBy.size > 0 ? 'All saved.' : '');
      };
      paintState();

      const list = el('div', 'sk-list');
      const errEls = new Map();
      for (const p of roster) {
        const row = el('div', 'sk-list-row');
        row.style.cssText = 'flex-wrap:wrap;align-items:center;gap:8px;';
        const name = el('div', null, personName(p));
        name.style.cssText = 'flex:1 1 160px;min-width:0;';
        const inp = el('input', 'sk-input');
        inp.type = 'text';
        inp.setAttribute('inputmode', 'decimal');
        inp.style.cssText = 'width:96px;flex:none;';
        inp.setAttribute('aria-label', 'Score for ' + personName(p));
        inp.value = currentOf(p.id);
        const suffix = el('span', 'sk-muted-text', '/' + type.max);
        const err = el('div', null, '');
        err.style.cssText = 'flex-basis:100%;text-align:right;color:var(--color-danger);font-size:.9rem;display:none;';
        errEls.set(p.id, err);
        const showErr = () => {
          const m = problem(currentOf(p.id));
          err.textContent = m;
          err.style.display = m ? '' : 'none';
        };
        inp.addEventListener('input', () => {
          const raw = inp.value;
          const sv = savedStr(p.id);
          const same = raw.trim() === sv || (raw.trim() !== '' && sv !== '' && Number(raw) === Number(sv));
          if (same) delete drafts[p.id]; else drafts[p.id] = raw;
          writeDrafts(drafts);
          paintState();
          showErr();
          saveErr.style.display = 'none';
        });
        row.append(name, inp, suffix, err);
        list.appendChild(row);
        showErr();
      }
      body.appendChild(list);

      const btnRow = el('div', 'sk-btn-row');
      btnRow.style.marginTop = '12px';
      const saveBtn = el('button', 'btn btn-primary', 'Save Scores');
      saveBtn.type = 'button';
      const clearBtn = el('button', 'btn', 'Clear All');
      clearBtn.type = 'button';
      btnRow.append(saveBtn, clearBtn);
      body.appendChild(btnRow);

      saveBtn.addEventListener('click', async () => {
        saveErr.style.display = 'none';
        for (const p of roster) {
          const m = problem(currentOf(p.id));
          if (m) {
            saveErr.textContent = personName(p) + ': ' + m + '. Nothing was saved.';
            saveErr.style.display = '';
            return;
          }
        }
        if (Object.keys(drafts).length === 0) return;
        try {
          for (const [pid, raw] of Object.entries(drafts)) {
            const id = Number(pid);
            const saved = savedBy.get(id);
            const v = String(raw).trim();
            if (v === '') { if (saved) await db.Score.remove(saved.id); continue; }
            const values = { pupil: id, subject: subjectId, assessment: type.name, score: Number(v), maxScore: type.max, ...ctx };
            if (scoreHasTypeId()) values.typeId = type.id;
            if (saved) await db.Score.update(saved.id, values);
            else await db.Score.add(values);
          }
        } catch (e) {
          saveErr.textContent = Array.isArray(e) ? e.map(String).join(' ') : String((e && e.message) || e);
          saveErr.style.display = '';
          return;
        }
        writeDrafts({});
        await paint();
        renderScoreList();
      });

      clearBtn.addEventListener('click', () => {
        if (savedBy.size === 0) {
          writeDrafts({});
        } else {
          if (!window.confirm('Clear All will remove the saved ' + type.name + ' scores for ' +
            (subject ? subject.name : 'this subject') + ' when you save. Continue?')) return;
          const next = {};
          for (const pid of savedBy.keys()) next[pid] = '';
          writeDrafts(next);
        }
        paint();
      });
    }

    paint();
    return box;
  }

  function togglePanel(open) {
    const want = open === undefined ? !panel : open;
    if (!want) { if (panel) panel.remove(); panel = null; addBtn.textContent = 'Add Scores'; return; }
    if (panel) return;
    panel = buildPanel();
    addStack.after(panel);
    addBtn.textContent = 'Close';
  }
  addBtn.addEventListener('click', () => togglePanel());
  const classReportBtn = el('button', 'btn', 'Class Report');
  classReportBtn.type = 'button';
  classReportBtn.addEventListener('click', () => { resetToCurrentTerm(); navigate('class-report'); });
  if (ctxEditable()) addStack.appendChild(addBtn);
  addStack.appendChild(classReportBtn);
  viewEl.appendChild(addStack);
  if (ctxEditable() && params.openEntry) togglePanel(true);

  // --- Pupil filter ---
  const filterRow = el('div');
  filterRow.style.cssText = 'display:flex;gap:10px;margin:16px 0;flex-wrap:wrap;';
  const label = el('label', null, 'Show:');
  label.className = 'sk-date-label';
  label.style.alignSelf = 'center';
  const picker = forms.createRefPicker({
    schema,
    target: 'Pupil',
    placeholder: 'All students',
    pinnedOption: { value: '', label: 'All students' },
    recentsKey: 'classregister.pickerRecents.scoresFilter',
    onChange: () => renderScoreList(),
  });
  picker.style.cssText = 'flex:1;min-width:160px;';
  filterRow.append(label, picker);
  viewEl.appendChild(filterRow);
  viewEl.appendChild(holder);

  function renderScoreList() {
    holder.innerHTML = '';
    holder.appendChild(ctxListFor('Score', {
      sorts: [
        { key: 'newest', label: 'Newest', compare: byRecent },
        { key: 'oldest', label: 'Oldest', compare: byOldest },
      ],
      defaultSort: 'newest',
      filter: picker.value ? { pupil: Number(picker.value) } : null,
      renderItem: (record) => {
        const wrapper = document.createElement('div');
        const pupil = pupils.find(p => p.id === record.pupil);
        const subj = subjects.get(record.subject);
        wrapper.appendChild(el('div', 'sk-row-title', pupil ? personName(pupil) : 'Student'));
        wrapper.appendChild(el('div', null, record.assessment));
        wrapper.appendChild(el('div', 'sk-muted-line', subj ? subj.name : 'subject'));
        const scoreLine = el('div', 'money', record.maxScore != null ? record.score + '/' + record.maxScore : String(record.score));
        if (record.auto === true) scoreLine.appendChild(autoSuffix());
        wrapper.appendChild(scoreLine);
        if (ctxEditable()) wrapper.appendChild(scoreDeleteBtn(record, () => { renderScoreList(); if (panel) { togglePanel(false); togglePanel(true); } }));
        return wrapper;
      },
    }));
  }
  renderScoreList();
}

// ---------------------------------------------------------------------------
// Summary view — class summary hero + attendance summary
// ---------------------------------------------------------------------------

async function renderSummaryView() {
  const summaryHead = viewHeader('Summary', () => nav.backTo('home'), '← Home');
  summaryHead.classList.add('sk-no-print');
  viewEl.appendChild(summaryHead);
  viewEl.appendChild(profile.renderLetterhead());

  // ---- (a) Class summary — hero surface from report data ----
  const h1 = el('h2', null, 'Class summary — best average first');
  h1.style.margin = '4px 0 12px 0';
  viewEl.appendChild(h1);

  // Skeleton shimmer while loading
  for (let i = 0; i < 2; i++) viewEl.appendChild(el('div', 'sk-skeleton-card'));

  const data = await reports.getReportData(schema, 'classSummary');
  viewEl.querySelectorAll('.sk-skeleton-card').forEach(s => s.remove());

  if (!data.rows || data.rows.length === 0) {
    viewEl.appendChild(el('div', 'sk-list-empty', 'No students yet — the class summary fills in as you add students.'));
  } else {
    // Table of pupils in engine order (best average first)
    const wrap = el('div');
    wrap.className = 'report';
    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const label of ['Student', 'Attendance', 'Average', 'Band']) {
      headRow.appendChild(el('th', null, label));
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const row of data.rows) {
      const tr = document.createElement('tr');
      const nameTd = el('td', 'col-text', composePersonName(row));
      nameTd.dataset.label = 'Student';
      tr.appendChild(nameTd);
      const attTd = el('td', row.attendancePercent != null ? null : 'is-empty',
        row.attendancePercent != null ? `${row.attendancePercent}%` : '—');
      attTd.dataset.label = 'Attendance';
      tr.appendChild(attTd);
      const avgTd = el('td', row.averageScore != null ? null : 'is-empty',
        row.averageScore != null ? row.averageScore + '%' : '—');
      avgTd.dataset.label = 'Average';
      tr.appendChild(avgTd);
      const bandTd = document.createElement('td');
      if (!row.gradeBand) bandTd.className = 'is-empty';
      bandTd.dataset.label = 'Band';
      bandTd.appendChild(row.gradeBand ? bandChip(row.gradeBand) : el('span', null, '—'));
      tr.appendChild(bandTd);
      tr.addEventListener('click', () => navigate('pupil', { pupilId: row.id }));
      tr.style.cursor = 'pointer';
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    viewEl.appendChild(wrap);
  }

  // ---- (b) Attendance summary ----

  const dateRow = el('div');
  dateRow.style.cssText = 'display:flex;gap:10px;align-items:center;margin-bottom:16px;flex-wrap:wrap;';
  const dateLabel = el('label', null, 'Date:');
  dateLabel.setAttribute('for', 'summaryDate');
  dateLabel.className = 'sk-date-label';
  const dateInput = el('input');
  dateInput.id = 'summaryDate';
  dateInput.type = 'date';
  dateInput.value = todayISO();
  dateInput.className = 'sk-input';
  dateInput.style.cssText = 'flex:1;min-width:160px;';
  dateRow.classList.add('sk-no-print');
  dateRow.append(dateLabel, dateInput);
  viewEl.appendChild(dateRow);

  const reportHolder = el('div');
  viewEl.appendChild(reportHolder);

  async function loadAttendanceReport() {
    reportHolder.innerHTML = '';
    if (!dateInput.value) return;
    reportHolder.appendChild(el('div', 'sk-skeleton-card'));
    const el2 = await reports.renderReport(schema, 'attendanceSummary', { date: dateInput.value });
    reportHolder.innerHTML = '';
    reportHolder.appendChild(el2);
  }

  dateInput.addEventListener('change', loadAttendanceReport);
  await loadAttendanceReport();
}

const backup = createBackup(db, schema, 'classregister');
const autoBackup = createAutoBackup({
  schema, backup,
  drive: DRIVE_CLIENT_ID ? createDrive({ clientId: DRIVE_CLIENT_ID, fileName: 'ClassRegister Backup.json' }) : null,
});
const theme = createTheme(schema);
const lock = createLock({ app: schema.app, db, schema });

// ---------------------------------------------------------------------------
// Boot — with the regeneration shimmer when the schema changed
// ---------------------------------------------------------------------------

async function startApp(landOnSettings = false) {
  profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') });
  await migratePersonNames(db, schema);
  await migrateScores();
  await migrateTermKeys();
  await syncAllAttendanceTerms();
  const hasRecords = (await db.Pupil.list()).length > 0 || (await db.Subject.list()).length > 0
    || (await db.Attendance.list()).length > 0 || (await db.Score.list()).length > 0;
  autoBackup.start();
  nav.start(landOnSettings ? 'settings' : (profile.shouldOfferSetup(hasRecords) ? 'setup' : 'home'));
}

async function boot() {
  const currentHash = hashString(JSON.stringify(schema));
  const storedHash = readStoredHash();

  if (storedHash !== null && storedHash !== currentHash) {
    showRegenerationShimmer();
    await new Promise(resolve => setTimeout(resolve, 900));
  }
  storeHash(currentHash);

  const footer = document.createElement('footer');
  footer.textContent = BUILD;
  footer.className = 'sk-footer-note';
  document.body.appendChild(footer);

  theme.apply();
  if (lock.isSet()) {
    // Nothing of the book renders behind the lock screen.
    viewEl.innerHTML = '';
    viewEl.appendChild(renderLockScreen({
      lock, appName: schema.app, displayName: profile.displayName(),
      onUnlock: () => { viewEl.innerHTML = ''; startApp(); },
      onErased: () => { viewEl.innerHTML = ''; startApp(true); },
    }));
    return;
  }
  await startApp();
}
boot();

// Register the service worker (app shell only; data is IndexedDB)
try {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js');
  }
} catch (err) {
  // Never block the app on SW registration failure
}
