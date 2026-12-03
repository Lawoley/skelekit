/**
 * kit/record-picture.js — a record's picture: disc, pencil badge, menu, full view.
 *
 * export: createRecordPicture({ name, picture = null, onCommit = null })
 *   → { el, getValue, isDirty }
 *
 * With onCommit (record-page mode) a change or removal awaits
 * onCommit(newPictureOrNull) and only then updates the component.
 * Without it (form mode) changes are staged; getValue() returns the staged
 * picture (or null) and isDirty() reports a difference from the initial one.
 * Mirrors the owner-picture pattern in kit/profile.js, limits included.
 */

const MAX_PICTURE_LENGTH = 150000;

const PERSON_SVG = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">'
  + '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8z"/></svg>';
const PENCIL_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>';

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function initialsOf(name) {
  return String(name || '').split(/\s+/).filter(Boolean).slice(0, 2)
    .map(w => w.charAt(0).toUpperCase()).join('');
}

function validPicture(v) {
  return typeof v === 'string' && v.startsWith('data:image/') ? v : null;
}

async function processPictureFile(file) {
  let original = '';
  try {
    original = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(file);
    });
  } catch (_) { return ''; }
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('image'));
      i.src = original;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return original;
    const scale = Math.min(1, 256 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return original;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let url = canvas.toDataURL('image/png');
    if (url.length > MAX_PICTURE_LENGTH) url = canvas.toDataURL('image/jpeg', 0.85);
    return (typeof url === 'string' && url.startsWith('data:image/')) ? url : original;
  } catch (_) { return original; }
}

function checkPicture(url) {
  if (typeof url !== 'string' || !url.startsWith('data:image/')) return 'That file is not an image.';
  if (url.length > MAX_PICTURE_LENGTH) return 'That image is too large to keep in this book. Try a smaller one.';
  return '';
}

export function createRecordPicture({ name, picture = null, onCommit = null } = {}) {
  const initial = validPicture(picture);
  let current = initial;
  let menu = null;

  const root = el('div', 'sk-profile-picture');
  const wrap = el('div', 'sk-record-picture');
  wrap.style.position = 'relative';
  wrap.style.display = 'inline-block';
  const errorLine = el('p', 'sk-logo-error');
  errorLine.hidden = true;
  root.appendChild(wrap);
  root.appendChild(errorLine);

  function showError(msg) { errorLine.textContent = msg; errorLine.hidden = false; }
  function clearError() { errorLine.textContent = ''; errorLine.hidden = true; }
  function clampPictureMenu(menu) {
    const r = menu.getBoundingClientRect();
    if (!r.width) return;
    const M = 8;
    let dx = 0, dy = 0;
    if (r.left < M) dx = M - r.left; else if (r.right > window.innerWidth - M) dx = (window.innerWidth - M) - r.right;
    if (r.top < M) dy = M - r.top; else if (r.bottom > window.innerHeight - M) dy = (window.innerHeight - M) - r.bottom;
    if (dx || dy) menu.style.transform = 'translate(' + dx + 'px, ' + dy + 'px)';
  }
  function closeMenu() { if (menu) { menu.remove(); menu = null; } }

  async function commit(next) {
    if (onCommit) {
      try { await onCommit(next); }
      catch (err) {
        showError(err && err.message ? err.message : 'The picture could not be saved.');
        return;
      }
    }
    current = next;
    clearError();
    render();
  }

  function chooseFile() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.className = 'sk-logo-file';
    input.style.position = 'absolute';
    input.style.opacity = '0';
    input.style.width = '1px';
    input.style.height = '1px';
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.remove();
      if (!file) return;
      const url = await processPictureFile(file);
      const err = checkPicture(url);
      if (err) { showError(err); return; }
      await commit(url);
    });
    wrap.appendChild(input);
    input.click();
  }

  function render() {
    closeMenu();
    wrap.textContent = '';
    const disc = el('div', 'sk-profile-disc');
    const initials = initialsOf(name);
    if (current) {
      const im = el('img', 'sk-disc__img');
      im.src = current;
      im.alt = '';
      disc.appendChild(im);
      disc.addEventListener('click', () => {
        if (!current) return;
        const viewer = el('div', 'sk-picture-viewer');
        const big = document.createElement('img');
        big.src = current;
        big.alt = '';
        viewer.appendChild(big);
        viewer.addEventListener('click', () => viewer.remove());
        document.body.appendChild(viewer);
      });
    } else if (initials) disc.textContent = initials;
    else disc.innerHTML = PERSON_SVG;
    wrap.appendChild(disc);

    const pencil = el('button', 'sk-picture-edit');
    pencil.type = 'button';
    pencil.setAttribute('aria-label', 'Picture options');
    pencil.innerHTML = PENCIL_SVG;
    pencil.addEventListener('click', () => {
      if (menu) { closeMenu(); return; }
      menu = el('div', 'sk-picture-menu');
      const option = (label, fn) => {
        const b = el('button', null, label);
        b.type = 'button';
        b.addEventListener('click', () => { closeMenu(); fn(); });
        menu.appendChild(b);
      };
      if (current) {
        option('Change Picture', chooseFile);
        option('Remove Picture', () => { commit(null); });
      } else {
        option('Add Picture', chooseFile);
      }
      wrap.appendChild(menu);
      clampPictureMenu(menu);
    });
    wrap.appendChild(pencil);
  }

  render();

  return {
    el: root,
    getValue: () => current,
    isDirty: () => current !== initial,
  };
}
