// GENORA DIGITAL — Modul: AI Instruction Management (pustaka lintas AI)
import { dbList, dbInsert, dbUpdate, dbDelete } from '../core/api.js';
import { store } from '../core/store.js';
import { can } from '../core/rbac.js';
import { pageHeader, dataTable, modal, confirmDialog, toast, drawer } from '../lib/ui.js';
import { escapeHtml, fmtDateTime } from '../lib/utils.js';
import { icon } from '../lib/icons.js';

const TYPE_LABELS = { system: 'system', behavior: 'behavior', task_template: 'task_template', constraint: 'constraint' };

export async function render(root) {
  const manageable = can.instructionsManage(store.profile?.role);
  let aiMap = {};
  try {
    const { rows: ais } = await dbList('ai_employees', { select: 'id, employee_code, full_name, job_title, avatar_color', order: ['employee_code', true] });
    aiMap = Object.fromEntries(ais.map((a) => [a.id, a]));
  } catch { /* noop */ }

  root.innerHTML = pageHeader(
    'AI Instruction Management',
    'Pustaka instruksi standar yang digabung ke system prompt setiap karyawan AI saat eksekusi.',
    manageable ? `<button class="btn btn-primary" id="btn-add-ins">${icon('plus')} Tambah Instruksi</button>` : '',
  );
  const wrap = document.createElement('div');
  root.appendChild(wrap);

  dataTable(wrap, {
    columns: [
      { key: 'title', label: 'Instruksi', tdClass: 't-main', render: (r) => `
        <div>${escapeHtml(r.title)}</div>
        <div class="muted small">${escapeHtml((r.content ?? '').slice(0, 80))}…</div>` },
      { key: 'ai_employee_id', label: 'Karyawan AI', render: (r) => {
        const ai = aiMap[r.ai_employee_id];
        return ai ? `<span class="chip" style="background:${escapeHtml(ai.avatar_color)};color:#fff">${escapeHtml(ai.employee_code)}</span> ${escapeHtml(ai.full_name)}` : '—';
      } },
      { key: 'instruction_type', label: 'Tipe', render: (r) => `<span class="badge b-navy">${escapeHtml(TYPE_LABELS[r.instruction_type] ?? r.instruction_type)}</span>` },
      { key: 'priority', label: 'Prioritas' },
      { key: 'is_active', label: 'Status', render: (r) => r.is_active
        ? '<span class="badge b-green">Aktif</span>' : '<span class="badge b-gray">Nonaktif</span>' },
      { key: 'version', label: 'Versi', render: (r) => `v${r.version}` },
    ],
    searchPlaceholder: 'Cari instruksi…',
    emptyMessage: 'Belum ada instruksi terdaftar.',
    emptyIcon: 'file',
    pageSize: 12,
    filters: [
      { key: 'ai', label: 'AI', options: Object.entries(aiMap).map(([id, a]) => ({ value: id, label: `${a.employee_code} ${a.full_name}` })) },
      { key: 'state', label: 'Status', options: [{ value: 'true', label: 'Aktif' }, { value: 'false', label: 'Nonaktif' }] },
    ],
    fetchData: async ({ page, pageSize, search, filters }) => {
      const q = {
        count: true,
        order: ['priority', false],
        limit: pageSize,
        offset: (page - 1) * pageSize,
      };
      if (search) q.ilike = ['title', search];
      const eq = {};
      if (filters.ai) eq.ai_employee_id = filters.ai;
      if (filters.state) eq.is_active = filters.state === 'true';
      if (Object.keys(eq).length) q.eq = eq;
      return dbList('ai_instructions', q);
    },
    onRowClick: async (row) => {
      const ai = aiMap[row.ai_employee_id];
      drawer({
        title: row.title,
        body: `
          <div class="flex-between mb">
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <span class="badge b-navy">${escapeHtml(ai ? ai.employee_code : '—')} ${escapeHtml(ai?.full_name ?? '')}</span>
              <span class="badge ${row.is_active ? 'b-green' : 'b-gray'}">${row.is_active ? 'Aktif' : 'Nonaktif'}</span>
              <span class="badge b-purple">v${row.version}</span>
            </div>
            <span class="muted small">${fmtDateTime(row.created_at)}</span>
          </div>
          <pre class="code-block">${escapeHtml(row.content)}</pre>`,
        footer: manageable ? `
          <button class="btn btn-outline" id="dw-toggle">${icon(row.is_active ? 'stop' : 'play')} ${row.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button>
          <button class="btn btn-danger" id="dw-del">${icon('trash')} Hapus</button>` : '',
      });
      document.getElementById('dw-toggle')?.addEventListener('click', async () => {
        try {
          await dbUpdate('ai_instructions', row.id, { is_active: !row.is_active });
          toast('Status diubah', row.title, 'success');
          document.querySelector('.drawer-overlay')?.click();
          render(root);
        } catch (err) { toast('Gagal', err.message, 'error'); }
      });
      document.getElementById('dw-del')?.addEventListener('click', async () => {
        const ok = await confirmDialog('Hapus Instruksi', 'Yakin menghapus instruksi ini?', { danger: true });
        if (!ok) return;
        try {
          await dbDelete('ai_instructions', row.id);
          toast('Instruksi dihapus', '', 'success');
          document.querySelector('.drawer-overlay')?.click();
          render(root);
        } catch (err) { toast('Gagal', err.message, 'error'); }
      });
    },
  });

  document.getElementById('btn-add-ins')?.addEventListener('click', () => insForm(aiMap, () => render(root)));
}

