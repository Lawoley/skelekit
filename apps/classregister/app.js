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
import { createBackup } from '../../kit/backup.js';
import { createReportEngine, formatDateDisplay } from '../../kit/reports.js';
import { createProfile } from '../../kit/profile.js';
import { createTheme } from '../../kit/theme.js';
import { createSettings } from '../../kit/settings.js';
import { createLock, renderLockScreen } from '../../kit/lock.js';
import { DRIVE_CLIENT_ID } from './config.js';
import { renderHome, setHeroHeadline, clearHeroHeadline } from '../../kit/home.js';
import { createNav, registerDirtyCheck } from '../../kit/nav.js';
import { composePersonName, migratePersonNames } from '../../kit/person.js';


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

const CR_SETTINGS_KEY = 'skelekit-classregister-settings';
const DEFAULT_TYPES = [{ name: 'CA 1', max: 20 }, { name: 'CA 2', max: 20 }, { name: 'Test', max: 20 }, { name: 'Assignment', max: 10 }, { name: 'Exam', max: 60 }];
const DEFAULT_BANDS = [{ grade: 'A', min: 70 }, { grade: 'B', min: 60 }, { grade: 'C', min: 50 }, { grade: 'D', min: 45 }, { grade: 'E', min: 40 }, { grade: 'F', min: 0 }];

function loadCRSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(CR_SETTINGS_KEY) || 'null');
    if (raw && Array.isArray(raw.types) && raw.types.length && Array.isArray(raw.bands) && raw.bands.length) return raw;
  } catch (_) {}
  return { types: DEFAULT_TYPES.map(t => ({ ...t })), bands: DEFAULT_BANDS.map(b => ({ ...b })) };
}
let crSettings = loadCRSettings();

function saveCRSettings() {
  try { localStorage.setItem(CR_SETTINGS_KEY, JSON.stringify(crSettings)); } catch (_) {}
  applyGradeBands();
}

function applyGradeBands() {
  const pupil = schema.entities.find(e => e.name === 'Pupil');
  if (!pupil || !Array.isArray(pupil.computed)) return;
  const def = pupil.computed.find(c => c.name === 'gradeBand');
  if (!def) return;
  const bands = [...crSettings.bands].sort((a, b) => b.min - a.min);
  const parts = bands.map((b, i) => {
    const hi = i === 0 ? 100 : Math.round((bands[i - 1].min - 0.1) * 10) / 10;
    return b.grade + ' = ' + b.min + '-' + hi;
  });
  def.rule = 'from averageScore: ' + parts.join(', ') + '; empty if the pupil has no scores';
}
applyGradeBands();

async function migrateScores() {
  const types = crSettings.types;
  for (const s of await db.Score.list()) {
    if (s.maxScore !== undefined && s.maxScore !== null) continue;
    const t = types.find(t => String(t.name).toLowerCase() === String(s.assessment || '').toLowerCase());
    await db.Score.update(s.id, { maxScore: t ? t.max : 100 });
  }
}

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
    case 'scores':      return renderScoresView();
    case 'summary':     return renderSummaryView();
    default:            return renderPupilsView();
  }
}

const nav = createNav({ render: (view, params) => renderView(view, params) });
function navigate(viewName, params = {}) { nav.go(viewName, params); }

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
    { label: 'Pupils', value: String(pupils.length) },
    { label: 'Subjects', value: String(subjects.length) },
  ];
  const attendanceSub = marks.length > 0 && unmarked > 0 ? `${unmarked} unmarked` : '';
  setHeroHeadline({
    label: "Today's Attendance",
    value: marks.length === 0 ? 'Not marked yet' : `${present} of ${marks.length} present`,
    sub: attendanceSub || undefined,
  });
  const pivots = [
    { label: 'Pupils', view: 'pupils', icon: 'people' },
    { label: 'Subjects', view: 'subjects', icon: 'book' },
    { label: 'Attendance', view: 'attendance', icon: 'check' },
    { label: 'Scores', view: 'scores', icon: 'star' },
    { label: 'Reports', view: 'summary', icon: 'chart' },
  ];
  viewEl.appendChild(renderHome({
    identity: profile.displayName(),
    stats,
    pivots,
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
    onRestored: () => { profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') }); navigate('pupils'); },
  }));
  renderCRSettingsSections();
}

