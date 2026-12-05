// GENORA DIGITAL — Modul: Order & Production Pipeline
// Perusahaan berjalan seperti bisnis sungguhan: pesanan pelanggan masuk ->
// riset pasar -> blueprint -> produksi -> desain -> QA -> persetujuan CEO ->
// publikasi -> pemasaran -> serah terima. Semua tahap dikerjakan pegawai AI
// yang tepat secara otomatis (engine di database, eksekusi di backend).
import { dbList, dbInsert, rpc } from '../core/api.js';
import { store } from '../core/store.js';
import { can } from '../core/rbac.js';
import { pageHeader, modal, toast, stateBox, loadingBlock, dataTable } from '../lib/ui.js';
import { escapeHtml, fmtDateTime, fmtNumber, truncate, badge } from '../lib/utils.js';
import { icon } from '../lib/icons.js';

const ORDER_STATUS = {
  received:          { label: 'Pesanan Masuk',       cls: 'b-gray' },
  in_production:     { label: 'Dalam Produksi',      cls: 'b-blue' },
  in_qa:             { label: 'Pemeriksaan Mutu',    cls: 'b-purple' },
  awaiting_approval: { label: 'Menunggu Persetujuan', cls: 'b-orange' },
  in_launch:         { label: 'Publikasi',           cls: 'b-navy' },
  in_marketing:      { label: 'Pemasaran',           cls: 'b-orange' },
  fulfillment:       { label: 'Serah Terima',        cls: 'b-blue' },
  completed:         { label: 'Selesai',             cls: 'b-green' },
  cancelled:         { label: 'Dibatalkan',          cls: 'b-red' },
};

const STAGE_META = {
  research:    { label: 'Riset Pasar',       icon: 'search' },
  blueprint:   { label: 'Blueprint Produk',  icon: 'file' },
  production:  { label: 'Produksi Konten',   icon: 'tasks' },
  design:      { label: 'Desain Visual',     icon: 'edit' },
  qa:          { label: 'Pemeriksaan Mutu',  icon: 'check' },
  approval:    { label: 'Persetujuan CEO',   icon: 'approval' },
  publishing:  { label: 'Publikasi',         icon: 'external' },
  marketing:   { label: 'Pemasaran',         icon: 'zap' },
  fulfillment: { label: 'Serah Terima',      icon: 'download' },
};

const STAGE_STATUS = {
  pending:     { label: 'Menunggu',    cls: 'b-gray' },
  in_progress: { label: 'Berjalan',    cls: 'b-blue' },
  done:        { label: 'Selesai',     cls: 'b-green' },
  failed:      { label: 'Bermasalah',  cls: 'b-red' },
  skipped:     { label: 'Dilewati',    cls: 'b-gray' },
};

const PRODUCT_TYPE = {
  ebook: 'E-book', article_pack: 'Paket Artikel', design_pack: 'Paket Desain',
  online_course: 'Kursus Online', template_pack: 'Paket Template', other: 'Lainnya',
};

const ORDER_SOURCE = { direct: 'Langsung', website: 'Website', marketplace: 'Marketplace', partnership: 'Partner' };

const TASK_STATUS_MINI = {
  queued: { label: 'Antre', cls: 'b-gray' }, in_progress: { label: 'Dikerjakan', cls: 'b-blue' },
  awaiting_review: { label: 'Menunggu Review', cls: 'b-orange' }, completed: { label: 'Selesai', cls: 'b-green' },
  failed: { label: 'Gagal', cls: 'b-red' }, cancelled: { label: 'Dibatalkan', cls: 'b-gray' },
};

function rupiah(v) { return 'Rp ' + fmtNumber(Number(v ?? 0)); }
function canManageOrder(role) { return can.orgWrite(role); }

