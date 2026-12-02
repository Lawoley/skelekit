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
import { createBackup, checkBackupPayload } from '../../kit/backup.js';
import { createReportEngine, formatMoney as kitFormatMoney, formatDate as kitFormatDate, formatBalance, formatRunningBalance, fillMoney } from '../../kit/reports.js';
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

function formatMoney(value) {
  if (value === undefined || value === null) return '—';
  return '₦' + Number(value).toLocaleString('en-NG');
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

let currentView = 'home';

async function navigate(viewName, params = {}) {
  currentView = viewName;
  clearView();

  switch (viewName) {
    case 'home':        return renderHomeView();
    case 'profile':     return renderProfileView();
    case 'setup':       return renderSetupView();
    case 'customers':   return renderCustomersView();
    case 'customer':    return renderCustomerDetailView(params.customerId);
    case 'entries':     return renderEntriesView(params);
    case 'owing':       return renderOwingView();
    case 'reports':     return renderReportsView(params);
    default:            return renderHomeView();
  }
}

// ---------------------------------------------------------------------------
// Customers view
// ---------------------------------------------------------------------------

const byFullName = (a, b) => String(a.fullName || '').localeCompare(String(b.fullName || ''), undefined, { sensitivity: 'base' });
const byDateDesc = (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (b.id - a.id);
const byBalanceDesc = (a, b) => ((Number(b.balance) || 0) - (Number(a.balance) || 0)) || byFullName(a, b);
const byRecentDesc = (a, b) => b.id - a.id;
const byDateAsc = (a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.id - b.id);
const byAmountDesc = (a, b) => ((Number(b.amount) || 0) - (Number(a.amount) || 0)) || byDateDesc(a, b);

async function renderHomeView() {
  const customers = await db.Customer.list();
  let outstanding = 0, owingCount = 0, advanceTotal = 0, advanceCount = 0;
  for (const c of customers) {
    const e = await db.Customer.withComputed(c);
    const b = Number(e.balance) || 0;
    if (b > 0) { outstanding += b; owingCount++; }
    if (b < 0) { advanceTotal += -b; advanceCount++; }
  }
  const todays = await db.Entry.list({ date: todayISO() });
  let goodsOut = 0, paidToday = 0;
  for (const e of todays) {
    if (e.kind === 'credit') goodsOut += Number(e.amount) || 0;
    if (e.kind === 'payment') paidToday += Number(e.amount) || 0;
  }
  const moneyNode = (x) => { const v = document.createElement('span'); fillMoney(v, formatMoney(x)); return v; };
  const stats = [
    { label: 'Total Outstanding', value: moneyNode(outstanding),
      sub: owingCount ? `${owingCount} customer${owingCount === 1 ? '' : 's'} owing` : 'Nobody owes you' },
    { label: 'Total in Advance', value: moneyNode(advanceTotal),
      sub: advanceCount ? `${advanceCount} customer${advanceCount === 1 ? '' : 's'} in advance` : 'No advances' },
    { label: 'Goods Out Today', value: moneyNode(goodsOut) },
    { label: 'Paid Today', value: moneyNode(paidToday) },
  ];
  const pivots = [
    { label: 'Customers', view: 'customers' },
    { label: 'Add Entries', view: 'entries' },
    { label: 'Record Payment', view: 'payment' },
    { label: 'Who Owes Me', view: 'owing' },
    { label: 'Reports', view: 'reports' },
  ];
  viewEl.appendChild(renderHome({
    identity: profile.displayName(),
    stats,
    pivots,
    setupPrompt: profile.displayName() ? null : { label: 'Set up your shop profile', view: 'profile' },
    onNavigate: (v) => { if (v === 'payment') return navigate('entries', { openPayment: true }); navigate(v); },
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

async function renderCustomersView() {
  viewEl.appendChild(viewHeader('Customers', () => navigate('home'), '← Home'));

  // --- Add customer form (toggle) ---
  let formEl = null;
  const addBtn = el('button', 'btn btn-primary btn-block', 'Add Customer');
  addBtn.style.marginBottom = '20px';

  addBtn.addEventListener('click', () => {
    if (formEl) { formEl.remove(); formEl = null; addBtn.textContent = 'Add Customer'; return; }
    addBtn.textContent = 'Close Form';
    formEl = formFor('Customer', {
      onSaved: () => navigate('customers'),
      onCancel: () => { formEl.remove(); formEl = null; addBtn.textContent = 'Add Customer'; },
    });
    addBtn.after(formEl);
  });
  viewEl.appendChild(addBtn);

  // --- Customer list with computed balances ---
  const list = listFor('Customer', {
    sorts: [
      { key: 'name', label: 'Name', compare: byFullName },
      { key: 'balance', label: 'Biggest Outstanding', compare: byBalanceDesc },
      { key: 'recent', label: 'Recently Added', compare: byRecentDesc },
    ],
    defaultSort: 'name',
    searchFields: ['fullName', 'phone'],
    searchPlaceholder: 'Search customers…',
    onEdit: (record) => navigate('customer', { customerId: record.id }),
    onRemove: async (record, refresh) => {
      try {
        const entries = await db.Entry.list({ customer: record.id });
        if (entries.length === 0) {
          if (!confirm(`Delete "${record.fullName}"? This cannot be undone.`)) return false;
        } else {
          const n = entries.length;
          if (!confirm(`${record.fullName} has ${n} ${n === 1 ? 'entry' : 'entries'}. Deleting this customer will also delete all ${n} ${n === 1 ? 'entry' : 'entries'}. This cannot be undone.`)) return false;
          for (const entry of entries) { await db.Entry.remove(entry.id); }
        }
        await db.Customer.remove(record.id);
        await refresh();
        return true;
      } catch (err) {
        alert(`Delete failed: ${err}`);
        return false;
      }
    },
    renderItem: (record) => {
      const wrapper = document.createElement('div');
      const title = el('div', 'sk-row-title', record.fullName);
      const balanceLine = el('div', null, formatBalance(record.balance ?? 0));
      balanceLine.classList.add('money');
      // An advance renders in the payment green, like the page header.
      if ((Number(record.balance) || 0) < 0) balanceLine.style.color = '#00A651';
      wrapper.appendChild(title);
      wrapper.appendChild(balanceLine);
      if (typeof record.phone === 'string' && record.phone.trim() !== '') {
        const phoneLine = el('div', null, record.phone);
        phoneLine.style.color = '#585350';
        phoneLine.style.fontSize = '0.85em';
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

async function renderCustomerDetailView(customerId) {
  const customer = await db.Customer.get(customerId);
  if (!customer) {
    viewEl.appendChild(viewHeader('Customer not found', () => navigate('customers')));
    return;
  }
  const enriched = await db.Customer.withComputed(customer);

  // --- Header: a quiet back link, then the name standing alone ---
  const backBtn = el('button', 'btn-text', '← Back');
  backBtn.addEventListener('click', () => navigate('customers'));
  viewEl.appendChild(backBtn);
  const balN = Number(enriched.balance) || 0;
  const words = String(customer.fullName || '').trim().split(/\s+/).filter(Boolean);
  const initials = (words[0] ? words[0][0] : '') + (words[1] ? words[1][0] : '');
  const head = el('section', 'detail-head');
  const headTop = el('div', 'detail-head-top');
  headTop.appendChild(el('div', 'detail-disc', initials.toUpperCase()));
  const nameWrap = el('div');
  nameWrap.appendChild(el('h1', 'detail-name', customer.fullName));
  if (customer.phone) nameWrap.appendChild(el('p', 'detail-meta', customer.phone));
  headTop.appendChild(nameWrap);
  head.appendChild(headTop);
  if (enriched.lastActivity) {
    head.appendChild(el('p', 'detail-meta',
      `Last activity: ${kitFormatDate(enriched.lastActivity)}`));
  }
  const figClass = 'detail-figure' + (balN > 0 ? ' detail-figure--owed' : balN < 0 ? ' detail-figure--advance' : '');
  const fig = el('div', figClass); fillMoney(fig, formatBalance(enriched.balance)); head.appendChild(fig);
  viewEl.appendChild(head);

  // --- Actions: one primary, one even row, one quiet management row ---
  const addEntriesBtn = el('button', 'btn btn-primary', 'Add Entries');
  const recordPaymentBtn = el('button', 'btn', 'Record Payment');

  const actionsRow = el('div', 'detail-actions');
  const statementBtn = el('button', 'btn', 'Statement');
  actionsRow.append(addEntriesBtn, recordPaymentBtn, statementBtn);
  if (balN > 0) {
    let digits = String(customer.phone || '').replace(/\D/g, '');
    if (digits.startsWith('0')) digits = '234' + digits.slice(1);
    const firstName = String(customer.fullName || '').trim().split(/\s+/)[0] || '';
    const message = `Good day ${firstName}, this is a reminder that you have ${formatMoney(enriched.balance)} outstanding for goods taken on credit. Thank you.`;
    const remind = el('a', 'btn sk-whatsapp-remind', 'Remind on WhatsApp');
    remind.target = '_blank';
    remind.rel = 'noopener';
    remind.href = `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
    actionsRow.appendChild(remind);
  }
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
    const doc = await renderStatementDocument(customerId, customer.fullName);
    viewEl.appendChild(doc);
  });

  // --- Edit customer form ---
  let editForm = null;
  let paymentForm = null;
  editCustomerBtn.addEventListener('click', () => {
    if (paymentForm) { paymentForm.remove(); paymentForm = null; }
    if (batchForm) { batchForm.remove(); batchForm = null; }
    if (editForm) { editForm.remove(); editForm = null; return; }
    editForm = formFor('Customer', {
      record: customer,
      onSaved: () => navigate('customer', { customerId }),
      onCancel: () => { editForm.remove(); editForm = null; },
    });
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
      customerName: customer.fullName,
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
      customerName: customer.fullName,
      onCancel: () => { if (paymentForm) { paymentForm.remove(); paymentForm = null; } },
      onSaved: () => navigate('customer', { customerId }),
    });
    formAnchor.after(paymentForm);
    if (paymentForm.scrollIntoView) paymentForm.scrollIntoView({ block: 'nearest' });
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
    sorts: [
      { key: 'newest', label: 'Newest', compare: byDateDesc },
      { key: 'oldest', label: 'Oldest', compare: byDateAsc },
      { key: 'amount', label: 'Biggest Amount', compare: byAmountDesc },
    ],
    defaultSort: 'newest',
    filter: { customer: customerId },
    onEdit: async (record) => {
      const records = record.orderId
        ? (await db.Entry.list({ customer: record.customer }))
            .filter(e => e.orderId === record.orderId)
        : [record];
      const title = record.orderNo != null ? `Edit Order #${record.orderNo}` : 'Edit Entry';
      const BACK = () => navigate('customer', { customerId });
      const SAVED = () => navigate('entries', { customerId });
      clearView();
      viewEl.appendChild(viewHeader(title, BACK));
      viewEl.appendChild(makeBatchEntryForm({
        customerId: record.customer,
        editOrder: records,
        onCancel: BACK,
        onSaved: SAVED,
        onDeleted: SAVED,
      }));
    },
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
  viewEl.appendChild(viewHeader('Entries', () => navigate('home'), '← Home'));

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

  const customers = [...(await db.Customer.list())].sort(byFullName);
  const customerNameById = new Map(customers.map((c) => [c.id, c.fullName]));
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
    listHolder.appendChild(listFor('Entry', {
      sorts: [
      { key: 'newest', label: 'Newest', compare: byDateDesc },
      { key: 'oldest', label: 'Oldest', compare: byDateAsc },
      { key: 'amount', label: 'Biggest Amount', compare: byAmountDesc },
    ],
    defaultSort: 'newest',
      filter: currentFilter(),
      onEdit: async (record) => {
        const records = record.orderId
          ? (await db.Entry.list({ customer: record.customer }))
              .filter(e => e.orderId === record.orderId)
          : [record];
        const title = record.orderNo != null ? `Edit Order #${record.orderNo}` : 'Edit Entry';
        const BACK = () => navigate('entries', { customerId: params.customerId });
        const SAVED = BACK;
        clearView();
        viewEl.appendChild(viewHeader(title, BACK));
        viewEl.appendChild(makeBatchEntryForm({
          customerId: record.customer,
          editOrder: records,
          onCancel: BACK,
          onSaved: SAVED,
          onDeleted: SAVED,
        }));
      },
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

/** Display text for an entry's item: '3 × Bags of Rice @ ₦50,000' when quantity and unit price are stored, else the plain item text (or the fallback). */
function entryItemText(record, fallback) {
  if (record.quantity != null && record.unitPrice != null) {
    return record.quantity + ' × ' + (record.item || fallback) + ' @ ' + formatMoney(record.unitPrice);
  }
  return record.item || fallback;
}

/** Kind colours: red for credit (goods taken), green for payment (money back). Only the kind word carries colour on an entry card. */
const KIND_COLORS = { credit: '#C0392B', payment: '#00A651' };

/** The kind word — the only coloured text on an entry card. */
function kindWordEl(record) {
  const s = el('span', 'sk-entry-kind', record.kind === 'credit' ? 'Credit' : 'Payment');
  s.style.cssText = 'font-weight:700;color:' + (KIND_COLORS[record.kind] || '#16191D') + ';';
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
  const dateSpan = el('span', null, ` · ${record.date}`);
  dateSpan.style.color = '#585350';
  meta.appendChild(dateSpan);
  wrapper.appendChild(meta);
  if (record.kind === 'credit') {
    wrapper.appendChild(el('div', 'sk-entry-detail', entryItemText(record, 'goods')));
  }
  wrapper.appendChild(el('div', 'money', formatMoney(record.amount)));
  const editHint = el('span', 'sk-row-edit', 'Edit');
  editHint.style.cssText = 'color:#585350;font-weight:600;';
  wrapper.appendChild(editHint);
  return wrapper;
}

/**
 * One order as ONE card, collapsed by default: at rest only the summary
 * shows — the header ("Order #N" and the date, with a ▾ that turns when
 * open), the total for goods, and one "Paid — ₦…" line per payment. The
 * summary owns the Paid line(s): each is tappable and opens its payment
 * entry (without toggling the card). Tapping the header opens the card in
 * place to reveal the item lines only, each reading
 * "5 × Beans @ ₦50,000 — ₦250,000" and opening its entry when tapped.
 * No Delete button ever sits on the face of the card: delete lives inside
 * the entry (rule 16).
 */
function entryGroupContent(records, helpers, customerName) {
  const wrapper = document.createElement('div');
  if (customerName) wrapper.appendChild(el('div', 'sk-row-title', customerName));
  const first = records[0];
  const date = records.reduce((max, r) => (String(r.date || '') > max ? String(r.date || '') : max), '');
  const head = el('div', 'sk-order-head');
  head.style.cssText = 'display:flex;align-items:center;gap:8px;cursor:pointer;';
  const ord = el('span', null, first.orderNo != null ? `Order #${first.orderNo}` : 'Order');
  ord.style.cssText = 'font-weight:700;';
  head.appendChild(ord);
  const dateSpan = el('span', null, ` · ${date}`);
  dateSpan.style.color = '#585350';
  head.appendChild(dateSpan);
  const chevron = el('span', 'sk-order-chevron', '▾');
  chevron.style.cssText = 'margin-left:auto;color:#585350;';
  head.appendChild(chevron);
  wrapper.appendChild(head);

  const credits = records.filter(r => r.kind === 'credit').sort((a, b) => a.id - b.id);
  const payments = records.filter(r => r.kind === 'payment').sort((a, b) => a.id - b.id);
  const goodsTotal = credits.reduce((s, r) => s + (Number(r.amount) || 0), 0);

  const total = el('div', 'sk-order-total', `Total for goods: ${formatMoney(goodsTotal)}`);
  total.style.cssText = 'font-weight:700;margin-top:6px;';
  wrapper.appendChild(total);

  for (const pay of payments) {
    const paidLine = el('div', 'sk-order-paid');
    paidLine.style.cursor = 'pointer';
    const paidWord = el('span', null, 'Paid');
    paidWord.style.cssText = 'font-weight:700;color:' + KIND_COLORS.payment + ';';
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
    line.style.cssText = 'padding:2px 0;';
    const text = el('div', 'sk-order-line-text');
    text.style.cssText = 'cursor:pointer;';
    text.textContent = `${entryItemText(rec, 'goods')} — ${formatMoney(rec.amount)}`;
    text.addEventListener('click', () => helpers.edit(rec));
    line.appendChild(text);
    lines.appendChild(line);
  }
  const editAction = el('span', null, 'Edit');
  editAction.style.cssText = 'display:inline-block;color:#585350;font-weight:600;cursor:pointer;padding-top:6px;';
  editAction.addEventListener('click', () => helpers.edit(records[0]));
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

function makePaymentForm({ customerId = null, customerName = null, onCancel, onSaved = null }) {
  const wrap = el('div');
  const heading = el('h2', null, 'Record Payment');
  heading.style.cssText = 'font-size:1.05em;margin:6px 0 12px 0;';
  wrap.appendChild(heading);

  const form = document.createElement('form');
  form.className = 'sk-form';
  form.noValidate = true;
  form.style.cssText = 'display:flex;flex-direction:column;gap:14px;padding:16px 10px;';
  wrap.appendChild(form);

  const errorBox = el('div', 'sk-error-summary');
  errorBox.setAttribute('role', 'alert');
  errorBox.style.cssText = 'background:#fdecea;border:1px solid #c0392b;border-radius:4px;padding:8px 12px;color:#c0392b;font-size:0.9em;display:none;';
  form.appendChild(errorBox);

  const COMPACT = 'height:36px;padding:6px 8px;border:1px solid #bbb;border-radius:4px;font-size:0.95em;background:#fff;color:#222;box-sizing:border-box;';

  let customerPicker = null;
  const pickerWrap = el('div');
  pickerWrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;';
  const pickerTitle = el('span', null, 'Customer');
  pickerTitle.style.cssText = 'font-weight:600;font-size:0.95em;';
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
    label.style.cssText = 'display:flex;flex-direction:column;gap:4px;font-weight:600;font-size:0.95em;';
    label.appendChild(document.createTextNode(labelText));
    label.appendChild(input);
    return label;
  }

  const amountInput = document.createElement('input');
  amountInput.type = 'text';
  amountInput.setAttribute('inputmode', 'decimal');
  amountInput.style.cssText = COMPACT;
  form.appendChild(labelledInput('Amount', amountInput));

  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.value = todayISO();
  dateInput.style.cssText = 'height:36px;padding:6px 8px;border:1px solid #bbb;border-radius:4px;font-size:0.95em;background:#fff;color:#222;width:160px;box-sizing:border-box;';
  const dateLabel = document.createElement('label');
  dateLabel.style.cssText = 'display:flex;align-items:center;gap:10px;font-weight:600;font-size:0.95em;';
  dateLabel.appendChild(document.createTextNode('Date'));
  dateLabel.appendChild(dateInput);
  form.appendChild(dateLabel);

  const btns = el('div');
  btns.style.cssText = 'display:flex;gap:10px;margin-top:4px;';
  const saveBtn = el('button', 'btn btn-primary', 'Save Payment');
  saveBtn.type = 'submit';
  const cancelBtn = el('button', 'btn', 'Cancel');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => onCancel());
  btns.append(saveBtn, cancelBtn);
  form.appendChild(btns);

  function showErrors(problems) {
    errorBox.innerHTML = '';
    problems.forEach((p) => errorBox.appendChild(el('div', null, p)));
    errorBox.style.display = problems.length ? '' : 'none';
  }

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
      const stamp = await nextOrderStamp(targetCustomerId);
      await db.Entry.add({ customer: targetCustomerId, kind: 'payment', amount, date: dateInput.value || todayISO(), orderId: stamp.orderId, orderNo: stamp.orderNo });
    } catch (err) {
      saveBtn.disabled = false;
      showErrors([String(err && err.message ? err.message : err)]);
      return;
    }
    if (onSaved) onSaved(targetCustomerId);
    else navigate('customer', { customerId: targetCustomerId });
  });

  return wrap;
}

function makeBatchEntryForm({ customerId = null, customerName = null, onCancel, onSaved = null, editOrder = null, onDeleted = null }) {
  const editing = editOrder != null;
  const orderCustomerId = editing ? editOrder[0].customer : customerId;
  const wrap = el('div');
  if (!editing) {
    const heading = el('h2', null, 'Add Entries');
    heading.style.cssText = 'font-size:1.05em;margin:6px 0 12px 0;';
    wrap.appendChild(heading);
  }

  const form = document.createElement('form');
  form.className = 'sk-form';
  form.noValidate = true;
  form.style.cssText = 'display:flex;flex-direction:column;gap:14px;padding:16px 10px;';
  wrap.appendChild(form);

  const errorBox = el('div', 'sk-error-summary');
  errorBox.setAttribute('role', 'alert');
  errorBox.style.cssText = 'background:#fdecea;border:1px solid #c0392b;border-radius:4px;padding:8px 12px;color:#c0392b;font-size:0.9em;display:none;';
  form.appendChild(errorBox);

  // No preset customer (the global Entries flow): pick the customer at the top.
  let customerPicker = null;
  if (editing || !customerId) {
    const pickerWrap = el('div');
    pickerWrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;';
    const pickerTitle = el('span', null, 'Customer');
    pickerTitle.style.cssText = 'font-weight:600;font-size:0.95em;';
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

  const COMPACT = 'height:36px;padding:6px 8px;border:1px solid #bbb;border-radius:4px;font-size:0.95em;background:#fff;color:#222;box-sizing:border-box;';

  const dateInput = document.createElement('input');
  dateInput.type = 'date';
  dateInput.value = editing
    ? editOrder.reduce((max, r) => (String(r.date || '') > max ? String(r.date || '') : max), '')
    : todayISO();
  dateInput.style.cssText = 'height:36px;padding:6px 8px;border:1px solid #bbb;border-radius:4px;font-size:0.95em;background:#fff;color:#222;width:160px;box-sizing:border-box;';
  const dateLabel = document.createElement('label');
  dateLabel.style.cssText = 'display:flex;align-items:center;gap:10px;font-weight:600;font-size:0.95em;';
  dateLabel.appendChild(document.createTextNode('Date'));
  dateLabel.appendChild(dateInput);
  form.appendChild(dateLabel);

  const head = el('div', 'sk-batch-head');
  head.style.cssText = 'display:flex;align-items:center;gap:5px;padding:0 2px;font-size:0.78em;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#777;';
  const headCell = (text, css) => { const s = el('span', null, text); s.style.cssText = css; return s; };
  head.append(
    headCell('Item', 'flex:1 1 auto;'),
    headCell('Qty', 'width:52px;flex:0 0 52px;'),
    headCell('Price', 'width:76px;flex:0 0 76px;'),
    headCell('Amount', 'width:76px;flex:0 0 76px;text-align:right;'),
    headCell('', 'width:28px;flex:0 0 28px;')
  );
  form.appendChild(head);

  const rowsHolder = el('div', 'sk-batch-rows');
  rowsHolder.style.cssText = 'display:flex;flex-direction:column;';
  form.appendChild(rowsHolder);

  const rows = [];

  function labelledInput(labelText, input) {
    const label = document.createElement('label');
    label.style.cssText = 'display:flex;flex-direction:column;gap:4px;font-weight:600;font-size:0.95em;';
    label.appendChild(document.createTextNode(labelText));
    label.appendChild(input);
    return label;
  }

  function makeRow({ item = '', qty = '', price = '', entryId = null } = {}) {
    const root = el('div');
    root.style.cssText = 'display:flex;align-items:center;gap:5px;padding:5px 0;border-bottom:1px solid #eee;';

    const itemInput = document.createElement('input');
    itemInput.type = 'text';
    itemInput.style.cssText = COMPACT + 'flex:1 1 auto;min-width:0;';

    const qtyInput = document.createElement('input');
    qtyInput.type = 'text';
    qtyInput.setAttribute('inputmode', 'numeric');
    qtyInput.style.cssText = COMPACT + 'width:52px;flex:0 0 52px;';

    const priceInput = document.createElement('input');
    priceInput.type = 'text';
    priceInput.setAttribute('inputmode', 'decimal');
    priceInput.style.cssText = COMPACT + 'width:76px;flex:0 0 76px;';

    const totalEl = el('span', 'money', formatMoney(0));
    totalEl.style.cssText = 'width:76px;flex:0 0 76px;text-align:right;';

    const removeBtn = el('button', null, '✕');
    removeBtn.type = 'button';
    removeBtn.style.cssText = 'width:28px;flex:0 0 28px;background:none;border:none;color:#c0392b;font-size:1em;cursor:pointer;padding:4px 0;';

    root.append(itemInput, qtyInput, priceInput, totalEl, removeBtn);

    const errorEl = el('div', 'sk-batch-row-error');
    errorEl.style.cssText = 'color:#c0392b;font-size:0.8em;padding:2px 2px 0;display:none;';

    itemInput.value = item;
    qtyInput.value = String(qty);
    priceInput.value = String(price);
    const row = { root, itemInput, qtyInput, priceInput, totalEl, errorEl, entryId };
    rows.push(row);
    const rowWrap = el('div');
    rowWrap.style.cssText = 'border-bottom:1px solid #eee;';
    root.style.borderBottom = 'none';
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
  addRowBtn.style.cssText = 'align-self:flex-start;';
  addRowBtn.addEventListener('click', () => makeRow());
  form.appendChild(addRowBtn);

  const paidInput = document.createElement('input');
  paidInput.type = 'text';
  paidInput.setAttribute('inputmode', 'decimal');
  paidInput.style.cssText = COMPACT + 'width:140px;flex:0 0 140px;';
  paidInput.addEventListener('input', updateSummary);
  if (editing && originalPayments.length) {
    paidInput.value = String(originalPayments.reduce((sum, r) => sum + (Number(r.amount) || 0), 0));
  }
  const paidLabel = labelledInput('Paid Now', paidInput);
  paidLabel.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;font-weight:600;font-size:0.95em;';
  form.appendChild(paidLabel);

  const summary = el('div');
  summary.style.cssText = 'border-top:1px solid #E2DDD5;padding-top:10px;display:flex;flex-direction:column;gap:4px;font-weight:600;';
  const goodsEl = el('span', 'money');
  const paidEl = el('span', 'money');
  const addedEl = el('span', 'money');
  let addedLabelNode = null;
  let paidSummaryLine = null;
  [['Total for goods: ', goodsEl], ['Paid Now: ', paidEl], ["Added to What's Owed: ", addedEl]].forEach(([text, span]) => {
    const line = el('div', null, text);
    if (text === "Added to What's Owed: ") {
      line.style.fontWeight = '700';
      addedLabelNode = line.childNodes[0];
    }
    if (text === 'Paid Now: ') {
      paidSummaryLine = line;
      line.classList.add('sk-summary-paid');
    }
    line.appendChild(span);
    summary.appendChild(line);
  });
  form.appendChild(summary);

  let orderEmptied = false;
  let warnEl = null;
  if (editing) {
    warnEl = el('div', null, 'Saving removes this order.');
    warnEl.style.cssText = 'color:#C0392B;font-weight:600;display:none;';
    form.appendChild(warnEl);
  }

  const btns = el('div');
  btns.style.cssText = 'display:flex;gap:10px;margin-top:4px;';
  const saveBtn = el('button', 'btn btn-primary', editing ? 'Save Changes' : 'Save Entries');
  saveBtn.type = 'submit';
  const cancelBtn = el('button', 'btn', 'Cancel');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => onCancel());
  btns.append(saveBtn, cancelBtn);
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
    paidSummaryLine.style.display = paidInput.value.trim() === '' ? 'none' : '';
    const noContent = rows.every(r => !r.itemInput.value.trim() && !r.qtyInput.value.trim() && !r.priceInput.value.trim());
    orderEmptied = editing && noContent && paidInput.value.trim() === '';
    if (warnEl) warnEl.style.display = orderEmptied ? '' : 'none';
    const paidRaw = paidInput.value.trim();
    const paid = paidRaw === '' ? 0 : looseNum(paidRaw);
    const paidShown = Number.isNaN(paid) ? 0 : paid;
    goodsEl.textContent = formatMoney(goods);
    paidEl.textContent = formatMoney(paidShown);
    // Paid past the goods total: the excess is an advance, said in its own word.
    const net = goods - paidShown;
    if (net < 0) {
      addedLabelNode.textContent = 'Advance: ';
      addedEl.textContent = formatMoney(-net);
    } else {
      addedLabelNode.textContent = "Added to What's Owed: ";
      addedEl.textContent = formatMoney(net);
    }
  }
  updateSummary();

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
    if (ok && qty * price < 1) out.push('Row ' + n + ': the total for this row must be at least ₦1.');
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
        for (const r of editOrder) await db.Entry.remove(r.id);
      } catch (err) {
        saveBtn.disabled = false;
        showErrors([String(err && err.message ? err.message : err)]);
        return;
      }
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
    const paidRaw = paidInput.value.trim();
    const paid = paidRaw === '' ? 0 : looseNum(paidRaw);
    if (Number.isNaN(paid) || paid < 0) problems.push('Paid Now must be a number, 0 or more.');
    if (problems.length === 0 && completed.length === 0 && !(paid > 0)) problems.push('Add at least one item, or a payment, before saving.');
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
      if (editing) {
        const keptIds = new Set(completed.map(c => c.entryId).filter(id => id != null));
        for (const orig of originalCredits) {
          if (!keptIds.has(orig.id)) await db.Entry.remove(orig.id);
        }
      }
      const payFields = { customer: targetCustomerId, kind: 'payment', amount: paid, date, orderId: stamp.orderId, orderNo: stamp.orderNo };
      if (editing) {
        if (paid > 0) {
          if (originalPayments.length) {
            await db.Entry.update(originalPayments[0].id, payFields);
            for (const extra of originalPayments.slice(1)) await db.Entry.remove(extra.id);
          } else {
            await db.Entry.add(payFields);
          }
        } else {
          for (const p of originalPayments) await db.Entry.remove(p.id);
        }
      } else if (paid > 0) {
        await db.Entry.add(payFields);
      }
    } catch (err) {
      saveBtn.disabled = false;
      showErrors([String(err && err.message ? err.message : err)]);
      return;
    }
    if (onSaved) onSaved(targetCustomerId);
    else navigate('customer', { customerId: targetCustomerId });
  });

  if (editing) {
    const stampedRec = editOrder.find(r => r.orderId);
    const label = (stampedRec || editOrder.length > 1) ? 'Delete Order' : 'Delete Entry';
    const deleteBtn = el('button', 'btn-text btn-text-danger', label);
    deleteBtn.type = 'button';
    deleteBtn.addEventListener('click', async () => {
      const n = editOrder.length;
      const msg = (stampedRec || n > 1)
        ? `Delete Order #${stampedRec ? stampedRec.orderNo : ''} (${n} ${n === 1 ? 'entry' : 'entries'})? This cannot be undone.`
        : 'Delete this entry? This cannot be undone.';
      if (!confirm(msg)) return;
      try {
        for (const r of editOrder) await db.Entry.remove(r.id);
      } catch (err) {
        alert(`Delete failed: ${err}`);
        return;
      }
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
  viewEl.appendChild(viewHeader('Who Owes Me', () => navigate('home'), '← Home'));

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
  searchInput.style.cssText = 'min-height:48px;padding:8px 12px;border:1.5px solid #E2DDD5;border-radius:8px;font-size:1em;width:100%;box-sizing:border-box;background:#FFFDF9;margin-bottom:16px;';
  const cardsHolder = el('div');

  let owingQuery = '';
  let owingSort = 'biggest';
  let owingShown = 50;
  function orderOwing(rows) {
    if (owingSort === 'biggest') return [...rows].sort((a, b) => ((Number(b.balance) || 0) - (Number(a.balance) || 0)) || ((b.daysOwing ?? 0) - (a.daysOwing ?? 0)));
    if (owingSort === 'name') return [...rows].sort(byFullName);
    return rows; // 'oldest' = engine order untouched
  }

  const owingOrders = [['biggest', 'Biggest'], ['oldest', 'Oldest Debt'], ['name', 'Name']];
  const wrap = el('div', 'sk-sort-control');
  wrap.style.cssText = 'margin-bottom:12px;';
  const sortBtn = el('button', 'sk-sort-button');
  sortBtn.type = 'button';
  sortBtn.style.cssText = 'background:#fff;border:1px solid #bbb;border-radius:8px;padding:8px 14px;min-height:42px;font-size:1em;font-weight:600;cursor:pointer;color:#333;box-sizing:border-box;';
  const sortMenu = el('div', 'sk-sort-menu');
  sortMenu.style.cssText = 'background:#fff;border:1px solid #ddd;border-radius:8px;margin-top:4px;overflow:hidden;display:none;';
  let menuOpen = false;
  const closeOnOutside = () => setMenu(false);
  function setMenu(open) {
    menuOpen = open;
    sortMenu.style.display = open ? 'block' : 'none';
    document.removeEventListener('click', closeOnOutside);
    if (open) document.addEventListener('click', closeOnOutside);
  }
  function renderSort() {
    const active = owingOrders.find(o => o[0] === owingSort) || owingOrders[0];
    sortBtn.textContent = `Sort by: ${active[1]} ▾`;
    sortMenu.innerHTML = '';
    for (const [key, label] of owingOrders) {
      const isActive = key === active[0];
      const opt = el('button', 'sk-sort-option');
      opt.type = 'button';
      opt.textContent = isActive ? `✓ ${label}` : label;
      opt.style.cssText = 'display:block;width:100%;text-align:left;padding:10px 14px;min-height:48px;background:none;border:none;border-bottom:1px solid #eee;cursor:pointer;box-sizing:border-box;font-size:1em;color:#16191D;' + (isActive ? 'font-weight:700;' : '');
      opt.addEventListener('click', () => {
        owingSort = key;
        owingShown = 50;
        setMenu(false);
        renderSort();
        paintOwing();
      });
      sortMenu.appendChild(opt);
    }
  }
  sortBtn.addEventListener('click', () => setMenu(!menuOpen));
  wrap.addEventListener('click', (e) => e.stopPropagation());
  wrap.appendChild(sortBtn);
  wrap.appendChild(sortMenu);
  renderSort();

  viewEl.appendChild(searchInput);

  // --- Section 1 of 2: Who Owes Me — the debts, in red, with their total ---
  const owingTotal = el('div', 'sk-section-total');
  owingTotal.style.cssText = 'color:#57616C;font-weight:600;margin-bottom:12px;';
  viewEl.appendChild(owingTotal);
  viewEl.appendChild(wrap);
  viewEl.appendChild(cardsHolder);
  const owingFooter = el('div');
  viewEl.appendChild(owingFooter);

  // --- Section 2 of 2: Advance Payments — money paid ahead, in the payment green ---
  const advanceHeading = el('h2', 'sk-advance-heading', 'Advance Payments');
  advanceHeading.style.cssText = 'margin:28px 0 4px 0;';
  const advanceTotal = el('div', 'sk-section-total');
  advanceTotal.style.cssText = 'color:#57616C;font-weight:600;margin-bottom:12px;';
  const advanceHolder = el('div', 'sk-advance-cards');
  viewEl.appendChild(advanceHeading);
  viewEl.appendChild(advanceTotal);
  viewEl.appendChild(advanceHolder);

  function paintAdvance() {
    if (aheadRows.length === 0) {
      advanceHeading.style.display = 'none';
      advanceTotal.style.display = 'none';
      advanceHolder.style.display = 'none';
      return;
    }
    advanceHeading.style.display = '';
    advanceTotal.style.display = '';
    advanceHolder.style.display = '';
    // The total is the sum over every advance, not just the search's matches.
    advanceTotal.textContent = `Total in advance: ${formatMoney(aheadRows.reduce((s, r) => s - (Number(r.balance) || 0), 0))}`;
    const list = owingQuery ? aheadRows.filter(r => String(r.fullName || '').toLowerCase().includes(owingQuery)) : [...aheadRows];
    list.sort((a, b) => (Number(a.balance) || 0) - (Number(b.balance) || 0));
    advanceHolder.innerHTML = '';
    if (list.length === 0) {
      advanceHolder.appendChild(el('div', 'sk-list-empty', 'No matches for your search.'));
      return;
    }
    for (const row of list) {
      const card = el('div', 'balance-card balance-card--advance sk-advance-card');
      card.style.cursor = 'pointer';
      card.appendChild(el('div', 'balance-card__name', row.fullName));
      const amt = el('div', 'balance-card__amount'); fillMoney(amt, formatMoney(-row.balance)); card.appendChild(amt);
      card.appendChild(el('div', 'balance-card__sub', row.aheadSince ? `Advance since ${row.aheadSince}` : ''));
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
      nameRow.appendChild(el('div', 'balance-card__name', row.fullName));
      nameRow.appendChild(ageingBadge(row.daysOwing));
      card.appendChild(nameRow);

      // Very large balance
      const amt = el('div', 'balance-card__amount'); fillMoney(amt, formatMoney(row.balance)); card.appendChild(amt);

      // Sub-line: owing since + days
      const since = [
        row.owingSince ? `Owing since ${row.owingSince}` : null,
        row.daysOwing != null ? `${row.daysOwing} day${row.daysOwing === 1 ? '' : 's'}` : null,
      ].filter(Boolean).join(' · ');
      card.appendChild(el('div', 'balance-card__sub', since));

      // Tap opens the customer detail view
      card.addEventListener('click', () => navigate('customer', { customerId: row.id }));
      cardsHolder.appendChild(card);
    }
    if (totalRows > rowsToShow.length) {
      const count = el('p', 'sk-owing-count', `Showing ${rowsToShow.length} of ${totalRows}`);
      count.style.cssText = 'color:#888;margin:8px 0;';
      const more = el('button', 'sk-owing-more', 'Show More');
      more.type = 'button';
      more.style.cssText = 'min-height:44px;padding:8px 16px;border:1.5px solid #bbb;border-radius:8px;background:#fff;font-weight:600;cursor:pointer;font-size:1em;color:#16191D;';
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
    owingTotal.textContent = `Total owed: ${formatMoney(allRows.reduce((s, r) => s + (Number(r.balance) || 0), 0))}`;
    if (hasOwing) {
      const filtered = owingQuery ? allRows.filter(r => String(r.fullName || '').toLowerCase().includes(owingQuery)) : allRows;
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
// Reports view
// ---------------------------------------------------------------------------

async function renderReportsView() {
  viewEl.appendChild(viewHeader('Reports', () => navigate('home'), '← Home'));

  const printBtn = el('button', 'btn', 'Print');
  printBtn.style.margin = '0 0 16px 0';
  printBtn.addEventListener('click', () => window.print());

  const dailyBtn = el('button', 'btn btn-primary', 'Daily summary');
  dailyBtn.style.marginRight = '10px';

  // --- Customer statement picker (search on top of a full alphabetical list) ---
  const pickerRow = el('div');
  pickerRow.style.cssText = 'display:flex;flex-direction:column;gap:10px;margin-bottom:16px;';

  const pickerLabel = el('span', null, 'Customer statement:');
  pickerLabel.style.fontWeight = '600';

  const searchInput = el('input', 'sk-report-search');
  searchInput.type = 'search';
  searchInput.placeholder = 'Search customers…';
  searchInput.style.cssText = 'min-height:48px;padding:8px 12px;border:1.5px solid #E2DDD5;border-radius:8px;font-size:1em;background:#FFFDF9;width:100%;box-sizing:border-box;';

  const chooser = el('div', 'sk-report-chooser');
  chooser.style.cssText = 'max-height:220px;overflow-y:auto;border:1.5px solid #E2DDD5;border-radius:8px;background:#FFFDF9;';

  const customers = [...(await db.Customer.list())].sort(byFullName);
  pickerRow.append(pickerLabel, searchInput, chooser);

  const holder = el('div');

  dailyBtn.addEventListener('click', async () => {
    holder.innerHTML = '';
    holder.appendChild(printBtn);
    holder.appendChild(await reports.renderReport(schema, 'dailySummary'));
  });

  let choices = [];
  const mutedLine = (cls, text) => {
    const d = el('div', cls, text);
    d.style.cssText = 'padding:12px 14px;color:#6B6459;';
    return d;
  };
  const RECENTS_KEY = 'gbesebook.statementRecents';
  const readRecents = () => {
    try {
      const v = JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]');
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  };
  const recordRecent = (id) => {
    try {
      const next = [id, ...readRecents().filter(x => x !== id)].slice(0, 5);
      localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
    } catch (e) { /* storage failure must not break the view */ }
  };
  const customerButton = (c, cls) => {
    const btn = el('button', cls);
    btn.type = 'button';
    btn.textContent = c.fullName;
    btn.style.cssText = 'display:block;width:100%;text-align:left;padding:12px 14px;background:none;border:none;border-bottom:1px solid #eee;font-size:1em;cursor:pointer;min-height:48px;box-sizing:border-box;color:#16191D;';
    btn.addEventListener('click', async () => {
      recordRecent(c.id);
      choices.forEach(b => { b.style.background = ''; });
      btn.style.background = '#EAF4EE';
      holder.innerHTML = '';
      holder.appendChild(printBtn);
      holder.appendChild(await renderStatementDocument(c.id, c.fullName));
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
    if (q === '') {
      const recents = readRecents()
        .map(id => customers.find(c => c.id === id))
        .filter(Boolean)
        .slice(0, 5);
      if (recents.length > 0) {
        const label = el('div', 'sk-report-recents-label', 'Recent');
        label.style.cssText = 'padding:10px 14px 4px;color:#6B6459;font-size:0.85em;';
        chooser.appendChild(label);
        for (const c of recents) chooser.appendChild(customerButton(c, 'sk-report-recent'));
        return;
      }
      chooser.appendChild(mutedLine('sk-report-prompt', 'Type a name to search'));
      return;
    }
    const matches = customers.filter(c => c.fullName.toLowerCase().includes(q));
    if (matches.length === 0) {
      chooser.appendChild(mutedLine('sk-report-none', 'No one matches that name.'));
      return;
    }
    for (const c of matches.slice(0, 30)) chooser.appendChild(customerButton(c, 'sk-report-choice'));
    if (matches.length > 30) {
      chooser.appendChild(mutedLine('sk-report-more', `Showing 30 of ${matches.length} matches`));
    }
  };

  searchInput.addEventListener('input', paint);
  paint();

  viewEl.appendChild(dailyBtn);
  viewEl.appendChild(pickerRow);
  viewEl.appendChild(holder);
  appendBackupSection(viewEl);
}

const backup = createBackup(db, schema, 'gbesebook');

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
      a.download = 'gbesebook-backup.json';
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
    navigate('customers');
  });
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
  footer.style.cssText = 'text-align:center;font-size:0.78rem;color:#585350;padding:12px 8px 28px;';
  document.body.appendChild(footer);

  profile.mountHeader({ onProfile: () => navigate('profile') });
  const hasRecords = (await db.Customer.list()).length > 0 || (await db.Entry.list()).length > 0;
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
