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
import { createBackup, checkBackupPayload } from '../../kit/backup.js';
import { createReportEngine, formatDate } from '../../kit/reports.js';
import { createProfile } from '../../kit/profile.js';
import { renderHome } from '../../kit/home.js';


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

const BUILD = 'Build 34 · 2 Dec 2026';

const reports = createReportEngine(db);
const profile = createProfile(schema);

const viewEl = document.getElementById('view');
const indicatorEl = document.getElementById('offlineIndicator');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const byFullName = (a, b) => String(a.fullName || '').localeCompare(String(b.fullName || ''), undefined, { sensitivity: 'base' });
const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
const byRecent = (a, b) => b.id - a.id;
const byAvgDesc = (a, b) => (((b.averageScore ?? -1)) - ((a.averageScore ?? -1))) || byFullName(a, b);
const byOldest = (a, b) => a.id - b.id;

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
    indicatorEl.textContent = 'Offline — records are saved on this phone';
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
  const line = el('p', null, 'Rebuilt from its schema');
  line.style.cssText = 'text-align:center;color:#585350;font-weight:600;margin:0 0 16px 0;';
  viewEl.appendChild(line);
  for (let i = 0; i < 3; i++) {
    viewEl.appendChild(el('div', 'sk-skeleton-card'));
  }
}

// ---------------------------------------------------------------------------
// Tab bar / view router
// ---------------------------------------------------------------------------

async function navigate(viewName, params = {}) {
  clearView();
  switch (viewName) {
    case 'home':        return renderHomeView();
    case 'profile':     return renderProfileView();
    case 'setup':       return renderSetupView();
    case 'pupils':      return renderPupilsView();
    case 'pupil':       return renderPupilDetailView(params.pupilId);
    case 'subjects':    return renderSubjectsView();
    case 'attendance':  return renderAttendanceView();
    case 'scores':      return renderScoresView();
    case 'summary':     return renderSummaryView();
    default:            return renderPupilsView();
  }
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
    { label: 'Pupils', value: String(pupils.length) },
    { label: 'Subjects', value: String(subjects.length) },
    { label: "Today's Attendance",
      value: marks.length === 0 ? 'Not marked yet' : `${present} of ${marks.length} present`,
      sub: marks.length > 0 && unmarked > 0 ? `${unmarked} unmarked` : '' },
  ];
  const pivots = [
    { label: 'Pupils', view: 'pupils' },
    { label: 'Subjects', view: 'subjects' },
    { label: 'Attendance', view: 'attendance' },
    { label: 'Scores', view: 'scores' },
    { label: 'Reports', view: 'summary' },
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
  viewEl.appendChild(viewHeader('Profile', () => navigate('home'), '← Home'));
  const profileHead = profile.renderProfileHeader();
  if (profileHead) viewEl.appendChild(profileHead);
  viewEl.appendChild(profile.renderProfileForm({
    onSaved: () => { profile.mountHeader(); navigate('profile'); },
  }));
}

function renderSetupView() {
  viewEl.appendChild(profile.renderSetupView({
    onDone: () => { profile.mountHeader(); navigate('home'); },
  }));
}

