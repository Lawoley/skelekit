/**
 * GbeseBook — app wiring (hand-written).
 *
 * All data access flows through generated/db.js and generated/forms.js.
 * Reports render through kit/reports.js. No direct Dexie imports.
 * Fully offline: IndexedDB only, no fetch of app data.
 */

import { db } from './generated/db.js';
import { formFor, listFor } from './generated/forms.js';
import { schema } from './generated/schema.js';
import { createReportEngine, formatMoney as kitFormatMoney, formatDate as kitFormatDate } from '../../kit/reports.js';

const BUILD = 'Build 13 · 2 Dec 2026';

const reports = createReportEngine(db);

const viewEl = document.getElementById('view');
const indicatorEl = document.getElementById('offlineIndicator');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatMoney(value) {
  if (value === undefined || value === null) return '—';
  return '₦' + Number(value).toLocaleString('en-NG');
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

/** A heading row with a back button. */
function viewHeader(title, onBack) {
  const row = el('div');
  row.style.cssText = 'display:flex;align-items:center;gap:12px;margin-bottom:20px;';
  if (onBack) {
    const back = el('button', 'btn', '← Back');
    back.style.minHeight = '40px';
    back.addEventListener('click', onBack);
    row.appendChild(back);
  }
  const h = el('h1', null, title);
  h.style.flex = '1';
  row.appendChild(h);
  return row;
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

let currentView = 'customers';

function setTab(viewName) {
  document.querySelectorAll('.tabbar__btn').forEach(btn => {
    btn.classList.toggle('is-active', btn.dataset.view === viewName);
  });
}

async function navigate(viewName, params = {}) {
  currentView = viewName;
  setTab(viewName);
  clearView();

  switch (viewName) {
    case 'customers':   return renderCustomersView();
    case 'customer':    return renderCustomerDetailView(params.customerId);
    case 'entries':     return renderEntriesView(params);
    case 'owing':       return renderOwingView();
    case 'reports':     return renderReportsView(params);
    default:            return renderCustomersView();
  }
}

document.querySelectorAll('.tabbar__btn').forEach(btn => {
  btn.addEventListener('click', () => navigate(btn.dataset.view));
});

// ---------------------------------------------------------------------------
// Customers view
// ---------------------------------------------------------------------------

async function renderCustomersView() {
  viewEl.appendChild(viewHeader('Customers'));

  // --- Add customer form (toggle) ---
  let formEl = null;
  const addBtn = el('button', 'btn btn-primary btn-block', 'Add customer');
  addBtn.style.marginBottom = '20px';

  addBtn.addEventListener('click', () => {
    if (formEl) { formEl.remove(); formEl = null; addBtn.textContent = 'Add customer'; return; }
    addBtn.textContent = 'Close form';
    formEl = formFor('Customer', {
      onSaved: () => navigate('customers'),
      onCancel: () => { formEl.remove(); formEl = null; addBtn.textContent = 'Add customer'; },
    });
    addBtn.after(formEl);
  });
  viewEl.appendChild(addBtn);

  // --- Customer list with computed balances ---
  const list = listFor('Customer', {
    onEdit: (record) => navigate('customer', { customerId: record.id }),
    renderItem: (record) => {
      const wrapper = document.createElement('div');
      const title = el('div', 'sk-row-title', record.fullName);
      const balanceLine = el('div', null,
        record.balance != null ? `Balance: ${formatMoney(record.balance)}` : 'Balance: ₦0');
      balanceLine.classList.add('money');
      const phoneLine = record.phone
        ? el('div', null, record.phone)
        : el('div', null, '—');
      phoneLine.style.color = '#585350';
      phoneLine.style.fontSize = '0.85em';
      wrapper.appendChild(title);
      wrapper.appendChild(balanceLine);
      wrapper.appendChild(phoneLine);
      return wrapper;
    },
  });
  viewEl.appendChild(list);
}

// ---------------------------------------------------------------------------
// Customer detail view
// ---------------------------------------------------------------------------

async function renderCustomerDetailView(customerId) {
  const customer = await db.Customer.get(customerId);
  if (!customer) {
    viewEl.appendChild(viewHeader('Customer not found', () => navigate('customers')));
    return;
  }
  const enriched = await db.Customer.withComputed(customer);

  // --- Header: name + balance ---
  const head = viewHeader(customer.fullName, () => navigate('customers'));
  const balance = el('span', 'money', `Balance: ${formatMoney(enriched.balance)}`);
  // Debt is red, settled is accent — functional semantics only
  balance.style.color = (Number(enriched.balance) || 0) > 0 ? '#C0392B' : '#00A651';
  balance.style.cssText += ';font-size:0.95em;white-space:nowrap;';
  head.appendChild(balance);
  viewEl.appendChild(head);

  if (enriched.lastActivity) {
    const la = el('p', null, `Last activity: ${kitFormatDate(enriched.lastActivity)}`);
    la.style.color = '#585350';
    la.style.marginBottom = '16px';
    viewEl.appendChild(la);
  }

  // --- Action buttons ---
  const btnRow = el('div');
  btnRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;margin-bottom:20px;';

  const addEntryBtn = el('button', 'btn btn-primary', 'Add entry');
  const statementBtn = el('button', 'btn', 'Statement');
  const editCustomerBtn = el('button', 'btn', 'Edit customer');
  const deleteCustomerBtn = el('button', 'btn btn-danger', 'Delete customer');
  btnRow.append(addEntryBtn, statementBtn, editCustomerBtn, deleteCustomerBtn);
  viewEl.appendChild(btnRow);

  // --- Entry form (pre-set to this customer) ---
  let entryForm = null;
  addEntryBtn.addEventListener('click', () => {
    if (entryForm) { entryForm.remove(); entryForm = null; return; }
    entryForm = makeEntryForm({ customer: customerId });
    btnRow.after(entryForm);
    if (entryForm.scrollIntoView) entryForm.scrollIntoView({ block: 'nearest' });
  });

  // --- Statement report (document presentation) ---
  statementBtn.addEventListener('click', async () => {
    clearView();
    viewEl.appendChild(viewHeader(`Statement — ${customer.fullName}`, () => navigate('customer', { customerId })));
    const printBtn = el('button', 'btn btn-primary', 'Print');
    printBtn.style.margin = '0 0 16px 0';
    printBtn.addEventListener('click', () => window.print());
    viewEl.appendChild(printBtn);
    const doc = await renderStatementDocument(customerId, customer.fullName);
    viewEl.appendChild(doc);
  });

  // --- Edit customer form ---
  let editForm = null;
  editCustomerBtn.addEventListener('click', () => {
    if (editForm) { editForm.remove(); editForm = null; return; }
    editForm = formFor('Customer', {
      record: customer,
      onSaved: () => navigate('customer', { customerId }),
      onCancel: () => { editForm.remove(); editForm = null; },
    });
    btnRow.after(editForm);
  });

  // --- Delete customer ---
  deleteCustomerBtn.addEventListener('click', async () => {
    try {
      const entries = await db.Entry.list({ customer: customerId });
      if (entries.length === 0) {
        if (!confirm(`Delete "${customer.fullName}"? This cannot be undone.`)) return;
      } else {
        const n = entries.length;
        if (!confirm(`${customer.fullName} has ${n} ${n === 1 ? 'entry' : 'entries'}. Deleting this customer will also delete all ${n} ${n === 1 ? 'entry' : 'entries'}. This cannot be undone.`)) return;
        for (const entry of entries) { await db.Entry.remove(entry.id); }
      }
      await db.Customer.remove(customerId);
      navigate('customers');
    } catch (err) {
      alert(`Delete failed: ${err}`);
    }
  });

  // --- Their entries, filtered by customer ---
  const entryList = listFor('Entry', {
    filter: { customer: customerId },
    onEdit: async (record) => {
      // Edit this entry in place
      clearView();
      viewEl.appendChild(viewHeader('Edit entry', () => navigate('customer', { customerId })));
      const form = makeEntryForm({ record, customerId });
      viewEl.appendChild(form);
    },
    renderItem: (record) => {
      const wrapper = document.createElement('div');
      const sign = record.kind === 'credit' ? '+' : '−';
      const color = record.kind === 'credit' ? '#C0392B' : '#00A651';
      const title = el('div', 'sk-row-title',
        `${record.date} · ${record.kind === 'credit' ? record.item || 'credit' : 'payment'}`);
      const amountLine = el('div', 'money', `${sign} ${formatMoney(record.amount)}`);
      amountLine.style.color = color;
      wrapper.appendChild(title);
      wrapper.appendChild(amountLine);
      return wrapper;
    },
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
  reportEl.classList.add('statement');

  // Letterhead
  const head = el('div', 'statement-head');
  head.appendChild(el('div', 'statement-head__business', 'GbeseBook'));
  head.appendChild(el('div', 'statement-head__title', 'Customer Statement'));
  head.appendChild(el('div', 'statement-head__meta', `${customerName} · ${todayISO()}`));

  const wrap = el('div');
  wrap.appendChild(head);
  wrap.appendChild(reportEl);
  return wrap;
}

// ---------------------------------------------------------------------------
// Entries view
// ---------------------------------------------------------------------------

async function renderEntriesView(params = {}) {
  viewEl.appendChild(viewHeader('Entries'));

  // --- Customer filter select ---
  const selectRow = el('div');
  selectRow.style.cssText = 'display:flex;gap:10px;margin-bottom:16px;flex-wrap:wrap;';

  const label = el('label', null, 'Show:');
  label.setAttribute('for', 'customerFilter');
  label.style.cssText = 'font-weight:600;align-self:center;';

  const select = el('select');
  select.id = 'customerFilter';
  select.style.cssText = [
    'min-height:48px',
    'padding:8px 12px',
    'border:1.5px solid #E2DDD5',
    'border-radius:8px',
    'font-size:1em',
    'flex:1',
    'min-width:180px',
    'background:#FFFDF9',
  ].join(';');
  select.appendChild(new Option('All customers', ''));

  const customers = await db.Customer.list();
  for (const c of customers) {
    select.appendChild(new Option(c.fullName, String(c.id)));
  }
  if (params.customerId) select.value = String(params.customerId);

  selectRow.appendChild(label);
  selectRow.appendChild(select);
  viewEl.appendChild(selectRow);

  // --- Entries list container (re-rendered on filter change) ---
  const listHolder = el('div');
  viewEl.appendChild(listHolder);

  function currentFilter() {
    return select.value ? { customer: Number(select.value) } : null;
  }

  function renderList() {
    listHolder.innerHTML = '';
    listHolder.appendChild(listFor('Entry', {
      filter: currentFilter(),
      onEdit: (record) => {
        clearView();
        viewEl.appendChild(viewHeader('Edit entry', () => navigate('entries', { customerId: params.customerId })));
        viewEl.appendChild(makeEntryForm({ record, customerId: record.customer }));
      },
      renderItem: (record) => defaultEntryRow(record),
    }));
  }
  select.addEventListener('change', renderList);
  renderList();

  // --- Add entry button + form ---
  let entryForm = null;
  const addBtn = el('button', 'btn btn-primary btn-block', 'Add entry');
  addBtn.style.marginTop = '16px';
  addBtn.addEventListener('click', () => {
    if (entryForm) { entryForm.remove(); entryForm = null; addBtn.textContent = 'Add entry'; return; }
    addBtn.textContent = 'Close form';
    entryForm = makeEntryForm(
      select.value ? { customer: Number(select.value) } : {}
    );
    addBtn.after(entryForm);
  });
  viewEl.appendChild(addBtn);
}

/** Default row renderer for an Entry record. */
function defaultEntryRow(record) {
  const wrapper = document.createElement('div');
  const title = el('div', 'sk-row-title', `${record.date}`);
  const kindLine = el('div', null,
    record.kind === 'credit' ? `Credit — ${record.item || 'goods'}` : 'Payment');
  kindLine.style.color = record.kind === 'credit' ? '#C0392B' : '#00A651';
  const amountLine = el('div', 'money', formatMoney(record.amount));
  wrapper.appendChild(title);
  wrapper.appendChild(kindLine);
  wrapper.appendChild(amountLine);
  return wrapper;
}

/**
 * Build an Entry form (kit-generated) with kind-aware item visibility:
 * item is hidden when kind = payment, shown when kind = credit.
 */
function makeEntryForm({ record = null, customerId = null } = {}) {
  let preset = null;
  if (!record && customerId) {
    preset = { customer: customerId };
  }

  const form = formFor('Entry', {
    record: record || preset,
    onSaved: () => navigate('entries', { customerId: record ? record.customer : customerId }),
    onCancel: () => form.remove(),
  });

  // --- kind-aware item field ---
  const kindSelect = form.querySelector('[data-field="kind"] select');
  const itemWrapper = form.querySelector('[data-field="item"]');

  function syncItemVisibility() {
    if (!kindSelect || !itemWrapper) return;
    if (kindSelect.value === 'payment') {
      itemWrapper.style.display = 'none';
    } else {
      itemWrapper.style.display = '';
    }
  }
  if (kindSelect) {
    kindSelect.addEventListener('change', syncItemVisibility);
    syncItemVisibility();
  }

  return form;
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
  viewEl.appendChild(viewHeader('Who Owes Me'));

  // --- Skeleton shimmer while data loads ---
  for (let i = 0; i < 2; i++) {
    viewEl.appendChild(el('div', 'sk-skeleton-card'));
  }

  const data = await reports.getReportData(schema, 'defaulterList');

  // Remove the shimmer before showing real content
  viewEl.querySelectorAll('.sk-skeleton-card').forEach(s => s.remove());

  // --- Empty state ---
  if (!data.rows || data.rows.length === 0) {
    viewEl.appendChild(el('div', 'sk-list-empty', 'Nobody owes you. Every debt is settled.'));
    return;
  }

  // --- Balance cards, oldest owing first (engine order) ---
  for (const row of data.rows) {
    const ageClass = ageingClass(row.daysOwing);
    const card = el('div', `balance-card ${ageClass}`);
    card.style.cursor = 'pointer';

    // Name row with ageing badge
    const nameRow = el('div');
    nameRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
    nameRow.appendChild(el('div', 'balance-card__name', row.fullName));
    nameRow.appendChild(ageingBadge(row.daysOwing));
    card.appendChild(nameRow);

    // Very large balance
    card.appendChild(el('div', 'balance-card__amount', formatMoney(row.balance)));

    // Sub-line: owing since + days
    const since = row.owingSince
      ? `Owing since ${row.owingSince} · ${row.daysOwing ?? 0} day${row.daysOwing === 1 ? '' : 's'}`
      : 'Owing since —';
    card.appendChild(el('div', 'balance-card__sub', since));

    // Tap opens the customer detail view
    card.addEventListener('click', () => navigate('customer', { customerId: row.id }));
    viewEl.appendChild(card);
  }
}

// ---------------------------------------------------------------------------
// Reports view
// ---------------------------------------------------------------------------

async function renderReportsView() {
  viewEl.appendChild(viewHeader('Reports'));

  const printBtn = el('button', 'btn', 'Print');
  printBtn.style.margin = '0 0 16px 0';
  printBtn.addEventListener('click', () => window.print());

  const dailyBtn = el('button', 'btn btn-primary', 'Daily summary');
  dailyBtn.style.marginRight = '10px';

  // --- Customer statement picker ---
  const pickerRow = el('div');
  pickerRow.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:16px;';

  const pickerLabel = el('span', null, 'Customer statement:');
  pickerLabel.style.fontWeight = '600';

  const select = el('select');
  select.style.cssText = [
    'min-height:48px',
    'padding:8px 12px',
    'border:1.5px solid #E2DDD5',
    'border-radius:8px',
    'font-size:1em',
    'flex:1',
    'min-width:160px',
    'background:#FFFDF9',
  ].join(';');
  select.appendChild(new Option('— choose customer —', ''));
  const customers = await db.Customer.list();
  for (const c of customers) {
    select.appendChild(new Option(c.fullName, String(c.id)));
  }
  pickerRow.append(pickerLabel, select);

  const holder = el('div');

  dailyBtn.addEventListener('click', async () => {
    holder.innerHTML = '';
    holder.appendChild(printBtn);
    holder.appendChild(await reports.renderReport(schema, 'dailySummary'));
  });

  select.addEventListener('change', async () => {
    if (!select.value) return;
    holder.innerHTML = '';
    holder.appendChild(printBtn);
    const chosen = customers.find(c => String(c.id) === select.value);
    const doc = await renderStatementDocument(Number(select.value), chosen ? chosen.fullName : '');
    holder.appendChild(doc);
  });

  viewEl.appendChild(dailyBtn);
  viewEl.appendChild(pickerRow);
  viewEl.appendChild(holder);
}

// ---------------------------------------------------------------------------
// Boot — with the regeneration shimmer when the schema changed
// ---------------------------------------------------------------------------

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
  footer.style.cssText = 'text-align:center;font-size:0.78rem;color:#585350;padding:12px 8px calc(var(--tabbar-height, 56px) + 12px);';
  document.body.appendChild(footer);

  navigate('customers');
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
