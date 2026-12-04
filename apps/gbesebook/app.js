/**
 * GbeseBook — app wiring (hand-written).
 *
 * All data access flows through generated/db.js and generated/forms.js.
 * Reports render through kit/reports.js. No direct Dexie imports.
 * Fully offline: IndexedDB only, no fetch of app data.
 */

import { db } from './generated/db.js';
import { formFor, listFor, forms } from './generated/forms.js';
import { schema } from './generated/schema.js';
import { createBackup } from '../../kit/backup.js';
import { createReportEngine, formatMoney as kitFormatMoney, formatDateDisplay, formatBalance, formatRunningBalance, fillMoney } from '../../kit/reports.js';
import { createProfile } from '../../kit/profile.js';
import { createTheme } from '../../kit/theme.js';
import { createSettings } from '../../kit/settings.js';
import { createAutoBackup } from '../../kit/autobackup.js';
import { createDrive } from '../../kit/drive.js';
import { createLock, renderLockScreen } from '../../kit/lock.js';
import { DRIVE_CLIENT_ID } from './config.js';
import { setCurrency } from '../../kit/money.js';
import { createNav, registerDirtyCheck, confirmDiscard } from '../../kit/nav.js';
import { composePersonName, migratePersonNames } from '../../kit/person.js';
import { renderHome, setHeroHeadline, clearHeroHeadline } from '../../kit/home.js';
import { createRecordPicture } from '../../kit/record-picture.js';
import { completeActionRows } from '../../kit/actions.js';
import { printWithState } from '../../kit/printnow.js';
import { statStrip, factList } from '../../kit/structured.js';
import { buildPrintDoc, printTable, printTotals, printFoot } from '../../kit/printdoc.js';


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

function formatMoney(value) {
  if (value === undefined || value === null) return '—';
  return kitFormatMoney(value);
}

/** A fresh order id, shared by every entry written in one save. */
function newOrderId() {
  return 'ord-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
}

/**
 * The order stamp for a customer's next save: a new orderId, and orderNo =
 * (the number of distinct orderIds already on that customer's entries) + 1.
 * Entries saved before orders existed carry no orderId and do not count, so
 * a customer's first stamped order is Order #1.
 */
async function nextOrderStamp(customerId) {
  const entries = await db.Entry.list({ customer: customerId });
  const seen = new Set();
  for (const e of entries) { if (e.orderId) seen.add(e.orderId); }
  return { orderId: newOrderId(), orderNo: seen.size + 1 };
}

const looseNum = (s) => { const c = String(s ?? '').replace(/[,\s]/g, ''); return c === '' ? NaN : Number(c); };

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
  // force reflow so the animation replays
  void viewEl.offsetWidth;
  viewEl.classList.add('view-enter');
}

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** A quiet Back text button on its own line, then the title alone, full width. */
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

const SCHEMA_HASH_KEY = 'gbesebook-schema-hash';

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
  viewEl.appendChild(line);
  for (let i = 0; i < 3; i++) {
    viewEl.appendChild(el('div', 'sk-skeleton-card'));
  }
}

// ---------------------------------------------------------------------------
// Tab bar / view router
// ---------------------------------------------------------------------------

let currentView = 'home';

async function renderView(viewName, params = {}) {
  currentView = viewName;
  clearHeroHeadline();
  clearView();

  switch (viewName) {
    case 'home':        return renderHomeView();
    case 'profile':     return renderProfileView();
    case 'settings':    return renderSettingsView();
    case 'setup':       return renderSetupView();
    case 'customers':   return renderCustomersView();
    case 'customer':    return renderCustomerDetailView(params.customerId, params);
    case 'entries':     return renderEntriesView(params);
    case 'owing':       return renderOwingView();
    case 'reports':     return renderReportsView(params);
    case 'history':     return renderHistoryView();
    default:            return renderHomeView();
  }
}

const nav = createNav({ render: (view, params) => renderView(view, params) });
function navigate(viewName, params = {}) { nav.go(viewName, params); }

// ---------------------------------------------------------------------------
// Customers view
// ---------------------------------------------------------------------------

const personName = (r) => composePersonName(r);
const byPersonName = (a, b) => personName(a).localeCompare(personName(b), undefined, { sensitivity: 'base' });
const byLastName = (a, b) => String(a.lastName || '').localeCompare(String(b.lastName || ''), undefined, { sensitivity: 'base' })
  || String(a.firstName || '').localeCompare(String(b.firstName || ''), undefined, { sensitivity: 'base' });
