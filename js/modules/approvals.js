// GENORA DIGITAL — Modul: Approval Center
// AI tidak boleh mengeksekusi tindakan berisiko tanpa keputusan Owner/Admin di sini.
import { dbList, dbUpdate, rpc, getSb } from '../core/api.js';
import { store, emit } from '../core/store.js';
import { can } from '../core/rbac.js';
import { pageHeader, modal, toast, stateBox, loadingBlock, dataTable } from '../lib/ui.js';
import { escapeHtml, fmtDateTime, truncate, APPROVAL_TYPE_LABELS, APPROVAL_STATUS, RISK_LEVEL, badge } from '../lib/utils.js';
import { icon } from '../lib/icons.js';

export async function render(root) {
  const role = store.profile?.role;
  const canDecide = can.approvalDecide(role);

  root.innerHTML = `
    ${pageHeader('Approval Center',
      canDecide
        ? 'Keputusan Anda bersifat final: setujui atau tolak tindakan berisiko yang diusulkan karyawan AI.'
        : 'Anda dapat melihat seluruh usulan & keputusan, namun hanya Owner/Administrator yang dapat memutuskan.',
      `<span class="chip">${icon('lock')} ${canDecide ? 'Wewenang: Owner/Admin' : 'Mode pantau'}</span>`)}

    <div class="tabs" id="appr-tabs">
      <button class="tab-btn active" data-tab="pending">Menunggu Keputusan</button>
      <button class="tab-btn" data-tab="history">Riwayat Keputusan</button>
    </div>
    <div id="appr-body">${loadingBlock('Memuat usulan persetujuan…')}</div>`;

  const body = document.getElementById('appr-body');
  const renderTab = async (tab) => {
    if (tab === 'pending') await renderPending(body, canDecide);
    else await renderHistory(body);
  };
  await renderTab('pending');
  document.getElementById('appr-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-btn');
    if (!btn) return;
    document.querySelectorAll('#appr-tabs .tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    renderTab(btn.dataset.tab);
  });
}

async function renderPending(body, canDecide) {
  body.innerHTML = loadingBlock('Memuat usulan…');
  let rows;
  try {
    rows = (await dbList('approvals', {
      select: '*, ai_employees(employee_code, full_name, avatar_color), ai_tasks!fk_approvals_task(id, task_number, title)',
      eq: { status: 'pending' },
      order: ['created_at', false],
      limit: 50,
    })).rows;
  } catch (err) {
    body.innerHTML = stateBox(String(err.message ?? err), 'Gagal memuat', 'alert');
    return;
  }

  if (!rows.length) {
    body.innerHTML = stateBox(
      'Tidak ada usulan yang menunggu keputusan. Setiap kali karyawan AI menghasilkan tindakan berisiko (publikasi, kampanye, anggaran, harga, refund, marketplace), usulan akan muncul di sini.',
      'Antrian bersih', 'approval');
    return;
  }

  body.innerHTML = `<div class="grid grid-cols-2">
    ${rows.map((a) => {
      const ai = a.ai_employees ?? {};
      return `
      <div class="approval-card risk-${escapeHtml(a.risk_level)}">
        <div class="flex-between">
          <div style="min-width:0">
            <div class="ap-title">${escapeHtml(a.title)}</div>
            <div class="muted small"><code class="inline">${escapeHtml(a.approval_number)}</code> · usulan ${fmtDateTime(a.created_at)}</div>
          </div>
          <div style="display:flex;gap:6px;flex-direction:column;align-items:flex-end">
            ${badge(RISK_LEVEL, a.risk_level)}
            <span class="badge b-navy">${escapeHtml(APPROVAL_TYPE_LABELS[a.approval_type] ?? a.approval_type)}</span>
          </div>
        </div>
        <div class="ap-desc">${escapeHtml(a.description ?? '')}</div>
        ${ai.employee_code ? `
        <div style="display:flex;gap:8px;align-items:center">
          <div class="avatar avatar-sm" style="background:${escapeHtml(ai.avatar_color ?? '#2563EB')}">${escapeHtml(ai.employee_code.replace('AI', ''))}</div>
          <span class="muted small">Diusejukan oleh <strong>${escapeHtml(ai.employee_code)} ${escapeHtml(ai.full_name)}</strong></span>
        </div>` : ''}
        ${a.payload && Object.keys(a.payload).length ? `
          <div class="card pad-sm" style="background:var(--surface);font-size:12.5px">
            ${Object.entries(a.payload).map(([k, v]) => `<div><strong>${escapeHtml(k)}:</strong> ${escapeHtml(String(v ?? '').slice(0, 160))}</div>`).join('')}
          </div>` : ''}
        ${a.task_id ? `<a class="btn btn-xs btn-outline" href="#/tasks/${a.task_id}" style="align-self:flex-start">${icon('tasks')} Lihat task terkait</a>` : ''}
        ${canDecide ? `
        <div style="display:flex;gap:8px;margin-top:4px;flex-wrap:wrap">
          <button class="btn btn-success btn-sm" data-decide="${a.id}" data-action="approved">${icon('check')} Setujui</button>
          <button class="btn btn-outline btn-sm" data-revise="${a.id}" title="Kembalikan pekerjaan ke pegawai AI dengan catatan perbaikan Anda">${icon('edit')} Minta Revisi</button>
          <button class="btn btn-danger btn-sm" data-decide="${a.id}" data-action="rejected">${icon('x')} Tolak</button>
        </div>` : `<div class="muted small">Menunggu keputusan Owner/Administrator.</div>`}
      </div>`;
    }).join('')}
  </div>`;

  body.querySelectorAll('[data-decide]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const ok = await decideApprovalFlow(btn.dataset.decide, btn.dataset.action, null);
      if (ok) {
        const pendingBody = document.getElementById('appr-body');
        if (pendingBody) renderPending(pendingBody, canDecide);
        import('../core/router.js').then((r) => r.refreshNavBadges());
      }
    });
  });

  body.querySelectorAll('[data-revise]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const ok = await requestRevisionFlow(btn.dataset.revise);
      if (ok) {
        const pendingBody = document.getElementById('appr-body');
        if (pendingBody) renderPending(pendingBody, canDecide);
        import('../core/router.js').then((r) => r.refreshNavBadges());
      } else {
        btn.disabled = false;
      }
    });
  });
}