function renderCRSettingsSections() {
  // Assessment types
  const typesSec = el('div');
  typesSec.style.marginTop = '24px';
  typesSec.appendChild(el('h2', null, 'Assessment Types'));
  for (const t of crSettings.types) {
    const row = el('div');
    row.style.cssText = 'display:flex;gap:10px;margin-bottom:8px;align-items:center;';
    const nm = el('span', null, t.name);
    nm.style.flex = '1';
    const inp = el('input', 'sk-input');
    inp.type = 'number';
    inp.style.width = '110px';
    inp.value = t.max;
    inp.dataset.typeName = t.name;
    row.append(nm, inp);
    typesSec.appendChild(row);
  }
  const saveTypes = el('button', 'btn', 'Save Assessment Types');
  saveTypes.addEventListener('click', () => {
    const inputs = [...typesSec.querySelectorAll('input[data-type-name]')];
    const vals = inputs.map(i => ({ name: i.dataset.typeName, max: i.value === '' ? NaN : Number(i.value) }));
    if (vals.some(v => !Number.isFinite(v.max) || !(v.max > 0))) {
      alert('Each maximum must be a number above 0.');
      return;
    }
    crSettings.types = vals;
    saveCRSettings();
    navigate('settings');
  });
  typesSec.appendChild(saveTypes);
  viewEl.appendChild(typesSec);

  // Grade bands
  const bandsSec = el('div');
  bandsSec.style.marginTop = '24px';
  bandsSec.appendChild(el('h2', null, 'Grade Bands'));
  for (const b of crSettings.bands) {
    const row = el('div');
    row.style.cssText = 'display:flex;gap:10px;margin-bottom:8px;align-items:center;';
    const g = el('input', 'sk-input');
    g.type = 'text';
    g.style.width = '80px';
    g.value = b.grade;
    g.dataset.bandGrade = '1';
    const m = el('input', 'sk-input');
    m.type = 'number';
    m.style.width = '110px';
    m.value = b.min;
    m.dataset.bandMin = '1';
    row.append(g, m);
    bandsSec.appendChild(row);
  }
  const saveBands = el('button', 'btn', 'Save Grade Bands');
  saveBands.addEventListener('click', () => {
    const gs = [...bandsSec.querySelectorAll('input[data-band-grade]')];
    const ms = [...bandsSec.querySelectorAll('input[data-band-min]')];
    const rows = gs.map((g, i) => ({ grade: g.value.trim(), min: ms[i].value === '' ? NaN : Number(ms[i].value) }));
    if (rows.some(r => !r.grade || !Number.isFinite(r.min) || r.min < 0)) {
      alert('Each band needs a letter and a minimum of 0 or more.');
      return;
    }
    crSettings.bands = rows;
    saveCRSettings();
    navigate('settings');
  });
  bandsSec.appendChild(saveBands);
  viewEl.appendChild(bandsSec);
}

// ---------------------------------------------------------------------------
// Score form — hand-written: score is checked against the assessment's maximum
// ---------------------------------------------------------------------------

