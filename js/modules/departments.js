// GENORA DIGITAL — Modul: Department Management (CRUD departemen)
import { dbList, dbInsert, dbUpdate, dbDelete } from '../core/api.js';
import { store } from '../core/store.js';
import { can } from '../core/rbac.js';
import { pageHeader, dataTable, modal, confirmDialog, toast, stateBox } from '../lib/ui.js';
import { escapeHtml } from '../lib/utils.js';
import { icon } from '../lib/icons.js';

let cachedAis = [];

export async function render(root) {
  const role = store.profile?.role;
  const editable = can.deptManage(role);
  let headMap = {};
  try {
    cachedAis = (await dbList('ai_employees', { select: 'id, employee_code, full_name, job_title', order: ['employee_code', true] })).rows;
    headMap = Object.fromEntries(cachedAis.map((a) => [a.id, `${a.employee_code} ${a.full_name}`]));
  } catch { /* tabel tetap tampil */ }

  const canWrite = editable;
  root.innerHTML = pageHeader(
    'Department Management',
    'Departmen adalah unit kerja yang menampung karyawan AI dan human user.',
    canWrite ? `<button class="btn btn-primary" id="btn-add-dept">${icon('plus')} Tambah Departemen</button>` : '',
  );
  const tableWrap = document.createElement('div');
  root.appendChild(tableWrap);

  dataTable(tableWrap, {
    columns: [
      { key: 'code', label: 'Kode', render: (r) => `<span class="chip">${escapeHtml(r.code)}</span>` },
      { key: 'name', label: 'Departemen', tdClass: 't-main' },
      { key: 'description', label: 'Deskripsi', render: (r) => escapeHtml((r.description ?? '—').slice(0, 70)) },
      { key: 'head_ai_id', label: 'Kepala (AI)', render: (r) => escapeHtml(headMap[r.head_ai_id] ?? '—') },
      { key: 'status', label: 'Status', render: (r) => r.status === 'active'
        ? '<span class="badge b-green">Aktif</span>' : '<span class="badge b-gray">Nonaktif</span>' },
    ],
    searchPlaceholder: 'Cari departemen…',
    searchKeys: ['name', 'code'],
    emptyMessage: 'Belum ada departemen. Tambahkan departemen pertama.',
    emptyIcon: 'building',
    pageSize: 10,
    fetchData: async ({ page, pageSize, search }) => {
      const res = await dbList('departments', {
        count: true,
        ilike: search ? ['name', search] : null,
        or: search ? `name.ilike.%${search}%,code.ilike.%${search}%` : null,
        order: ['created_at', true],
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      return res;
    },
    rowActions: editable ? (r) => `
      <button class="icon-btn" style="width:30px;height:30px" data-edit="${r.id}" title="Edit">${icon('edit')}</button>
      <button class="icon-btn" style="width:30px;height:30px" data-del="${r.id}" title="Hapus">${icon('trash')}</button>` : null,
  });

  document.getElementById('btn-add-dept')?.addEventListener('click', () => deptForm(null, () => render(root)));
  tableWrap.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit]');
    const delBtn = e.target.closest('[data-del]');
    if (editBtn) {
      const row = (await dbList('departments', { eq: { id: editBtn.dataset.edit } })).rows[0];
      deptForm(row, () => render(root));
    }
    if (delBtn) {
      const ok = await confirmDialog('Hapus Departemen',
        'Departemen akan dihapus. Karyawan AI pada departemen ini akan gagal jika masih terikat (FK restrict). Yakin?',
        { danger: true, confirmText: 'Hapus' });
      if (!ok) return;
      try {
        await dbDelete('departments', delBtn.dataset.del);
        toast('Departemen dihapus', '', 'success');
        render(root);
      } catch (err) {
        toast('Gagal menghapus', err.message, 'error');
      }
    }
  });
}

function deptForm(row, onDone) {
  const isEdit = !!row;
  const options = cachedAis.map((a) => `<option value="${a.id}" ${row?.head_ai_id === a.id ? 'selected' : ''}>${escapeHtml(a.employee_code)} — ${escapeHtml(a.full_name)} (${escapeHtml(a.job_title)})</option>`).join('');
  const m = modal({
    title: isEdit ? 'Edit Departemen' : 'Tambah Departemen',
    body: `
      <div class="form-row">
        <div class="field"><label class="req">Kode</label><input id="f-code" maxlength="10" placeholder="OPS" value="${escapeHtml(row?.code ?? '')}"/></div>
        <div class="field"><label class="req">Nama Departemen</label><input id="f-name" maxlength="100" placeholder="Operations" value="${escapeHtml(row?.name ?? '')}"/></div>
      </div>
      <div class="field"><label>Deskripsi</label><textarea id="f-desc" placeholder="Tanggung jawab utama departemen…">${escapeHtml(row?.description ?? '')}</textarea></div>
      <div class="form-row">
        <div class="field"><label>Kepala Departemen (AI)</label>
          <select id="f-head"><option value="">— Belum ditetapkan —</option>${options}</select>
        </div>
        <div class="field"><label>Status</label>
          <select id="f-status">
            <option value="active" ${row?.status !== 'inactive' ? 'selected' : ''}>Aktif</option>
            <option value="inactive" ${row?.status === 'inactive' ? 'selected' : ''}>Nonaktif</option>
          </select>
        </div>
      </div>
      <div class="field"><label>Anggaran (opsional, Rp)</label><input id="f-budget" type="number" min="0" step="1000000" value="${Number(row?.budget ?? 0)}"/></div>`,
    footer: `
      <button class="btn btn-ghost" data-cancel>Batal</button>
      <button class="btn btn-primary" data-save>${icon('check')} Simpan</button>`,
  });

  m.overlay.querySelector('[data-cancel]').addEventListener('click', m.close);
  m.overlay.querySelector('[data-save]').addEventListener('click', async () => {
    const code = m.overlay.querySelector('#f-code').value.trim().toUpperCase();
    const name = m.overlay.querySelector('#f-name').value.trim();
    if (!code || !name) { toast('Validasi', 'Kode dan nama departemen wajib diisi.', 'warning'); return; }
    const payload = {
      code, name,
      description: m.overlay.querySelector('#f-desc').value.trim(),
      head_ai_id: m.overlay.querySelector('#f-head').value || null,
      status: m.overlay.querySelector('#f-status').value,
      budget: Number(m.overlay.querySelector('#f-budget').value || 0),
    };
    try {
      if (isEdit) await dbUpdate('departments', row.id, payload);
      else await dbInsert('departments', payload);
      toast(isEdit ? 'Departemen diperbarui' : 'Departemen dibuat', name, 'success');
      m.close();
      onDone();
    } catch (err) {
      toast('Gagal menyimpan', err.message, 'error');
    }
  });
}