async function renderHistory(body) {
  body.innerHTML = '<div id="appr-history"></div>';
  const wrap = document.getElementById('appr-history');
  dataTable(wrap, {
    columns: [
      { key: 'approval_number', label: 'Nomor', render: (r) => `<code class="inline">${escapeHtml(r.approval_number)}</code>` },
      { key: 'title', label: 'Usulan', tdClass: 't-main', render: (r) => `
        <div>${escapeHtml(truncate(r.title, 44))}</div>
        <div class="muted small">${escapeHtml(APPROVAL_TYPE_LABELS[r.approval_type] ?? r.approval_type)}</div>` },
      { key: 'risk_level', label: 'Risiko', render: (r) => badge(RISK_LEVEL, r.risk_level) },
      { key: 'status', label: 'Keputusan', render: (r) => badge(APPROVAL_STATUS, r.status) },
      { key: 'decision_note', label: 'Catatan', render: (r) => `<span class="muted small">${escapeHtml(truncate(r.decision_note ?? '—', 60))}</span>` },
      { key: 'decided_at', label: 'Diputuskan', render: (r) => `<span class="muted small">${r.decided_at ? fmtDateTime(r.decided_at) : '—'}</span>` },
    ],
    searchPlaceholder: 'Cari usulan…',
    emptyMessage: 'Belum ada keputusan tercatat.',
    emptyIcon: 'approval',
    pageSize: 10,
    filters: [
      { key: 'status', label: 'Status', options: Object.entries(APPROVAL_STATUS).map(([v, d]) => ({ value: v, label: d.label })) },
      { key: 'type', label: 'Tipe', options: Object.entries(APPROVAL_TYPE_LABELS).map(([v, l]) => ({ value: v, label: l })) },
    ],
    fetchData: async ({ page, pageSize, search, filters }) => {
      const q = { count: true, order: ['created_at', false], limit: pageSize, offset: (page - 1) * pageSize };
      const eq = {};
      if (filters.status) eq.status = filters.status;
      if (filters.type) eq.approval_type = filters.type;
      if (Object.keys(eq).length) q.eq = eq;
      if (search) q.ilike = ['title', search];
      return dbList('approvals', q);
    },
  });
}

// ---------------------------------------------------------------------------
// Alur MINTA REVISI: pekerjaan dikembalikan ke pegawai AI dengan catatan CEO
// tanpa membatalkan pesanan. Gerbang approval dibuka ulang otomatis setelah
// pekerjaan revisi selesai (lihat supabase/migrations/008_approval_revision.sql)
// return: null = dibatalkan; true = sukses; false = gagal
// ---------------------------------------------------------------------------
export async function requestRevisionFlow(approvalId) {
  const role = store.profile?.role;
  if (!can.approvalDecide(role)) {
    toast('Akses ditolak', 'Hanya Owner/Administrator yang dapat meminta revisi.', 'error');
    return false;
  }

  const note = await new Promise((resolve) => {
    const m = modal({
      title: 'Minta Revisi ke Pegawai AI',
      size: 'slim',
      body: `
        <div class="form-alert info">
          Pekerjaan <strong>dikembalikan ke pegawai AI</strong> bersama catatan Anda — pesanan <strong>tidak dibatalkan</strong>.
          Setelah revisi selesai dan lolos audit mutu, usulan persetujuan <strong>baru muncul kembali otomatis</strong> di sini.
        </div>
        <div class="field"><label>Catatan Revisi (wajib)</label>
          <textarea id="f-revise-note" style="min-height:110px" placeholder="Contoh: Ganti warna cover menjadi biru navy, perbesar judul, dan tambahkan ringkasan di bab pembuka."></textarea>
        </div>`,
      footer: `
        <button class="btn btn-ghost" data-cancel>Batal</button>
        <button class="btn btn-outline" data-ok>${icon('edit')} Kirim Perintah Revisi</button>`,
    });
    m.overlay.querySelector('[data-cancel]').addEventListener('click', () => { resolve(null); m.close(); });
    m.overlay.querySelector('[data-ok]').addEventListener('click', () => {
      resolve(m.overlay.querySelector('#f-revise-note').value.trim());
      m.close();
    });
  });
  if (note === null) return null;
  if (!note || note.length < 5) {
    toast('Catatan wajib diisi', 'Tulis instruksi perbaikan (minimal 5 karakter) agar pegawai AI paham revisinya.', 'warning');
    return false;
  }

  try {
    const res = await rpc('rpc_request_revision', { p_approval_id: approvalId, p_note: note });
    const mode = res?.mode === 'pipeline' ? 'pesanan kembali ke tahap pemeriksaan mutu' : 'task kembali ke antrian eksekusi';
    toast('Perintah revisi terkirim',
      `${res?.approval_number ?? 'Usulan'} — ${res?.ai_code ? `dikerjakan ulang oleh ${res.ai_code}${res.ai_name ? ` ${res.ai_name}` : ''}` : 'pegawai AI terkait'}; ${mode}.`,
      'success');
    emit('approvals:changed');
    return true;
  } catch (err) {
    toast('Gagal mengirim revisi', String(err.message ?? err), 'error');
    return false;
  }
}