function makeScoreForm({ record = null, fixedPupilId = null, onSaved, onCancel, onDeleted = null }) {
  const form = el('form', 'sk-form');
  let pupilId = record ? record.pupil : fixedPupilId;
  let subjectId = record ? record.subject : null;
  let typeName = record ? String(record.assessment || '') : crSettings.types[0].name;
  const types = crSettings.types.map(t => ({ ...t }));
  if (record && !types.some(t => String(t.name).toLowerCase() === typeName.toLowerCase())) {
    types.unshift({ name: typeName, max: record.maxScore || 100 });
  } else if (record) {
    const hit = types.find(t => String(t.name).toLowerCase() === typeName.toLowerCase());
    typeName = hit.name;
  }
  const currentMax = () => (types.find(t => t.name === typeName) || types[0]).max;

  let picker = null;
  if (!record && fixedPupilId == null) {
    form.appendChild(el('label', null, 'Pupil'));
    picker = forms.createRefPicker({
      schema, target: 'Pupil', placeholder: 'Choose a pupil',
      onChange: () => { pupilId = picker.value ? Number(picker.value) : null; },
    });
    form.appendChild(picker);
  }

  form.appendChild(el('label', null, 'Subject'));
  const subjectPicker = forms.createRefPicker({
    schema, target: 'Subject', placeholder: 'Choose a subject',
    value: subjectId != null ? String(subjectId) : null,
    initialId: subjectId,
    onChange: () => { subjectId = subjectPicker.value ? Number(subjectPicker.value) : null; },
  });
  form.appendChild(subjectPicker);

  form.appendChild(el('label', null, 'Assessment'));
  const typeSel = el('select', 'sk-input');
  for (const t of types) {
    const o = el('option', null, t.name);
    o.value = t.name;
    if (t.name === typeName) o.selected = true;
    typeSel.appendChild(o);
  }
  form.appendChild(typeSel);

  const scoreLabel = el('label', null, 'Score (out of ' + currentMax() + ')');
  form.appendChild(scoreLabel);
  const scoreInput = el('input', 'sk-input');
  scoreInput.type = 'number';
  scoreInput.step = 'any';
  scoreInput.value = record ? record.score : '';
  form.appendChild(scoreInput);
  typeSel.addEventListener('change', () => {
    typeName = typeSel.value;
    scoreLabel.textContent = 'Score (out of ' + currentMax() + ')';
  });

  const err = el('p', null, '');
  err.style.cssText = 'color:var(--color-danger);font-weight:600;display:none;';
  form.appendChild(err);
  const fail = (msg) => { err.textContent = msg; err.style.display = ''; };

  const snap = () => [pupilId, subjectId, typeName, scoreInput.value].join('|');
  let clean = snap();
  const markClean = () => { clean = snap(); };
  registerDirtyCheck(() => form.isConnected && snap() !== clean);

  const btnRow = el('div');
  btnRow.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;margin-top:12px;';
  const saveBtn = el('button', 'btn btn-primary', record ? 'Save Score' : 'Add Score');
  saveBtn.type = 'button';
  const cancelBtn = el('button', 'btn', 'Cancel');
  cancelBtn.type = 'button';
  btnRow.append(saveBtn, cancelBtn);
  if (record && onDeleted) {
    const delBtn = el('button', 'btn btn-danger', 'Delete score');
    delBtn.type = 'button';
    delBtn.addEventListener('click', () => onDeleted(record));
    btnRow.appendChild(delBtn);
  }
  form.appendChild(btnRow);

  cancelBtn.addEventListener('click', () => { onCancel && onCancel(); });
  form.addEventListener('submit', (e) => e.preventDefault());
  saveBtn.addEventListener('click', async () => {
    err.style.display = 'none';
    const raw = scoreInput.value;
    const num = Number(raw);
    const max = currentMax();
    if (pupilId == null) return fail('Choose a pupil.');
    if (subjectId == null) return fail('Choose a subject.');
    if (String(raw).trim() === '' || Number.isNaN(num)) return fail('Enter a score.');
    if (num < 0) return fail('Score cannot be less than 0.');
    if (num > max) return fail('Score cannot be more than ' + max + ' for ' + typeName + '.');
    const values = { pupil: pupilId, subject: subjectId, assessment: typeName, score: num, maxScore: max };
    try {
      if (record) await db.Score.update(record.id, values);
      else await db.Score.add(values);
    } catch (e) {
      return fail(Array.isArray(e) ? e.map(String).join(' ') : String((e && e.message) || e));
    }
    markClean();
    onSaved && onSaved();
  });
  return form;
}

