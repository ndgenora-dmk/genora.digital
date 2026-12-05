// GENORA DIGITAL — Utilitas umum & pemetaan label/status
export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

export function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

export function timeAgo(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'baru saja';
  if (m < 60) return `${m} mnt lalu`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} jam lalu`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} hari lalu`;
  return fmtDate(iso);
}

export function fmtNumber(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '0';
  return Number(n).toLocaleString('id-ID');
}

export function fmtTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return (v / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' jt';
  if (v >= 1_000) return (v / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' rb';
  return fmtNumber(v);
}

export function fmtUsd(n) {
  const v = Number(n) || 0;
  if (v > 0 && v < 0.01) return '$' + v.toFixed(6);
  return '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtDuration(ms) {
  const v = Number(ms) || 0;
  if (v < 1000) return `${v} ms`;
  const s = v / 1000;
  if (s < 60) return `${s.toLocaleString('id-ID', { maximumFractionDigits: 1 })} dtk`;
  const m = Math.floor(s / 60);
  return `${m} mnt ${Math.round(s % 60)} dtk`;
}

export function debounce(fn, wait = 350) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

export function initials(name) {
  return String(name ?? '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
}

export function truncate(s, n = 120) {
  const str = String(s ?? '');
  return str.length > n ? str.slice(0, n) + '…' : str;
}

export function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2);
}

// ---------------------------------------------------------------------------
// Pemetaan status -> label Indonesia + kelas badge
// ---------------------------------------------------------------------------
export const TASK_STATUS = {
  queued: { label: 'Dalam Antrian', cls: 'b-gray' },
  in_progress: { label: 'Dikerjakan', cls: 'b-blue' },
  awaiting_review: { label: 'Menunggu Persetujuan', cls: 'b-orange' },
  completed: { label: 'Selesai', cls: 'b-green' },
  failed: { label: 'Gagal', cls: 'b-red' },
  cancelled: { label: 'Dibatalkan', cls: 'b-gray' },
};

export const TASK_PRIORITY = {
  low: { label: 'Rendah', cls: 'b-gray' },
  medium: { label: 'Sedang', cls: 'b-blue' },
  high: { label: 'Tinggi', cls: 'b-orange' },
  urgent: { label: 'Mendesak', cls: 'b-red' },
};

export const APPROVAL_TYPE_LABELS = {
  product_publishing: 'Publikasi Produk',
  marketing_campaign: 'Kampanye Marketing',
  advertising_budget: 'Anggaran Iklan',
  product_pricing: 'Penetapan Harga',
  customer_refund: 'Refund Pelanggan',
  marketplace_publishing: 'Publikasi Marketplace',
};

export const APPROVAL_STATUS = {
  pending: { label: 'Menunggu', cls: 'b-orange' },
  revision_requested: { label: 'Revisi Diminta', cls: 'b-yellow' },
  approved: { label: 'Disetujui', cls: 'b-green' },
  rejected: { label: 'Ditolak', cls: 'b-red' },
  expired: { label: 'Kedaluwarsa', cls: 'b-gray' },
  cancelled: { label: 'Dibatalkan', cls: 'b-gray' },
};

export const RISK_LEVEL = {
  low: { label: 'Risiko Rendah', cls: 'b-blue' },
  medium: { label: 'Risiko Sedang', cls: 'b-orange' },
  high: { label: 'Risiko Tinggi', cls: 'b-red' },
};

export const ROLE_LABELS = {
  owner: 'Owner / CEO',
  admin: 'Administrator',
  ops_manager: 'Operations Manager',
  dept_manager: 'Department Manager',
  viewer: 'Viewer',
};

export const AI_STATUS = {
  active: { label: 'Aktif', cls: 'b-green' },
  inactive: { label: 'Nonaktif', cls: 'b-gray' },
  on_leave: { label: 'Cuti', cls: 'b-yellow' },
};

export function badge(map, value) {
  const def = map[value] ?? { label: value ?? '—', cls: 'b-gray' };
  return `<span class="badge ${def.cls}">${escapeHtml(def.label)}</span>`;
}

export function providerChip(provider, model) {
  const cls = provider === 'openai' ? 'b-green' : 'b-blue';
  return `<span class="badge ${cls}">${escapeHtml(provider ?? '—')}</span> <span class="muted small">${escapeHtml(model ?? '')}</span>`;
}