// ---------------------------------------------------------------------------
// HALAMAN: daftar pesanan + katalog produk
// ---------------------------------------------------------------------------
export async function render(root, params = {}) {
  if (params.id) return renderOrderPage(root, params.id);

  const role = store.profile?.role;
  const manage = canManageOrder(role);

  root.innerHTML = `
    ${pageHeader('Order & Production Pipeline',
      manage
        ? 'Masukkan pesanan pelanggan — seluruh tahap produksi hingga pemasaran dikerjakan otomatis oleh tim AI dan berhenti di gerbang persetujuan Anda.'
        : 'Pantau perjalanan pesanan dari pemesanan, produksi, hingga pemasaran produk. Pembuatan pesanan hanya oleh Owner/Admin/Ops Manager.',
      manage ? `<button class="btn btn-primary" id="btn-new-order">${icon('plus')} Pesanan Baru</button>` : '')}
    <div id="pipe-stats" class="mb">${loadingBlock('Memuat status pipeline…')}</div>
    <div class="card">
      <div class="card-title">Daftar Pesanan</div>
      <div class="card-sub">Setiap pesanan otomatis melewati 9 tahap; klik baris untuk melihat detail tahapan</div>
      <div id="orders-table" class="mt"></div>
    </div>
    <div class="card mt">
      <div class="flex-between">
        <div>
          <div class="card-title">Katalog Produk Terbit</div>
          <div class="card-sub" style="margin-bottom:0">Produk yang lahir dari pipeline dan sudah dipublikasikan</div>
        </div>
      </div>
      <div id="products-list" class="mt"></div>
    </div>`;

  document.getElementById('btn-new-order')?.addEventListener('click', () => openNewOrderModal(() => render(root)));
  loadStats(document.getElementById('pipe-stats'));
  loadOrdersTable(document.getElementById('orders-table'));
  loadProducts(document.getElementById('products-list'));
}

async function loadStats(el) {
  if (!el) return;
  let st = null;
  let err = null;
  try { st = await rpc('rpc_pipeline_status'); } catch (e) { err = e; }
  if (!el.isConnected) return;
  if (err || !st) {
    el.innerHTML = `<div class="card">${stateBox('RPC rpc_pipeline_status belum tersedia. Jalankan migrasi 006_business_pipeline.sql di Supabase SQL Editor untuk mengaktifkan pipeline bisnis.', 'Migrasi 006 belum dijalankan', 'alert')}</div>`;
    return;
  }
  const chip = (label, value, cls = 'b-gray') =>
    `<span class="badge ${cls}" style="font-size:12.5px;padding:6px 10px">${escapeHtml(label)}: <strong>${fmtNumber(value ?? 0)}</strong></span>`;
  el.innerHTML = `
    <div class="card">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        ${chip('Pesanan aktif', st.orders_active, 'b-blue')}
        ${chip('Menunggu persetujuan', st.awaiting_approval, st.awaiting_approval ? 'b-orange' : 'b-gray')}
        ${chip('Selesai end-to-end', st.orders_completed, 'b-green')}
        ${chip('Produk terbit', st.products_published, 'b-purple')}
        ${chip('Siap terbit', st.products_in_launch, 'b-navy')}
        ${st.orders_cancelled ? chip('Dibatalkan', st.orders_cancelled, 'b-red') : ''}
      </div>
      ${stageFunnelHtml(st.stage_in_progress)}
    </div>`;
}

function stageFunnelHtml(stageMap) {
  const entries = Object.entries(stageMap ?? {});
  if (!entries.length) {
    return '<div class="muted small mt">Tidak ada tahap yang sedang berjalan — semua pesanan sedang menunggu eksekusi berikutnya atau selesai.</div>';
  }
  return `<div class="mt" style="display:flex;gap:8px;flex-wrap:wrap">
    ${entries.map(([s, n]) => `
      <span class="chip" style="display:inline-flex;align-items:center;gap:6px">
        ${icon(STAGE_META[s]?.icon ?? 'clock', '', 14)} ${escapeHtml(STAGE_META[s]?.label ?? s)}
        <strong>${fmtNumber(n)}</strong>
      </span>`).join('')}
  </div>`;
}