async function renderPupilsView() {
  viewEl.appendChild(viewHeader('Pupils', () => navigate('home'), '← Home'));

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

  const list = listFor('Pupil', {
    sorts: [
      { key: 'name', label: 'Name', compare: byFullName },
      { key: 'average', label: 'Highest Average', compare: byAvgDesc },
      { key: 'recent', label: 'Recently Added', compare: byRecent },
    ],
    defaultSort: 'name',
    searchFields: ['fullName'],
    searchPlaceholder: 'Search pupils…',
    onEdit: (record) => navigate('pupil', { pupilId: record.id }),
    onRemove: async (record, refresh) => {
      const ok = await deletePupilWithRecords(record);
      if (ok) await refresh();
      return ok;
    },
    renderItem: (record) => {
      const wrapper = document.createElement('div');
      wrapper.appendChild(el('div', 'sk-row-title', record.fullName));

      if (record.attendancePercent !== undefined && record.attendancePercent !== null) {
        const line = el('div', null, `Attendance: ${record.attendancePercent}%`);
        line.style.color = '#585350';
        wrapper.appendChild(line);
      }
      if (record.averageScore !== undefined && record.averageScore !== null) {
        const line = el('div', null, `Average: ${record.averageScore}`);
        line.style.color = '#585350';
        wrapper.appendChild(line);
      }
      if (record.gradeBand) {
        const bandRow = el('div');
        bandRow.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:4px;';
        bandRow.appendChild(el('span', null, 'Band:'));
        bandRow.firstChild.style.color = '#585350';
        bandRow.appendChild(bandChip(record.gradeBand));
        wrapper.appendChild(bandRow);
      }
      if (record.attendancePercent == null && record.averageScore == null) {
        const line = el('div', null, 'No marks or scores yet');
        line.style.color = '#A09C96';
        line.style.fontStyle = 'italic';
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
      if (!confirm(`Delete "${pupil.fullName}"? This cannot be undone.`)) return false;
    } else {
      const parts = [];
      if (attendance.length > 0) parts.push(`${attendance.length} attendance record${attendance.length === 1 ? '' : 's'}`);
      if (scores.length > 0) parts.push(`${scores.length} score${scores.length === 1 ? '' : 's'}`);
      if (!confirm(`${pupil.fullName} has ${parts.join(' and ')}. Deleting this pupil will also delete all of them. This cannot be undone.`)) return false;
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

async function renderPupilDetailView(pupilId) {
  const pupil = await db.Pupil.get(pupilId);
  if (!pupil) {
    viewEl.appendChild(viewHeader('Pupil not found', () => navigate('pupils')));
    return;
  }
  const enriched = await db.Pupil.withComputed(pupil);

  // --- Header: a quiet back link, then the name standing alone ---
  const backBtn = el('button', 'btn-text', '← Back');
  backBtn.addEventListener('click', () => navigate('pupils'));
  viewEl.appendChild(backBtn);

  // --- Header unit: disc, name, meta lines, then the figure ---
  const head = el('section', 'detail-head');
  const top = el('div', 'detail-head-top');
  const words = String(pupil.fullName || '').trim().split(/\s+/).filter(Boolean);
  const initials = (words[0] ? words[0][0] : '') + (words[1] ? words[1][0] : '');
  top.appendChild(el('div', 'detail-disc', initials.toUpperCase()));
  const info = el('div');
  info.appendChild(el('h1', 'detail-name', pupil.fullName));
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
  top.appendChild(info);
  head.appendChild(top);
  const figure = el('div', 'detail-figure');
  figure.appendChild(document.createTextNode(enriched.averageScore != null
    ? `Average ${enriched.averageScore}` : 'No scores yet'));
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

  // --- Their scores ---
  const h = el('h2', null, 'Scores');
  h.style.margin = '8px 0 12px 0';
  viewEl.appendChild(h);
  const scoreAnchor = el('div');
  viewEl.appendChild(scoreAnchor);
  let scoreForm = null;

  const pupils = await pupilMap();
  const subjects = await subjectMap();

  const scoreList = listFor('Score', {
    sorts: [
      { key: 'newest', label: 'Newest', compare: byRecent },
      { key: 'oldest', label: 'Oldest', compare: byOldest },
    ],
    defaultSort: 'newest',
    filter: { pupil: pupilId },
    onEdit: (record) => {
      if (scoreForm) { scoreForm.remove(); scoreForm = null; }
      const f = formFor('Score', {
        record,
        onSaved: () => navigate('pupil', { pupilId }),
        onCancel: () => { f.remove(); if (scoreForm === f) scoreForm = null; },
        onDelete: async (rec) => {
          if (await confirmRemove(db.Score, rec, rec.assessment)) navigate('pupil', { pupilId });
        },
        deleteLabel: 'Delete score',
      });
      scoreForm = f;
      scoreAnchor.appendChild(f);
      f.scrollIntoView && f.scrollIntoView({ block: 'nearest' });
    },
    renderItem: (record) => {
      const wrapper = document.createElement('div');
      const subj = subjects.get(record.subject);
      wrapper.appendChild(el('div', 'sk-row-title',
        `${record.assessment} · ${subj ? subj.name : 'subject'}`));
      const scoreLine = el('div', 'money', String(record.score));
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
    if (!confirm(`Delete the attendance mark for ${formatDate(mark.date)}? This cannot be undone.`)) return;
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
    const none = el('p', null, 'No attendance marks yet.');
    none.style.color = '#585350';
    attHolder.appendChild(none);
  }
  let attForm = null;
  for (const mark of attMarks) {
    const row = el('div', 'sk-list-row');
    row.style.display = 'flex';
    row.style.alignItems = 'center';
    const text = el('div', null, `${formatDate(mark.date)} · ${mark.status === 'present' ? 'Present' : 'Absent'}`);
    text.style.flex = '1';
    const editMarkBtn = el('button', 'btn-text', 'Edit');
    const delMarkBtn = el('button', 'btn-text btn-text-danger', 'Delete');
    editMarkBtn.addEventListener('click', () => {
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
    });
    delMarkBtn.addEventListener('click', () => deleteMark(mark));
    row.append(text, editMarkBtn, delMarkBtn);
    attHolder.appendChild(row);
  }
}

// ---------------------------------------------------------------------------
// Subjects view
// ---------------------------------------------------------------------------

async function renderSubjectsView() {
  viewEl.appendChild(viewHeader('Subjects', () => navigate('home'), '← Home'));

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

  const list = listFor('Subject', {
    sort: byName,
    onEdit: (record) => {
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
    },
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
  viewEl.appendChild(viewHeader('Attendance', () => navigate('home'), '← Home'));

  // --- Date picker, defaults to today ---
  const dateRow = el('div');
  dateRow.style.cssText = 'display:flex;gap:10px;align-items:center;margin-bottom:16px;flex-wrap:wrap;';
  const dateLabel = el('label', null, 'Date:');
  dateLabel.setAttribute('for', 'attendanceDate');
  dateLabel.style.fontWeight = '600';
  const dateInput = el('input');
  dateInput.id = 'attendanceDate';
  dateInput.type = 'date';
  dateInput.value = todayISO();
  dateInput.style.cssText = [
    'min-height:48px',
    'padding:8px 12px',
    'border:1.5px solid #E2DDD5',
    'border-radius:8px',
    'font-size:1em',
    'flex:1',
    'min-width:160px',
    'background:#FFFDF9',
  ].join(';');
  dateRow.append(dateLabel, dateInput);
  viewEl.appendChild(dateRow);

  const markAllRow = el('div');
  markAllRow.style.cssText = 'margin-bottom:16px;';
  const markAllBtn = el('button', 'btn btn-primary sk-mark-all-present', 'Mark All Present');
  markAllBtn.style.minHeight = '44px';
  markAllRow.appendChild(markAllBtn);
  viewEl.appendChild(markAllRow);

  const countsLine = el('p', null, '');
  countsLine.style.cssText = 'color:#585350;font-weight:600;margin-bottom:16px;';
  viewEl.appendChild(countsLine);

  const savedLine = el('p', 'sk-attendance-saved', '');
  savedLine.style.cssText = 'color:#585350;margin-bottom:16px;';
  viewEl.appendChild(savedLine);

  let rosterToken = 0;
  const rosterHolder = el('div');
  rosterHolder.className = 'sk-list';
  viewEl.appendChild(rosterHolder);

  async function loadRoster() {
    const token = ++rosterToken;
    const chosenDate = dateInput.value;
    rosterHolder.innerHTML = '';

    const pupils = [...(await db.Pupil.list())].sort(byFullName);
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
    savedLine.textContent = markByPupil.size > 0 ? 'Marks saved on this phone.' : '';

    if (pupils.length === 0) {
      rosterHolder.appendChild(el('div', 'sk-list-empty', 'No pupils yet. Add pupils in the Pupils tab.'));
      return;
    }

    for (const pupil of pupils) {
      const row = el('div', 'sk-list-row');
      row.style.display = 'flex';
      row.style.alignItems = 'center';

      const name = el('div', 'sk-row-title', pupil.fullName);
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
        savedLine.textContent = 'Marks saved on this phone.';
      }

      clearBtn.addEventListener('click', async () => {
        const mark = markByPupil.get(pupil.id);
        if (!mark) return;
        if (!confirm(`Clear the ${mark.status} mark for ${pupil.fullName} on ${formatDate(mark.date)}?`)) return;
        try { await db.Attendance.remove(mark.id); } catch (err) { alert(`Delete failed: ${err}`); return; }
        markByPupil.delete(pupil.id);
        paint();
        refreshCounts();
        savedLine.textContent = 'Marks saved on this phone.';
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
  viewEl.appendChild(viewHeader('Scores', () => navigate('home'), '← Home'));

  // --- Add score form (toggle) ---
  let formEl = null;
  const addBtn = el('button', 'btn btn-primary btn-block', 'Add Score');
  addBtn.style.marginBottom = '20px';
  addBtn.addEventListener('click', () => {
    if (formEl) { formEl.remove(); formEl = null; addBtn.textContent = 'Add Score'; return; }
    addBtn.textContent = 'Close Form';
    formEl = formFor('Score', {
      onSaved: () => navigate('scores'),
      onCancel: () => { formEl.remove(); formEl = null; addBtn.textContent = 'Add Score'; },
    });
    addBtn.after(formEl);
  });
  viewEl.appendChild(addBtn);

  // --- Pupil filter ---
  const filterRow = el('div');
  filterRow.style.cssText = 'display:flex;gap:10px;margin:16px 0;flex-wrap:wrap;';
  const label = el('label', null, 'Show:');
  label.style.cssText = 'font-weight:600;align-self:center;';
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

  function renderScoreList() {
    holder.innerHTML = '';
    holder.appendChild(listFor('Score', {
      sorts: [
      { key: 'newest', label: 'Newest', compare: byRecent },
      { key: 'oldest', label: 'Oldest', compare: byOldest },
    ],
    defaultSort: 'newest',
      filter: picker.value ? { pupil: Number(picker.value) } : null,
      onEdit: (record) => {
        if (formEl) { formEl.remove(); formEl = null; }
        addBtn.textContent = 'Add Score';
        const f = formFor('Score', {
          record,
          onSaved: () => navigate('scores'),
          onCancel: () => { f.remove(); if (formEl === f) formEl = null; },
          onDelete: async (rec) => {
            if (await confirmRemove(db.Score, rec, rec.assessment)) navigate('scores');
          },
          deleteLabel: 'Delete score',
        });
        formEl = f;
        addBtn.after(f);
        f.scrollIntoView && f.scrollIntoView({ block: 'nearest' });
      },
      renderItem: (record) => {
        const wrapper = document.createElement('div');
        const pupil = pupils.find(p => p.id === record.pupil);
        const subj = subjects.get(record.subject);
        wrapper.appendChild(el('div', 'sk-row-title',
          `${pupil ? pupil.fullName : 'Pupil'} · ${record.assessment}`));
        const line = el('div', null, subj ? subj.name : 'subject');
        line.style.color = '#585350';
        wrapper.appendChild(line);
        const scoreLine = el('div', 'money', String(record.score));
        scoreLine.style.fontSize = '1.05rem';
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
  viewEl.appendChild(viewHeader('Summary', () => navigate('home'), '← Home'));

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
      const nameTd = el('td', 'col-text', row.fullName);
      nameTd.dataset.label = 'Pupil';
      tr.appendChild(nameTd);
      const attTd = el('td', row.attendancePercent != null ? null : 'is-empty',
        row.attendancePercent != null ? `${row.attendancePercent}%` : '—');
      attTd.dataset.label = 'Attendance';
      tr.appendChild(attTd);
      const avgTd = el('td', row.averageScore != null ? null : 'is-empty',
        row.averageScore != null ? String(row.averageScore) : '—');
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
  dateLabel.style.fontWeight = '600';
  const dateInput = el('input');
  dateInput.id = 'summaryDate';
  dateInput.type = 'date';
  dateInput.value = todayISO();
  dateInput.style.cssText = [
    'min-height:48px',
    'padding:8px 12px',
    'border:1.5px solid #E2DDD5',
    'border-radius:8px',
    'font-size:1em',
    'flex:1',
    'min-width:160px',
    'background:#FFFDF9',
  ].join(';');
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
  appendBackupSection(viewEl);
}

const backup = createBackup(db, schema, 'classregister');

function appendBackupSection(parent) {
  const section = el('div', 'sk-backup');
  section.style.cssText = 'margin-top:28px;';
  const h = el('h2', null, 'Backup');
  const p = el('p', null, 'Your records live on this phone. Download a backup file to keep them safe.');
  const dl = el('button', 'btn sk-backup-download', 'Download Backup');
  dl.type = 'button';
  const label = el('label', null, 'Restore Backup');
  label.style.cssText = 'display:block;margin-top:16px;font-weight:600;';
  const file = el('input', 'sk-backup-file');
  file.type = 'file';
  file.accept = 'application/json,.json';
  file.style.cssText = 'display:block;margin-top:6px;';
  label.appendChild(file);
  section.append(h, p, dl, label);
  parent.appendChild(section);

  dl.addEventListener('click', async () => {
    const payload = await backup.exportData();
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'classregister-backup.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 1000);
    } catch (e) { /* download unsupported here */ }
  });

  file.addEventListener('change', async () => {
    const chosen = file.files && file.files[0];
    if (!chosen) return;
    let payload;
    try {
      payload = JSON.parse(await chosen.text());
    } catch (e) {
      window.alert('That file could not be read as a backup.');
      return;
    }
    try {
      checkBackupPayload(payload);
    } catch (e) {
      window.alert('That backup could not be restored. Your records were not changed.');
      file.value = '';
      return;
    }
    if (!window.confirm('Restoring a backup will replace all the records currently in this app. Continue?')) {
      file.value = '';
      return;
    }
    try {
      await backup.importData(payload);
    } catch (e) {
      window.alert('That backup could not be restored. Your records may be incomplete; try restoring again.');
      return;
    }
    navigate('pupils');
  });
}

// ---------------------------------------------------------------------------
// Boot — with the regeneration shimmer when the schema changed
// ---------------------------------------------------------------------------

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
  footer.style.cssText = 'text-align:center;font-size:0.78rem;color:#585350;padding:12px 8px 28px;';
  document.body.appendChild(footer);

  profile.mountHeader({ onProfile: () => navigate('profile') });
  const hasRecords = (await db.Pupil.list()).length > 0 || (await db.Subject.list()).length > 0
    || (await db.Attendance.list()).length > 0 || (await db.Score.list()).length > 0;
  if (profile.shouldOfferSetup(hasRecords)) navigate('setup');
  else navigate('home');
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