// ---------------------------------------------------------------------------
// Alur keputusan (dipakai juga oleh Dashboard & halaman Task)
// return: null = dibatalkan; true = sukses; false = gagal
// ---------------------------------------------------------------------------
export async function decideApprovalFlow(approvalId, action, presetNote = null) {
  const role = store.profile?.role;
  if (!can.approvalDecide(role)) {
    toast('Akses ditolak', 'Hanya Owner/Administrator yang dapat memutuskan.', 'error');
    return false;
  }
  let note = presetNote;
  if (!note) {
    note = await new Promise((resolve) => {
      const m = modal({
        title: action === 'approved' ? 'Setujui Usulan' : 'Tolak Usulan',
        size: 'slim',
        body: `
          <div class="form-alert ${action === 'approved' ? 'info' : 'warn'}">
            ${action === 'approved'
              ? 'Menyetujui berarti tindakan dianggap sah untuk dieksekusi. Task terkait akan ditandai selesai.'
              : 'Menolak berarti tindakan dilarang dilakukan. Task terkait akan ditandai gagal.'}
          </div>
          <div class="field"><label>Catatan Keputusan</label>
            <textarea id="f-note" style="min-height:80px" placeholder="${action === 'approved' ? 'Opsional' : 'Jelaskan alasan penolakan (disarankan)'}"></textarea>
          </div>`,
        footer: `
          <button class="btn btn-ghost" data-cancel>Batal</button>
          <button class="btn ${action === 'approved' ? 'btn-success' : 'btn-danger'}" data-ok>${icon('check')} Konfirmasi ${action === 'approved' ? 'Persetujuan' : 'Penolakan'}</button>`,
      });
      m.overlay.querySelector('[data-cancel]').addEventListener('click', () => { resolve(null); m.close(); });
      m.overlay.querySelector('[data-ok]').addEventListener('click', () => {
        resolve(m.overlay.querySelector('#f-note').value.trim() || (action === 'approved' ? 'Disetujui tanpa catatan.' : 'Ditolak tanpa catatan.'));
        m.close();
      });
    });
    if (note === null) return null;
    if (action === 'rejected' && !note) {
      toast('Catatan disarankan', 'Mohon isi alasan penolakan.', 'warning');
      return false;
    }
  }

  try {
    const { rows } = await dbList('approvals', { select: '*, ai_tasks!fk_approvals_task(id, task_number)', eq: { id: approvalId } });
    const appr = rows[0];
    if (!appr) throw new Error('Usulan tidak ditemukan.');

    await dbUpdate('approvals', approvalId, {
      status: action,
      decision_note: note,
      decided_by: store.user?.id ?? null,
      decided_at: new Date().toISOString(),
    });

    // Tindak lanjut task
    if (appr.ai_tasks?.id) {
      if (action === 'approved') {
        await dbUpdate('ai_tasks', appr.ai_tasks.id, {
          status: 'completed', progress: 100, completed_at: new Date().toISOString(),
        });
      } else {
        await dbUpdate('ai_tasks', appr.ai_tasks.id, {
          status: 'failed',
          error_message: `Hasil ditolak pada Approval Center: ${note}`.slice(0, 1000),
        });
      }
    }
    toast(action === 'approved' ? 'Disetujui' : 'Ditolak',
      `${appr.approval_number} — ${action === 'approved' ? 'task ditandai selesai.' : 'task ditandai gagal.'}`,
      action === 'approved' ? 'success' : 'warning');
    emit('approvals:changed');
    return true;
  } catch (err) {
    toast('Gagal menyimpan keputusan', String(err.message ?? err), 'error');
    return false;
  }
}