async function loadOrdersTable(el) {
  dataTable(el, {
    columns: [
      { key: 'order_number', label: 'Nomor', render: (r) => `<code class="inline">${escapeHtml(r.order_number)}</code>
        <div class="muted small">${escapeHtml(ORDER_SOURCE[r.source] ?? r.source)}</div>` },
      { key: 'product_title', label: 'Produk', tdClass: 't-main', render: (r) => `
        <div>${escapeHtml(truncate(r.product_title, 44))}</div>
        <div class="muted small">${escapeHtml(r.customer_name)} · ${escapeHtml(PRODUCT_TYPE[r.product_type] ?? r.product_type)}</div>` },
      { key: 'agreed_price', label: 'Nilai', render: (r) => `<span class="small">${escapeHtml(rupiah(r.agreed_price))}</span>` },
      { key: 'status', label: 'Status', render: (r) => badge(ORDER_STATUS, r.status) },
      { key: 'created_at', label: 'Masuk', render: (r) => `<span class="muted small">${fmtDateTime(r.created_at)}</span>` },
    ],
    searchPlaceholder: 'Cari pesanan / produk / pelanggan…',
    emptyMessage: 'Belum ada pesanan. Buat "Pesanan Baru" — tim AI akan langsung mengerjakannya dari riset pasar hingga pemasaran.',
    emptyIcon: 'tasks',
    pageSize: 10,
    filters: [
      { key: 'status', label: 'Status', options: Object.entries(ORDER_STATUS).map(([v, d]) => ({ value: v, label: d.label })) },
      { key: 'type', label: 'Tipe', options: Object.entries(PRODUCT_TYPE).map(([v, l]) => ({ value: v, label: l })) },
    ],
    rowActions: (r) => `<a class="btn btn-xs btn-outline" href="#/orders/${r.id}">${icon('eye')} Detail</a>`,
    onRowClick: (r) => { location.hash = `#/orders/${r.id}`; },
    fetchData: async ({ page, pageSize, search, filters }) => {
      const q = { count: true, order: ['created_at', false], limit: pageSize, offset: (page - 1) * pageSize };
      const eq = {};
      if (filters.status) eq.status = filters.status;
      if (filters.type) eq.product_type = filters.type;
      if (Object.keys(eq).length) q.eq = eq;
      if (search) q.or = [`order_number.ilike.%${search}%`, `product_title.ilike.%${search}%`, `customer_name.ilike.%${search}%`].join(',');
      return dbList('sales_orders', q);
    },
  });
}

async function loadProducts(el) {
  let rows = [];
  let err = null;
  try {
    rows = (await dbList('products', { select: '*', order: ['created_at', false], limit: 8 })).rows;
  } catch (e) { err = e; }
  if (!el.isConnected) return;
  if (err) { el.innerHTML = stateBox(String(err.message ?? err), 'Gagal memuat katalog', 'alert'); return; }
  if (!rows.length) {
    el.innerHTML = stateBox('Belum ada produk. Produk otomatis masuk katalog ketika CEO menyetujui publikasi pada pipeline pesanan.', 'Katalog kosong', 'file');
    return;
  }
  el.innerHTML = `<div class="grid grid-cols-2">
    ${rows.map((p) => `
      <div class="card pad-sm">
        <div class="flex-between">
          <div style="min-width:0">
            <div style="font-weight:600">${escapeHtml(truncate(p.name, 60))}</div>
            <div class="muted small"><code class="inline">${escapeHtml(p.product_code)}</code> · ${escapeHtml(PRODUCT_TYPE[p.product_type] ?? p.product_type)} · ${escapeHtml(rupiah(p.price))}</div>
          </div>
          ${badge({ in_launch: { label: 'Siap Terbit', cls: 'b-navy' }, published: { label: 'Terbit', cls: 'b-green' }, archived: { label: 'Diarsipkan', cls: 'b-gray' } }, p.status)}
        </div>
        ${p.published_at ? `<div class="muted small" style="margin-top:6px">Dipublikasikan ${fmtDateTime(p.published_at)}</div>` : ''}
      </div>`).join('')}
  </div>`;
}

