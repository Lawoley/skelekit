/**
 * kit/forms.js — form + list generator from a schema
 *
 * export: createFormEngine(db) → { renderForm, renderList, createRefPicker }
 *
 * The kit is app-agnostic. No domain words appear here.
 * Everything is driven from the schema object and the db accessor
 * produced by kit/db.js createDb().
 *
 * Offline-first: no network calls, no CDN, works without internet.
 * Design for modest hardware: 48 px+ touch targets, readable contrast.
 */

import { formatMoney as moneyFormatMoney } from './money.js';
import { registerDirtyCheck } from './nav.js';
import { composePersonName } from './person.js';
import { statStrip } from './structured.js';

/** True when an entity carries both a firstName and a lastName field */
function hasSplitNames(entityDef) {
  const names = (entityDef.fields || []).map(f => f.name);
  return names.includes('firstName') && names.includes('lastName');
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Format a money value with the configured currency symbol and thousands separators (kit/money.js owns the symbol) */
function formatMoney(value) {
  if (value === undefined || value === null) return '';
  return moneyFormatMoney(value);
}

/** Format a Date (or date string) as YYYY-MM-DD */
function formatDate(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toISOString().slice(0, 10);
}

/** Today as YYYY-MM-DD */
function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

/** Human label for a field name: camelCase → Title Case words, e.g. fullName → "Full Name", admissionNo → "Admission No" */
function humanLabel(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * Owner-facing label for a field. A ref field takes its target entity's
 * display title (entity.title, else entity.name) from the schema; every other
 * field keeps its humanised name.
 */
function fieldLabel(field, entityMap) {
  if (field && field.type === 'ref' && entityMap) {
    const t = entityMap[field.target];
    if (t) return t.title || t.name;
  }
  return humanLabel(field.name);
}

/**
 * Find the first field of type 'text' on an entity; used as the display
 * label for ref selects and default list row titles.
 */
function firstTextField(entityDef) {
  return (entityDef.fields || []).find(f => f.type === 'text');
}

/**
 * Parse entity-level validation rules and return any failure messages,
 * applied against the current form values.
 * Supported pattern: '<field> is required when <otherField> = <value>'
 */
function applyFormEntityRules(validationRules, values) {
  if (!Array.isArray(validationRules)) return [];
  const failures = [];
  for (const rule of validationRules) {
    if (typeof rule !== 'string') continue;
    const m = rule.match(
      /^"?(\w+)"?\s+is\s+required\s+when\s+"?(\w+)"?\s*=\s*"?(\w+)"?/i
    );
    if (m) {
      const [, reqField, condField, condValue] = m;
      if (String(values[condField]) === String(condValue)) {
        const v = values[reqField];
        if (v === undefined || v === null || v === '') {
          failures.push({ field: reqField, message: `"${reqField}" is required when "${condField}" is "${condValue}"` });
        }
      }
    }
  }
  return failures;
}

/** Set a visible error message on a form field wrapper */
function setFieldError(form, fieldName, message) {
  const wrapper = form.querySelector(`[data-field="${fieldName}"]`);
  if (!wrapper) return;
  let errEl = wrapper.querySelector('.sk-field-error');
  if (!errEl) {
    errEl = document.createElement('span');
    errEl.className = 'sk-field-error';
    errEl.setAttribute('role', 'alert');
    wrapper.appendChild(errEl);
  }
  errEl.textContent = message;
}

/** Clear the error on a single field */
function clearOneFieldError(form, fieldName) {
  const wrapper = form.querySelector(`[data-field="${fieldName}"]`);
  const el = wrapper && wrapper.querySelector('.sk-field-error');
  if (el) el.remove();
}

/** Parse a number typed by a person: "5,000" and "5 000" read as 5000 */
function parseLooseNumber(raw) { if (raw === null || raw === undefined) return NaN; const cleaned = String(raw).replace(/[,\s]/g, ''); if (cleaned === '') return NaN; return Number(cleaned); }

/** Clear all field errors on a form */
function clearFieldErrors(form) {
  form.querySelectorAll('.sk-field-error').forEach(el => el.remove());
  const summary = form.querySelector('.sk-error-summary');
  if (summary) summary.remove();
}

/** Show a summary error box at the top of the form */
function showSummaryErrors(form, messages) {
  let summary = form.querySelector('.sk-error-summary');
  if (!summary) {
    summary = document.createElement('div');
    summary.className = 'sk-error-summary';
    summary.setAttribute('role', 'alert');
    form.prepend(summary);
  }
  summary.innerHTML = messages.map(m => `<div>${m}</div>`).join('');
}

// ---------------------------------------------------------------------------
// createFormEngine
// ---------------------------------------------------------------------------

/**
 * Create a form engine bound to a specific db accessor.
 *
 * @param {object} db — accessor object from createDb(schema)
 * @returns {{ renderForm, renderList, createRefPicker }}
 */
export function createFormEngine(db) {
  // Row-action menu (one open at a time).
  let openMenuState = null;

  function closeActionMenu() {
    if (!openMenuState) return;
    const { menu, onDoc, onKey } = openMenuState;
    menu.remove();
    document.removeEventListener('pointerdown', onDoc);
    document.removeEventListener('keydown', onKey);
    openMenuState = null;
  }

  function showActionMenu(anchor, actions) {
    if (openMenuState && openMenuState.anchor === anchor) { closeActionMenu(); return; }
    closeActionMenu();
    const menu = document.createElement('div');
    menu.className = 'sk-row-menu';
    menu.setAttribute('role', 'menu');
    for (const action of actions) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sk-row-menu__row' + (action.danger ? ' sk-row-menu__row--danger' : '');
      b.textContent = action.label;
      b.addEventListener('click', () => { closeActionMenu(); action.handler(); });
      menu.appendChild(b);
    }
    document.body.appendChild(menu);
    menu.style.position = 'fixed';
    const r = anchor.getBoundingClientRect();
    menu.style.top = (r.bottom + 4) + 'px';
    menu.style.left = Math.max(8, r.right - 208) + 'px';
    if (r.bottom + 4 + menu.offsetHeight > window.innerHeight && r.top - 4 - menu.offsetHeight >= 0) {
      menu.style.top = (r.top - 4 - menu.offsetHeight) + 'px';
    }
    // Clamp inside the viewport, as the picture menus do.
    {
      const m = menu.getBoundingClientRect();
      const M = 8;
      let left = m.left, top = m.top;
      if (m.right > window.innerWidth - M) left = window.innerWidth - M - m.width;
      if (left < M) left = M;
      if (m.bottom > window.innerHeight - M) top = window.innerHeight - M - m.height;
      if (top < M) top = M;
      menu.style.left = left + 'px';
      menu.style.top = top + 'px';
    }
    const onDoc = (e) => { if (!menu.contains(e.target) && !anchor.contains(e.target)) closeActionMenu(); };
    const onKey = (e) => { if (e.key === 'Escape') closeActionMenu(); };
    document.addEventListener('pointerdown', onDoc);
    document.addEventListener('keydown', onKey);
    openMenuState = { menu, anchor, onDoc, onKey };
  }

  function createMenuButton(getActions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sk-row-actions';
    btn.textContent = '⋮';
    btn.setAttribute('aria-label', 'More actions');
    btn.setAttribute('aria-haspopup', 'true');
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const actions = (typeof getActions === 'function') ? getActions() : getActions;
      if (Array.isArray(actions) && actions.length) showActionMenu(btn, actions);
    });
    return btn;
  }


  // -------------------------------------------------------------------------
  // createRefPicker
  // -------------------------------------------------------------------------

  /**
   * Build a searchable single-choice picker for records of a target entity.
   * The returned element exposes .value ('' or the id as a string).
   */
  function createRefPicker(options) {
    const {
      schema,
      target,
      value = null,
      placeholder = null,
      pinnedOption = null,
      recentsKey = null,
      onChange = null,
    } = options;

    const entityMap = {};
    for (const e of (schema.entities || [])) entityMap[e.name] = e;
    const targetEntity = entityMap[target];
    const labelField = targetEntity ? firstTextField(targetEntity) : null;
    const labelFieldName = labelField ? labelField.name : 'id';
    const targetSplit = targetEntity ? hasSplitNames(targetEntity) : false;
    const phoneField = targetEntity ? (targetEntity.fields || []).find(f => f.type === 'phone') : null;
    const phoneFieldName = phoneField ? phoneField.name : null;
    const storageKey = recentsKey || `${schema.app || 'app'}.pickerRecents.${target}`;

    let rows = [];
    let loaded = false;
    let failed = false;
    let current = '';
    let isOpen = false;

    const root = document.createElement('div');
    root.className = 'sk-ref-picker';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sk-ref-picker-button';
    styleControl(button);

    const panel = document.createElement('div');
    panel.className = 'sk-ref-picker-panel';
    panel.style.display = 'none';

    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'sk-ref-picker-search';
    styleControl(search);
    search.placeholder = 'Search…';

    const results = document.createElement('div');
    results.className = 'sk-ref-picker-results';

    panel.appendChild(search);
    panel.appendChild(results);
    root.appendChild(button);
    root.appendChild(panel);

    function labelOf(row) {
      if (targetSplit) return composePersonName(row) || `#${row.id}`;
      const v = row[labelFieldName];
      return (v === undefined || v === null || v === '') ? `#${row.id}` : String(v);
    }

    function updateButton() {
      if (failed) { button.textContent = `Error loading ${target}`; return; }
      if (!loaded) { button.textContent = `Loading ${target}…`; return; }
      if (current === '') { button.textContent = placeholder || `— select ${target} —`; return; }
      const row = rows.find(r => String(r.id) === current);
      button.textContent = row ? labelOf(row) : `#${current}`;
    }

    Object.defineProperty(root, 'value', {
      get() { return current; },
      set(v) {
        current = (v === '' || v === null || v === undefined) ? '' : String(v);
        updateButton();
      },
      configurable: true,
    });

    function readRecents() {
      try {
        const raw = localStorage.getItem(storageKey);
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
      } catch (_) { return []; }
    }

    function writeRecent(id) {
      try {
        const list = readRecents().map(String).filter(x => x !== String(id));
        list.unshift(String(id));
        localStorage.setItem(storageKey, JSON.stringify(list.slice(0, 5)));
      } catch (_) { /* storage unavailable */ }
    }

    function makeOption(text, id, pinned) {
      const opt = document.createElement('button');
      opt.type = 'button';
      opt.className = pinned ? 'sk-ref-picker-option sk-ref-picker-pinned' : 'sk-ref-picker-option';
      opt.dataset.id = String(id);
      opt.textContent = text;
      opt.addEventListener('click', () => choose(id, pinned));
      return opt;
    }

    function makeNote(cls, text) {
      const d = document.createElement('div');
      d.className = cls + ' sk-ref-picker-note';
      d.textContent = text;
      return d;
    }

    function paint() {
      results.innerHTML = '';
      if (pinnedOption) results.appendChild(makeOption(pinnedOption.label, pinnedOption.value, true));
      const q = search.value.trim().toLowerCase();
      if (q === '') {
        const ids = readRecents().map(String);
        const recents = [];
        for (const id of ids) {
          const row = rows.find(r => String(r.id) === id);
          if (row) recents.push(row);
          if (recents.length >= 5) break;
        }
        if (recents.length) {
          results.appendChild(makeNote('sk-ref-picker-recent-label', 'Recent'));
          for (const row of recents) results.appendChild(makeOption(labelOf(row), row.id, false));
        }
        for (const row of rows.slice(0, 30)) results.appendChild(makeOption(labelOf(row), row.id, false));
        if (rows.length > 30) results.appendChild(makeNote('sk-ref-picker-more', `Showing 30 of ${rows.length}`));
      } else {
        const qDigits = q.replace(/\D/g, '');
        const matches = rows.filter(r => {
          if (labelOf(r).toLowerCase().includes(q)) return true;
          if (phoneFieldName && qDigits) {
            return String(r[phoneFieldName] ?? '').replace(/\D/g, '').includes(qDigits);
          }
          return false;
        });
        if (matches.length === 0) {
          results.appendChild(makeNote('sk-ref-picker-none', 'No matches for your search.'));
        } else {
          for (const row of matches.slice(0, 30)) results.appendChild(makeOption(labelOf(row), row.id, false));
          if (matches.length > 30) results.appendChild(makeNote('sk-ref-picker-more', `Showing 30 of ${matches.length} matches`));
        }
      }
    }

    const closeOnOutside = () => setOpen(false);
    function setOpen(open) {
      const wasOpen = isOpen;
      isOpen = open;
      panel.style.display = open ? 'block' : 'none';
      document.removeEventListener('click', closeOnOutside);
      if (open) {
        document.addEventListener('click', closeOnOutside);
        paint();
        try { search.focus(); } catch (_) { /* focus unavailable */ }
      } else if (wasOpen) {
        root.dispatchEvent(new Event('blur'));
      }
    }

    function choose(id, pinned) {
      root.value = String(id);
      if (!pinned) writeRecent(id);
      setOpen(false);
      root.dispatchEvent(new Event('input', { bubbles: true }));
      root.dispatchEvent(new Event('change', { bubbles: true }));
      if (typeof onChange === 'function') onChange(root.value);
    }

    button.addEventListener('click', () => setOpen(!isOpen));
    root.addEventListener('click', (e) => e.stopPropagation());
    search.addEventListener('input', paint);

    root.value = value;

    db[target].list().then(list => {
      rows = [...list].sort((a, b) =>
        labelOf(a).localeCompare(labelOf(b), undefined, { sensitivity: 'base' }));
      loaded = true;
      updateButton();
      if (isOpen) paint();
    }).catch(() => {
      failed = true;
      updateButton();
    });

    return root;
  }

  // -------------------------------------------------------------------------
  // renderForm
  // -------------------------------------------------------------------------

  /**
   * Build and return a <form> element for creating or editing one entity record.
   *
   * @param {object} schema      — parsed schema object
   * @param {string} entityName  — which entity to build the form for
   * @param {object} [options]
   * @param {object} [options.record]   — existing record to edit (omit for create)
   * @param {object} [options.defaults] — initial field values for a create form
   * @param {function} [options.onSaved]   — called with the saved id after success
   * @param {function} [options.onCancel]  — called if the user cancels
   * @param {function} [options.onDelete]    — edit forms only: when set, a quiet danger text button is shown under the button row; clicking it calls onDelete(record). The app owns the confirm and the delete.
   * @param {string} [options.deleteLabel]   — label for that button (default 'Delete').
   * @param {object|function} [options.stamp] — create-only: extra values merged into the
   *                                            record before save (an object, or a function
   *                                            of the collected values returning an object or
   *                                            a promise of one). Used for system fields the
   *                                            user never types.
   */
  function renderForm(schema, entityName, options = {}) {
    const { record = null, defaults = null, onSaved = null, onCancel = null, stamp = null, onDelete = null, deleteLabel = null, clearLabel = null } = options;
    const isEdit = record != null;
    const initialValues = record || defaults || null;

    // Build entity lookup
    const entityMap = {};
    for (const e of (schema.entities || [])) entityMap[e.name] = e;

    const entity = entityMap[entityName];
    if (!entity) throw new Error(`renderForm: unknown entity "${entityName}"`);

    const fields = (entity.fields || []).filter(f => f.type !== undefined);
    const validationRules = entity.validation || [];

    // Display-only: swap quoted raw field names in messages for human labels
    const displayMsg = (msg) => {
      let out = String(msg);
      for (const f of fields) {
        out = out.split(`"${f.name}"`).join(`"${fieldLabel(f, entityMap)}"`);
      }
      return out;
    };

    // ---- outer form --------------------------------------------------------
    const form = document.createElement('form');
    form.className = 'sk-form';
    form.noValidate = true;

    // ---- build one wrapper per field ---------------------------------------
    // Track refs to each control for value collection
    const controlMap = {}; // fieldName → HTMLElement

    for (const field of fields) {
      if (field.system) continue; // system fields are stamped by the app, never typed
      const { name, type, required, values, target, min, max, showOptional } = field;

      const wrapper = document.createElement('div');
      wrapper.className = 'sk-field';
      wrapper.setAttribute('data-field', name);

      const label = document.createElement('label');
      label.textContent = fieldLabel(field, entityMap);
      if (showOptional && !required) {
        const suffix = document.createElement('span');
        suffix.textContent = ' (optional)';
        suffix.className = 'sk-label-suffix';
        label.appendChild(suffix);
      }

      let control;

      // --- enum → <select> -------------------------------------------------
      if (type === 'enum') {
        control = document.createElement('select');
        styleControl(control);
        // Blank placeholder for create
        const blank = document.createElement('option');
        blank.value = '';
        blank.textContent = `— select ${humanLabel(name)} —`;
        control.appendChild(blank);
        for (const v of (values || [])) {
          const opt = document.createElement('option');
          opt.value = v;
          opt.textContent = humanLabel(v);
          control.appendChild(opt);
        }
        if (initialValues && initialValues[name] !== undefined) control.value = initialValues[name];
      }

      // --- ref → searchable picker -----------------------------------------
      else if (type === 'ref') {
        control = createRefPicker({
          schema,
          target,
          placeholder: `— select ${fieldLabel(field, entityMap)} —`,
          recentsKey: `${schema.app || 'app'}.pickerRecents.${entityName}.${name}`,
        });
        if (initialValues && initialValues[name] !== undefined && initialValues[name] !== null) {
          control.value = String(initialValues[name]);
        }
      }

      // --- boolean → checkbox ----------------------------------------------
      else if (type === 'boolean') {
        const checkWrap = document.createElement('div');
        checkWrap.className = 'sk-check-wrap';
        control = document.createElement('input');
        control.type = 'checkbox';
        if (initialValues && initialValues[name]) control.checked = Boolean(initialValues[name]);
        checkWrap.appendChild(control);
        // label is already created; for boolean, attach the control differently
        label.style.cursor = 'pointer';
        checkWrap.appendChild(label);
        wrapper.appendChild(checkWrap);
        controlMap[name] = control;
        form.appendChild(wrapper);
        continue; // skip the standard label+control append below
      }

      // --- date → date input -----------------------------------------------
      else if (type === 'date') {
        control = document.createElement('input');
        control.type = 'date';
        styleControl(control);
        if (initialValues && initialValues[name]) {
          control.value = formatDate(initialValues[name]);
        } else if (!isEdit && field.default === 'today') {
          control.value = todayISO();
        }
      }

      // --- number / money → decimal input -----------------------------------
      else if (type === 'number' || type === 'money') {
        control = document.createElement('input');
        control.type = 'text';
        control.setAttribute('inputmode', 'decimal');
        styleControl(control);
        if (min !== undefined) control.dataset.min = min;
        if (max !== undefined) control.dataset.max = max;
        if (initialValues && initialValues[name] !== undefined) control.value = initialValues[name];
      }

      // --- text / phone / fallback → text input ----------------------------
      else {
        control = document.createElement('input');
        control.type = type === 'phone' ? 'tel' : (type === 'email' ? 'email' : 'text');
        styleControl(control);
        if (initialValues && initialValues[name] !== undefined) control.value = initialValues[name];
      }

      label.htmlFor = `sk-${entityName}-${name}`;
      control.id = `sk-${entityName}-${name}`;
      control.name = name;

      wrapper.appendChild(label);
      wrapper.appendChild(control);
      controlMap[name] = control;
      form.appendChild(wrapper);
    }

    // Build-time values (after initial values applied) for Reset on edit forms
    const buildSnapshot = {};
    for (const [name, control] of Object.entries(controlMap)) {
      buildSnapshot[name] = (control.type === 'checkbox') ? control.checked : control.value;
    }

    // ---- button row --------------------------------------------------------
    const btnRow = document.createElement('div');
    btnRow.className = 'sk-btn-row';

    const submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.textContent = isEdit ? 'Save changes' : 'Add';
    styleButton(submitBtn, 'primary');

    btnRow.appendChild(submitBtn);

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.textContent = clearLabel || (isEdit ? 'Reset' : 'Clear Form');
    styleButton(clearBtn, 'secondary');
    clearBtn.addEventListener('click', () => {
      for (const [name, control] of Object.entries(controlMap)) {
        const isCheck = control.type === 'checkbox' || control.type === 'radio';
        if (isCheck) {
          control.checked = isEdit ? Boolean(buildSnapshot[name]) : false;
        } else if (isEdit) {
          if ('value' in control) control.value = buildSnapshot[name];
        } else if ('value' in control) {
          control.value = '';
        }
      }
      clearFieldErrors(form);
    });
    btnRow.appendChild(clearBtn);

    if (onCancel) {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.textContent = 'Cancel';
      styleButton(cancelBtn, 'secondary');
      cancelBtn.addEventListener('click', () => onCancel());
      btnRow.appendChild(cancelBtn);
    }

    form.appendChild(btnRow);
    if (isEdit && onDelete) {
      const deleteRow = document.createElement('div');
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn-text btn-text-danger';
      deleteBtn.textContent = deleteLabel || 'Delete';
      deleteBtn.addEventListener('click', () => onDelete(record));
      deleteRow.appendChild(deleteBtn);
      form.appendChild(deleteRow);
    }

    // ---- per-field value collection and validation -------------------------
    function collectFieldValue(field) {
      const { name, type } = field;
      const control = controlMap[name];
      if (!control) return undefined;
      const raw = type === 'boolean' ? control.checked : control.value;
      if (type === 'number' || type === 'money') {
        if (raw === null || raw === undefined) return undefined;
        if (String(raw).replace(/[,\s]/g, '') === '') return undefined;
        return parseLooseNumber(raw);
      }
      if (type === 'ref') {
        if (raw === '' || raw === null || raw === undefined) return undefined;
        return Number(raw);
      }
      if (type === 'boolean') return raw;
      if (raw === '') return undefined;
      return raw;
    }

    function checkField(field, values) {
      const { name, type, required, values: enumValues, min, max } = field;
      const v = values[name];
      const isEmpty = v === undefined || v === null || v === '';
      if (required && isEmpty) return { field: name, message: `"${name}" is required` };
      if (isEmpty) return null;
      if (type === 'number' || type === 'money') {
        const num = Number(v);
        if (Number.isNaN(num)) return { field: name, message: `"${name}" must be a number` };
        if (min !== undefined && num < Number(min)) return { field: name, message: `"${name}" must be at least ${min}` };
        if (max !== undefined && num > Number(max)) return { field: name, message: `"${name}" must be at most ${max}` };
      }
      if (type === 'enum' && Array.isArray(enumValues) && !enumValues.includes(v)) {
        return { field: name, message: `"${name}" must be one of: ${enumValues.join(', ')}` };
      }
      return null;
    }

    for (const field of fields) {
      if (field.type === 'boolean') continue;
      const control = controlMap[field.name];
      if (!control) continue;
      const run = () => checkField(field, { [field.name]: collectFieldValue(field) });
      control.addEventListener('blur', () => {
        const failure = run();
        if (failure) setFieldError(form, field.name, displayMsg(failure.message));
        else clearOneFieldError(form, field.name);
      });
      control.addEventListener('input', () => {
        const wrapper = form.querySelector(`[data-field="${field.name}"]`);
        if (!wrapper || !wrapper.querySelector('.sk-field-error')) return;
        if (!run()) clearOneFieldError(form, field.name);
      });
    }

    // ---- submit handler ----------------------------------------------------
    const rawOf = (control) => (control.type === 'checkbox') ? control.checked : String(control.value ?? '');
    const snapshotValues = () => {
      const snap = {};
      for (const [name, control] of Object.entries(controlMap)) snap[name] = rawOf(control);
      return snap;
    };
    let snapshot = snapshotValues();
    function formDirty() {
      for (const [name, control] of Object.entries(controlMap)) {
        if (rawOf(control) !== snapshot[name]) return true;
      }
      return false;
    }
    registerDirtyCheck(() => form.isConnected && formDirty());

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearFieldErrors(form);

      // Collect values
      const values = {};
      for (const field of fields) {
        const v = collectFieldValue(field);
        if (v !== undefined) values[field.name] = v;
      }

      // Client-side field validation (mirrors data-layer rules for instant feedback)
      const fieldFailures = [];
      for (const field of fields) {
        const failure = checkField(field, values);
        if (failure) fieldFailures.push(failure);
      }

      // Entity-level conditional rules
      const entityFailures = applyFormEntityRules(validationRules, values);
      const allFormFailures = [...fieldFailures, ...entityFailures];

      if (allFormFailures.length > 0) {
        for (const { field, message } of allFormFailures) {
          setFieldError(form, field, displayMsg(message));
        }
        return;
      }

      // App-stamped values (create only): system fields the user never types
      if (!isEdit && stamp) {
        const extra = typeof stamp === 'function' ? await stamp(values) : stamp;
        if (extra && typeof extra === 'object') Object.assign(values, extra);
      }

      // Attempt save via data layer
      submitBtn.disabled = true;
      try {
        let savedId;
        if (isEdit) {
          savedId = await db[entityName].update(record.id, values);
        } else {
          savedId = await db[entityName].add(values);
        }
        snapshot = snapshotValues();
        if (onSaved) onSaved(savedId);
      } catch (failures) {
        submitBtn.disabled = false;
        // failures is an array of strings from the data layer
        const failureList = Array.isArray(failures) ? failures : [String(failures)];
        const summaryMessages = [];
        for (const msg of failureList) {
          // Map to field if message mentions a field name in double quotes
          const fieldMatch = msg.match(/"(\w+)"/);
          if (fieldMatch) {
            const fieldName = fieldMatch[1];
            const isKnownField = fields.some(f => f.name === fieldName);
            if (isKnownField) {
              setFieldError(form, fieldName, displayMsg(msg));
              continue;
            }
          }
          summaryMessages.push(displayMsg(msg));
        }
        if (summaryMessages.length > 0) {
          showSummaryErrors(form, summaryMessages);
        }
        return;
      }
      submitBtn.disabled = false;
    });

    return form;
  }

  // -------------------------------------------------------------------------
  // renderList
  // -------------------------------------------------------------------------

  /**
   * Build and return a container element listing all records for an entity,
   * newest-first. Rows pass through withComputed. Each row has a tap target
   * for editing and a Delete button.
   *
   * @param {object} schema      — parsed schema object
   * @param {string} entityName  — which entity to list
   * @param {object} [options]
   * @param {function} [options.onEdit]       — called with (record) when row is tapped
   * @param {function} [options.onRemove] — (record, refresh) => Promise<boolean>|boolean: replaces the standard row delete entirely (the app owns the confirm, the delete and any cascade); call refresh() to repaint the list after a successful delete.
   * @param {function} [options.renderItem]   — custom row inner content; receives
   *                                            enriched record, returns Element|string
   * @param {function} [options.sort]         — comparator (a, b) applied to a copy of the
   *                                            fetched records before display
   * @param {string[]} [options.searchFields] — if non-empty, a search input is shown above
   *                                            the list. It filters the fetched records by
   *                                            case-insensitive substring on these fields
   *                                            (digits-aware for phone-like values). An empty
   *                                            search shows the full list, which stays
   *                                            scrollable underneath.
   * @param {string} [options.searchPlaceholder] — placeholder text for the search input
   * @param {Array<{key:string,label:string,compare:function}>} [options.sorts] — alternative
   *                                            orders. A switch is rendered when more than one
   *                                            order is offered. Comparators receive records
   *                                            enriched with computed fields.
   * @param {string} [options.defaultSort]    — key of the initially active order (defaults to
   *                                            the first entry of sorts). The choice is in-page
   *                                            state only unless the caller stores it
   *                                            through options.onSortChange.
   * @param {function} [options.onSortChange] — (key) called when the user picks an order, so
   *                                            a caller can remember the choice.
   * @param {function} [options.groupBy]     — (record) => group key, or null/undefined for an
   *                                            ungrouped record. Records sharing a non-null key
   *                                            render as ONE card via renderGroup.
   * @param {function} [options.groupRepresentative] — (records, comparator) => the object the
   *                                            active sort comparator is applied to when
   *                                            ordering groups. Defaults to the last record.
   * @param {function} [options.renderGroup] — (records, helpers) => Element|string for a grouped
   *                                            card. helpers.remove(record) runs the standard
   *                                            confirm + delete + refresh for one line;
   *                                            helpers.edit(record) invokes options.onEdit.
   */
  function renderList(schema, entityName, options = {}) {
    const { onEdit = null, onRemove = null, renderItem = null, filter = null, sort = null, searchFields = null, searchPlaceholder = null, sorts = null, defaultSort = null, groupBy = null, groupRepresentative = null, renderGroup = null, summary = null, rowActions = null, groupActions = null, expandContent = null, onOpen = null, onSortChange = null } = options;

    const entityMap = {};
    for (const e of (schema.entities || [])) entityMap[e.name] = e;
    const entity = entityMap[entityName];
    if (!entity) throw new Error(`renderList: unknown entity "${entityName}"`);

    const fields = entity.fields || [];
    const computedDefs = entity.computed || [];
    const hasPictureField = fields.some(f => f.name === 'picture' && f.system === true);
    const titleField = firstTextField(entity);
    const splitNames = hasSplitNames(entity);
    function recordTitle(record) {
      if (splitNames) return composePersonName(record) || ('#' + record.id);
      return titleField ? (record[titleField.name] || ('#' + record.id)) : ('#' + record.id);
    }

    const container = document.createElement('div');
    container.className = 'sk-list';

    const summaryEl = document.createElement('div');
    summaryEl.className = 'sk-list-summary';
    container.appendChild(summaryEl);

    let allRecords = [];
    const refMaps = {};
    let query = '';
    let paintToken = 0;
    let shownCount = 50;
    let activeSortKey = defaultSort || (sorts && sorts[0] && sorts[0].key) || null;

    if (Array.isArray(searchFields) && searchFields.length > 0) {
      const searchInput = document.createElement('input');
      searchInput.type = 'search';
      searchInput.className = 'sk-list-search';
      searchInput.placeholder = searchPlaceholder || 'Search…';
      styleControl(searchInput);
      searchInput.addEventListener('input', () => {
        query = searchInput.value.trim().toLowerCase();
        shownCount = 50;
        paint();
      });
      container.appendChild(searchInput);
    }
    if (Array.isArray(sorts) && sorts.length > 1) {
      const mk = (tag, cls) => { const n = document.createElement(tag); n.className = cls; return n; };
      const sortOrders = sorts.map(e => [e.key, e.label]);
      const wrap = mk('div', 'sk-sort-control');
      const sortBtn = mk('button', 'sk-sort-button');
      sortBtn.type = 'button';
      const sortMenu = mk('div', 'sk-sort-menu');
      sortMenu.style.display = 'none';
      let menuOpen = false;
      const closeOnOutside = () => setMenu(false);
      function setMenu(open) {
        menuOpen = open;
        sortMenu.style.display = open ? 'block' : 'none';
        document.removeEventListener('click', closeOnOutside);
        if (open) document.addEventListener('click', closeOnOutside);
      }
      function renderSort() {
        const active = sortOrders.find(o => o[0] === activeSortKey) || sortOrders[0];
        sortBtn.textContent = `Sort by: ${active[1]} ▾`;
        sortMenu.innerHTML = '';
        for (const [key, label] of sortOrders) {
          const isActive = key === active[0];
          const opt = mk('button', 'sk-sort-option');
          opt.type = 'button';
          opt.textContent = isActive ? `✓ ${label}` : label;
          if (isActive) opt.classList.add('sk-sort-option--active');
          opt.addEventListener('click', () => {
            activeSortKey = key;
            if (onSortChange) { try { onSortChange(key); } catch (_) { /* hook must not break sorting */ } }
            shownCount = 50;
            setMenu(false);
            renderSort();
            paint();
          });
          sortMenu.appendChild(opt);
        }
      }
      sortBtn.addEventListener('click', () => setMenu(!menuOpen));
      wrap.addEventListener('click', (e) => e.stopPropagation());
      wrap.appendChild(sortBtn);
      wrap.appendChild(sortMenu);
      renderSort();
      container.appendChild(wrap);
    }
    const rowsHolder = document.createElement('div');
    rowsHolder.className = 'sk-list-rows';
    container.appendChild(rowsHolder);
    const footerHolder = document.createElement('div');
    container.appendChild(footerHolder);

    function matchesSearch(record) {
      if (!query) return true;
      const qDigits = query.replace(/\D/g, '');
      for (const f of searchFields || []) {
        const v = record[f];
        if (v === undefined || v === null) continue;
        if (String(v).toLowerCase().includes(query)) return true;
        if (qDigits && String(v).replace(/\D/g, '').includes(qDigits)) return true;
      }
      // Split-name records also match on the composed name, so typing a
      // full 'First Last' finds the person, not just a single part.
      if (splitNames) {
        const composed = composePersonName(record);
        if (composed && composed.toLowerCase().includes(query)) return true;
      }
      return false;
    }

    async function refresh() {
      let records;
      try {
        records = await db[entityName].list(filter);
      } catch (err) {
        const errEl = document.createElement('p');
        errEl.className = 'sk-field-error';
        errEl.textContent = `Error loading records: ${err}`;
        rowsHolder.innerHTML = '';
        rowsHolder.appendChild(errEl);
        return;
      }

      allRecords = records;
      for (const field of fields) {
        if (field.type !== 'ref') continue;
        const map = new Map();
        refMaps[field.name] = map;
        try {
          const targetDef = entityMap[field.target];
          const labelDef = targetDef ? firstTextField(targetDef) : null;
          const rows = await db[field.target].list();
          for (const row of rows) {
            const label = labelDef ? row[labelDef.name] : '';
            map.set(String(row.id), label || `#${row.id}`);
          }
        } catch (err) {
          map.clear();
        }
      }
      await paint();
    }

    function updateSummary(enrichedRows) {
      if (!summary) { summaryEl.style.display = 'none'; return; }
      const content = summary(enrichedRows, { total: allRecords.length, filtered: enrichedRows.length !== allRecords.length });
      if (content === null || content === undefined || content === '') {
        summaryEl.style.display = 'none';
        summaryEl.textContent = '';
      } else if (typeof content === 'string') {
        summaryEl.style.display = '';
        summaryEl.textContent = content;
      } else if (Array.isArray(content)) {
        summaryEl.style.display = '';
        summaryEl.textContent = '';
        summaryEl.appendChild(statStrip(content));
      } else {
        summaryEl.style.display = '';
        summaryEl.textContent = '';
        summaryEl.appendChild(content);
      }
    }

    async function paint() {
      const token = ++paintToken;
      const visible = allRecords.filter(matchesSearch);
      rowsHolder.innerHTML = '';
      footerHolder.innerHTML = '';

      if (visible.length === 0) {
        updateSummary([]);
        const empty = document.createElement('p');
        empty.className = 'sk-list-empty';
        empty.textContent = allRecords.length === 0
          ? `No ${entity.title || entityName} records yet.`
          : 'No matches for your search.';
        rowsHolder.appendChild(empty);
        return;
      }

      let enriched = [];
      for (const rawRecord of visible) {
        if (token !== paintToken) return;
        try {
          enriched.push(await db[entityName].withComputed(rawRecord));
        } catch (_) {
          enriched.push(rawRecord);
        }
      }
      if (token !== paintToken) return;
      updateSummary(enriched);

      let comparator = null;
      if (Array.isArray(sorts) && sorts.length > 0) {
        const active = sorts.find(s => s.key === activeSortKey) || sorts[0];
        comparator = active.compare;
      } else if (sort) {
        comparator = sort;
      }
      // The standard row delete: confirm, remove, refresh. Shared by the
      // per-row Delete button and by grouped cards' per-line deletes.
      async function removeRecord(rec) {
        if (onRemove) return onRemove(rec, refresh);
        const title = recordTitle(rec);
        if (!confirm(`Delete "${title}"? This cannot be undone.`)) return false;
        try {
          await db[entityName].remove(rec.id);
          await refresh();
          return true;
        } catch (err) {
          const messages = Array.isArray(err) ? err.map(String) : [String(err)];
          const plain = messages.join(' ');
          alert(plain.startsWith('This ') ? plain : `Delete failed: ${plain}`);
          return false;
        }
      }

      const listHelpers = { refresh, remove: (rec) => removeRecord(rec) };

      let openExpansion = null;
      function closeExpansion() {
        if (openExpansion) { openExpansion.expEl.remove(); openExpansion = null; }
      }

      function buildRecordRow(record) {
          const row = document.createElement('div');
          row.className = 'sk-list-row';

          const inner = document.createElement('div');
          inner.className = 'sk-row-inner';

          if (renderItem) {
            // Custom renderer
            const result = renderItem(record);
            if (typeof result === 'string') {
              inner.innerHTML = result;
            } else if (result instanceof Node) {
              inner.appendChild(result);
            }
          } else {
            // Default renderer
            // Title from first text field
            if (titleField || splitNames) {
              const title = document.createElement('div');
              title.className = 'sk-row-title';
              title.textContent = recordTitle(record);
              inner.appendChild(title);
            }

            // All stored fields (skip the title field, skip system fields)
            const systemKeys = new Set(['id', 'createdAt', 'updatedAt', '_entityName']);
            for (const field of fields) {
              if (titleField && field.name === titleField.name) continue;
              if (splitNames && (field.name === 'firstName' || field.name === 'lastName')) continue;
              if (field.system) continue;
              const v = record[field.name];
              if (v === undefined || v === null || v === '') continue;
              let line;
              const display = field.type === 'ref' && refMaps[field.name] && refMaps[field.name].get(String(v));
              line = display ? fieldLine(field.name, 'text', display) : fieldLine(field.name, field.type, v);
              inner.appendChild(line);
            }

            // Computed fields
            for (const comp of computedDefs) {
              const v = record[comp.name];
              if (v === undefined || v === null) continue;
              // Computed money-like (name contains 'balance' or 'amount')
              const isMoney = /balance|amount/i.test(comp.name);
              const line = fieldLine(comp.name, isMoney ? 'money' : 'computed', v);
              inner.appendChild(line);
            }
          }

          // Tap target for editing
          if (expandContent) {
            row.addEventListener('click', () => {
              if (openExpansion && openExpansion.rowEl === row) { closeExpansion(); return; }
              closeExpansion();
              const expEl = document.createElement('div');
              expEl.className = 'sk-row-expansion';
              const content = expandContent(record, listHelpers);
              if (typeof content === 'string') expEl.textContent = content;
              else if (content) expEl.appendChild(content);
              if (onOpen) {
                const openBtn = document.createElement('button');
                openBtn.type = 'button';
                openBtn.className = 'sk-row-open';
                openBtn.textContent = 'Open';
                openBtn.addEventListener('click', (e) => { e.stopPropagation(); onOpen(record); });
                expEl.appendChild(openBtn);
              }
              expEl.addEventListener('click', (e) => e.stopPropagation());
              row.appendChild(expEl);
              openExpansion = { rowEl: row, expEl };
            });
          } else {
            row.addEventListener('click', () => {
              if (onEdit) onEdit(record);
            });
          }

          const chipText = (titleField || splitNames) ? initialsOf(recordTitle(record)) : '';
          if (hasPictureField) {
            // Entities declaring a system 'picture' field: a 40px disc leads
            // every row, the stored picture or else the title's initials.
            const disc = document.createElement('div');
            disc.className = 'sk-row-chip';
            disc.style.width = '40px';
            disc.style.height = '40px';
            disc.style.overflow = 'hidden';
            if (typeof record.picture === 'string' && record.picture.startsWith('data:image/')) {
              const img = document.createElement('img');
              img.className = 'sk-disc__img';
              img.alt = '';
              img.src = record.picture;
              img.style.width = '100%';
              img.style.height = '100%';
              img.style.objectFit = 'cover';
              disc.appendChild(img);
            } else {
              disc.textContent = chipText;
            }
            row.appendChild(disc);
          } else if (chipText) {
            const chip = document.createElement('div');
            chip.className = 'sk-row-chip';
            chip.textContent = chipText;
            row.appendChild(chip);
          }
          row.appendChild(inner);
          if (rowActions) row.appendChild(createMenuButton(() => rowActions(record, listHelpers)));
        return row;
      }

      function buildGroupRow(records) {
        const row = document.createElement('div');
        row.className = 'sk-list-row sk-list-group';
        const inner = document.createElement('div');
        inner.className = 'sk-row-inner';
        const helpers = {
          remove: (rec) => removeRecord(rec),
          edit: (rec) => { if (onEdit) onEdit(rec); },
        };
        const result = renderGroup(records, helpers);
        if (typeof result === 'string') {
          inner.innerHTML = result;
        } else if (result instanceof Node) {
          inner.appendChild(result);
        }
        row.appendChild(inner);
        if (groupActions) row.appendChild(createMenuButton(() => groupActions(records, listHelpers)));
        return row;
      }

      if (groupBy) {
        // Grouped rendering: records sharing a groupBy key become one card.
        // Ungrouped records (null key) keep the ordinary per-record row.
        const groups = [];
        const byKey = new Map();
        for (const record of enriched) {
          const key = groupBy(record);
          if (key === null || key === undefined) {
            groups.push({ key: null, records: [record] });
            continue;
          }
          const mapKey = typeof key + ':' + String(key);
          let g = byKey.get(mapKey);
          if (!g) { g = { key, records: [] }; byKey.set(mapKey, g); groups.push(g); }
          g.records.push(record);
        }
        for (const g of groups) {
          g.rep = groupRepresentative ? groupRepresentative(g.records, comparator) : g.records[g.records.length - 1];
        }
        if (comparator) {
          const decorated = groups.map((g, i) => ({ g, i }));
          decorated.sort((a, b) => comparator(a.g.rep, b.g.rep) || (a.i - b.i));
          decorated.forEach((d, idx) => { groups[idx] = d.g; });
        }
        const totalGroups = groups.length;
        const toRender = groups.slice(0, shownCount);
        for (const g of toRender) {
          const rowEl = g.key === null ? buildRecordRow(g.records[0]) : buildGroupRow(g.records);
          if (token !== paintToken) return; // a newer paint superseded this one
          rowsHolder.appendChild(rowEl);
        }
        if (token !== paintToken) return;
        footerHolder.innerHTML = '';
        if (totalGroups > toRender.length) {
          const count = document.createElement('p');
          count.className = 'sk-list-count';
          count.textContent = `Showing ${toRender.length} of ${totalGroups}`;
          const more = document.createElement('button');
          more.type = 'button';
          more.className = 'btn sk-list-more';
          more.textContent = 'Show More';
          more.addEventListener('click', () => { shownCount += 50; paint(); });
          footerHolder.appendChild(count);
          footerHolder.appendChild(more);
        }
        return;
      }

      if (comparator) enriched = [...enriched].sort(comparator);

      const total = enriched.length;
      const toRender = enriched.slice(0, shownCount);
      for (const record of toRender) {
        const rowEl = buildRecordRow(record);
        if (token !== paintToken) return; // a newer paint superseded this one
        rowsHolder.appendChild(rowEl);
      }
      if (token !== paintToken) return;
      footerHolder.innerHTML = '';
      if (total > toRender.length) {
        const count = document.createElement('p');
        count.className = 'sk-list-count';
        count.textContent = `Showing ${toRender.length} of ${total}`;
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'btn sk-list-more';
        more.textContent = 'Show More';
        more.addEventListener('click', () => { shownCount += 50; paint(); });
        footerHolder.appendChild(count);
        footerHolder.appendChild(more);
      }
    }

    // Trigger initial load
    refresh();

    // Expose refresh so callers can re-render after a save
    container.refresh = refresh;

    return container;
  }

  // One option per full-width row. options: [{ value, label }]. With `current`
  // given, the matching row is marked as the selection (aria-current + tick);
  // without it the rows are plain actions. Returns the list element; call
  // list.setCurrent(value) to move the selection from outside.
  function createOptionList({ options, current, onChoose, ariaLabel }) {
    const list = document.createElement('div');
    list.className = 'sk-option-list';
    list.setAttribute('role', 'group');
    if (ariaLabel) list.setAttribute('aria-label', ariaLabel);
    const hasSelection = current !== undefined;
    function mark(value) {
      for (const b of list.querySelectorAll('.sk-option')) {
        const on = hasSelection && b.dataset.value === String(value);
        b.classList.toggle('sk-option--current', on);
        if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      }
    }
    for (const o of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = hasSelection ? 'sk-option sk-option--select' : 'sk-option';
      b.dataset.value = String(o.value);
      b.textContent = o.label;
      b.addEventListener('click', () => { if (hasSelection) mark(o.value); if (onChoose) onChoose(o.value, o); });
      list.appendChild(b);
    }
    list.setCurrent = mark;
    mark(current);
    return list;
  }

  /**
   * renderBatchForm(schema, entityName, options) — add several records in one form.
   * Nothing is saved until the one Save; duplicates (inside the batch or already stored)
   * are named and block the Save; if a write fails part-way, the ones written are removed.
   *
   * @param {string} options.mode   — 'lines' (one name per line, name field only) or 'rows' (repeatable field rows)
   * @param {string} [options.noun] — plural lowercase word for messages, default entity title + 's'
   * @param {function} [options.onSaved]  — called with the array of new ids
   * @param {function} [options.onCancel]
   * @param {object|function} [options.stamp] — extra values merged into every record
   */
  function renderBatchForm(schema, entityName, options = {}) {
    const { mode = 'rows', onSaved = null, onCancel = null, stamp = null } = options;
    const entity = (schema.entities || []).find(e => e.name === entityName);
    if (!entity) throw new Error(`renderBatchForm: unknown entity "${entityName}"`);
    const title = entity.title || entityName;
    const noun = options.noun || (title.toLowerCase() + 's');
    const all = (entity.fields || []).filter(f => f.type !== undefined && !f.system && f.type !== 'ref' && f.type !== 'boolean');
    const split = hasSplitNames(entity);
    const nameField = split ? null : (all.find(f => f.name === 'name') || all.find(f => f.type === 'text' && f.required) || all[0]).name;
    const keyOf = (rec) => (split ? composePersonName(rec) : String(rec[nameField] ?? '')).trim().replace(/\s+/g, ' ').toLowerCase();
    const shownOf = (rec) => split ? composePersonName(rec) : String(rec[nameField] ?? '').trim().replace(/\s+/g, ' ');

    const form = document.createElement('form');
    form.className = 'sk-form sk-batch';
    form.noValidate = true;
    form.setAttribute('data-batch', entityName);

    const status = document.createElement('p');
    status.className = 'sk-batch-status';
    const problems = document.createElement('div');
    problems.className = 'sk-batch-problems';
    problems.setAttribute('role', 'alert');

    let area = null;
    const rows = []; // { box, controls }
    const rowsBox = document.createElement('div');

    function readRow(r) {
      const rec = {};
      for (const f of all) {
        const raw = String(r.controls[f.name].value ?? '').trim();
        if (raw === '') continue;
        if (f.type === 'number' || f.type === 'money') rec[f.name] = parseLooseNumber(raw);
        else rec[f.name] = raw;
      }
      return rec;
    }
    const rowTouched = (r) => all.some(f => String(r.controls[f.name].value ?? '').trim() !== '');
    function currentItems() {
      if (mode === 'lines') {
        return String(area.value).split(/\r?\n/).map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean)
          .map((s, i) => ({ rec: { [nameField]: s }, label: s, index: i + 1 }));
      }
      const out = [];
      rows.forEach((r, i) => { if (rowTouched(r)) out.push({ rec: readRow(r), index: i + 1, row: r }); });
      return out;
    }
    const dirty = () => (mode === 'lines' ? area.value.trim() !== '' : rows.some(rowTouched));
    function refreshStatus() {
      const n = currentItems().length;
      status.textContent = n === 0 ? 'Nothing added yet.' : `Not saved yet · ${n} ${n === 1 ? title.toLowerCase() : noun} waiting`;
      submitBtn.textContent = n > 1 ? `Save ${n} ${cap(noun)}` : `Save ${cap(noun)}`;
    }
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

    function addRow() {
      const box = document.createElement('div');
      box.className = 'sk-batch-row';
      const head = document.createElement('div');
      head.className = 'sk-batch-row__head';
      const h = document.createElement('strong');
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'btn-text';
      rm.textContent = 'Remove';
      head.append(h, rm);
      box.appendChild(head);
      const controls = {};
      for (const f of all) {
        const w = document.createElement('div');
        w.className = 'sk-field';
        w.setAttribute('data-field', f.name);
        const lab = document.createElement('label');
        lab.textContent = humanLabel(f.name);
        if (f.showOptional && !f.required) {
          const s = document.createElement('span');
          s.className = 'sk-label-suffix';
          s.textContent = ' (optional)';
          lab.appendChild(s);
        }
        let c;
        if (f.type === 'enum') {
          c = document.createElement('select');
          const b = document.createElement('option');
          b.value = ''; b.textContent = `— select ${humanLabel(f.name)} —`;
          c.appendChild(b);
          for (const v of (f.values || [])) { const o = document.createElement('option'); o.value = v; o.textContent = humanLabel(v); c.appendChild(o); }
        } else {
          c = document.createElement('input');
          c.type = f.type === 'phone' ? 'tel' : f.type === 'email' ? 'email' : f.type === 'date' ? 'date' : 'text';
          if (f.type === 'number' || f.type === 'money') c.setAttribute('inputmode', 'decimal');
        }
        styleControl(c);
        c.name = f.name;
        c.addEventListener('input', () => { problems.innerHTML = ''; refreshStatus(); });
        c.addEventListener('change', () => { refreshStatus(); });
        controls[f.name] = c;
        w.append(lab, c);
        box.appendChild(w);
      }
      const r = { box, controls, h, rm };
      rm.addEventListener('click', () => {
        if (rows.length <= 1) return;
        rows.splice(rows.indexOf(r), 1);
        box.remove(); renumber(); problems.innerHTML = ''; refreshStatus();
      });
      rows.push(r);
      rowsBox.appendChild(box);
      renumber();
      return r;
    }
    function renumber() {
      rows.forEach((r, i) => { r.h.textContent = `${title} ${i + 1}`; r.rm.hidden = rows.length <= 1; });
    }

    if (mode === 'lines') {
      const w = document.createElement('div');
      w.className = 'sk-field';
      w.setAttribute('data-field', nameField);
      const lab = document.createElement('label');
      lab.textContent = `${cap(noun)} (one per line)`;
      lab.htmlFor = `sk-batch-${entityName}`;
      area = document.createElement('textarea');
      area.id = `sk-batch-${entityName}`;
      area.rows = 7;
      area.name = nameField;
      styleControl(area);
      area.addEventListener('input', () => { problems.innerHTML = ''; refreshStatus(); });
      w.append(lab, area);
      form.appendChild(w);
    } else {
      form.appendChild(rowsBox);
    }
    form.append(problems, status);

    const btnRow = document.createElement('div');
    btnRow.className = 'sk-btn-row';
    const submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    styleButton(submitBtn, 'primary');
    btnRow.appendChild(submitBtn);
    if (mode === 'rows') {
      const more = document.createElement('button');
      more.type = 'button';
      more.textContent = 'Add Another';
      styleButton(more, 'secondary');
      more.addEventListener('click', () => { const r = addRow(); const first = Object.values(r.controls)[0]; if (first && first.focus) first.focus(); });
      btnRow.appendChild(more);
    }
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.textContent = 'Clear Form';
    styleButton(clearBtn, 'secondary');
    clearBtn.addEventListener('click', () => {
      if (mode === 'lines') area.value = '';
      else { rows.splice(0).forEach(r => r.box.remove()); addRow(); }
      problems.innerHTML = ''; refreshStatus();
    });
    btnRow.appendChild(clearBtn);
    if (onCancel) {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.textContent = 'Cancel';
      styleButton(cancelBtn, 'secondary');
      cancelBtn.addEventListener('click', () => onCancel());
      btnRow.appendChild(cancelBtn);
    }
    form.appendChild(btnRow);
    if (mode === 'rows') addRow();
    refreshStatus();
    registerDirtyCheck(() => form.isConnected && dirty());

    function showProblems(list) {
      problems.innerHTML = '';
      const ul = document.createElement('ul');
      ul.className = 'sk-field-error';
      for (const m of list) { const li = document.createElement('li'); li.textContent = m; ul.appendChild(li); }
      problems.appendChild(ul);
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const items = currentItems();
      const msgs = [];
      if (items.length === 0) { showProblems([`Add at least one ${title.toLowerCase()} first.`]); return; }
      // Field rules per row
      if (mode === 'rows') {
        for (const it of items) {
          for (const f of all) {
            const v = it.rec[f.name];
            const empty = v === undefined || v === '';
            const who = `${title} ${it.index}`;
            if (f.required && empty) { msgs.push(`${who}: ${humanLabel(f.name)} is required.`); continue; }
            if (empty) continue;
            if ((f.type === 'number' || f.type === 'money') && Number.isNaN(Number(v))) msgs.push(`${who}: ${humanLabel(f.name)} must be a number.`);
            if (f.type === 'enum' && !(f.values || []).includes(v)) msgs.push(`${who}: ${humanLabel(f.name)} is not a valid choice.`);
          }
        }
      }
      // Duplicates: inside the batch, then against what is already stored
      const seen = new Map();
      const stored = new Set((await db[entityName].list()).map(keyOf));
      const flagged = new Set();
      for (const it of items) {
        const k = keyOf(it.rec);
        if (!k) continue;
        if (seen.has(k) && !flagged.has(k + '|b')) { flagged.add(k + '|b'); msgs.push(`"${shownOf(it.rec)}" appears more than once in this list.`); }
        seen.set(k, true);
        if (stored.has(k) && !flagged.has(k + '|s')) { flagged.add(k + '|s'); msgs.push(`"${shownOf(it.rec)}" is already ${/^[aeiou]/i.test(title) ? 'an' : 'a'} ${title.toLowerCase()} here.`); }
      }
      if (msgs.length) { showProblems([...msgs, 'Nothing was saved. Fix or remove these first.']); return; }

      submitBtn.disabled = true;
      const written = [];
      try {
        for (const it of items) {
          const rec = { ...it.rec };
          const extra = typeof stamp === 'function' ? await stamp(rec) : stamp;
          if (extra && typeof extra === 'object') Object.assign(rec, extra);
          written.push(await db[entityName].add(rec));
        }
      } catch (failures) {
        for (const id of written) { try { await db[entityName].remove(id); } catch (_) {} }
        submitBtn.disabled = false;
        const list = Array.isArray(failures) ? failures : [String(failures)];
        showProblems([...list.map(displayBatch), 'Nothing was saved.']);
        return;
      }
      if (mode === 'lines') area.value = ''; else { rows.splice(0).forEach(r => r.box.remove()); addRow(); }
      refreshStatus();
      submitBtn.disabled = false;
      if (onSaved) onSaved(written);
    });
    function displayBatch(m) { return String(m).replace(/"(\w+)"/g, (_, n) => `"${humanLabel(n)}"`); }
    return form;
  }

  return { renderForm, renderBatchForm, renderList, createRefPicker, showActionMenu, createMenuButton, createOptionList };
}

