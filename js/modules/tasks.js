// GENORA DIGITAL — Modul: AI Task Management
// Delegasi, pemantauan, retry, pembatalan, rating hasil, dan detail pekerjaan AI.
import { dbList, dbInsert, dbUpdate, dbDelete, edge } from '../core/api.js';
import { store } from '../core/store.js';
import { can } from '../core/rbac.js';
import { pageHeader, dataTable, modal, confirmDialog, toast, stateBox, progressBar, kvList, drawer, loadingBlock } from '../lib/ui.js';
import { escapeHtml, fmtDateTime, fmtDuration, fmtNumber, fmtUsd, truncate, TASK_STATUS, TASK_PRIORITY, APPROVAL_TYPE_LABELS, badge } from '../lib/utils.js';
import { icon } from '../lib/icons.js';
import { mdToHtml } from '../lib/markdown.js';

let aiCache = [];

export async function render(root, params = {}) {
  if (params?.id) return openTaskDetail(root, params.id);

  root.innerHTML = loadingBlock('Memuat daftar pekerjaan…');
  try {
    aiCache = (await dbList('ai_employees', { select: 'id, employee_code, full_name', order: ['employee_code', true] })).rows;
  } catch { /* noop */ }
  const role = store.profile?.role;
  const canCreate = can.taskCreate(role);

  root.innerHTML = `
    ${pageHeader(
      'AI Task Management',
      'Setiap task dieksekusi di backend (Edge Function) dengan antrian & retry otomatis.',
      canCreate ? `<button class="btn btn-primary" id="btn-new-task">${icon('plus')} Task Baru</button>` : '',
    )}
    <div id="task-table"></div>`;

  const wrap = document.getElementById('task-table');
  dataTable(wrap, {
    columns: [
      { key: 'task_number', label: 'ID', render: (r) => `<code class="inline">${escapeHtml(r.task_number)}</code>` },
      { key: 'title', label: 'Judul', tdClass: 't-main', render: (r) => `
        <div>${escapeHtml(truncate(r.title, 52))}${r.source === 'routine' ? ' <span class="badge b-blue" title="Dibuat otomatis oleh Company Autopilot">Rutin</span>' : ''}</div>
        <div class="muted small">${escapeHtml(r.ai_name ?? '')}</div>` },
      { key: 'status', label: 'Status', render: (r) => badge(TASK_STATUS, r.status) },
      { key: 'priority', label: 'Prioritas', render: (r) => badge(TASK_PRIORITY, r.priority) },
      { key: 'progress', label: 'Progres', render: (r) => progressBar(r.progress, r.status === 'completed' ? 'green' : r.status === 'failed' ? 'orange' : '') },
      { key: 'deadline', label: 'Deadline', render: (r) => `<span class="muted small">${r.deadline ? fmtDateTime(r.deadline) : '—'}</span>` },
      { key: 'created_at', label: 'Dibuat', render: (r) => `<span class="muted small">${fmtDateTime(r.created_at)}</span>` },
    ],
    searchPlaceholder: 'Cari judul / nomor task…',
    emptyMessage: 'Belum ada task. Buat task baru atau delegasikan lewat AI Workspace.',
    emptyIcon: 'tasks',
    pageSize: 10,
    filters: [
      { key: 'status', label: 'Status', options: Object.entries(TASK_STATUS).map(([v, d]) => ({ value: v, label: d.label })) },
      { key: 'priority', label: 'Prioritas', options: Object.entries(TASK_PRIORITY).map(([v, d]) => ({ value: v, label: d.label })) },
      { key: 'ai', label: 'AI', options: aiCache.map((a) => ({ value: a.id, label: `${a.employee_code} ${a.full_name}` })) },
    ],
    onRowClick: (r) => location.hash = `#/tasks/${r.id}`,
    fetchData: async ({ page, pageSize, search, filters }) => {
      const q = {
        count: true,
        select: '*, ai_employees!inner(employee_code, full_name)',
        order: ['created_at', false],
        limit: pageSize,
        offset: (page - 1) * pageSize,
      };
      const eq = {};
      if (filters.status) eq.status = filters.status;
      if (filters.priority) eq.priority = filters.priority;
      if (filters.ai) eq.assigned_ai_id = filters.ai;
      if (Object.keys(eq).length) q.eq = eq;
      if (search) q.or = `title.ilike.%${search}%,task_number.ilike.%${search}%`;
      const res = await dbList('ai_tasks', q);
      const rows = res.rows.map((t) => ({
        ...t,
        ai_name: t.ai_employees ? `${t.ai_employees.employee_code} ${t.ai_employees.full_name}` : '',
      }));
      return { rows, total: res.total };
    },
    rowActions: (r) => `<button class="btn btn-xs btn-outline" data-open="${r.id}">${icon('eye')} Detail</button>`,
  });

  wrap.addEventListener('click', (e) => {
    const open = e.target.closest('[data-open]');
    if (open) location.hash = `#/tasks/${open.dataset.open}`;
  });

  document.getElementById('btn-new-task')?.addEventListener('click', () => newTaskForm(() => render(root)));
}