// ---------------------------------------------------------------------------
// HALAMAN DETAIL PESANAN: timeline 9 tahap + pekerjaan AI per tahap
// ---------------------------------------------------------------------------
export async function renderOrderPage(root, orderId) {
  root.innerHTML = loadingBlock('Memuat detail pesanan…');
  let order = null;
  let err = null;
  try {
    const { rows } = await dbList('sales_orders', {
      select: `*, order_stages(*,
                 ai_tasks(id, task_number, title, status, progress, result_summary, assigned_ai_id,
                          ai_employees(employee_code, full_name, avatar_color)),
                 approvals(approval_number, status, title)),
               products(product_code, name, status, price, currency, published_at)`,
      eq: { id: orderId },
    });
    order = rows[0];
    if (!order) err = new Error('Pesanan tidak ditemukan atau akses ditolak.');
  } catch (e) { err = e; }

  if (err || !order) {
    root.innerHTML = `<a class="btn btn-outline mb" href="#/orders">${icon('arrowRight')} Kembali</a>` +
      stateBox(String(err?.message ?? err), 'Gagal memuat pesanan', 'alert');
    return;
  }

  const manage = canManageOrder(store.profile?.role);
  const stages = (order.order_stages ?? []).slice().sort((a, b) => a.sequence - b.sequence);
  const doneCount = stages.filter((s) => s.status === 'done').length;
  const progress = Math.round((doneCount / 9) * 100);

  root.innerHTML = `
    ${pageHeader(`Pesanan ${order.order_number}`,
      `${order.product_title} — perjalanan lengkap dari pemesanan hingga pemasaran`,
      `<a class="btn btn-outline" href="#/orders">${icon('arrowRight')} Kembali</a>
       ${manage && !['completed', 'cancelled'].includes(order.status)
         ? `<button class="btn btn-danger" id="btn-cancel-order">${icon('x')} Batalkan Pesanan</button>` : ''}`)}
    <div class="grid grid-cols-2">
      <div class="card">
        <div class="card-title">Ringkasan Pesanan</div>
        <dl class="kv mt">
          <dt>Status</dt><dd>${badge(ORDER_STATUS, order.status)}</dd>
          <dt>Pelanggan</dt><dd>${escapeHtml(order.customer_name)}${order.customer_email ? ` · ${escapeHtml(order.customer_email)}` : ''}</dd>
          <dt>Produk</dt><dd>${escapeHtml(order.product_title)} (${escapeHtml(PRODUCT_TYPE[order.product_type] ?? order.product_type)})</dd>
          <dt>Nilai</dt><dd>${escapeHtml(rupiah(order.agreed_price))} × ${fmtNumber(order.quantity)}</dd>
          <dt>Asal</dt><dd>${escapeHtml(ORDER_SOURCE[order.source] ?? order.source)}</dd>
          <dt>Masuk</dt><dd>${fmtDateTime(order.created_at)}</dd>
          ${order.products?.length ? `<dt>Produk terkait</dt><dd>${order.products.map((p) =>
            `<code class="inline">${escapeHtml(p.product_code)}</code> ${escapeHtml(truncate(p.name, 40))} ${badge({ in_launch: { label: 'Siap Terbit', cls: 'b-navy' }, published: { label: 'Terbit', cls: 'b-green' }, archived: { label: 'Arsip', cls: 'b-gray' } }, p.status)}`).join('<br>')}</dd>` : ''}
        </dl>
        <div class="card-sub mt">Brief Pelanggan</div>
        <div class="card pad-sm" style="background:var(--surface);white-space:pre-wrap">${escapeHtml(order.brief)}</div>
      </div>
      <div class="card">
        <div class="card-title">Progres Pipeline — ${doneCount}/9 tahap selesai</div>
        <div class="progress-track mt" style="height:10px"><div class="progress-fill" style="width:${progress}%"></div></div>
        <div class="stack mt">
          ${stages.map((s) => stageRowHtml(s)).join('')}
        </div>
      </div>
    </div>`;

  root.querySelector('#btn-cancel-order')?.addEventListener('click', () => {
    modal({
      title: 'Batalkan Pesanan',
      size: 'slim',
      body: `<div class="form-alert warn">Membatalkan pesanan menghentikan seluruh tahap pipeline dan pekerjaan AI terkait. Tindakan ini tidak dapat dibatalkan.</div>
        <div class="field"><label>Alasan Pembatalan</label>
          <textarea id="f-cancel-reason" style="min-height:70px" placeholder="Contoh: pelanggan membatalkan permintaan"></textarea></div>`,
      footer: `<button class="btn btn-ghost" data-cancel>Tutup</button>
        <button class="btn btn-danger" data-ok>${icon('x')} Batalkan Pesanan</button>`,
      onOpen: (overlay, close) => {
        overlay.querySelector('[data-cancel]').addEventListener('click', close);
        overlay.querySelector('[data-ok]').addEventListener('click', async (e) => {
          const reason = overlay.querySelector('#f-cancel-reason').value.trim();
          e.currentTarget.disabled = true;
          try {
            await rpc('rpc_order_cancel', { p_order_id: orderId, p_reason: reason || null });
            toast('Pesanan dibatalkan', 'Seluruh tahap dihentikan dan pekerjaan terkait dibersihkan.', 'warning');
            close();
            renderOrderPage(root, orderId);
          } catch (err2) {
            toast('Gagal membatalkan', String(err2?.message ?? err2), 'error');
            e.currentTarget.disabled = false;
          }
        });
      },
    });
  });
}