const plural = (n, one, many) => (n === 1 ? one : many);
const byDateDesc = (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (b.id - a.id);
const byBalanceDesc = (a, b) => ((Number(b.balance) || 0) - (Number(a.balance) || 0)) || byPersonName(a, b);
const byRecentDesc = (a, b) => b.id - a.id;
const byDateAsc = (a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.id - b.id);
const byAmountDesc = (a, b) => ((Number(b.amount) || 0) - (Number(a.amount) || 0)) || byDateDesc(a, b);

function totalsFromEnriched(enrichedCustomers) { let outstanding = 0, owingCount = 0, advanceTotal = 0, advanceCount = 0; for (const e of enrichedCustomers) { const b = Number(e.balance) || 0; if (b > 0) { outstanding += b; owingCount++; } if (b < 0) { advanceTotal += -b; advanceCount++; } } return { outstanding, owingCount, advanceTotal, advanceCount }; }

function reminderMessage(customer, balance) { const first = customer.firstName || composePersonName(customer).split(' ')[0] || ''; return 'Good day ' + first + ', this is a reminder that you have ' + formatMoney(balance) + ' outstanding for goods taken on credit. Thank you.'; }

function whatsAppUrl(customer, balance) { let digits = String(customer.phone || '').replace(/\D/g, ''); if (digits.startsWith('0')) digits = '234' + digits.slice(1); return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(reminderMessage(customer, balance)); }

function emailReminderUrl(customer, balance) { return 'mailto:' + customer.email + '?subject=' + encodeURIComponent('Your balance at ' + (profile.displayName() || 'GbeseBook')) + '&body=' + encodeURIComponent(reminderMessage(customer, balance)); }

async function deleteCustomerWithEntries(customer) { try { const entries = await db.Entry.list({ customer: customer.id }); const name = composePersonName(customer); if (entries.length === 0) { if (!confirm('Delete "' + name + '"? This cannot be undone.')) return false; } else { const n = entries.length; if (!confirm(name + ' has ' + n + ' ' + (n === 1 ? 'entry' : 'entries') + '. Deleting this customer will also delete all ' + n + ' ' + (n === 1 ? 'entry' : 'entries') + '. This cannot be undone.')) return false; for (const entry of entries) await db.Entry.remove(entry.id); } await db.Customer.remove(customer.id); return true; } catch (err) { alert('Delete failed: ' + err); return false; } }

/**
 * Advance money taken on one day: the net increase in the book's total advances
 * caused by that day's entries and payments, never below zero. Uses the same
 * entry data and the same totals function as Home's hero (totalsFromEnriched),
 * over every customer's balance at the day before and at the end of the day.
 */
async function advancesToday(day) {
  const entries = await db.Entry.list();
  const before = new Map(), after = new Map();
  for (const e of entries) {
    const d = e.date ? String(e.date) : (e.createdAt ? String(e.createdAt).slice(0, 10) : '');
    if (!d || d > day) continue;
    const amt = Number(e.amount) || 0, signed = e.kind === 'payment' ? -amt : amt;
    after.set(e.customer, (after.get(e.customer) || 0) + signed);
    if (d < day) before.set(e.customer, (before.get(e.customer) || 0) + signed);
  }
  const asList = (m) => [...m.values()].map((balance) => ({ balance }));
  return Math.max(0, totalsFromEnriched(asList(after)).advanceTotal - totalsFromEnriched(asList(before)).advanceTotal);
}

async function renderHomeView() {
  const customers = await db.Customer.list();
  const enrichedAll = [];
  for (const c of customers) enrichedAll.push(await db.Customer.withComputed(c));
  const { outstanding, owingCount, advanceTotal } = totalsFromEnriched(enrichedAll);
  const todays = await db.Entry.list({ date: todayISO() });
  const advanceToday = await advancesToday(todayISO());
  let goodsOut = 0, paidToday = 0;
  for (const e of todays) {
    if (e.kind === 'credit') goodsOut += Number(e.amount) || 0;
    if (e.kind === 'payment') paidToday += Number(e.amount) || 0;
  }
  const moneyNode = (x) => { const v = document.createElement('span'); fillMoney(v, formatMoney(x)); return v; };
  setHeroHeadline({
    label: 'Total Outstanding',
    value: moneyNode(outstanding),
    amount: outstanding,
    glanceLabel: 'Outstanding',
    sub: owingCount ? `${owingCount} customer${owingCount === 1 ? '' : 's'} owing` : 'Nobody owes you',
    secondary: { label: 'Customer Advances', value: moneyNode(advanceTotal), amount: advanceTotal, glanceLabel: 'Advances' },
  });
  const stats = [
    { label: 'Goods Out Today', value: moneyNode(goodsOut) },
    { label: 'Paid Today', value: moneyNode(paidToday) },
    { label: 'Advances Today', value: moneyNode(advanceToday) },
  ];
  const pivots = [
    { label: 'Customers', view: 'customers', icon: 'people', detail: `${customers.length} customer${customers.length === 1 ? '' : 's'} on your book` },
    { label: 'Add Entries', view: 'entries', icon: 'plus', detail: 'Goods out on credit' },
    { label: 'Record Payment', view: 'payment', icon: 'payment', detail: 'Money in' },
    { label: 'Who Owes Me', view: 'owing', icon: 'owing', detail: owingCount ? `${owingCount} owing` : 'All settled' },
    { label: 'Reports', view: 'reports', icon: 'chart', detail: 'Statements and totals' },
    { label: 'History', view: 'history', icon: 'chart', detail: 'Day, week or month look-back' },
  ];
  viewEl.appendChild(renderHome({
    identity: profile.displayName(),
    stats,
    pivots,
    notice: autoBackup.renderPrompt(),
    setupPrompt: profile.displayName() ? null : { label: 'Set up your shop profile', view: 'profile' },
    onNavigate: (v) => { if (v === 'payment') return navigate('entries', { openPayment: true }); navigate(v); },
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

function renderSetupView() {
  viewEl.appendChild(profile.renderSetupView({
    onDone: () => { profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') }); navigate('home'); },
    restore: {
      label: 'Already have a backup? Restore your book',
      driveClientId: DRIVE_CLIENT_ID,
      downloadName: 'GbeseBook Backup.json',
      backup,
      onRestored: () => {
        setCurrency(profile.load().currency || 'NGN');
        profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') });
        navigate('customers');
      },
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

async function renderCustomersView() {
  viewEl.appendChild(viewHeader('Customers', () => nav.backTo('home'), '← Home'));

  // --- Add customer form (toggle) ---
  let formEl = null;
  const addBtn = el('button', 'btn btn-primary btn-block', 'Add Customer');
  addBtn.style.marginBottom = '20px';

  addBtn.addEventListener('click', () => {
    if (formEl) { formEl.remove(); formEl = null; addBtn.textContent = 'Add Customer'; return; }
    addBtn.textContent = 'Close Form';
    let addPic = null;
    formEl = formFor('Customer', {
      stamp: () => ({ picture: addPic.getValue() }),
      onSaved: () => navigate('customers'),
      onCancel: () => { formEl.remove(); formEl = null; addBtn.textContent = 'Add Customer'; },
    });
    addPic = attachFormPicture(formEl, 'New Customer', null);
    addBtn.after(formEl);
  });
  const addSeveralBtn = el('button', 'btn btn-block', 'Add Several Customers');
  addSeveralBtn.style.marginBottom = '20px';
  let batchEl = null;
  addSeveralBtn.addEventListener('click', () => {
    if (batchEl) { batchEl.remove(); batchEl = null; addSeveralBtn.textContent = 'Add Several Customers'; return; }
    addSeveralBtn.textContent = 'Close Form';
    batchEl = forms.renderBatchForm(schema, 'Customer', {
      mode: 'rows', noun: 'customers',
      onSaved: () => navigate('customers'),
      onCancel: () => { batchEl.remove(); batchEl = null; addSeveralBtn.textContent = 'Add Several Customers'; },
    });
    addSeveralBtn.after(batchEl);
  });
  viewEl.append(addBtn, addSeveralBtn);

  // --- Customer list with computed balances ---
  const entryTotals = new Map();
  for (const e of await db.Entry.list()) { const t = entryTotals.get(e.customer) || { taken: 0, paid: 0, last: '' }; if (e.kind === 'credit') t.taken += Number(e.amount) || 0; if (e.kind === 'payment') t.paid += Number(e.amount) || 0; if (String(e.date || '') > t.last) t.last = String(e.date || ''); entryTotals.set(e.customer, t); }
  const allCustomerTotals = totalsFromEnriched([...entryTotals.values()].map(t => ({ balance: t.taken - t.paid })));
  const balanceText = (b) => (Number(b) || 0) === 0 ? 'Settled' : formatBalance(b ?? 0);
  const list = listFor('Customer', {
    sorts: [
      { key: 'name', label: 'Name', compare: byPersonName },
      { key: 'lastName', label: 'Last Name', compare: byLastName },
      { key: 'balance', label: 'Biggest Outstanding', compare: byBalanceDesc },
      { key: 'recent', label: 'Recently Added', compare: byRecentDesc },
    ],
    defaultSort: 'name',
    searchFields: ['firstName', 'lastName', 'phone'],
    searchPlaceholder: 'Search customers…',
    onRemove: async (record, refresh) => { const ok = await deleteCustomerWithEntries(record); if (ok) await refresh(); return ok; },
    summary: (rows, { total, filtered }) => { const t = allCustomerTotals; const count = filtered ? rows.length + ' of ' + total : String(rows.length); return [{ value: count, label: plural(rows.length, 'customer', 'customers'), valueFirst: true }, { value: formatMoney(t.outstanding), label: 'outstanding', valueFirst: true }, { value: formatMoney(t.advanceTotal), label: 'advance', valueFirst: true }]; },
    expandContent: (record) => { const t = entryTotals.get(record.id); return factList([record.phone && 'Phone: ' + record.phone, record.email && 'Email: ' + record.email, balanceText(record.balance), t && 'Total taken: ' + formatMoney(t.taken), t && 'Total paid: ' + formatMoney(t.paid), t && t.last && 'Last activity: ' + formatDateDisplay(t.last), record.notes && 'Notes: ' + record.notes]); },
    onOpen: (record) => navigate('customer', { customerId: record.id }),
    rowActions: (record, helpers) => { const bal = Number(record.balance) || 0; const actions = [ { label: 'Open', handler: () => navigate('customer', { customerId: record.id }) }, { label: 'Add Entries', handler: () => navigate('customer', { customerId: record.id, openForm: 'entries' }) }, { label: 'Record Payment', handler: () => navigate('customer', { customerId: record.id, openForm: 'payment' }) }, { label: 'Statement', handler: () => navigate('customer', { customerId: record.id, openForm: 'statement' }) } ]; if (bal > 0) { actions.push({ label: 'Remind on WhatsApp', handler: () => window.open(whatsAppUrl(record, bal), '_blank') }); if (record.email) actions.push({ label: 'Remind by Email', handler: () => { window.location.href = emailReminderUrl(record, bal); } }); } actions.push({ label: 'Edit Customer', handler: () => navigate('customer', { customerId: record.id, openForm: 'edit' }) }); actions.push({ label: 'Delete Customer', danger: true, handler: async () => { if (await deleteCustomerWithEntries(record)) await helpers.refresh(); } }); return actions; },
    renderItem: (record) => {
      const wrapper = document.createElement('div');
      const title = el('div', 'sk-row-title', personName(record));
      const balanceLine = el('div', null, balanceText(record.balance));
      balanceLine.classList.add('money');
      // An advance renders in the payment green, like the page header.
      if ((Number(record.balance) || 0) < 0) balanceLine.classList.add('sk-kind--payment');
      wrapper.appendChild(title);
      wrapper.appendChild(balanceLine);
      if (typeof record.phone === 'string' && record.phone.trim() !== '') {
        const phoneLine = el('div', null, record.phone);
        wrapper.appendChild(phoneLine);
      }
      return wrapper;
    },
  });
  viewEl.appendChild(list);
}

// ---------------------------------------------------------------------------
// Customer detail view
// ---------------------------------------------------------------------------

async function renderCustomerDetailView(customerId, params = {}) {
  const customer = await db.Customer.get(customerId);
  if (!customer) {
    viewEl.appendChild(viewHeader('Customer not found', () => nav.backTo('customers')));
    return;
  }
  const enriched = await db.Customer.withComputed(customer);

  // --- Header: a quiet back link, then the name standing alone ---
  const backBtn = el('button', 'btn-text', '← Back');
  backBtn.addEventListener('click', () => nav.backTo('customers'));
  viewEl.appendChild(backBtn);
  const balN = Number(enriched.balance) || 0;
  let initials = ((customer.firstName || '')[0] || '') + ((customer.lastName || '')[0] || '');
  if (!initials) { const words = personName(customer).trim().split(/\s+/).filter(Boolean); initials = (words[0] ? words[0][0] : '') + (words[1] ? words[1][0] : ''); }
  const head = el('section', 'detail-head');
  const headTop = el('div', 'detail-head-top');
  const picture = createRecordPicture({
    name: personName(customer),
    picture: customer.picture || null,
    onCommit: async (pic) => { await db.Customer.update(customer.id, { picture: pic }); navigate('customer', { customerId }); },
  });
  headTop.appendChild(picture.el);
  const nameWrap = el('div');
  nameWrap.appendChild(el('h1', 'detail-name', personName(customer)));
  if (customer.phone) nameWrap.appendChild(el('p', 'detail-meta', customer.phone));
  if (customer.email) nameWrap.appendChild(el('p', 'detail-meta', customer.email));
  headTop.appendChild(nameWrap);
  head.appendChild(headTop);
  if (enriched.lastActivity) {
    head.appendChild(el('p', 'detail-meta',
      `Last activity: ${formatDateDisplay(enriched.lastActivity)}`));
  }
  const figClass = 'detail-figure' + (balN > 0 ? ' detail-figure--owed' : balN < 0 ? ' detail-figure--advance' : '');
  const fig = el('div', figClass); fillMoney(fig, balN === 0 ? 'Settled' : formatBalance(enriched.balance)); head.appendChild(fig);
  viewEl.appendChild(head);
  if (customer.notes) { const notes = el('section', 'sk-detail-notes'); notes.appendChild(el('div', 'sk-detail-notes__label', 'Notes')); notes.appendChild(el('div', null, customer.notes)); viewEl.appendChild(notes); }

  // --- Actions: one primary, one even row, one quiet management row ---
  const addEntriesBtn = el('button', 'btn btn-primary', 'Add Entries');
  const recordPaymentBtn = el('button', 'btn', 'Record Payment');

  const actionsRow = el('div', 'detail-actions');
  const statementBtn = el('button', 'btn', 'Statement');
  actionsRow.append(addEntriesBtn, recordPaymentBtn, statementBtn);
  if (balN > 0) {
    const remind = el('a', 'btn sk-whatsapp-remind', 'Remind on WhatsApp');
    remind.target = '_blank';
    remind.rel = 'noopener';
    remind.href = whatsAppUrl(customer, balN);
    remind.classList.add('action-full');
    actionsRow.appendChild(remind);
    if (customer.email) { const mail = el('a', 'btn', 'Remind by Email'); mail.href = emailReminderUrl(customer, balN); mail.classList.add('action-full'); actionsRow.appendChild(mail); }
  }
  completeActionRows(actionsRow);
  viewEl.appendChild(actionsRow);

  const manageRow = el('div', 'detail-manage');
  const editCustomerBtn = el('button', 'btn-text', 'Edit customer');
  const deleteCustomerBtn = el('button', 'btn-text btn-text-danger', 'Delete customer');
  manageRow.append(editCustomerBtn, deleteCustomerBtn);
  viewEl.appendChild(manageRow);

  // Forms open below the header block, above the entries list.
  const formAnchor = manageRow;

  // --- Statement report (document presentation) ---
  statementBtn.addEventListener('click', async () => {
    clearView();
    viewEl.appendChild(viewHeader('Statement', () => navigate('customer', { customerId })));
    const printBtn = el('button', 'btn', 'Print');
    printBtn.style.margin = '0 0 16px 0';
    printBtn.addEventListener('click', () => window.print());
    viewEl.appendChild(printBtn);
    const doc = await renderStatementDocument(customerId, personName(customer));
    viewEl.appendChild(doc);
  });

  // --- Edit customer form ---
  let editForm = null;
  let paymentForm = null;
  editCustomerBtn.addEventListener('click', () => {
    if (paymentForm) { paymentForm.remove(); paymentForm = null; }
    if (batchForm) { batchForm.remove(); batchForm = null; }
    if (editForm) { editForm.remove(); editForm = null; return; }
    let editPic = null;
    editForm = formFor('Customer', {
      record: customer,
      onSaved: async () => {
        const pic = editPic.getValue();
        if (pic !== (customer.picture || null)) await db.Customer.update(customerId, { picture: pic });
        navigate('customer', { customerId });
      },
      onCancel: () => { editForm.remove(); editForm = null; },
    });
    editPic = attachFormPicture(editForm, personName(customer), customer.picture);
    formAnchor.after(editForm);
  });

  // --- Batch entry form (one visit: several items + optional part-payment) ---
  let batchForm = null;
  addEntriesBtn.addEventListener('click', () => {
    if (batchForm) { batchForm.remove(); batchForm = null; return; }
    if (editForm) { editForm.remove(); editForm = null; }
    if (paymentForm) { paymentForm.remove(); paymentForm = null; }
    batchForm = makeBatchEntryForm({
      customerId,
      customerName: personName(customer),
      onCancel: () => { if (batchForm) { batchForm.remove(); batchForm = null; } },
    });
    formAnchor.after(batchForm);
    if (batchForm.scrollIntoView) batchForm.scrollIntoView({ block: 'nearest' });
  });

  // --- Record Payment form (a standalone payment, no goods) ---
  recordPaymentBtn.addEventListener('click', () => {
    if (paymentForm) { paymentForm.remove(); paymentForm = null; return; }
    if (batchForm) { batchForm.remove(); batchForm = null; }
    if (editForm) { editForm.remove(); editForm = null; }
    paymentForm = makePaymentForm({
      customerId,
      customerName: personName(customer),
      onCancel: () => { if (paymentForm) { paymentForm.remove(); paymentForm = null; } },
      onSaved: () => navigate('customer', { customerId }),
    });
    formAnchor.after(paymentForm);
    if (paymentForm.scrollIntoView) paymentForm.scrollIntoView({ block: 'nearest' });
  });

  // --- Delete customer ---
  deleteCustomerBtn.addEventListener('click', async () => {
    if (await deleteCustomerWithEntries(customer)) navigate('customers');
  });

  if (params.openForm === 'entries') addEntriesBtn.click();
  else if (params.openForm === 'payment') recordPaymentBtn.click();
  else if (params.openForm === 'statement') statementBtn.click();
  else if (params.openForm === 'edit') editCustomerBtn.click();

  // --- Their entries, filtered by customer ---
  const editEntry = async (record) => {
    const records = record.orderId
      ? (await db.Entry.list({ customer: record.customer }))
          .filter(e => e.orderId === record.orderId)
      : [record];
    const title = record.orderNo != null ? `Edit Order #${record.orderNo}` : 'Edit Entry';
    const BACK = () => navigate('customer', { customerId });
    const SAVED = () => navigate('entries', { customerId });
    const closeOverlay = async () => { if (await confirmDiscard()) { nav.setOverlayCloser(null); BACK(); } };
    const wrapCb = (fn) => () => { nav.setOverlayCloser(null); fn(); };
    if (record.kind === 'payment') {
      clearView();
      viewEl.appendChild(viewHeader('Edit Payment', closeOverlay));
      viewEl.appendChild(makePaymentForm({
        editPayment: record,
        customerName: personName(customer),
        onCancel: wrapCb(BACK),
        onSaved: wrapCb(SAVED),
        onDeleted: wrapCb(SAVED),
      }));
      nav.setOverlayCloser(closeOverlay);
      return;
    }
    clearView();
    viewEl.appendChild(viewHeader(title, closeOverlay));
    viewEl.appendChild(makeBatchEntryForm({
      customerId: record.customer,
      editOrder: records,
      onCancel: wrapCb(BACK),
      onSaved: wrapCb(SAVED),
      onDeleted: wrapCb(SAVED),
    }));
    nav.setOverlayCloser(closeOverlay);
  };
  const entryList = listFor('Entry', {
    sorts: [
      { key: 'newest', label: 'Newest', compare: byDateDesc },
      { key: 'oldest', label: 'Oldest', compare: byDateAsc },
      { key: 'amount', label: 'Biggest Amount', compare: byAmountDesc },
    ],
    defaultSort: 'newest',
    filter: { customer: customerId },
    summary: entriesSummary,
    groupActions: (records, helpers) => { const credits = records.filter(r => r.kind === 'credit'); const payments = records.filter(r => r.kind === 'payment'); if (credits.length) return [ { label: 'Edit Order', handler: () => editEntry(records[0]) }, { label: 'Delete Order', danger: true, handler: async () => { if (await deleteOrderRecords(credits, payments)) await helpers.refresh(); } } ]; if (payments.length) return [ { label: 'Edit Payment', handler: () => editEntry(payments[0]) }, { label: 'Delete Payment', danger: true, handler: async () => { if (await deletePaymentRecord(payments[0])) await helpers.refresh(); } } ]; return []; },
    rowActions: (record, helpers) => record.kind === 'payment' ? [ { label: 'Edit Payment', handler: () => editEntry(record) }, { label: 'Delete Payment', danger: true, handler: async () => { if (await deletePaymentRecord(record)) await helpers.refresh(); } } ] : [ { label: 'Edit Entry', handler: () => editEntry(record) }, { label: record.orderId ? 'Delete Order' : 'Delete Entry', danger: true, handler: async () => { if (await deleteOrderRecords([record], [])) await helpers.refresh(); } } ],
    expandContent: (record) => factList([record.kind === 'payment' ? 'Payment: ' + formatDateDisplay(record.date) : ['Item', entryItemText(record, 'goods')], record.kind === 'payment' ? null : 'Date: ' + formatDateDisplay(record.date), 'Amount: ' + formatMoney(record.amount)]),
    onEdit: editEntry,
    groupBy: entryGroupBy,
    groupRepresentative: entryGroupRepresentative,
    renderGroup: (records, helpers) => entryGroupContent(records, helpers),
    renderItem: (record) => entryContent(record),
  });
  viewEl.appendChild(entryList);
}

// ---------------------------------------------------------------------------
// Statement document — business document presentation
// ---------------------------------------------------------------------------

/**
 * Render the customerStatement report as a document: the kit report element
 * with class 'statement', preceded by a .statement-head letterhead.
 */
async function renderStatementDocument(customerId, customerName) {
  const reportEl = await reports.renderReport(schema, 'customerStatement', { recordId: customerId });
  reportEl.querySelector('h2')?.remove();
  // Merge quantity × item @ unit price into the Item cell; drop the
  // separate Quantity and Unit Price columns on the statement only.
  try {
    const data = await reports.getReportData(schema, 'customerStatement', { recordId: customerId });
    if (data.rows.length > 0) {
      const headCells = [...reportEl.querySelectorAll('thead th')];
      const labels = headCells.map(th => th.textContent);
      const itemIdx = labels.indexOf('Item');
      const qtyIdx = labels.indexOf('Quantity');
      const priceIdx = labels.indexOf('Unit Price');
      if (itemIdx >= 0) {
        const bodyRows = reportEl.querySelectorAll('tbody tr');
        data.rows.forEach((row, i) => {
          const tr = bodyRows[i];
          if (!tr || row.quantity == null || row.unitPrice == null) return;
          const cells = tr.querySelectorAll('td');
          if (cells[itemIdx]) cells[itemIdx].textContent = entryItemText(row, 'goods');
        });
        const drop = [qtyIdx, priceIdx].filter(i => i >= 0).sort((a, b) => b - a);
        for (const idx of drop) {
          headCells[idx].remove();
          bodyRows.forEach(tr => { const c = tr.querySelectorAll('td'); if (c[idx]) c[idx].remove(); });
        }
      }
      // Signed amounts and a running balance column.
      const liveLabels = [...reportEl.querySelectorAll('thead th')].map(th => th.textContent);
      const amountIdx = liveLabels.indexOf('Amount');
      const rows = reportEl.querySelectorAll('tbody tr');
      if (amountIdx >= 0) {
        data.rows.forEach((row, i) => {
          const c = rows[i] && rows[i].querySelectorAll('td')[amountIdx];
          if (c) c.textContent = `${row.kind === 'payment' ? '−' : '+'} ${formatMoney(row.amount)}`;
        });
      }
      // Order reference column, just before Item: "Order #N" on each line,
      // so a printed line can be matched back to its order.
      const orderLabels = [...reportEl.querySelectorAll('thead th')].map(th => th.textContent);
      const itemCol = orderLabels.indexOf('Item');
      if (itemCol >= 0) {
        const hr = reportEl.querySelector('thead tr');
        if (hr) {
          const th = document.createElement('th');
          th.textContent = 'Order';
          th.className = 'col-order';
          hr.insertBefore(th, hr.children[itemCol] || null);
          data.rows.forEach((row, i) => {
            const tr = rows[i];
            if (!tr) return;
            const td = document.createElement('td');
            td.textContent = row.orderNo != null ? `Order #${row.orderNo}` : '—';
            td.className = 'col-order';
            td.dataset.label = 'Order';
            tr.insertBefore(td, tr.children[itemCol] || null);
          });
        }
      }
      const headRow = reportEl.querySelector('thead tr');
      if (headRow) {
        const th = document.createElement('th');
        th.textContent = 'Outstanding';
        th.className = 'col-money';
        headRow.appendChild(th);
      }
      let running = 0;
      data.rows.forEach((row, i) => {
        running += row.kind === 'payment' ? -row.amount : row.amount;
        const tr = rows[i];
        if (!tr) return;
        const td = document.createElement('td');
        td.textContent = formatRunningBalance(running);
        td.className = 'col-money';
        td.dataset.label = 'Outstanding';
        tr.appendChild(td);
      });
    }
  } catch (_) { /* the statement still renders without the merged format */ }
  reportEl.classList.add('statement');

  // Letterhead
  const head = el('div', 'statement-head');
  head.appendChild(el('div', 'statement-head__business', profile.displayName() || 'GbeseBook'));
  const prof = profile.load();
  if (prof.shopAddress) head.appendChild(el('div', 'statement-head__meta', prof.shopAddress));
  if (prof.businessPhone) head.appendChild(el('div', 'statement-head__meta', prof.businessPhone));
  head.appendChild(el('div', 'statement-head__title', 'Customer Statement'));
  head.appendChild(el('div', 'statement-head__meta', 'Customer: ' + customerName));
  head.appendChild(el('div', 'statement-head__meta', 'Date: ' + formatDateDisplay(todayISO())));

  const wrap = el('div');
  wrap.className = 'statement-wrap';
  wrap.appendChild(head);
  wrap.appendChild(reportEl);
  const lh = profile.renderLetterhead();
  lh.classList.add('sk-letterhead--printonly');
  wrap.insertBefore(lh, wrap.firstChild);
  const pt = el('div', 'sk-print-title', 'Customer Statement');
  wrap.insertBefore(pt, lh.nextSibling);
  // Print standard: details block (customer, period covered, date), bordered
  // table, closing footer. Screen shows none of the three additions.
  let period = 'No entries yet';
  try {
    const data = await reports.getReportData(schema, 'customerStatement', { recordId: customerId });
    const dates = data.rows.map(r => String(r.date || '')).filter(Boolean).sort();
    if (dates.length) {
      period = dates[0] === dates[dates.length - 1]
        ? formatDateDisplay(dates[0])
        : formatDateDisplay(dates[0]) + ' – ' + formatDateDisplay(dates[dates.length - 1]);
    }
  } catch (_) { /* period stays at its plain default */ }
  const dl = el('dl', 'sk-pd-details');
  for (const [k, v] of [['Customer', customerName], ['Period Covered', period], ['Date', formatDateDisplay(todayISO())]]) {
    const row = el('div', 'sk-pd-details__row');
    row.append(el('dt', null, k), el('dd', null, v));
    dl.appendChild(row);
  }
  wrap.insertBefore(dl, pt.nextSibling);
  const tbl = reportEl.querySelector('table');
  if (tbl) {
    tbl.classList.add('sk-pd-table');
    // The customer is named once, in the details block: the printed table
    // does not repeat her name on every line (design rule 17).
    const custIdx = [...tbl.querySelectorAll('thead th')].findIndex(th => th.textContent === 'Customer');
    if (custIdx >= 0) for (const tr of tbl.querySelectorAll('tr')) tr.children[custIdx]?.classList.add('sk-pd-omit');
  }
  wrap.classList.add('sk-pd');
  wrap.appendChild(printFoot('GbeseBook'));
  return wrap;
}

// ---------------------------------------------------------------------------
// Entries view
// ---------------------------------------------------------------------------

async function renderEntriesView(params = {}) {
  viewEl.appendChild(viewHeader('Entries', () => nav.backTo('home'), '← Home'));

  // --- Customer filter select ---
  const selectRow = el('div');
  selectRow.style.cssText = 'display:flex;gap:10px;margin-bottom:16px;flex-wrap:wrap;';

  const label = el('label', null, 'Show:');
  label.style.cssText = 'font-weight:600;align-self:center;';

  const picker = forms.createRefPicker({
    schema,
    target: 'Customer',
    placeholder: 'All customers',
    pinnedOption: { value: '', label: 'All customers' },
    recentsKey: 'gbesebook.pickerRecents.entriesFilter',
    onChange: () => renderList(),
  });
  picker.style.cssText = 'flex:1;min-width:180px;';

  const customers = [...(await db.Customer.list())].sort(byPersonName);
  const customerNameById = new Map(customers.map((c) => [c.id, personName(c)]));
  if (params.customerId) picker.value = String(params.customerId);

  selectRow.appendChild(label);
  selectRow.appendChild(picker);
  viewEl.appendChild(selectRow);

  // --- Entries list container (re-rendered on filter change) ---
  const listHolder = el('div');
  viewEl.appendChild(listHolder);

  function currentFilter() {
    return picker.value ? { customer: Number(picker.value) } : null;
  }

  function renderList() {
    listHolder.innerHTML = '';
    const editEntry = async (record) => {
      const records = record.orderId
        ? (await db.Entry.list({ customer: record.customer }))
            .filter(e => e.orderId === record.orderId)
        : [record];
      const title = record.orderNo != null ? `Edit Order #${record.orderNo}` : 'Edit Entry';
      const BACK = () => navigate('entries', { customerId: params.customerId });
      const SAVED = BACK;
      const closeOverlay = async () => { if (await confirmDiscard()) { nav.setOverlayCloser(null); BACK(); } };
      const wrapCb = (fn) => () => { nav.setOverlayCloser(null); fn(); };
      if (record.kind === 'payment') {
        clearView();
        viewEl.appendChild(viewHeader('Edit Payment', closeOverlay));
        viewEl.appendChild(makePaymentForm({
          editPayment: record,
          customerName: customerNameById.get(record.customer),
          onCancel: wrapCb(BACK),
          onSaved: wrapCb(SAVED),
          onDeleted: wrapCb(SAVED),
        }));
        nav.setOverlayCloser(closeOverlay);
        return;
      }
      clearView();
      viewEl.appendChild(viewHeader(title, closeOverlay));
      viewEl.appendChild(makeBatchEntryForm({
        customerId: record.customer,
        editOrder: records,
        onCancel: wrapCb(BACK),
        onSaved: wrapCb(SAVED),
        onDeleted: wrapCb(SAVED),
      }));
      nav.setOverlayCloser(closeOverlay);
    };
    listHolder.appendChild(listFor('Entry', {
      summary: entriesSummary,
      sorts: [
      { key: 'newest', label: 'Newest', compare: byDateDesc },
      { key: 'oldest', label: 'Oldest', compare: byDateAsc },
      { key: 'amount', label: 'Biggest Amount', compare: byAmountDesc },
    ],
    defaultSort: 'newest',
      filter: currentFilter(),
    groupActions: (records, helpers) => { const credits = records.filter(r => r.kind === 'credit'); const payments = records.filter(r => r.kind === 'payment'); if (credits.length) return [ { label: 'Edit Order', handler: () => editEntry(records[0]) }, { label: 'Delete Order', danger: true, handler: async () => { if (await deleteOrderRecords(credits, payments)) await helpers.refresh(); } } ]; if (payments.length) return [ { label: 'Edit Payment', handler: () => editEntry(payments[0]) }, { label: 'Delete Payment', danger: true, handler: async () => { if (await deletePaymentRecord(payments[0])) await helpers.refresh(); } } ]; return []; },
    rowActions: (record, helpers) => record.kind === 'payment' ? [ { label: 'Edit Payment', handler: () => editEntry(record) }, { label: 'Delete Payment', danger: true, handler: async () => { if (await deletePaymentRecord(record)) await helpers.refresh(); } } ] : [ { label: 'Edit Entry', handler: () => editEntry(record) }, { label: record.orderId ? 'Delete Order' : 'Delete Entry', danger: true, handler: async () => { if (await deleteOrderRecords([record], [])) await helpers.refresh(); } } ],
    expandContent: (record) => factList([customerNameById.get(record.customer) && 'Customer: ' + customerNameById.get(record.customer), record.kind === 'payment' ? 'Payment: ' + formatDateDisplay(record.date) : ['Item', entryItemText(record, 'goods')], record.kind === 'payment' ? null : 'Date: ' + formatDateDisplay(record.date), 'Amount: ' + formatMoney(record.amount)]),
      onEdit: editEntry,
      groupBy: entryGroupBy,
      groupRepresentative: entryGroupRepresentative,
      renderGroup: (records, helpers) => entryGroupContent(records, helpers, customerNameById.get(records[0].customer)),
      renderItem: (record) => entryContent(record, customerNameById.get(record.customer)),
    }));
  }
  renderList();

  // --- Add Entries button + form: the same batch invoice form as the
  // customer page, with the customer picked at the top ---
  let entryForm = null;
  const addBtn = el('button', 'btn btn-primary btn-block', 'Add Entries');
  addBtn.style.marginTop = '16px';
  const closeEntryForm = () => {
    if (entryForm) { entryForm.remove(); entryForm = null; }
    addBtn.textContent = 'Add Entries';
  };
  let payForm = null;
  const payBtn = el('button', 'btn btn-block', 'Record Payment');
  payBtn.style.marginTop = '10px';
  const closePayForm = () => {
    if (payForm) { payForm.remove(); payForm = null; }
    payBtn.textContent = 'Record Payment';
  };
  addBtn.addEventListener('click', () => {
    if (entryForm) { closeEntryForm(); return; }
    if (payForm) closePayForm();
    addBtn.textContent = 'Close Form';
    entryForm = makeBatchEntryForm({
      onCancel: closeEntryForm,
      onSaved: (savedCustomerId) => navigate('entries', { customerId: savedCustomerId }),
    });
    addBtn.after(entryForm);
    if (entryForm.scrollIntoView) entryForm.scrollIntoView({ block: 'nearest' });
  });
  viewEl.appendChild(addBtn);
  payBtn.addEventListener('click', () => {
    if (payForm) { closePayForm(); return; }
    closeEntryForm();
    payBtn.textContent = 'Close Form';
    payForm = makePaymentForm({
      onCancel: closePayForm,
      onSaved: (savedCustomerId) => navigate('entries', { customerId: savedCustomerId }),
    });
    payBtn.after(payForm);
    if (payForm.scrollIntoView) payForm.scrollIntoView({ block: 'nearest' });
  });
  viewEl.appendChild(payBtn);
  if (params && params.openPayment) payBtn.click();
}

/** Display text for an entry's item: '3 × Bags of Rice @ 50,000' when quantity and unit price are stored, else the plain item text (or the fallback). */
function entryItemText(record, fallback) {
  if (record.quantity != null && record.unitPrice != null) {
    return record.quantity + ' × ' + (record.item || fallback) + ' @ ' + formatMoney(record.unitPrice);
  }
  return record.item || fallback;
}

/** The kind word — the only coloured text on an entry card. */
function kindWordEl(record) {
  const s = el('span', 'sk-entry-kind ' + (record.kind === 'credit' ? 'sk-kind--credit' : 'sk-kind--payment'), record.kind === 'credit' ? 'Credit' : 'Payment');
  return s;
}

/**
 * One entry's card content: the kind word (coloured) with the date (muted),
 * the item detail on its own full-width line in plain ink, then the amount.
 * Nothing runs under the row's Delete button and nothing is truncated.
 */
function entryContent(record, customerName) {
  const wrapper = document.createElement('div');
  if (customerName) wrapper.appendChild(el('div', 'sk-row-title', customerName));
  const meta = el('div', 'sk-entry-meta');
  meta.appendChild(kindWordEl(record));
  const dateSpan = el('span', 'sk-entry-date', ` · ${formatDateDisplay(record.date)}`);
  meta.appendChild(dateSpan);
  wrapper.appendChild(meta);
  if (record.kind === 'credit') {
    wrapper.appendChild(el('div', 'sk-entry-detail', entryItemText(record, 'goods')));
  }
  wrapper.appendChild(el('div', 'money', formatMoney(record.amount)));
  return wrapper;
}

/**
 * One order as ONE card, collapsed by default: at rest only the summary
 * shows — the header ("Order #N" and the date, with a ▾ that turns when
 * open), the total for goods, and one "Paid — money…" line per payment. The
 * summary owns the Paid line(s): each is tappable and opens its payment
 * entry (without toggling the card). Tapping the header opens the card in
 * place to reveal the item lines only, each reading
 * "5 × Beans @ 50,000 — 250,000" and opening its entry when tapped.
 * No Delete button ever sits on the face of the card: delete lives inside
 * the entry (rule 16).
 */
function entryGroupContent(records, helpers, customerName) {
  const wrapper = document.createElement('div');
  if (customerName) wrapper.appendChild(el('div', 'sk-row-title', customerName));
  const first = records[0];
  const date = records.reduce((max, r) => (String(r.date || '') > max ? String(r.date || '') : max), '');
  const head = el('div', 'sk-order-head');
  const ord = el('span', 'sk-order-name', first.orderNo != null ? `Order #${first.orderNo}` : 'Order');
  head.appendChild(ord);
  const dateSpan = el('span', 'sk-entry-date', ` · ${formatDateDisplay(date)}`);
  head.appendChild(dateSpan);
  const chevron = el('span', 'sk-order-chev', '▾');
  head.appendChild(chevron);
  wrapper.appendChild(head);

  const credits = records.filter(r => r.kind === 'credit').sort((a, b) => a.id - b.id);
  const payments = records.filter(r => r.kind === 'payment').sort((a, b) => a.id - b.id);
  const goodsTotal = credits.reduce((s, r) => s + (Number(r.amount) || 0), 0);

  const total = el('div', 'sk-order-total', `Total for goods: ${formatMoney(goodsTotal)}`);
  wrapper.appendChild(total);

  for (const pay of payments) {
    const paidLine = el('div', 'sk-order-paid');
    const paidWord = el('span', 'sk-kind sk-kind--payment', 'Paid');
    paidLine.appendChild(paidWord);
    paidLine.appendChild(document.createTextNode(` — ${formatMoney(pay.amount)}`));
    paidLine.addEventListener('click', (event) => {
      event.stopPropagation();
      helpers.edit(pay);
    });
    wrapper.appendChild(paidLine);
  }

  const lines = el('div', 'sk-order-lines');
  lines.style.display = 'none';
  for (const rec of credits) {
    const line = el('div', 'sk-order-line');
    const text = el('div', 'sk-order-line-text');
    text.textContent = `${entryItemText(rec, 'goods')} — ${formatMoney(rec.amount)}`;
    text.addEventListener('click', () => helpers.edit(rec));
    line.appendChild(text);
    lines.appendChild(line);
  }
  const editAction = el('span', 'sk-order-edit', 'Edit');
  editAction.addEventListener('click', () => helpers.edit(credits.length ? credits[0] : records[0]));
  lines.appendChild(editAction);
  wrapper.appendChild(lines);

  head.addEventListener('click', () => {
    const open = lines.style.display !== 'none';
    lines.style.display = open ? 'none' : '';
    chevron.style.transform = open ? '' : 'rotate(180deg)';
  });
  return wrapper;
}

/** Entries group by their orderId; entries saved before orders existed have none and stay single. */
const entryGroupBy = (record) => record.orderId || null;

/**
 * The sort representative for an order: the entry that sorts first under the
 * active order (newest entry for Newest, oldest for Oldest), with amount
 * replaced by the order's total for goods so Biggest Amount ranks orders by
 * their whole purchase, not by one line.
 */
function entryGroupRepresentative(records, comparator) {
  let rep = records[0];
  if (comparator) {
    for (const r of records) { if (comparator(r, rep) < 0) rep = r; }
  } else {
    for (const r of records) { if (r.id > rep.id) rep = r; }
  }
  const goods = records.filter(r => r.kind === 'credit').reduce((s, r) => s + (Number(r.amount) || 0), 0);
  return { ...rep, amount: goods };
}

async function deletePaymentRecord(payment) { if (!confirm('Delete this payment of ' + formatMoney(payment.amount) + '? This cannot be undone.')) return false; try { await db.Entry.remove(payment.id); } catch (err) { alert('Delete failed: ' + err); return false; } return true; }
async function deleteOrderRecords(credits, payments) { const n = credits.length; const entriesWord = n === 1 ? 'entry' : 'entries'; const stampedRec = credits.find(r => r.orderId) || payments.find(r => r.orderId); let msg; if (payments.length) { const totalPayments = payments.reduce((sum, r) => sum + (Number(r.amount) || 0), 0); const numPart = stampedRec ? ' #' + stampedRec.orderNo : ''; msg = 'Delete Order' + numPart + ' (' + n + ' ' + entriesWord + ')? Its payment of ' + formatMoney(totalPayments) + ' is not deleted — delete it from the payment itself. This cannot be undone.'; } else if (stampedRec || n > 1) { msg = 'Delete Order #' + (stampedRec ? stampedRec.orderNo : '') + ' (' + n + ' ' + entriesWord + ')? This cannot be undone.'; } else { msg = 'Delete this entry? This cannot be undone.'; } if (!confirm(msg)) return false; try { for (const r of credits) await db.Entry.remove(r.id); } catch (err) { alert('Delete failed: ' + err); return false; } return true; }

function entriesSummary(rows, { total, filtered }) { let credit = 0, payments = 0; for (const r of rows) { if (r.kind === 'credit') credit += Number(r.amount) || 0; else if (r.kind === 'payment') payments += Number(r.amount) || 0; } const count = filtered ? rows.length + ' of ' + total : String(rows.length); return [{ value: count, label: plural(rows.length, 'entry', 'entries'), valueFirst: true }, { value: formatMoney(credit), label: 'credit', valueFirst: true }, { value: formatMoney(payments), label: 'payments', valueFirst: true }]; }

function makePaymentForm({ customerId = null, customerName = null, onCancel, onSaved = null, editPayment = null, onDeleted = null }) {
  const editing = editPayment != null;
  if (editing) customerId = editPayment.customer;
  const wrap = el('div');
  if (!editing) {
    const heading = el('h2', null, 'Record Payment');
    heading.className = 'sk-form-heading';
    wrap.appendChild(heading);
  }

  const form = document.createElement('form');
  form.className = 'sk-form';
  form.noValidate = true;
  wrap.appendChild(form);

  const errorBox = el('div', 'sk-error-summary');
  errorBox.setAttribute('role', 'alert');
  errorBox.classList.add('sk-error-box');
  errorBox.style.display = 'none';
  form.appendChild(errorBox);

  let customerPicker = null;
  const pickerWrap = el('div');
  pickerWrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;';
  const pickerTitle = el('span', null, 'Customer');
  pickerTitle.className = 'sk-picker-title';
  if (customerId) {
    pickerWrap.appendChild(pickerTitle);
    if (customerName) pickerWrap.appendChild(document.createTextNode(customerName));
  } else {
    customerPicker = forms.createRefPicker({ schema, target: 'Customer' });
    pickerWrap.append(pickerTitle, customerPicker);
  }
  form.appendChild(pickerWrap);

  function labelledInput(labelText, input) {
    const label = document.createElement('label');
    label.className = 'sk-form-label';
    label.appendChild(document.createTextNode(labelText));
    label.appendChild(input);
    return label;
  }

  const amountInput = document.createElement('input');
  amountInput.type = 'text';
  amountInput.setAttribute('inputmode', 'decimal');
  amountInput.className = 'sk-compact-input';
  if (editing) amountInput.value = String(editPayment.amount);
  form.appendChild(labelledInput('Amount', amountInput));

  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.value = editing ? editPayment.date : todayISO();
  dateInput.className = 'sk-compact-input';
  dateInput.style.width = '160px';
  const dateLabel = document.createElement('label');
  dateLabel.className = 'sk-date-label';
  dateLabel.style.cssText = 'display:flex;align-items:center;gap:10px;';
  dateLabel.appendChild(document.createTextNode('Date'));
  dateLabel.appendChild(dateInput);
  form.appendChild(dateLabel);

  const btns = el('div', 'sk-btn-row');
  const saveBtn = el('button', 'btn btn-primary', 'Save Payment');
  saveBtn.type = 'submit';
  const cancelBtn = el('button', 'btn', 'Cancel');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => onCancel());
  const resetBtn = el('button', 'btn', editing ? 'Reset' : 'Clear');
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', () => {
    amountInput.value = editing ? String(editPayment.amount) : '';
    dateInput.value = editing ? editPayment.date : todayISO();
    showErrors([]);
  });
  btns.append(saveBtn, resetBtn, cancelBtn);
  form.appendChild(btns);

  function showErrors(problems) {
    errorBox.innerHTML = '';
    problems.forEach((p) => errorBox.appendChild(el('div', null, p)));
    errorBox.style.display = problems.length ? '' : 'none';
  }

  const snapPay = () => [amountInput.value, dateInput.value, customerPicker ? String(customerPicker.value || '') : String(customerId || '')].join('|');
  let cleanPay = snapPay();
  registerDirtyCheck(() => wrap.isConnected && snapPay() !== cleanPay);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showErrors([]);
    const targetCustomerId = customerId || (customerPicker && customerPicker.value ? Number(customerPicker.value) : null);
    const problems = [];
    if (!targetCustomerId) problems.push('Choose the customer first.');
    const amount = looseNum(amountInput.value.trim());
    if (Number.isNaN(amount) || amount <= 0) problems.push('Amount must be a number above 0.');
    if (problems.length) { showErrors(problems); return; }
    saveBtn.disabled = true;
    try {
      if (editing) {
        await db.Entry.update(editPayment.id, { amount, date: dateInput.value || todayISO() });
      } else {
        const stamp = await nextOrderStamp(targetCustomerId);
        await db.Entry.add({ customer: targetCustomerId, kind: 'payment', amount, date: dateInput.value || todayISO(), orderId: stamp.orderId, orderNo: stamp.orderNo });
      }
    } catch (err) {
      saveBtn.disabled = false;
      showErrors([String(err && err.message ? err.message : err)]);
      return;
    }
    cleanPay = snapPay();
    if (onSaved) onSaved(targetCustomerId);
    else navigate('customer', { customerId: targetCustomerId });
  });

  if (editing) {
    const deletePayBtn = el('button', 'btn-text btn-text-danger', 'Delete payment');
    deletePayBtn.type = 'button';
    deletePayBtn.addEventListener('click', async () => {
      if (!(await deletePaymentRecord(editPayment))) return;
      if (onDeleted) onDeleted(customerId);
      else if (onSaved) onSaved(customerId);
      else navigate('customer', { customerId });
    });
    wrap.appendChild(deletePayBtn);
  }

  return wrap;
}

/**
 * The invoice form. Editing is goods only (Phase 36, strict separation): a
 * payment stamped on an order is displayed on the order card but is never
 * read for writing, updated or deleted from the edit form; it is edited from
 * the payment form. Creating an order is the one sanctioned exception
 * (Part 4): an optional Paid Now amount saves with the goods as one order,
 * the payment carrying the same Order number and date.
 */
function makeBatchEntryForm({ customerId = null, customerName = null, onCancel, onSaved = null, editOrder = null, onDeleted = null }) {
  const editing = editOrder != null;
  const orderCustomerId = editing ? editOrder[0].customer : customerId;
  const wrap = el('div');
  if (!editing) {
    const heading = el('h2', null, 'Add Entries');
    heading.className = 'sk-form-heading';
    wrap.appendChild(heading);
  }

  const form = document.createElement('form');
  form.className = 'sk-form';
  form.noValidate = true;
  wrap.appendChild(form);

  const errorBox = el('div', 'sk-error-summary');
  errorBox.setAttribute('role', 'alert');
  errorBox.classList.add('sk-error-box');
  errorBox.style.display = 'none';
  form.appendChild(errorBox);

  // No preset customer (the global Entries flow): pick the customer at the top.
  let customerPicker = null;
  if (editing || !customerId) {
    const pickerWrap = el('div');
    pickerWrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;';
    const pickerTitle = el('span', null, 'Customer');
    pickerTitle.className = 'sk-picker-title';
    customerPicker = forms.createRefPicker({ schema, target: 'Customer' });
    pickerWrap.append(pickerTitle, customerPicker);
    if (editing) {
      customerPicker.value = String(orderCustomerId);
      const toggle = customerPicker.querySelector('.sk-ref-picker-button');
      if (toggle) toggle.disabled = true;
      customerPicker.style.pointerEvents = 'none';
    }
    form.appendChild(pickerWrap);
  }

  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.value = editing
    ? editOrder.reduce((max, r) => (String(r.date || '') > max ? String(r.date || '') : max), '')
    : todayISO();
  dateInput.className = 'sk-compact-input';
  dateInput.style.width = '160px';
  const dateLabel = document.createElement('label');
  dateLabel.className = 'sk-date-label';
  dateLabel.style.cssText = 'display:flex;align-items:center;gap:10px;';
  dateLabel.appendChild(document.createTextNode('Date'));
  dateLabel.appendChild(dateInput);
  form.appendChild(dateLabel);

  const head = el('div', 'sk-batch-head');
  const headCell = (text, css) => { const s = el('span', null, text); s.style.cssText = css; return s; };
  head.append(
    headCell('Item', 'flex:1 1 auto;'),
    headCell('Qty', 'width:60px;flex:0 0 60px;'),
    headCell('Price', 'width:96px;flex:0 0 96px;'),
    headCell('Amount', 'width:120px;flex:0 0 120px;text-align:right;'),
    headCell('', 'width:28px;flex:0 0 28px;')
  );
  form.appendChild(head);

  const rowsHolder = el('div', 'sk-batch-rows');
  rowsHolder.style.cssText = 'display:flex;flex-direction:column;';
  form.appendChild(rowsHolder);

  const rows = [];

  function labelledInput(labelText, input) {
    const label = document.createElement('label');
    label.className = 'sk-form-label';
    label.appendChild(document.createTextNode(labelText));
    label.appendChild(input);
    return label;
  }

  function makeRow({ item = '', qty = '', price = '', entryId = null } = {}) {
    const root = el('div', 'sk-batch-row');

    const itemInput = document.createElement('input');
    itemInput.type = 'text';
    itemInput.className = 'sk-compact-input';
    itemInput.style.cssText = 'flex:1 1 auto;min-width:0;';

    const qtyInput = document.createElement('input');
    qtyInput.type = 'text';
    qtyInput.setAttribute('inputmode', 'numeric');
    qtyInput.className = 'sk-compact-input';
    qtyInput.style.cssText = 'width:60px;flex:0 0 60px;min-width:0;';

    const priceInput = document.createElement('input');
    priceInput.type = 'text';
    priceInput.setAttribute('inputmode', 'decimal');
    priceInput.className = 'sk-compact-input';
    priceInput.style.cssText = 'width:96px;flex:0 0 96px;min-width:0;';

    const totalEl = el('span', 'money', formatMoney(0));
    totalEl.style.cssText = 'width:120px;flex:0 0 120px;text-align:right;white-space:nowrap;';

    const removeBtn = el('button', null, '✕');
    removeBtn.type = 'button';
    removeBtn.className = 'sk-batch-remove';

    root.append(itemInput, qtyInput, priceInput, totalEl, removeBtn);

    const errorEl = el('div', 'sk-batch-row-error sk-inline-error');
    errorEl.style.display = 'none';

    itemInput.value = item;
    qtyInput.value = String(qty);
    priceInput.value = String(price);
    const row = { root, itemInput, qtyInput, priceInput, totalEl, errorEl, entryId };
    rows.push(row);
    const rowWrap = el('div');
    rowWrap.append(root, errorEl);
    row.wrap = rowWrap;
    rowsHolder.appendChild(rowWrap);

    const setRowError = (msg) => {
      errorEl.textContent = msg || '';
      errorEl.style.display = msg ? '' : 'none';
    };
    const onBlur = () => setRowError(checkRow(row));
    const onInput = () => { if (errorEl.textContent && !checkRow(row)) setRowError(null); };
    for (const inp of [itemInput, qtyInput, priceInput]) {
      inp.addEventListener('blur', onBlur);
      inp.addEventListener('input', onInput);
    }

    itemInput.addEventListener('input', updateSummary);
    qtyInput.addEventListener('input', updateSummary);
    priceInput.addEventListener('input', updateSummary);
    removeBtn.addEventListener('click', () => {
      const i = rows.indexOf(row);
      if (i !== -1) rows.splice(i, 1);
      rowWrap.remove();
      updateSummary();
    });
    return row;
  }

  const originalCredits = editing ? editOrder.filter(r => r.kind === 'credit').sort((a, b) => a.id - b.id) : [];
  const originalPayments = editing ? editOrder.filter(r => r.kind === 'payment').sort((a, b) => a.id - b.id) : [];
  if (originalCredits.length) {
    for (const entry of originalCredits) {
      makeRow({
        item: entry.item || '',
        qty: entry.quantity != null ? entry.quantity : 1,
        price: entry.unitPrice != null ? entry.unitPrice : entry.amount,
        entryId: entry.id,
      });
    }
  } else {
    makeRow();
  }

  const addRowBtn = el('button', 'btn', '+ Add Item');
  addRowBtn.type = 'button';
  addRowBtn.addEventListener('click', () => makeRow());
  form.appendChild(addRowBtn);

  // Paid Now: create mode only, optional, part of the draft until Save.
  let paidInput = null;
  let paidErrorEl = null;
  if (!editing) {
    paidInput = document.createElement('input');
    paidInput.type = 'text';
    paidInput.setAttribute('inputmode', 'decimal');
    paidInput.className = 'sk-compact-input';
    paidInput.style.width = '160px';
    const paidLabel = document.createElement('label');
    paidLabel.className = 'sk-date-label';
    paidLabel.style.cssText = 'display:flex;align-items:center;gap:10px;';
    paidLabel.appendChild(document.createTextNode('Paid Now'));
    paidLabel.appendChild(paidInput);
    form.appendChild(paidLabel);
    paidErrorEl = el('div', 'sk-inline-error');
    paidErrorEl.style.display = 'none';
    form.appendChild(paidErrorEl);
    const paidProblem = () => {
      const raw = paidInput.value.trim();
      if (raw === '') return null;
      const n = looseNum(raw);
      return (Number.isNaN(n) || n < 0) ? 'Paid Now must be a number, 0 or more.' : null;
    };
    paidInput.addEventListener('blur', () => { const m = paidProblem(); paidErrorEl.textContent = m || ''; paidErrorEl.style.display = m ? '' : 'none'; });
    paidInput.addEventListener('input', () => { if (!paidProblem()) { paidErrorEl.textContent = ''; paidErrorEl.style.display = 'none'; } });
    paidInput.paidProblem = paidProblem;
  }

  const summary = el('div', 'sk-batch-summary');
  const goodsEl = el('span', 'money');
  const goodsLine = el('div', null, 'Total for goods: ');
  goodsLine.appendChild(goodsEl);
  summary.appendChild(goodsLine);
  form.appendChild(summary);

  let orderEmptied = false;
  let warnEl = null;
  if (editing) {
    warnEl = el('div', 'sk-inline-error', originalPayments.length ? 'Saving removes the goods in this order. Its payment is not touched.' : 'Saving removes this order.');
    warnEl.style.display = 'none';
    form.appendChild(warnEl);
  }

  const btns = el('div', 'sk-btn-row');
  const saveBtn = el('button', 'btn btn-primary', editing ? 'Save Changes' : 'Save Entries');
  saveBtn.type = 'submit';
  const cancelBtn = el('button', 'btn', 'Cancel');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => onCancel());
  const resetBtn = el('button', 'btn', editing ? 'Reset' : 'Clear Form');
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', () => {
    rows.length = 0;
    rowsHolder.innerHTML = '';
    if (editing && originalCredits.length) {
      for (const entry of originalCredits) {
        makeRow({
          item: entry.item || '',
          qty: entry.quantity != null ? entry.quantity : 1,
          price: entry.unitPrice != null ? entry.unitPrice : entry.amount,
          entryId: entry.id,
        });
      }
    } else {
      makeRow();
    }
    dateInput.value = editing
      ? editOrder.reduce((max, r) => (String(r.date || '') > max ? String(r.date || '') : max), '')
      : todayISO();
    if (customerPicker && !editing) customerPicker.value = '';
    if (paidInput) { paidInput.value = ''; paidErrorEl.textContent = ''; paidErrorEl.style.display = 'none'; }
    showErrors([]);
    updateSummary();
  });
  btns.append(saveBtn, resetBtn, cancelBtn);
  form.appendChild(btns);

  function updateSummary() {
    let goods = 0;
    rows.forEach((row) => {
      const q = row.qtyInput.value.trim();
      const p = row.priceInput.value.trim();
      const line = (q !== '' && p !== '' && !Number.isNaN(looseNum(q)) && !Number.isNaN(looseNum(p))) ? looseNum(q) * looseNum(p) : 0;
      row.totalEl.textContent = formatMoney(line);
      goods += line;
    });
    const noContent = rows.every(r => !r.itemInput.value.trim() && !r.qtyInput.value.trim() && !r.priceInput.value.trim());
    orderEmptied = editing && noContent;
    if (warnEl) warnEl.style.display = orderEmptied ? '' : 'none';
    goodsEl.textContent = formatMoney(goods);
  }
  updateSummary();
  const snapBatch = () => [dateInput.value, customerPicker ? String(customerPicker.value || '') : String(orderCustomerId || customerId || ''), ...rows.map(r => [r.itemInput.value, r.qtyInput.value, r.priceInput.value].join('~')), paidInput ? paidInput.value : ''].join('|');
  let cleanBatch = snapBatch();
  registerDirtyCheck(() => wrap.isConnected && snapBatch() !== cleanBatch);

  /** All problem messages for one row (empty array when it passes). */
  function rowProblemsFor(row, n) {
    const out = [];
    const item = row.itemInput.value.trim();
    const qtyRaw = row.qtyInput.value.trim();
    const priceRaw = row.priceInput.value.trim();
    const qty = looseNum(qtyRaw);
    const price = looseNum(priceRaw);
    let ok = true;
    if (!item) { out.push('Row ' + n + ': give the item a name.'); ok = false; }
    if (qtyRaw === '' || !Number.isInteger(qty) || qty <= 0) { out.push('Row ' + n + ': Quantity must be a whole number above 0.'); ok = false; }
    if (priceRaw === '' || Number.isNaN(price) || price < 0) { out.push('Row ' + n + ': Unit Price must be a number, 0 or more.'); ok = false; }
    if (ok && qty * price < 1) out.push('Row ' + n + ': the total for this row must be at least ' + formatMoney(1) + '.');
    return out;
  }

  /** One row's check: its first message, or null. Empty rows pass. */
  function checkRow(row) {
    if (!row.itemInput.value.trim() && !row.qtyInput.value.trim() && !row.priceInput.value.trim()) return null;
    const list = rowProblemsFor(row, rows.indexOf(row) + 1);
    return list.length ? list.join(' ') : null;
  }

  function showErrors(problems) {
    errorBox.innerHTML = '';
    problems.forEach((p) => errorBox.appendChild(el('div', null, p)));
    errorBox.style.display = problems.length ? '' : 'none';
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showErrors([]);
    if (editing && orderEmptied) {
      saveBtn.disabled = true;
      try {
        for (const r of originalCredits) await db.Entry.remove(r.id);
      } catch (err) {
        saveBtn.disabled = false;
        showErrors([String(err && err.message ? err.message : err)]);
        return;
      }
      cleanBatch = snapBatch();
      if (onSaved) onSaved(orderCustomerId);
      else navigate('customer', { customerId: orderCustomerId });
      return;
    }
    const targetCustomerId = editing ? orderCustomerId : customerId || (customerPicker && customerPicker.value ? Number(customerPicker.value) : null);
    const completed = [];
    const problems = [];
    rows.forEach((row, idx) => {
      const n = idx + 1;
      const item = row.itemInput.value.trim();
      const qtyRaw = row.qtyInput.value.trim();
      const priceRaw = row.priceInput.value.trim();
      if (!item && !qtyRaw && !priceRaw) return; // completely empty row: ignored
      const rowProblems = rowProblemsFor(row, n);
      if (rowProblems.length) { problems.push(...rowProblems); return; }
      const qty = looseNum(qtyRaw);
      const price = looseNum(priceRaw);
      completed.push({ item, quantity: qty, unitPrice: price, amount: qty * price, entryId: row.entryId || null });
    });
    if (problems.length === 0 && completed.length === 0) problems.push('Add at least one item before saving.');
    let paidNow = 0;
    if (paidInput) {
      const pp = paidInput.paidProblem();
      if (pp) problems.push(pp); else if (paidInput.value.trim() !== '') paidNow = looseNum(paidInput.value.trim());
    }
    if (!targetCustomerId) problems.unshift('Choose the customer first.');
    if (problems.length) { showErrors(problems); return; }
    const date = dateInput.value || todayISO();
    saveBtn.disabled = true;
    try {
      let stamp;
      if (editing) {
        const stamped = editOrder.find(r => r.orderId);
        stamp = stamped ? { orderId: stamped.orderId, orderNo: stamped.orderNo } : await nextOrderStamp(targetCustomerId);
      } else {
        stamp = await nextOrderStamp(targetCustomerId);
      }
      for (const c of completed) {
        const fields = { customer: targetCustomerId, kind: 'credit', item: c.item, quantity: c.quantity, unitPrice: c.unitPrice, amount: c.amount, date, orderId: stamp.orderId, orderNo: stamp.orderNo };
        if (editing && c.entryId) await db.Entry.update(c.entryId, fields);
        else await db.Entry.add(fields);
      }
      if (!editing && paidNow > 0) {
        await db.Entry.add({ customer: targetCustomerId, kind: 'payment', amount: paidNow, date, orderId: stamp.orderId, orderNo: stamp.orderNo });
      }
      if (editing) {
        const keptIds = new Set(completed.map(c => c.entryId).filter(id => id != null));
        for (const orig of originalCredits) {
          if (!keptIds.has(orig.id)) await db.Entry.remove(orig.id);
        }
      }
    } catch (err) {
      saveBtn.disabled = false;
      showErrors([String(err && err.message ? err.message : err)]);
      return;
    }
    cleanBatch = snapBatch();
    if (onSaved) onSaved(targetCustomerId);
    else navigate('customer', { customerId: targetCustomerId });
  });

  if (editing) {
    const stampedRec = editOrder.find(r => r.orderId);
    const label = (stampedRec || originalCredits.length > 1) ? 'Delete Order' : 'Delete Entry';
    const deleteBtn = el('button', 'btn-text btn-text-danger', label);
    deleteBtn.type = 'button';
    deleteBtn.addEventListener('click', async () => {
      if (!(await deleteOrderRecords(originalCredits, originalPayments))) return;
      if (onDeleted) onDeleted(orderCustomerId);
      else if (onSaved) onSaved(orderCustomerId);
      else navigate('customer', { customerId: orderCustomerId });
    });
    wrap.appendChild(deleteBtn);
  }

  return wrap;
}

// ---------------------------------------------------------------------------
// Who owes me — hero surface (balance cards, not a table)
// ---------------------------------------------------------------------------

/** Classify ageing for a debtor card. */
function ageingClass(daysOwing) {
  if (daysOwing === undefined || daysOwing === null) return 'age-fresh';
  if (daysOwing <= 7) return 'age-fresh';
  if (daysOwing <= 30) return 'age-warn';
  return 'age-danger';
}

function ageingBadge(daysOwing) {
  if (daysOwing === undefined || daysOwing === null) return el('span', 'age-badge age-fresh', 'New');
  if (daysOwing <= 7) return el('span', 'age-badge age-fresh', 'New');
  return el('span', `age-badge ${ageingClass(daysOwing)}`, `${daysOwing} days`);
}


async function renderOwingView() {
  viewEl.appendChild(viewHeader('Who Owes Me', () => nav.backTo('home'), '← Home'));

  // --- Skeleton shimmer while data loads ---
  for (let i = 0; i < 2; i++) {
    viewEl.appendChild(el('div', 'sk-skeleton-card'));
  }

  const data = await reports.getReportData(schema, 'defaulterList');

  // Remove the shimmer before showing real content
  viewEl.querySelectorAll('.sk-skeleton-card').forEach(s => s.remove());

  // --- Customers who are ahead (balance below zero) and since when ---
  const allCustomers = await db.Customer.list();
  const aheadRows = [];
  for (const c of allCustomers) {
    const e = await db.Customer.withComputed(c);
    if ((Number(e.balance) || 0) < 0) aheadRows.push(e);
  }
  for (const e of aheadRows) {
    const entries = await db.Entry.list({ customer: e.id });
    entries.sort((a, b) => (String(a.date) < String(b.date) ? -1 : String(a.date) > String(b.date) ? 1 : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
    let creditLots = [];
    let aheadLots = [];
    const consume = (lots, amt) => {
      while (amt > 0 && lots.length) {
        const lot = lots[0];
        const take = Math.min(lot.remaining, amt);
        lot.remaining -= take;
        amt -= take;
        if (lot.remaining <= 0) lots.shift();
      }
      return amt;
    };
    for (const en of entries) {
      const amount = Number(en.amount) || 0;
      if (en.kind === 'credit') {
        const left = consume(aheadLots, amount);
        if (left > 0) creditLots.push({ date: en.date, remaining: left });
      } else if (en.kind === 'payment') {
        const left = consume(creditLots, amount);
        if (left > 0) aheadLots.push({ date: en.date, remaining: left });
      }
    }
    const oldest = aheadLots.find(l => l.remaining > 0);
    e.aheadSince = oldest ? oldest.date : undefined;
  }

  // --- Empty state ---
  if ((!data.rows || data.rows.length === 0) && aheadRows.length === 0) {
    viewEl.appendChild(el('div', 'sk-list-empty', 'Nobody owes you. Every debt is settled.'));
    return;
  }

  // --- Balance cards, oldest owing first (engine order; search only filters) ---
  const searchInput = el('input', 'sk-owing-search');
  searchInput.type = 'search';
  searchInput.placeholder = 'Search who owes you…';
  searchInput.classList.add('sk-input', 'sk-search-input');
  const cardsHolder = el('div', 'sk-list-rows');

  let owingQuery = '';
  let owingSort = 'biggest';
  let owingShown = 50;
  function orderOwing(rows) {
    if (owingSort === 'biggest') return [...rows].sort((a, b) => ((Number(b.balance) || 0) - (Number(a.balance) || 0)) || ((b.daysOwing ?? 0) - (a.daysOwing ?? 0)));
    if (owingSort === 'name') return [...rows].sort(byPersonName);
    return rows; // 'oldest' = engine order untouched
  }

  // One sort control, built twice: each section owns its own choice and its own
  // menu state, so changing one never disturbs the other.
  const sortOrders = [['biggest', 'Biggest'], ['oldest', 'Oldest Debt'], ['name', 'Name']];
  const sortClosers = [];
  function makeSortControl(getKey, setKey, onChange) {
    const box = el('div', 'sk-sort-control');
    box.style.cssText = 'margin-bottom:12px;';
    const btn = el('button', 'sk-sort-button');
    btn.type = 'button';
    const menu = el('div', 'sk-sort-menu');
    menu.style.display = 'none';
    let open = false;
    const closeOnOutside = () => setMenu(false);
    function setMenu(on) {
      if (on) sortClosers.forEach(c => c());
      open = on;
      menu.style.display = on ? 'block' : 'none';
      document.removeEventListener('click', closeOnOutside);
      if (on) document.addEventListener('click', closeOnOutside);
    }
    sortClosers.push(() => { if (open) setMenu(false); });
    function render() {
      const active = sortOrders.find(o => o[0] === getKey()) || sortOrders[0];
      btn.textContent = `Sort by: ${active[1]} ▾`;
      menu.innerHTML = '';
      for (const [key, label] of sortOrders) {
        const isActive = key === active[0];
        const opt = el('button', isActive ? 'sk-sort-option sk-sort-option--active' : 'sk-sort-option');
        opt.type = 'button';
        opt.textContent = isActive ? `✓ ${label}` : label;
        opt.addEventListener('click', () => {
          setKey(key);
          setMenu(false);
          render();
          onChange();
        });
        menu.appendChild(opt);
      }
    }
    btn.addEventListener('click', () => setMenu(!open));
    box.addEventListener('click', (e) => e.stopPropagation());
    box.appendChild(btn);
    box.appendChild(menu);
    render();
    return box;
  }
  const wrap = makeSortControl(() => owingSort, (k) => { owingSort = k; owingShown = 50; }, () => paintOwing());
  let advanceSort = 'biggest';
  const advanceWrap = makeSortControl(() => advanceSort, (k) => { advanceSort = k; }, () => paintAdvance());

  viewEl.appendChild(searchInput);

  // --- Section 1 of 2: Who Owes Me — the debts, in red, with their total ---
  const owingTotal = el('div', 'sk-section-total sk-muted-line');
  viewEl.appendChild(owingTotal);
  viewEl.appendChild(wrap);
  viewEl.appendChild(cardsHolder);
  const owingFooter = el('div');
  viewEl.appendChild(owingFooter);

  // --- Section 2 of 2: Advance Payments — money paid ahead, in the payment green ---
  const advanceHeading = el('h2', 'sk-advance-heading', 'Advance Payments');
  advanceHeading.style.cssText = 'margin:28px 0 4px 0;';
  const advanceTotal = el('div', 'sk-section-total sk-muted-line');
  const advanceHolder = el('div', 'sk-advance-cards sk-list-rows');
  viewEl.appendChild(advanceHeading);
  viewEl.appendChild(advanceTotal);
  viewEl.appendChild(advanceWrap);
  viewEl.appendChild(advanceHolder);

  function paintAdvance() {
    if (aheadRows.length === 0) {
      advanceHeading.style.display = 'none';
      advanceTotal.style.display = 'none';
      advanceWrap.style.display = 'none';
      advanceHolder.style.display = 'none';
      return;
    }
    advanceHeading.style.display = '';
    advanceTotal.style.display = '';
    advanceWrap.style.display = '';
    advanceHolder.style.display = '';
    // The total is the sum over every advance, not just the search's matches.
    advanceTotal.textContent = ''; advanceTotal.appendChild(statStrip([{ label: 'Total in advance', value: formatMoney(aheadRows.reduce((s, r) => s - (Number(r.balance) || 0), 0)) }]));
    const list = owingQuery ? aheadRows.filter(r => personName(r).toLowerCase().includes(owingQuery)) : [...aheadRows];
    // Biggest = largest advance; Oldest Debt = longest-standing advance
    // (earliest "advance since" first, ties by larger advance); Name = by name.
    const biggestAdvance = (a, b) => (Number(a.balance) || 0) - (Number(b.balance) || 0);
    if (advanceSort === 'name') list.sort(byPersonName);
    else if (advanceSort === 'oldest') list.sort((a, b) => (String(a.aheadSince || '9999') < String(b.aheadSince || '9999') ? -1 : String(a.aheadSince || '9999') > String(b.aheadSince || '9999') ? 1 : biggestAdvance(a, b)));
    else list.sort(biggestAdvance);
    advanceHolder.innerHTML = '';
    if (list.length === 0) {
      advanceHolder.appendChild(el('div', 'sk-list-empty', 'No matches for your search.'));
      return;
    }
    for (const row of list) {
      const card = el('div', 'balance-card balance-card--advance sk-advance-card');
      card.style.cursor = 'pointer';
      card.appendChild(el('div', 'balance-card__name', personName(row)));
      const amt = el('div', 'balance-card__amount'); fillMoney(amt, formatMoney(-row.balance)); card.appendChild(amt);
      card.appendChild(el('div', 'balance-card__sub', row.aheadSince ? `Advance since ${formatDateDisplay(row.aheadSince)}` : ''));
      card.addEventListener('click', () => navigate('customer', { customerId: row.id }));
      advanceHolder.appendChild(card);
    }
  }

  function paintCards(rowsToShow) {
    cardsHolder.innerHTML = '';
    owingFooter.innerHTML = '';
    const totalRows = rowsToShow.length;
    rowsToShow = rowsToShow.slice(0, owingShown);
    if (rowsToShow.length === 0) {
      cardsHolder.appendChild(el('div', 'sk-list-empty', owingQuery ? 'No matches for your search.' : 'Nobody owes you. Every debt is settled.'));
      return;
    }
    for (const row of rowsToShow) {
      const ageClass = ageingClass(row.daysOwing);
      const card = el('div', `balance-card ${ageClass}`);
      card.style.cursor = 'pointer';

      // Name row with ageing badge
      const nameRow = el('div');
      nameRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
      nameRow.appendChild(el('div', 'balance-card__name', personName(row)));
      nameRow.appendChild(ageingBadge(row.daysOwing));
      card.appendChild(nameRow);

      // Very large balance
      const amt = el('div', 'balance-card__amount'); fillMoney(amt, formatMoney(row.balance)); card.appendChild(amt);

      // Sub-line: owing since + days
      if (row.owingSince) card.appendChild(el('div', 'balance-card__sub', `Owing since ${formatDateDisplay(row.owingSince)}`));
      if (row.daysOwing != null) card.appendChild(el('div', 'balance-card__sub', `${row.daysOwing} day${row.daysOwing === 1 ? '' : 's'} owing`));

      // Tap opens the customer detail view
      card.addEventListener('click', () => navigate('customer', { customerId: row.id }));
      cardsHolder.appendChild(card);
    }
    if (totalRows > rowsToShow.length) {
      const count = el('p', 'sk-owing-count sk-list-count', `Showing ${rowsToShow.length} of ${totalRows}`);
      const more = el('button', 'sk-owing-more btn sk-list-more', 'Show More');
      more.type = 'button';
      more.addEventListener('click', () => { owingShown += 50; paintOwing(); });
      owingFooter.appendChild(count);
      owingFooter.appendChild(more);
    }
  }

  function paintOwing() {
    // Section 1 exists only while somebody owes; its total is the sum over
    // every debtor, not just the ones the search leaves visible.
    const allRows = data.rows || [];
    const hasOwing = allRows.length > 0;
    owingTotal.style.display = hasOwing ? '' : 'none';
    wrap.style.display = hasOwing ? '' : 'none';
    owingTotal.textContent = ''; owingTotal.appendChild(statStrip([{ label: 'Total owed', value: formatMoney(allRows.reduce((s, r) => s + (Number(r.balance) || 0), 0)) }]));
    if (hasOwing) {
      const filtered = owingQuery ? allRows.filter(r => personName(r).toLowerCase().includes(owingQuery)) : allRows;
      paintCards(orderOwing(filtered));
    } else {
      cardsHolder.innerHTML = '';
      owingFooter.innerHTML = '';
    }
    paintAdvance();
  }

  paintOwing();
  searchInput.addEventListener('input', () => {
    owingQuery = searchInput.value.trim().toLowerCase();
    owingShown = 50;
    paintOwing();
  });
}

// ---------------------------------------------------------------------------
// History view — the book-wide look-back by date (day / week / month)
// ---------------------------------------------------------------------------

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** ISO date string + n days, in UTC (the app stores dates as UTC calendar days). */
function addDaysISO(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** { from, to } (inclusive ISO dates) of the day / Monday–Sunday week / calendar month holding `iso`. */
function historyRange(period, iso) {
  if (period === 'week') {
    const dow = new Date(iso + 'T00:00:00Z').getUTCDay(); // 0 = Sunday
    const from = addDaysISO(iso, -((dow + 6) % 7));
    return { from, to: addDaysISO(from, 6) };
  }
  if (period === 'month') {
    const [y, m] = iso.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mm = String(m).padStart(2, '0');
    return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` };
  }
  return { from: iso, to: iso };
}

/** 'Mon 1 Dec – Sun 7 Dec 2026'; the start keeps its year only when the range crosses a year. */
function historyRangeLabel(from, to) {
  const withDay = (iso) => WEEKDAYS_SHORT[new Date(iso + 'T00:00:00Z').getUTCDay()] + ' ' + formatDateDisplay(iso);
  if (from === to) return withDay(from);
  const start = from.slice(0, 4) === to.slice(0, 4) ? withDay(from).replace(/ \d{4}$/, '') : withDay(from);
  return start + ' – ' + withDay(to);
}

/**
 * An entry's date as the History view reads it. Entry.date is required and
 * validated (YYYY-MM-DD) by the data layer and both forms collect one, but a
 * record that arrived by restore could lack it: such a record falls back to the
 * day it was created (createdAt, ISO timestamp → its calendar day).
 */
function historyDateOf(e) {
  if (e.date) return String(e.date);
  return e.createdAt ? String(e.createdAt).slice(0, 10) : '';
}

/**
 * The period's rows in chronological order (date, then creation order). Credit
 * entries group through the app's own entryGroupBy (one row per order, its
 * total for goods); ungrouped credits stay single; every payment is its own row.
 */
async function historyRows(from, to) {
  const [all, customers] = await Promise.all([db.Entry.list(), db.Customer.list()]);
  const nameById = new Map(customers.map((c) => [c.id, personName(c)]));
  const inRange = all
    .map((e) => ({ e, date: historyDateOf(e) }))
    .filter((x) => x.date && x.date >= from && x.date <= to);
  let credit = 0, paid = 0;
  const rows = [];
  const groups = new Map();
  for (const { e, date } of inRange) {
    const amount = Number(e.amount) || 0;
    if (e.kind === 'payment') {
      paid += amount;
      rows.push({ type: 'payment', date, id: e.id, customer: e.customer, name: nameById.get(e.customer) || 'Unknown customer', amount, details: 'Payment' });
      continue;
    }
    credit += amount;
    const key = entryGroupBy(e);
    if (key) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ e, date });
    } else {
      rows.push({ type: 'entry', date, id: e.id, customer: e.customer, name: nameById.get(e.customer) || 'Unknown customer', amount, details: entryItemText(e, 'goods') });
    }
  }
  for (const list of groups.values()) {
    const first = list[0].e;
    rows.push({
      type: 'order',
      date: list.reduce((m, x) => (x.date > m ? x.date : m), ''),
      id: Math.min(...list.map((x) => x.e.id)),
      customer: first.customer,
      name: nameById.get(first.customer) || 'Unknown customer',
      amount: list.reduce((s, x) => s + (Number(x.e.amount) || 0), 0),
      details: (first.orderNo != null ? 'Order #' + first.orderNo + ': ' : '') + list.slice().sort((a, b) => a.e.id - b.e.id).map((x) => entryItemText(x.e, 'goods')).join(', '),
    });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  return { rows, credit, paid };
}

async function renderHistoryView() {
  viewEl.appendChild(viewHeader('History', () => nav.backTo('home'), '← Home'));

  let period = 'day';
  const dateInput = el('input', 'sk-input');
  dateInput.type = 'date';
  dateInput.value = todayISO();
  dateInput.setAttribute('aria-label', 'Date');

  const dateRow = el('div', 'sk-no-print');
  dateRow.appendChild(dateInput);
  const periodList = forms.createOptionList({
    options: [{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }],
    current: period,
    ariaLabel: 'Period',
    onChoose: (key) => { period = key; paint(); },
  });
  periodList.classList.add('sk-no-print');
  const btnRow = periodList;
  const rangeLine = el('div', 'sk-list-summary');
  const totalsLine = el('div', 'sk-list-summary');
  const listEl = el('div');
  const printBtn = el('button', 'btn', 'Print History');
  printBtn.type = 'button';
  viewEl.append(dateRow, btnRow, rangeLine, totalsLine, printBtn, listEl);

  let current = null; // the last painted { title, rows, credit, paid }

  async function paint() {
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(dateInput.value) ? dateInput.value : todayISO();
    periodList.setCurrent(period);
    const { from, to } = historyRange(period, iso);
    const title = historyRangeLabel(from, to);
    const { rows, credit, paid } = await historyRows(from, to);
    current = { title, rows, credit, paid };
    rangeLine.textContent = '';
    rangeLine.appendChild(statStrip([{ label: 'Period', value: title }]));
    totalsLine.textContent = '';
    totalsLine.appendChild(statStrip([{ label: 'Credit given', value: formatMoney(credit) }, { label: 'Payments received', value: formatMoney(paid) }]));
    listEl.innerHTML = '';
    printBtn.style.display = rows.length ? '' : 'none';
    if (rows.length === 0) { listEl.appendChild(el('div', 'sk-list-empty', 'Nothing recorded in this period.')); return; }
    for (const r of rows) {
      const card = el('div', 'balance-card');
      card.style.cursor = 'pointer';
      card.setAttribute('role', 'button');
      card.tabIndex = 0;
      const label = (r.type === 'payment' ? 'Payment' : 'Order') + ' — ' + r.name;
      card.appendChild(el('div', 'balance-card__name', label));
      const amt = el('div', 'balance-card__amount'); fillMoney(amt, formatMoney(r.amount)); card.appendChild(amt);
      card.appendChild(el('div', 'balance-card__sub', formatDateDisplay(r.date)));
      const open = () => navigate('customer', { customerId: r.customer });
      card.addEventListener('click', open);
      card.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); open(); } });
      listEl.appendChild(card);
    }
  }

  dateInput.addEventListener('change', paint);

  printBtn.addEventListener('click', () => {
    if (!current) return;
    const old = viewEl.querySelector(':scope > .sk-print-doc');
    if (old) old.remove();
    const doc = el('div', 'sk-print-doc');
    doc.appendChild(buildPrintDoc(profile, 'GbeseBook', 'History', [
      ['Period', current.title],
      ['Entries', String(current.rows.length)],
      ['Date', formatDateDisplay(todayISO())],
    ], [
      printTable(['Date', 'Customer', 'Details', 'Amount'],
        current.rows.map(r => [formatDateDisplay(r.date), r.name, r.details, formatMoney(r.amount)]),
        { numeric: [3] }),
      printTotals([['Credit given', formatMoney(current.credit)], ['Payments received', formatMoney(current.paid)]]),
    ]));
    viewEl.appendChild(doc);
    window.print();
  });

  await paint();
}

// ---------------------------------------------------------------------------
// Reports view
// ---------------------------------------------------------------------------

const REPORT_PERIODS = [
  { key: 'day', label: 'Daily' },
  { key: 'week', label: 'Weekly' },
  { key: 'month', label: 'Monthly' },
  { key: 'quarter', label: 'Quarterly' },
  { key: 'ytd', label: 'Year to Date' },
  { key: 'year', label: 'Yearly' },
];

/** Inclusive { from, to } of a Reports period holding `iso` (extends History's day / week / month ranges). */
function reportRange(period, iso) {
  const [y, m] = iso.split('-').map(Number);
  if (period === 'quarter') {
    const q0 = Math.floor((m - 1) / 3) * 3 + 1;
    const last = new Date(Date.UTC(y, q0 + 2, 0)).getUTCDate();
    return { from: `${y}-${String(q0).padStart(2, '0')}-01`, to: `${y}-${String(q0 + 2).padStart(2, '0')}-${String(last).padStart(2, '0')}` };
  }
  if (period === 'ytd') return { from: `${y}-01-01`, to: iso };
  if (period === 'year') return { from: `${y}-01-01`, to: `${y}-12-31` };
  return historyRange(period, iso);
}

/**
 * The period's summary, from the same rows History lists (historyRows) so the
 * two views agree: goods out and payments in are History's own totals. The
 * outstanding and advance figures use totalsFromEnriched, the function Home
 * uses, over each customer's balance at the day before the period and at its
 * end; advances given is the growth of each customer's advance in the period.
 */
async function periodSummary(from, to) {
  const { rows, credit, paid } = await historyRows(from, to);
  const entries = await db.Entry.list();
  const dayBefore = addDaysISO(from, -1);
  const balancesAt = (bound) => {
    const bal = new Map();
    for (const e of entries) {
      const d = historyDateOf(e);
      if (!d || d > bound) continue;
      const amt = Number(e.amount) || 0;
      bal.set(e.customer, (bal.get(e.customer) || 0) + (e.kind === 'payment' ? -amt : amt));
    }
    return bal;
  };
  const before = balancesAt(dayBefore), after = balancesAt(to);
  const asList = (m) => [...m.values()].map((balance) => ({ balance }));
  const outBefore = totalsFromEnriched(asList(before)).outstanding;
  const outAfter = totalsFromEnriched(asList(after)).outstanding;
  let advances = 0;
  for (const [id, bal] of after) {
    const adv = Math.max(0, -bal), prev = Math.max(0, -(before.get(id) || 0));
    if (adv > prev) advances += adv - prev;
  }
  return { rows, credit, paid, change: outAfter - outBefore, advances, outAfter };
}

const signedMoney = (n) => (n < 0 ? '−' : n > 0 ? '+' : '') + formatMoney(Math.abs(n));

async function renderReportsView() {
  const reportsHeader = viewHeader('Reports', () => nav.backTo('home'), '← Home');
  reportsHeader.classList.add('sk-no-print');
  viewEl.appendChild(reportsHeader);

  // --- Period summary: needs no customer ---
  let period = 'day';
  const dateInput = el('input', 'sk-input');
  dateInput.type = 'date';
  dateInput.value = todayISO();
  dateInput.setAttribute('aria-label', 'Date');

  const periodWrap = el('div', 'sk-sort-control sk-no-print');
  const periodBtn = el('button', 'sk-sort-button');
  periodBtn.type = 'button';
  periodBtn.setAttribute('aria-label', 'Period');
  const periodMenu = el('div', 'sk-sort-menu');
  periodMenu.style.display = 'none';
  let menuOpen = false;
  const closeOnOutside = () => setMenu(false);
  function setMenu(open) {
    menuOpen = open;
    periodMenu.style.display = open ? 'block' : 'none';
    document.removeEventListener('click', closeOnOutside);
    if (open) document.addEventListener('click', closeOnOutside);
  }
  function renderPeriodControl() {
    const active = REPORT_PERIODS.find((p) => p.key === period);
    periodBtn.textContent = `Period: ${active.label} ▾`;
    periodMenu.innerHTML = '';
    for (const p of REPORT_PERIODS) {
      const opt = el('button', 'sk-sort-option', p.key === period ? `✓ ${p.label}` : p.label);
      opt.type = 'button';
      if (p.key === period) opt.classList.add('sk-sort-option--active');
      opt.addEventListener('click', () => { period = p.key; setMenu(false); renderPeriodControl(); paintSummary(); });
      periodMenu.appendChild(opt);
    }
  }
  periodBtn.addEventListener('click', () => setMenu(!menuOpen));
  periodWrap.addEventListener('click', (e) => e.stopPropagation());
  periodWrap.append(periodBtn, periodMenu);
  renderPeriodControl();

  const dateRow = el('div', 'sk-no-print');
  dateRow.appendChild(dateInput);

  const summaryPrintBtn = el('button', 'btn', 'Print Summary');
  summaryPrintBtn.type = 'button';
  summaryPrintBtn.classList.add('sk-no-print');
  const summaryHolder = el('div', 'sk-report-summary');
  const summarySection = el('div', 'sk-report-summary-section');
  summarySection.append(summaryHolder);

  async function paintSummary() {
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(dateInput.value) ? dateInput.value : todayISO();
    const { from, to } = reportRange(period, iso);
    const label = REPORT_PERIODS.find((p) => p.key === period).label;
    const s = await periodSummary(from, to);
    const periodText = historyRangeLabel(from, to);
    const tbl = printTable(['Measure', 'Amount'], [
      ['Goods out', formatMoney(s.credit)],
      ['Payments in', formatMoney(s.paid)],
      ['Change in total outstanding', signedMoney(s.change)],
      ['Advances given', formatMoney(s.advances)],
    ], { numeric: [1] });
    tbl.classList.add('sk-report-summary-table');
    summaryHolder.innerHTML = '';
    summaryHolder.appendChild(buildPrintDoc(profile, 'GbeseBook', label + ' Summary', [
      ['Period', periodText],
      ['Entries', String(s.rows.length)],
      ['Date', formatDateDisplay(todayISO())],
    ], [tbl, printTotals([['Total outstanding at period end', formatMoney(s.outAfter)]])]));
  }
  dateInput.addEventListener('change', paintSummary);
  summaryPrintBtn.addEventListener('click', () => {
    // Each print states both sections, so a missed afterprint from an earlier print cannot hide this one.
    printWithState(() => { summarySection.classList.remove('sk-no-print'); statementSection.classList.add('sk-no-print'); }, () => statementSection.classList.remove('sk-no-print'));
  });

  // --- Customer statement: its own section, entered only on purpose ---
  const statementSection = el('div', 'sk-report-statement-section');
  const statementHead = el('h2', 'sk-picker-title', 'Customer statement');
  const pickerRow = el('div');
  pickerRow.style.cssText = 'display:flex;flex-direction:column;gap:10px;margin-bottom:16px;';
  pickerRow.classList.add('sk-no-print');

  const searchInput = el('input', 'sk-report-search');
  searchInput.type = 'search';
  searchInput.placeholder = 'Search customers…';
  searchInput.classList.add('sk-input');
  searchInput.setAttribute('aria-label', 'Search customers');

  const chooser = el('div', 'sk-report-chooser sk-chooser');

  const customers = [...(await db.Customer.list())].sort(byPersonName);
  const allEntries = await db.Entry.list();
  const lastByCustomer = new Map();
  for (const e of allEntries) { const cur = lastByCustomer.get(e.customer); if (!cur || String(e.date || '') > cur.date || (String(e.date || '') === cur.date && e.id > cur.id)) lastByCustomer.set(e.customer, { date: String(e.date || ''), id: e.id }); }
  const eligible = customers.slice().sort((a, b) => { const la = lastByCustomer.get(a.id) || { date: '', id: 0 }, lb = lastByCustomer.get(b.id) || { date: '', id: 0 }; if (la.date !== lb.date) return la.date < lb.date ? 1 : -1; if (la.id !== lb.id) return lb.id - la.id; return byPersonName(a, b); });
  pickerRow.append(searchInput, chooser);

  const holder = el('div');
  const printBtn = el('button', 'btn', 'Print');
  printBtn.style.margin = '0 0 16px 0';
  printBtn.classList.add('sk-no-print');
  printBtn.addEventListener('click', () => {
    printWithState(() => { statementSection.classList.remove('sk-no-print'); summarySection.classList.add('sk-no-print'); }, () => summarySection.classList.remove('sk-no-print'));
  });

  let choices = [];
  const mutedLine = (cls, text) => {
    const d = el('div', cls + ' sk-chooser-note', text);
    return d;
  };
  const customerButton = (c, cls) => {
    const btn = el('button', cls + ' sk-chooser-row');
    btn.type = 'button';
    btn.textContent = personName(c);
    btn.addEventListener('click', async () => {
      choices.forEach(b => { b.removeAttribute('aria-current'); });
      btn.setAttribute('aria-current', 'true');
      holder.innerHTML = '';
      holder.appendChild(printBtn);
      holder.appendChild(await renderStatementDocument(c.id, personName(c)));
    });
    choices.push(btn);
    return btn;
  };
  const paint = () => {
    const q = searchInput.value.trim().toLowerCase();
    chooser.innerHTML = '';
    choices = [];
    if (customers.length === 0) {
      chooser.appendChild(el('div', 'sk-list-empty', 'No customers yet.'));
      return;
    }
    const matches = q ? eligible.filter(c => personName(c).toLowerCase().includes(q)) : eligible;
    if (matches.length === 0) { chooser.appendChild(mutedLine('sk-report-none', q ? 'No one matches that name.' : 'No customers yet.')); return; }
    for (const c of matches.slice(0, 30)) chooser.appendChild(customerButton(c, 'sk-report-choice'));
    if (matches.length > 30) chooser.appendChild(mutedLine('sk-report-more', 'Showing 30 of ' + matches.length));
  };

  searchInput.addEventListener('input', paint);
  paint();

  statementSection.append(statementHead, pickerRow, holder);
  viewEl.append(periodWrap, dateRow, summarySection, summaryPrintBtn, statementSection);
  await paintSummary();
}

const backup = createBackup(db, schema, 'gbesebook');
const autoBackup = createAutoBackup({
  schema, backup,
  drive: DRIVE_CLIENT_ID ? createDrive({ clientId: DRIVE_CLIENT_ID, fileName: 'GbeseBook Backup.json' }) : null,
});
const theme = createTheme(schema);
const lock = createLock({ app: schema.app, db, schema });

function renderSettingsView() {
  viewEl.appendChild(viewHeader('Settings', () => nav.backTo('home'), '← Home'));
  viewEl.appendChild(createSettings({
    schema, profile, backup, theme, lock,
    downloadName: 'GbeseBook Backup.json',
    driveClientId: DRIVE_CLIENT_ID,
    appDisplayName: 'GbeseBook',
    hasRecords: () => backup.hasData(),
    autoBackup,
    onRestored: () => {
      setCurrency(profile.load().currency || 'NGN');
      profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') });
      navigate('customers');
    },
    onCurrencyChanged: () => {
      profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') });
      navigate('settings');
    },
  }));
}

// ---------------------------------------------------------------------------
// Boot — with the regeneration shimmer when the schema changed
// ---------------------------------------------------------------------------

async function startApp(landOnSettings = false) {
  setCurrency(profile.load().currency || 'NGN');
  profile.mountHeader({ onProfile: () => navigate('profile'), onSettings: () => navigate('settings') });
  await migratePersonNames(db, schema);
  const hasRecords = (await db.Customer.list()).length > 0 || (await db.Entry.list()).length > 0;
  autoBackup.start();
  nav.start(landOnSettings ? 'settings' : (profile.shouldOfferSetup(hasRecords) ? 'setup' : 'home'));
}

async function boot() {
  const currentHash = hashString(JSON.stringify(schema));
  const storedHash = readStoredHash();

  if (storedHash !== null && storedHash !== currentHash) {
    // Schema changed since last run — show the regeneration shimmer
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