// ---------------------------------------------------------------------------
// Form task baru (manual; atau lewat AI Workspace -> orchestrator)
// ---------------------------------------------------------------------------
export function newTaskForm(onDone, presetAiId = null) {
  const aiOptions = aiCache.length
    ? aiCache.map((a) => `<option value="${a.id}" ${presetAiId === a.id ? 'selected' : ''}>${escapeHtml(a.employee_code)} — ${escapeHtml(a.full_name)}</option>`).join('')
    : '<option value="">Memuat…</option>';
  const m = modal({
    title: 'Delegasikan Task Baru ke AI',
    size: 'wide',
    body: `
      <div class="form-row">
        <div class="field"><label class="req">Judul Task</label><input id="f-title" placeholder="Riset produk digital potensial pasar Indonesia"/></div>
        <div class="field"><label class="req">Assign ke AI</label><select id="f-ai">${aiOptions}</select></div>
      </div>
      <div class="field"><label class="req">Deskripsi / Konteks</label>
        <textarea id="f-desc" style="min-height:110px" placeholder="Jelaskan konteks, target, dan ekspektasi hasil pekerjaan…"></textarea></div>
      <div class="form-row">
        <div class="field"><label>Prioritas</label>
          <select id="f-prio">
            <option value="medium">Sedang</option><option value="low">Rendah</option>
            <option value="high">Tinggi</option><option value="urgent">Mendesak</option>
          </select>
        </div>
        <div class="field"><label>Deadline (opsional)</label><input id="f-deadline" type="datetime-local"/></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Butuh Persetujuan CEO?</label>
          <select id="f-appr">
            <option value="no">Tidak (hasil langsung selesai)</option>
            <option value="yes">Ya (hasil masuk Approval Center)</option>
          </select>
        </div>
        <div class="field"><label>Tipe Persetujuan</label>
          <select id="f-appr-type">
            ${Object.entries(APPROVAL_TYPE_LABELS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
          </select>
        </div>
      </div>
      <p class="muted small">${icon('alert')} Tindakan berisiko (publikasi, kampanye, anggaran iklan, harga, refund, marketplace) wajib melewati Approval Center — AI tidak bisa mengeksekusinya langsung.</p>`,
    footer: `
      <button class="btn btn-ghost" data-cancel>Batal</button>
      <button class="btn btn-primary" data-save>${icon('send')} Buat &amp; Jalankan</button>`,
  });

  m.overlay.querySelector('[data-cancel]').addEventListener('click', m.close);
  m.overlay.querySelector('[data-save]').addEventListener('click', async () => {
    const title = m.overlay.querySelector('#f-title').value.trim();
    const desc = m.overlay.querySelector('#f-desc').value.trim();
    const aiId = m.overlay.querySelector('#f-ai').value;
    if (!title || !desc || !aiId) { toast('Validasi', 'Judul, deskripsi, dan AI tujuan wajib diisi.', 'warning'); return; }
    const deadline = m.overlay.querySelector('#f-deadline').value
      ? new Date(m.overlay.querySelector('#f-deadline').value).toISOString() : null;
    const requiresApproval = m.overlay.querySelector('#f-appr').value === 'yes';
    const btn = m.overlay.querySelector('[data-save]');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Membuat task…';
    try {
      const task = await dbInsert('ai_tasks', {
        title, description: desc,
        assigned_ai_id: aiId,
        created_by: store.user?.id ?? null,
        priority: m.overlay.querySelector('#f-prio').value,
        deadline,
        requires_approval: requiresApproval,
        approval_type: requiresApproval ? m.overlay.querySelector('#f-appr-type').value : null,
        status: 'queued',
      });
      m.close();
      toast('Task dibuat', `${task.task_number} — dieksekusi di backend…`, 'success');
      // Memicu eksekusi backend (AI berjalan di Edge Function, bukan browser)
      edge('ai-execute', { task_id: task.id }).catch((e) => {
        toast('Eksekusi tertunda', `${e.message} — task akan diproses otomatis oleh queue.`, 'warning');
      });
      if (onDone) onDone();
      location.hash = `#/tasks/${task.id}`;
    } catch (err) {
      toast('Gagal membuat task', err.message, 'error');
      btn.disabled = false;
      btn.innerHTML = `${icon('send')} Buat &amp; Jalankan`;
    }
  });
}