function stageRowHtml(s) {
  const meta = STAGE_META[s.stage] ?? { label: s.stage, icon: 'clock' };
  const tasks = s.ai_tasks ?? [];
  const appr = s.approvals ?? (s.approval_id ? null : null);
  const taskLine = tasks.length ? tasks.map((t) => {
    const ai = t.ai_employees ?? {};
    return `<div class="muted small" style="margin-top:4px;display:flex;gap:6px;align-items:center">
      ${ai.employee_code ? `<span class="avatar avatar-sm" style="background:${escapeHtml(ai.avatar_color ?? '#2563EB')};font-size:10px">${escapeHtml(ai.employee_code.replace('AI', ''))}</span>` : ''}
      <a href="#/tasks/${t.id}" style="min-width:0">${escapeHtml(truncate(t.title, 52))}</a>
      ${badge(TASK_STATUS_MINI, t.status)}
    </div>${t.result_summary ? `<div class="muted small" style="margin-left:26px;font-size:11.5px">${escapeHtml(truncate(t.result_summary, 110))}</div>` : ''}`;
  }).join('') : (s.stage === 'approval' ? '' : '<div class="muted small">Belum ada pekerjaan — akan dibuat otomatis.</div>');
  return `
    <div class="card pad-sm" style="border-left:3px solid ${s.status === 'done' ? 'var(--success)' : s.status === 'in_progress' ? 'var(--blue-600)' : s.status === 'failed' ? 'var(--danger)' : 'var(--surface-2)'}">
      <div class="flex-between">
        <div style="display:flex;gap:8px;align-items:center;min-width:0">
          <span class="badge b-gray">${s.sequence}/9</span>
          ${icon(meta.icon, '', 15)}
          <strong style="font-size:13px">${escapeHtml(meta.label)}</strong>
        </div>
        <div style="display:flex;gap:6px;align-items:center">
          ${appr?.approval_number ? `<a class="muted small" href="#/approvals">${escapeHtml(appr.approval_number)} ${badge({ pending: { label: 'Menunggu', cls: 'b-orange' }, approved: { label: 'Disetujui', cls: 'b-green' }, rejected: { label: 'Ditolak', cls: 'b-red' } }, appr.status)}</a>` : ''}
          ${badge(STAGE_STATUS, s.status)}
        </div>
      </div>
      ${taskLine}
    </div>`;
}