function renderSetupView() {
  viewEl.appendChild(profile.renderSetupView({
    onDone: () => { profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') }); navigate('home'); },
  }));
}

async function renderPupilsView() {
  viewEl.appendChild(viewHeader('Pupils', () => nav.backTo('home'), '← Home'));

  const printRow = el('div');
  printRow.style.cssText = 'margin-bottom:16px;';
  const printBtn = el('button', 'btn', 'Print Class Summary');
  printBtn.addEventListener('click', async () => {
    try {
      const old = viewEl.querySelector('.sk-print-doc');
      if (old) old.remove();
      const doc = el('div', 'sk-print-doc');
      doc.appendChild(profile.renderLetterhead());
      doc.appendChild(el('div', 'sk-print-title', 'Class Summary'));
      const table = document.createElement('table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const l of ['Pupil', 'Attendance', 'Average', 'Grade']) hr.appendChild(el('th', null, l));
      thead.appendChild(hr);
      table.appendChild(thead);
      const tbody = document.createElement('tbody');
      const all = [...(await db.Pupil.list())].sort(byLastName);
      for (const p of all) {
        const e = await db.Pupil.withComputed(p);
        const tr = document.createElement('tr');
        tr.appendChild(el('td', null, personName(p)));
        tr.appendChild(el('td', null, e.attendancePercent != null ? e.attendancePercent + '%' : '—'));
        tr.appendChild(el('td', null, e.averageScore != null ? e.averageScore + '%' : '—'));
        tr.appendChild(el('td', null, e.gradeBand || '—'));
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      doc.appendChild(table);
      viewEl.appendChild(doc);
      window.print();
    } catch (err) {
      alert('Could not print: ' + ((err && err.message) || err));
    }
  });
  printRow.appendChild(printBtn);
  viewEl.appendChild(printRow);

  let formEl = null;
  const addBtn = el('button', 'btn btn-primary btn-block', 'Add Pupil');
  addBtn.style.marginBottom = '20px';
  addBtn.addEventListener('click', () => {
    if (formEl) { formEl.remove(); formEl = null; addBtn.textContent = 'Add Pupil'; return; }
    addBtn.textContent = 'Close Form';
    formEl = formFor('Pupil', {
      onSaved: () => navigate('pupils'),
      onCancel: () => { formEl.remove(); formEl = null; addBtn.textContent = 'Add Pupil'; },
    });
    addBtn.after(formEl);
  });
  viewEl.appendChild(addBtn);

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
    searchPlaceholder: 'Search pupils…',
    summary: (rows, { total, filtered }) => {
      const boys = rows.filter(r => r.gender === 'male').length;
      const girls = rows.filter(r => r.gender === 'female').length;
      const count = filtered ? rows.length + ' of ' + total : String(rows.length);
      return count + ' ' + plural(rows.length, 'pupil', 'pupils') + ' · ' + boys + ' ' + plural(boys, 'boy', 'boys') + ' · ' + girls + ' ' + plural(girls, 'girl', 'girls');
    },
    expandContent: (record) => {
      const box = document.createElement('div');
      const g = record.gender ? String(record.gender).charAt(0).toUpperCase() + String(record.gender).slice(1) : '';
      if (g) box.appendChild(el('div', null, 'Gender: ' + g));
      if (record.email) box.appendChild(el('div', null, 'Email: ' + record.email));
      box.appendChild(el('div', null, record.attendancePercent != null ? 'Attendance: ' + record.attendancePercent + '%' : 'Attendance: no marks yet'));
      const n = scoreCounts.get(record.id) || 0;
      box.appendChild(el('div', null, n === 0 ? 'No scores yet' : 'Scores: ' + n + ' · Average: ' + (record.averageScore != null ? record.averageScore + '%' : '—')));
      return box;
    },
    onOpen: (record) => navigate('pupil', { pupilId: record.id }),
    rowActions: (record, helpers) => [
      { label: 'Open', handler: () => navigate('pupil', { pupilId: record.id }) },
      { label: 'Edit Pupil', handler: () => navigate('pupil', { pupilId: record.id, openEdit: true }) },
      { label: 'Delete Pupil', danger: true, handler: async () => { if (await deletePupilWithRecords(record)) await helpers.refresh(); } },
    ],
    onEdit: (record) => navigate('pupil', { pupilId: record.id }),
    onRemove: async (record, refresh) => {
      const ok = await deletePupilWithRecords(record);
      if (ok) await refresh();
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
      if (!confirm(`${composePersonName(pupil)} has ${parts.join(' and ')}. Deleting this pupil will also delete all of them. This cannot be undone.`)) return false;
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

async function renderPupilDetailView(pupilId, params = {}) {
  const pupil = await db.Pupil.get(pupilId);
  if (!pupil) {
    viewEl.appendChild(viewHeader('Pupil not found', () => nav.backTo('pupils')));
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
  top.appendChild(el('div', 'detail-disc', initials.toUpperCase()));
  const info = el('div');
  info.appendChild(el('h1', 'detail-name', personName(pupil)));
  const metaParts = [];
  if (pupil.gender) {
    const g = String(pupil.gender);
    metaParts.push(g.charAt(0).toUpperCase() + g.slice(1).toLowerCase());
  }
  if (pupil.admissionNo) metaParts.push(String(pupil.admissionNo));
  if (metaParts.length) info.appendChild(el('p', 'detail-meta', metaParts.join(' · ')));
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

  // --- Page management: a quiet row of small text buttons ---
  const manageRow = el('div', 'detail-manage');
  manageRow.style.marginTop = '16px';
  const editBtn = el('button', 'btn-text', 'Edit pupil');
  const deleteBtn = el('button', 'btn-text btn-text-danger', 'Delete pupil');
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
    editForm = formFor('Pupil', {
      record: pupil,
      onSaved: () => navigate('pupil', { pupilId }),
      onCancel: () => { editForm.remove(); editForm = null; },
    });
    formAnchor.after(editForm);
  });
  if (params.openEdit) editBtn.click();

  // --- Their scores ---
  const h = el('h2', null, 'Scores');
  h.style.margin = '8px 0 12px 0';
  viewEl.appendChild(h);
  const scoreAnchor = el('div');
  viewEl.appendChild(scoreAnchor);
  let scoreForm = null;

  const pupils = await pupilMap();
  const subjects = await subjectMap();

  function openScoreForm(record) {
    if (scoreForm) { scoreForm.remove(); scoreForm = null; }
    const f = makeScoreForm({
      record,
      fixedPupilId: pupilId,
      onSaved: () => navigate('pupil', { pupilId }),
      onCancel: () => { f.remove(); if (scoreForm === f) scoreForm = null; },
      onDeleted: async (rec) => {
        if (await confirmRemove(db.Score, rec, rec.assessment)) navigate('pupil', { pupilId });
      },
    });
    scoreForm = f;
    scoreAnchor.appendChild(f);
    f.scrollIntoView && f.scrollIntoView({ block: 'nearest' });
  }

  const scoreList = listFor('Score', {
    sorts: [
      { key: 'newest', label: 'Newest', compare: byRecent },
      { key: 'oldest', label: 'Oldest', compare: byOldest },
    ],
    defaultSort: 'newest',
    filter: { pupil: pupilId },
    onEdit: (record) => openScoreForm(record),
    rowActions: (record, helpers) => [
      { label: 'Edit', handler: () => openScoreForm(record) },
      { label: 'Delete', danger: true, handler: () => helpers.remove(record) },
    ],
    renderItem: (record) => {
      const wrapper = document.createElement('div');
      const subj = subjects.get(record.subject);
      wrapper.appendChild(el('div', 'sk-row-title',
        `${record.assessment} · ${subj ? subj.name : 'subject'}`));
      const scoreLine = el('div', 'money', record.maxScore != null ? record.score + '/' + record.maxScore : String(record.score));
      wrapper.appendChild(scoreLine);
      return wrapper;
    },
  });
  viewEl.appendChild(scoreList);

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

  const attMarks = [...(await db.Attendance.list({ pupil: pupilId }))].sort((x, y) => {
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
    const text = el('div', null, `${formatDateDisplay(mark.date)} · ${mark.status === 'present' ? 'Present' : 'Absent'}`);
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
  viewEl.appendChild(addBtn);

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
    sort: byName,
    summary: (rows, { total, filtered }) => (filtered ? rows.length + ' of ' + total : String(rows.length)) + ' ' + plural(rows.length, 'subject', 'subjects'),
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
  printAttBtn.addEventListener('click', async () => {
    try {
      const chosen = dateInput.value;
      const old = viewEl.querySelector('.sk-print-doc');
      if (old) old.remove();
      const pupilsAll = [...(await db.Pupil.list())].sort(byLastName);
      const dayMarks = await db.Attendance.list({ date: chosen });
      const statusBy = new Map();
      for (const m of dayMarks) statusBy.set(m.pupil, m.status);
      let P = 0, A = 0, U = 0;
      for (const p of pupilsAll) {
        const st = statusBy.get(p.id);
        if (st === 'present') P++; else if (st === 'absent') A++; else U++;
      }
      const mkTable = (heads, rows) => {
        const t = document.createElement('table');
        const th = document.createElement('thead');
        const hr = document.createElement('tr');
        for (const h of heads) hr.appendChild(el('th', null, h));
        th.appendChild(hr);
        t.appendChild(th);
        const tb = document.createElement('tbody');
        for (const r of rows) {
          const tr = document.createElement('tr');
          for (const c of r) tr.appendChild(el('td', null, c));
          tb.appendChild(tr);
        }
        t.appendChild(tb);
        return t;
      };
      const doc = el('div', 'sk-print-doc');
      doc.appendChild(profile.renderLetterhead());
      doc.appendChild(el('div', 'sk-print-title', 'Attendance Summary'));
      doc.appendChild(el('div', null, 'Date: ' + formatDateDisplay(chosen)));
      doc.appendChild(el('h3', null, 'Register'));
      doc.appendChild(el('div', null, `Present: ${P} · Absent: ${A} · Unmarked: ${U}`));
      doc.appendChild(mkTable(['Pupil', 'Status'], pupilsAll.map(p => {
        const st = statusBy.get(p.id);
        return [personName(p), st === 'present' ? 'Present' : st === 'absent' ? 'Absent' : 'Unmarked'];
      })));
      doc.appendChild(el('h3', null, 'Totals so far'));
      const tot = new Map();
      for (const m of await db.Attendance.list()) {
        const t = tot.get(m.pupil) || { present: 0, recorded: 0 };
        t.recorded++;
        if (m.status === 'present') t.present++;
        tot.set(m.pupil, t);
      }
      doc.appendChild(mkTable(['Pupil', 'Days Present', 'Days Recorded', 'Rate'], pupilsAll.map(p => {
        const t = tot.get(p.id) || { present: 0, recorded: 0 };
        return [personName(p), String(t.present), String(t.recorded), t.recorded ? Math.round(100 * t.present / t.recorded) + '%' : '—'];
      })));
      viewEl.appendChild(doc);
      window.print();
    } catch (err) {
      alert('Could not print: ' + ((err && err.message) || err));
    }
  });
  printAttRow.appendChild(printAttBtn);
  viewEl.appendChild(printAttRow);

  const markAllRow = el('div');
  markAllRow.style.cssText = 'margin-bottom:16px;';
  const markAllBtn = el('button', 'btn btn-primary sk-mark-all-present', 'Mark All Present');
  markAllBtn.style.minHeight = '44px';
  markAllRow.appendChild(markAllBtn);
  viewEl.appendChild(markAllRow);

  const countsLine = el('p', 'sk-muted-line sk-list-summary', '');
  countsLine.style.marginBottom = '16px';
  viewEl.appendChild(countsLine);

  const savedLine = el('p', 'sk-attendance-saved sk-muted-line', '');
  savedLine.style.marginBottom = '16px';
  viewEl.appendChild(savedLine);

  let rosterToken = 0;
  const rosterHolder = el('div');
  rosterHolder.className = 'sk-list';
  viewEl.appendChild(rosterHolder);

  async function loadRoster() {
    const token = ++rosterToken;
    const chosenDate = dateInput.value;
    rosterHolder.innerHTML = '';

    const pupils = [...(await db.Pupil.list())].sort(byLastName);
    if (token !== rosterToken) return;
    const marks = await db.Attendance.list({ date: chosenDate });
    if (token !== rosterToken) return;
    const markByPupil = new Map();
    for (const m of marks) markByPupil.set(m.pupil, m);

    // Counts
    let present = 0, absent = 0;
    for (const [, m] of markByPupil) {
      if (m.status === 'present') present++;
      else if (m.status === 'absent') absent++;
    }
    const unmarked = pupils.length - markByPupil.size;
    countsLine.textContent = `Present: ${present} · Absent: ${absent} · Unmarked: ${unmarked}`;
    savedLine.textContent = markByPupil.size > 0 ? 'Marks saved.' : '';

    if (pupils.length === 0) {
      rosterHolder.appendChild(el('div', 'sk-list-empty', 'No pupils yet. Add pupils in the Pupils tab.'));
      return;
    }

    for (const pupil of pupils) {
      const row = el('div', 'sk-list-row');
      row.style.display = 'flex';
      row.style.alignItems = 'center';

      const name = el('div', 'sk-row-title', personName(pupil));
      name.style.flex = '1';
      row.appendChild(name);

      const mark = markByPupil.get(pupil.id);

      const presentBtn = el('button', 'btn', 'Present');
      const absentBtn  = el('button', 'btn', 'Absent');
      for (const b of [presentBtn, absentBtn]) {
        b.style.minHeight = '44px';
        b.style.minWidth = '88px';
      }

      const clearBtn = el('button', 'btn-text btn-text-danger', 'Clear');

      function refreshCounts() {
        let p = 0, a = 0;
        for (const [, m] of markByPupil) {
          if (m.status === 'present') p++;
          else if (m.status === 'absent') a++;
        }
        countsLine.textContent =
          `Present: ${p} · Absent: ${a} · Unmarked: ${pupils.length - markByPupil.size}`;
      }

      function paint() {
        clearBtn.style.display = markByPupil.has(pupil.id) ? '' : 'none';
        const status = markByPupil.get(pupil.id)?.status;
        presentBtn.className = 'btn' + (status === 'present' ? ' btn-primary' : '');
        absentBtn.className  = 'btn' + (status === 'absent'  ? ' btn-danger' : '');
      }

      async function setStatus(status) {
        const existing = markByPupil.get(pupil.id);
        if (existing) {
          // Correct the existing row — never duplicate
          await db.Attendance.update(existing.id, { status });
          existing.status = status;
        } else {
          const id = await db.Attendance.add({
            pupil: pupil.id,
            date: chosenDate,
            status,
          });
          // Register in the map for subsequent taps
          const rows = await db.Attendance.list({ date: chosenDate });
          const mine = rows.find(r => r.pupil === pupil.id);
          markByPupil.set(pupil.id, mine || { id, pupil: pupil.id, date: chosenDate, status });
        }
        paint();
        // Refresh counts
        refreshCounts();
        savedLine.textContent = 'Marks saved.';
      }

      clearBtn.addEventListener('click', async () => {
        const mark = markByPupil.get(pupil.id);
        if (!mark) return;
        if (!confirm(`Clear the ${mark.status} mark for ${personName(pupil)} on ${formatDateDisplay(mark.date)}?`)) return;
        try { await db.Attendance.remove(mark.id); } catch (err) { alert(`Delete failed: ${err}`); return; }
        markByPupil.delete(pupil.id);
        paint();
        refreshCounts();
        savedLine.textContent = 'Marks saved.';
      });

      presentBtn.addEventListener('click', () => setStatus('present'));
      absentBtn.addEventListener('click',  () => setStatus('absent'));
      paint();

      const btnGroup = el('div');
      btnGroup.style.cssText = 'display:flex;gap:8px;';
      btnGroup.append(presentBtn, absentBtn);
      row.appendChild(btnGroup);
      row.appendChild(clearBtn);
      rosterHolder.appendChild(row);
    }
  }

  markAllBtn.addEventListener('click', async () => {
    // Acts on the currently chosen date (read at click time)
    const chosenDate = dateInput.value;
    if (!chosenDate) return;
    markAllBtn.disabled = true;
    try {
      const marks = await db.Attendance.list({ date: chosenDate });
      if (marks.length > 0 && !window.confirm(
        'This will set every pupil to Present for this date, replacing the marks already there. Continue?'
      )) return;
      const markByPupil = new Map();
      for (const m of marks) markByPupil.set(m.pupil, m);
      const pupils = await db.Pupil.list();
      for (const pupil of pupils) {
        const existing = markByPupil.get(pupil.id);
        if (existing) {
          await db.Attendance.update(existing.id, { status: 'present' });
        } else {
          await db.Attendance.add({ pupil: pupil.id, date: chosenDate, status: 'present' });
        }
      }
      await loadRoster();
    } finally {
      markAllBtn.disabled = false;
    }
  });

  dateInput.addEventListener('change', loadRoster);
  await loadRoster();
}

// ---------------------------------------------------------------------------
// Scores view
// ---------------------------------------------------------------------------

async function renderScoresView() {
  viewEl.appendChild(viewHeader('Scores', () => nav.backTo('home'), '← Home'));

  // --- Add score form (toggle) ---
  let formEl = null;
  const addBtn = el('button', 'btn btn-primary btn-block', 'Add Score');
  addBtn.style.marginBottom = '20px';
  addBtn.addEventListener('click', async () => {
    if (formEl) { formEl.remove(); formEl = null; addBtn.textContent = 'Add Score'; return; }
    addBtn.textContent = 'Close Form';
    formEl = makeScoreForm({
      onSaved: () => navigate('scores'),
      onCancel: () => { formEl.remove(); formEl = null; addBtn.textContent = 'Add Score'; },
    });
    const form = formEl;
    addBtn.after(form);
    const [pupilList, subjectList] = await Promise.all([db.Pupil.list(), subjectMap()]);
    const missing = [];
    if (pupilList.length === 0) missing.push('a pupil');
    if (subjectList.size === 0) missing.push('a subject');
    if (missing.length) {
      form.prepend(el('p', 'sk-muted-text', 'Add ' + missing.join(' and ') + ' first \u2014 scores need ' +
        (missing.length === 2 ? 'both.' : 'it.')));
    }
  });
  viewEl.appendChild(addBtn);

  // --- Pupil filter ---
  const filterRow = el('div');
  filterRow.style.cssText = 'display:flex;gap:10px;margin:16px 0;flex-wrap:wrap;';
  const label = el('label', null, 'Show:');
  label.className = 'sk-date-label';
  label.style.alignSelf = 'center';
  const picker = forms.createRefPicker({
    schema,
    target: 'Pupil',
    placeholder: 'All pupils',
    pinnedOption: { value: '', label: 'All pupils' },
    recentsKey: 'classregister.pickerRecents.scoresFilter',
    onChange: () => renderScoreList(),
  });
  picker.style.cssText = 'flex:1;min-width:160px;';
  const pupils = await db.Pupil.list();
  filterRow.append(label, picker);
  viewEl.appendChild(filterRow);

  const subjects = await subjectMap();

  const holder = el('div');
  viewEl.appendChild(holder);

  function openScoreForm(record) {
    if (formEl) { formEl.remove(); formEl = null; }
    addBtn.textContent = 'Add Score';
    const f = makeScoreForm({
      record,
      onSaved: () => navigate('scores'),
      onCancel: () => { f.remove(); if (formEl === f) formEl = null; },
      onDeleted: async (rec) => {
        if (await confirmRemove(db.Score, rec, rec.assessment)) navigate('scores');
      },
    });
    formEl = f;
    addBtn.after(f);
    f.scrollIntoView && f.scrollIntoView({ block: 'nearest' });
  }

  function renderScoreList() {
    holder.innerHTML = '';
    holder.appendChild(listFor('Score', {
      sorts: [
      { key: 'newest', label: 'Newest', compare: byRecent },
      { key: 'oldest', label: 'Oldest', compare: byOldest },
    ],
    defaultSort: 'newest',
      filter: picker.value ? { pupil: Number(picker.value) } : null,
      onEdit: (record) => openScoreForm(record),
      rowActions: (record, helpers) => [
        { label: 'Edit', handler: () => openScoreForm(record) },
        { label: 'Delete', danger: true, handler: () => helpers.remove(record) },
      ],
      renderItem: (record) => {
        const wrapper = document.createElement('div');
        const pupil = pupils.find(p => p.id === record.pupil);
        const subj = subjects.get(record.subject);
        wrapper.appendChild(el('div', 'sk-row-title',
          `${pupil ? personName(pupil) : 'Pupil'} · ${record.assessment}`));
        const line = el('div', null, subj ? subj.name : 'subject');
        wrapper.appendChild(line);
        const scoreLine = el('div', 'money', record.maxScore != null ? record.score + '/' + record.maxScore : String(record.score));
        wrapper.appendChild(scoreLine);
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
    viewEl.appendChild(el('div', 'sk-list-empty', 'No pupils yet — the class summary fills in as you add pupils.'));
  } else {
    // Table of pupils in engine order (best average first)
    const wrap = el('div');
    wrap.className = 'report';
    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const label of ['Pupil', 'Attendance', 'Average', 'Band']) {
      headRow.appendChild(el('th', null, label));
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const row of data.rows) {
      const tr = document.createElement('tr');
      const nameTd = el('td', 'col-text', composePersonName(row));
      nameTd.dataset.label = 'Pupil';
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
const theme = createTheme(schema);
const lock = createLock({ app: schema.app, db, schema });

// ---------------------------------------------------------------------------
// Boot — with the regeneration shimmer when the schema changed
// ---------------------------------------------------------------------------

async function startApp(landOnSettings = false) {
  profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') });
  await migratePersonNames(db, schema);
  await migrateScores();
  const hasRecords = (await db.Pupil.list()).length > 0 || (await db.Subject.list()).length > 0
    || (await db.Attendance.list()).length > 0 || (await db.Score.list()).length > 0;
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