// ---------------------------------------------------------------------------
// Detail task (halaman)
// ---------------------------------------------------------------------------
async function openTaskDetail(root, taskId) {
  root.innerHTML = loadingBlock('Memuat detail task…');
  let task;
  try {
    const { rows } = await dbList('ai_tasks', {
      select: '*, ai_employees(employee_code, full_name, job_title, avatar_color, provider, model)',
      eq: { id: taskId },
    });
    task = rows[0];
    if (!task) throw new Error('Task tidak ditemukan.');
    if (task.created_by) {
      const { rows: creators } = await dbList('profiles', { select: 'full_name', eq: { id: task.created_by } });
      task.created_by_name = creators[0]?.full_name ?? 'pengguna';
    } else task.created_by_name = 'sistem';
  } catch (err) {
    root.innerHTML = stateBox(String(err.message ?? err), 'Task tidak ditemukan', 'alert');
    return;
  }

  const role = store.profile?.role;
  const ai = task.ai_employees ?? {};
  const result = task.result ?? {};
  const { rows: logs } = await dbList('ai_task_logs', { eq: { task_id: taskId }, order: ['created_at', true] });
  const { rows: approval } = task.approval_id
    ? await dbList('approvals', { eq: { id: task.approval_id } })
    : { rows: [] };
  const appr = approval[0] ?? null;

  const activeStates = ['queued', 'in_progress'];
  root.innerHTML = `
    <div class="flex-between mb">
      <a class="btn btn-sm btn-ghost" href="#/tasks">${icon('arrowRight')} Kembali ke daftar task</a>
      <div style="display:flex;gap:8px;flex-wrap:wrap" id="task-actions">
        ${activeStates.includes(task.status) ? `<button class="btn btn-outline" id="btn-refresh">${icon('refresh')} Refresh</button>` : ''}
        ${task.status === 'failed' ? `<button class="btn btn-orange" id="btn-retry">${icon('refresh')} Coba Lagi (retry)</button>` : ''}
        ${task.status === 'queued' ? `<button class="btn btn-primary" id="btn-run">${icon('play')} Jalankan Sekarang</button>` : ''}
        ${['queued', 'in_progress'].includes(task.status) && can.taskDelete(role) ? `<button class="btn btn-danger" id="btn-cancel">${icon('stop')} Batalkan</button>` : ''}
        ${task.status === 'awaiting_review' && can.approvalDecide(role) && appr ? `
          <button class="btn btn-success" id="btn-approve">${icon('check')} Setujui</button>
          <button class="btn btn-outline" id="btn-revise">${icon('edit')} Minta Revisi</button>
          <button class="btn btn-danger" id="btn-reject">${icon('x')} Tolak</button>` : ''}
        ${task.status === 'awaiting_review' ? `<a class="btn btn-outline" href="#/approvals">${icon('approval')} Buka Approval Center</a>` : ''}
        ${can.taskDelete(role) ? `<button class="btn btn-ghost" id="btn-del" style="color:var(--danger)">${icon('trash')} Hapus</button>` : ''}
      </div>
    </div>

    <div class="card mb">
      <div class="flex-between">
        <div style="display:flex;gap:12px;align-items:center;min-width:0">
          <div class="avatar" style="background:${escapeHtml(ai.avatar_color ?? '#2563EB')}">${escapeHtml((ai.employee_code ?? 'AI').replace('AI', ''))}</div>
          <div style="min-width:0">
            <h2 style="font-size:18px">${escapeHtml(task.title)}${task.source === 'routine' ? ' <span class="badge b-blue" title="Dibuat otomatis oleh Company Autopilot sesuai kewajiban rutin pegawai">Tugas Rutin</span>' : ''}</h2>
            <div class="muted small"><code class="inline">${escapeHtml(task.task_number)}</code>
              · ${escapeHtml(ai.employee_code ?? '')} ${escapeHtml(ai.full_name ?? '')}
              · ${escapeHtml(ai.provider ?? '')}/${escapeHtml(ai.model ?? '')}
              · dibuat ${fmtDateTime(task.created_at)} oleh ${escapeHtml(task.created_by_name ?? 'sistem')}
            </div>
          </div>
        </div>
        <div style="text-align:right">
          ${badge(TASK_STATUS, task.status)}
          <div class="muted small" style="margin-top:6px">${badge(TASK_PRIORITY, task.priority)}</div>
        </div>
      </div>
      <div class="mt">${progressBar(task.progress, task.status === 'completed' ? 'green' : task.status === 'failed' ? 'orange' : '')}</div>
      ${task.error_message ? `<div class="form-alert mt" style="margin-top:12px">${icon('alert')} ${escapeHtml(task.error_message)}</div>` : ''}
    </div>

    <div class="split-even">
      <div class="stack">
        <div class="card">
          <div class="card-title">Deskripsi Pekerjaan</div>
          <p class="muted" style="font-size:13.5px;white-space:pre-wrap">${escapeHtml(task.description || '—')}</p>
          ${task.deadline ? `<div class="muted small mt">${icon('clock')} Deadline: ${fmtDateTime(task.deadline)}</div>` : ''}
        </div>

        ${result.content ? `
        <div class="card">
          <div class="card-title">Hasil Pekerjaan</div>
          ${result.summary ? `<div class="form-alert info" style="margin-bottom:12px"><strong>Ringkasan:</strong> ${escapeHtml(result.summary)}</div>` : ''}
          <div class="md">${mdToHtml(result.content)}</div>
          ${task.status === 'completed' && can.rateTask(role) ? `
            <div class="divider"></div>
            <div class="flex-between">
              <span class="muted small">Nilai kualitas output (1-5):</span>
              <div id="rate-stars" style="display:flex;gap:4px">
                ${[1, 2, 3, 4, 5].map((n) => `<button class="btn btn-xs ${task.quality_rating >= n ? 'btn-orange' : 'btn-outline'}" data-rate="${n}">★</button>`).join('')}
              </div>
            </div>` : task.quality_rating ? `<div class="muted small mt">Rating kualitas: ${'★'.repeat(task.quality_rating)} (${task.quality_rating}/5)</div>` : ''}
        </div>` : stateBox(
          activeStates.includes(task.status)
            ? 'AI sedang/di antre mengerjakan task ini di backend. Halaman akan diperbarui otomatis.'
            : 'Hasil belum tersedia untuk task ini.',
          'Hasil Pekerjaan', 'file',
        )}
      </div>

      <div class="stack">
        <div class="card">
          <div class="card-title">Metadata &amp; Penggunaan</div>
          ${kvList([
            ['Status', escapeHtml((TASK_STATUS[task.status] ?? {}).label ?? task.status)],
            ['Retry', `${task.retry_count}x`],
            ['Token Prompt', fmtNumber(task.tokens_prompt)],
            ['Token Completion', fmtNumber(task.tokens_completion)],
            ['Total Token', fmtNumber(task.tokens_total)],
            ['Estimasi Biaya', task.cost_usd != null ? fmtUsd(task.cost_usd) : '—'],
            ['Durasi Proses', task.duration_ms ? fmtDuration(task.duration_ms) : '—'],
            ['Mulai', fmtDateTime(task.started_at)],
            ['Selesai', fmtDateTime(task.completed_at)],
            ['Persetujuan', appr ? `${escapeHtml(appr.approval_number)} (${escapeHtml((TASK_STATUS[appr.status] ?? { label: appr.status }).label ?? '')})` : (task.requires_approval ? 'menunggu dibuat' : 'tidak diperlukan')],
          ])}
        </div>
        ${appr ? `
        <div class="card">
          <div class="card-title">Persetujuan</div>
          <div class="muted small">${escapeHtml(APPROVAL_TYPE_LABELS[appr.approval_type] ?? appr.approval_type)} · risiko ${escapeHtml(appr.risk_level)}</div>
          ${appr.decision_note ? `<p class="muted small mt">Catatan: ${escapeHtml(appr.decision_note)}</p>` : ''}
          <a class="btn btn-sm btn-outline mt" href="#/approvals">${icon('approval')} Lihat di Approval Center</a>
        </div>` : ''}
        <div class="card">
          <div class="card-title">Timeline Eksekusi</div>
          ${logs.length ? `<div class="timeline">${logs.map((l) => `
            <div class="timeline-item ${l.log_level}">
              <div class="flex-between"><strong style="font-size:12px">${escapeHtml(l.log_level)}</strong><span class="t-time">${fmtDateTime(l.created_at)}</span></div>
              <div class="t-msg">${escapeHtml(l.message)}</div>
            </div>`).join('')}</div>` : '<p class="muted small">Belum ada log.</p>'}
        </div>
      </div>
    </div>`;

  // ---- Polling status task aktif ----
  let pollTimer = null;
  if (activeStates.includes(task.status)) {
    pollTimer = setInterval(async () => {
      try {
        const { rows } = await dbList('ai_tasks', { select: 'status, progress', eq: { id: taskId } });
        const t = rows[0];
        if (t && t.status !== task.status) {
          clearInterval(pollTimer);
          if (t.status === 'completed') toast('Pekerjaan selesai', task.task_number, 'success');
          else if (t.status === 'awaiting_review') toast('Menunggu persetujuan', `${task.task_number} masuk Approval Center.`, 'warning');
          openTaskDetail(root, taskId);
        }
      } catch { /* senyap */ }
    }, 3000);
    window.addEventListener('hashchange', () => clearInterval(pollTimer), { once: true });
  }

  // ---- Aksi ----
  const rerender = () => openTaskDetail(root, taskId);
  document.getElementById('btn-refresh')?.addEventListener('click', rerender);
  document.getElementById('btn-run')?.addEventListener('click', async () => {
    try {
      toast('Eksekusi dimulai', 'AI mengerjakan task di backend…');
      await edge('ai-execute', { task_id: taskId });
    } catch (err) { toast('Gagal memicu eksekusi', err.message, 'error'); }
    setTimeout(rerender, 600);
  });
  document.getElementById('btn-retry')?.addEventListener('click', async () => {
    try {
      toast('Retry dijalankan', 'Antrian disetel ulang, eksekusi ulang di backend…');
      await edge('ai-execute', { task_id: taskId, retry: true });
    } catch (err) { toast('Gagal retry', err.message, 'error'); }
    setTimeout(rerender, 600);
  });
  document.getElementById('btn-cancel')?.addEventListener('click', async () => {
    const ok = await confirmDialog('Batalkan Task', `Yakin membatalkan ${task.task_number}?`, { danger: true, confirmText: 'Batalkan Task' });
    if (!ok) return;
    try {
      await dbUpdate('ai_tasks', taskId, { status: 'cancelled', progress: 0 });
      toast('Task dibatalkan', task.task_number, 'success');
      rerender();
    } catch (err) { toast('Gagal membatalkan', err.message, 'error'); }
  });
  document.getElementById('btn-del')?.addEventListener('click', async () => {
    const ok = await confirmDialog('Hapus Task', `Yakin menghapus ${task.task_number} beserta log-nya?`, { danger: true });
    if (!ok) return;
    try {
      await dbDelete('ai_tasks', taskId);
      toast('Task dihapus', '', 'success');
      location.hash = '#/tasks';
    } catch (err) { toast('Gagal menghapus', err.message, 'error'); }
  });
  document.getElementById('btn-approve')?.addEventListener('click', async () => {
    const { decideApprovalFlow } = await import('./approvals.js');
    const ok = await decideApprovalFlow(appr.id, 'approved', `Disetujui langsung dari halaman task ${task.task_number}.`);
    if (ok) rerender();
  });
  document.getElementById('btn-reject')?.addEventListener('click', async () => {
    const { decideApprovalFlow } = await import('./approvals.js');
    const ok = await decideApprovalFlow(appr.id, 'rejected', `Ditolak dari halaman task ${task.task_number}.`);
    if (ok) rerender();
  });
  document.getElementById('btn-revise')?.addEventListener('click', async () => {
    const { requestRevisionFlow } = await import('./approvals.js');
    const ok = await requestRevisionFlow(appr.id);
    if (ok) rerender();
  });
  document.querySelectorAll('[data-rate]').forEach((b) => {
    b.addEventListener('click', async () => {
      const rating = Number(b.dataset.rate);
      try {
        await dbUpdate('ai_tasks', taskId, { quality_rating: rating });
        toast('Rating tersimpan', `Kualitas ${rating}/5 — terhitung dalam KPI quality score.`, 'success');
        rerender();
      } catch (err) { toast('Gagal memberi rating', err.message, 'error'); }
    });
  });
}