// ---------------------------------------------------------------------------
// Private style helpers
// ---------------------------------------------------------------------------

function styleControl(el) {
  el.classList.add('sk-control');
}

function styleButton(el, variant) {
  if (variant === 'primary') el.classList.add('btn', 'btn-primary');
  else el.classList.add('btn');
}

/** Initials (first letters of first two words, uppercased) from a title value. */
function initialsOf(value) {
  if (typeof value !== 'string') return '';
  const words = value.trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map(w => w.charAt(0)).join('').toUpperCase();
}

/**
 * Build a label/value line element for a row.
 * Handles money (currency symbol + thousands) and date (YYYY-MM-DD) formatting.
 */
function fieldLine(name, type, value) {
  const line = document.createElement('div');
  line.className = 'sk-field-line';

  let display;
  if (type === 'money' || type === 'computed') {
    // For computed numeric values try to format as money if it looks like a number
    if (typeof value === 'number' || (typeof value === 'string' && !Number.isNaN(Number(value)))) {
      display = formatMoney(value);
    } else {
      display = String(value);
    }
  } else if (type === 'date' || value instanceof Date) {
    display = formatDate(value);
  } else {
    display = String(value);
  }

  line.innerHTML = `<span style="font-weight:600">${humanLabel(name)}:</span> ${display}`;
  return line;
}
