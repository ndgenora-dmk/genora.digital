// GENORA DIGITAL — UI Kit: toast, modal, drawer, data table, state helper
import { escapeHtml, debounce, fmtNumber } from './utils.js';
import { icon } from './icons.js';

// ---------------------------------------------------------------------------
// TOAST
// ---------------------------------------------------------------------------
export function toast(title, desc = '', type = 'info', timeout = 4200) {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `
    <div style="flex:1;min-width:0">
      <div class="t-title">${escapeHtml(title)}</div>
      ${desc ? `<div class="t-desc">${escapeHtml(desc)}</div>` : ''}
    </div>
    <button class="t-close" aria-label="Tutup">&times;</button>`;
  const close = () => { el.style.opacity = '0'; el.style.transform = 'translateX(20px)'; setTimeout(() => el.remove(), 200); };
  el.querySelector('.t-close').addEventListener('click', close);
  root.appendChild(el);
  if (timeout) setTimeout(close, timeout);
}

// ---------------------------------------------------------------------------
// MODAL
// ---------------------------------------------------------------------------
export function modal({ title, body, footer = '', size = '', onOpen, onClose } = {}) {
  const root = document.getElementById('modal-root');
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-card ${size}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="modal-head">
        <h3>${escapeHtml(title)}</h3>
        <button class="modal-close" aria-label="Tutup">&times;</button>
      </div>
      <div class="modal-body">${body}</div>
      ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
    </div>`;
  const close = () => {
    overlay.remove();
    if (onClose) onClose();
  };
  overlay.querySelector('.modal-close').addEventListener('click', close);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
  root.appendChild(overlay);
  if (onOpen) onOpen(overlay, close);
  hydrateIconsIn(overlay);
  return { overlay, close };
}

export function confirmDialog(title, message, { confirmText = 'Ya, Lanjutkan', danger = false } = {}) {
  return new Promise((resolve) => {
    const m = modal({
      title,
      body: `<p style="font-size:14px;color:var(--text-700)">${escapeHtml(message)}</p>`,
      size: 'slim',
      footer: `
        <button class="btn btn-ghost" data-act="cancel">Batal</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${escapeHtml(confirmText)}</button>`,
      onClose: () => resolve(false),
    });
    m.overlay.querySelector('[data-act="cancel"]').addEventListener('click', () => { resolve(false); m.close(); });
    m.overlay.querySelector('[data-act="ok"]').addEventListener('click', () => { resolve(true); m.close(); });
  });
}

// ---------------------------------------------------------------------------
// DRAWER (panel detail)
// ---------------------------------------------------------------------------
export function drawer({ title, body, footer = '', onClose } = {}) {
  const root = document.getElementById('drawer-root');
  const overlay = document.createElement('div');
  overlay.className = 'drawer-overlay';
  const card = document.createElement('div');
  card.className = 'drawer-card';
  card.innerHTML = `
    <div class="drawer-head">
      <h3>${escapeHtml(title)}</h3>
      <button class="modal-close" aria-label="Tutup">&times;</button>
    </div>
    <div class="drawer-body">${body}</div>
    ${footer ? `<div class="drawer-foot">${footer}</div>` : ''}`;
  const close = () => { overlay.remove(); card.remove(); if (onClose) onClose(); };
  overlay.addEventListener('click', close);
  card.querySelector('.modal-close').addEventListener('click', close);
  root.appendChild(overlay);
  root.appendChild(card);
  hydrateIconsIn(card);
  return { card, close };
}

// ---------------------------------------------------------------------------
// STATE HELPERS
// ---------------------------------------------------------------------------
export function pageHeader(title, subtitle = '', actionsHtml = '') {
  return `
    <div class="page-header">
      <div>
        <h2>${escapeHtml(title)}</h2>
        ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
      </div>
      ${actionsHtml ? `<div class="header-actions">${actionsHtml}</div>` : ''}
    </div>`;
}

export function stateBox(message, title = 'Belum ada data', iconName = 'file') {
  return `
    <div class="state-box">
      <div class="empty-ico">${icon(iconName)}</div>
      <h4>${escapeHtml(title)}</h4>
      <p>${escapeHtml(message)}</p>
    </div>`;
}

export function errorBox(err) {
  return `
    <div class="card">
      <div class="state-box">
        <div class="empty-ico" style="color:var(--danger)">${icon('alert')}</div>
        <h4>Terjadi Kesalahan</h4>
        <p>${escapeHtml(String(err?.message ?? err))}</p>
        <button class="btn btn-outline" onclick="location.reload()">${icon('refresh')} Muat Ulang</button>
      </div>
    </div>`;
}

export function skeletonRows(n = 6, cols = 5) {
  let rows = '';
  for (let i = 0; i < n; i++) {
    let cells = '';
    for (let c = 0; c < cols; c++) cells += `<td><div class="skeleton" style="height:14px;width:${60 + ((i * 13 + c * 17) % 40)}%"></div></td>`;
    rows += `<tr>${cells}</tr>`;
  }
  return `<div class="table-wrap"><table class="data-table"><tbody>${rows}</tbody></table></div>`;
}

export function loadingBlock(label = 'Memuat data…') {
  return `<div class="state-box"><div class="spinner spinner-lg" style="margin:0 auto 12px"></div><p>${escapeHtml(label)}</p></div>`;
}

export function progressBar(value, cls = '') {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return `
    <div class="progress-flex">
      <div class="progress-track"><div class="progress-fill ${cls}" style="width:${v}%"></div></div>
      <span class="progress-num">${v}%</span>
    </div>`;
}

// ---------------------------------------------------------------------------
// DATA TABLE: search + filter + sort + pagination
// ---------------------------------------------------------------------------
export function dataTable(container, opts) {
  const {
    columns,          // [{ key, label, render?, thStyle? }]
    fetchData,        // async ({page, pageSize, search, filters, sort}) => {rows, total}
    filters = [],     // [{ key, label, options:[{value,label}], value }]
    searchPlaceholder = 'Cari…',
    pageSize = 10,
    emptyMessage = 'Belum ada data yang cocok.',
    emptyIcon = 'file',
    rowActions,       // (row) => html | null
    onRowClick,       // (row) => void
  } = opts;

  const state = { page: 1, search: '', filters: {}, loading: false };
  let rows = [];
  let total = 0;
  const searchKeys = opts.searchKeys ?? [];

  const html = `
    <div class="toolbar">
      <div class="search-box">
        ${icon('search')}
        <input type="search" placeholder="${escapeHtml(searchPlaceholder)}" aria-label="Pencarian"/>
      </div>
      ${filters.map((f) => `
        <select data-filter="${escapeHtml(f.key)}" aria-label="${escapeHtml(f.label)}">
          <option value="">${escapeHtml(f.label)}: Semua</option>
          ${f.options.map((o) => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('')}
        </select>`).join('')}
      <span class="tb-count"></span>
    </div>
    <div class="table-zone"></div>
    <div class="pagination">
      <span class="pg-info"></span>
      <button class="pg-prev">‹</button>
      <span class="pg-pages"></span>
      <button class="pg-next">›</button>
    </div>`;

  container.innerHTML = html;
  const $zone = container.querySelector('.table-zone');
  const $search = container.querySelector('.search-box input');
  const $count = container.querySelector('.tb-count');
  const $pgInfo = container.querySelector('.pg-info');
  const $pages = container.querySelector('.pg-pages');

  function renderRows() {
    if (!rows.length) {
      $zone.innerHTML = `<div class="table-wrap"><div class="table-empty">
        <div class="empty-ico">${icon(emptyIcon)}</div>
        <p>${escapeHtml(emptyMessage)}</p></div></div>`;
      return;
    }
    const head = columns.map((c) => `<th style="${c.thStyle ?? ''}">${escapeHtml(c.label)}</th>`).join('') +
      (rowActions ? '<th style="text-align:right">Aksi</th>' : '');
    const body = rows.map((r, idx) => {
      const cells = columns.map((c) => {
        const val = c.render ? c.render(r) : escapeHtml(r[c.key] ?? '—');
        return `<td class="${c.tdClass ?? ''}">${val}</td>`;
      }).join('');
      const actions = rowActions ? `<td><div class="row-actions">${rowActions(r) ?? ''}</div></td>` : '';
      return `<tr data-idx="${idx}" ${onRowClick ? 'style="cursor:pointer"' : ''}>${cells}${actions}</tr>`;
    }).join('');
    $zone.innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;

    if (onRowClick) {
      $zone.querySelectorAll('tbody tr').forEach((tr) => {
        tr.addEventListener('click', (e) => {
          if (e.target.closest('button, a, input, select, .row-actions')) return;
          onRowClick(rows[Number(tr.dataset.idx)]);
        });
      });
    }
  }

  function renderPagination() {
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    $pgInfo.textContent = total ? `${fmtNumber(total)} data` : '';
    $pages.innerHTML = '';
    const window = 2;
    let start = Math.max(1, state.page - window);
    const end = Math.min(pageCount, start + window * 2);
    if (end - start < window * 2) start = Math.max(1, end - window * 2);
    for (let p = start; p <= end; p++) {
      const b = document.createElement('button');
      b.textContent = p;
      if (p === state.page) b.classList.add('active');
      b.addEventListener('click', () => { state.page = p; load(); });
      $pages.appendChild(b);
    }
    container.querySelector('.pg-prev').disabled = state.page <= 1;
    container.querySelector('.pg-next').disabled = state.page >= pageCount;
  }

  async function load() {
    state.loading = true;
    $zone.innerHTML = skeletonRows(5, columns.length);
    try {
      const res = await fetchData({
        page: state.page, pageSize, search: state.search, filters: state.filters,
      });
      rows = res.rows ?? [];
      total = res.total ?? rows.length;
      renderRows();
    } catch (err) {
      $zone.innerHTML = `<div class="table-wrap"><div class="table-empty">
        <div class="empty-ico" style="color:var(--danger)">${icon('alert')}</div>
        <p>${escapeHtml(String(err?.message ?? err))}</p></div></div>`;
    } finally {
      state.loading = false;
      renderPagination();
    }
  }

  $search.addEventListener('input', debounce(() => {
    state.search = $search.value.trim();
    state.page = 1;
    load();
  }, 350));

  container.querySelectorAll('[data-filter]').forEach((sel) => {
    sel.addEventListener('change', () => {
      state.filters[sel.dataset.filter] = sel.value;
      state.page = 1;
      load();
    });
  });
  container.querySelector('.pg-prev').addEventListener('click', () => { if (state.page > 1) { state.page--; load(); } });
  container.querySelector('.pg-next').addEventListener('click', () => {
    if (state.page < Math.ceil(total / pageSize)) { state.page++; load(); }
  });

  load();

  return { reload: load, getState: () => state, setRows: (r, t) => { rows = r; total = t; renderRows(); renderPagination(); } };
}

// ---------------------------------------------------------------------------
// Detail list sederhana (key: value)
// ---------------------------------------------------------------------------
export function kvList(pairs) {
  return `<dl class="kv">${pairs.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${v ?? '—'}</dd>`).join('')}</dl>`;
}

export function hydrateIconsIn(root) {
  root.querySelectorAll('i[data-icon]').forEach((el) => {
    const name = el.getAttribute('data-icon');
    el.outerHTML = icon(name);
  });
}