// ---------------------------------------------------------------------------
// Modal: pesanan baru
// ---------------------------------------------------------------------------
function openNewOrderModal(onDone) {
  modal({
    title: 'Pesanan Baru',
    size: '',
    body: `
      <div class="form-alert info">Setelah disimpan, perusahaan langsung bekerja: riset pasar -> blueprint -> produksi -> desain -> QA. Anda akan dimintai keputusan ketika produk siap dipublikasikan.</div>
      <div class="grid grid-cols-2" style="gap:12px">
        <div class="field"><label>Nama Pelanggan *</label><input id="f-cname" placeholder="Contoh: Toko Maju Jaya"/></div>
        <div class="field"><label>Email Pelanggan</label><input id="f-cemail" type="email" placeholder="opsional"/></div>
      </div>
      <div class="field"><label>Judul Produk *</label><input id="f-ptitle" placeholder="Contoh: E-book Strategi Konten TikTok 2026"/></div>
      <div class="grid grid-cols-2" style="gap:12px">
        <div class="field"><label>Tipe Produk</label>
          <select id="f-ptype">${Object.entries(PRODUCT_TYPE).map(([v, l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div>
        <div class="field"><label>Asal Pesanan</label>
          <select id="f-src">${Object.entries(ORDER_SOURCE).map(([v, l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div>
      </div>
      <div class="grid grid-cols-2" style="gap:12px">
        <div class="field"><label>Harga Kesepakatan (Rp)</label><input id="f-price" type="number" min="0" step="1000" value="0"/></div>
        <div class="field"><label>Jumlah</label><input id="f-qty" type="number" min="1" value="1"/></div>
      </div>
      <div class="field"><label>Brief / Spesifikasi dari Pelanggan *</label>
        <textarea id="f-brief" style="min-height:110px" placeholder="Jelaskan produk yang dipesan: tujuan, target pembaca, panjang, gaya, contoh kasus… (minimal 10 karakter)"></textarea></div>`,
    footer: `<button class="btn btn-ghost" data-cancel>Batal</button>
      <button class="btn btn-primary" data-ok>${icon('send')} Terima Pesanan & Mulai Pipeline</button>`,
    onOpen: (overlay, close) => {
      overlay.querySelector('[data-cancel]').addEventListener('click', close);
      overlay.querySelector('[data-ok]').addEventListener('click', async (e) => {
        const get = (id) => overlay.querySelector(id).value.trim();
        const payload = {
          customer_name: get('#f-cname'),
          customer_email: get('#f-cemail') || null,
          product_title: get('#f-ptitle'),
          product_type: get('#f-ptype'),
          source: get('#f-src'),
          agreed_price: Number(get('#f-price') || 0),
          quantity: Math.max(1, parseInt(get('#f-qty') || '1', 10) || 1),
          brief: get('#f-brief'),
        };
        if (!payload.customer_name || !payload.product_title || payload.brief.length < 10) {
          toast('Data belum lengkap', 'Nama pelanggan, judul produk, dan brief (min. 10 karakter) wajib diisi.', 'warning');
          return;
        }
        e.currentTarget.disabled = true;
        try {
          await dbInsert('sales_orders', payload);
          toast('Pesanan diterima', 'Pipeline produksi dimulai otomatis — pantau progresnya di halaman ini.', 'success');
          close();
          onDone?.();
        } catch (err) {
          toast('Gagal membuat pesanan', String(err?.message ?? err), 'error');
          e.currentTarget.disabled = false;
        }
      });
    },
  });
}