function insForm(aiMap, onDone) {
  const options = Object.entries(aiMap).map(([id, a]) => `<option value="${id}">${escapeHtml(a.employee_code)} — ${escapeHtml(a.full_name)}</option>`).join('');
  const m = modal({
    title: 'Tambah Instruksi',
    body: `
      <div class="field"><label class="req">Karyawan AI</label><select id="f-ai"><option value="">— Pilih AI —</option>${options}</select></div>
      <div class="field"><label class="req">Judul</label><input id="f-title" maxlength="150"/></div>
      <div class="field"><label class="req">Isi Instruksi</label><textarea id="f-content" style="min-height:120px"></textarea></div>
      <div class="form-row">
        <div class="field"><label>Tipe</label>
          <select id="f-type">
            <option value="behavior">behavior</option><option value="system">system</option>
            <option value="task_template">task_template</option><option value="constraint">constraint</option>
          </select>
        </div>
        <div class="field"><label>Prioritas</label><input id="f-prio" type="number" value="5" min="0" max="99"/></div>
      </div>`,
    footer: `
      <button class="btn btn-ghost" data-cancel>Batal</button>
      <button class="btn btn-primary" data-save>${icon('check')} Simpan</button>`,
  });
  m.overlay.querySelector('[data-cancel]').addEventListener('click', m.close);
  m.overlay.querySelector('[data-save]').addEventListener('click', async () => {
    const aiId = m.overlay.querySelector('#f-ai').value;
    const title = m.overlay.querySelector('#f-title').value.trim();
    const content = m.overlay.querySelector('#f-content').value.trim();
    if (!aiId || !title || !content) { toast('Validasi', 'AI, judul, dan isi instruksi wajib diisi.', 'warning'); return; }
    try {
      await dbInsert('ai_instructions', {
        ai_employee_id: aiId, title, content,
        instruction_type: m.overlay.querySelector('#f-type').value,
        priority: Number(m.overlay.querySelector('#f-prio').value || 0),
        is_active: true, version: 1, created_by: store.user?.id ?? null,
      });
      toast('Instruksi ditambahkan', title, 'success');
      m.close();
      onDone();
    } catch (err) { toast('Gagal menyimpan', err.message, 'error'); }
  });
}
