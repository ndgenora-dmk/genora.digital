// GENORA DIGITAL — Modul: Position Management (CRUD jabatan)
import { dbList, dbInsert, dbUpdate, dbDelete } from '../core/api.js';
import { store } from '../core/store.js';
import { can } from '../core/rbac.js';
import { pageHeader, dataTable, modal, confirmDialog, toast } from '../lib/ui.js';
import { escapeHtml } from '../lib/utils.js';
import { icon } from '../lib/icons.js';

const LEVELS = {
  c_level: 'C-Level', managerial: 'Manajerial', senior: 'Senior', mid: 'Mid', junior: 'Junior',
};

export async function render(root) {
  const editable = can.orgWrite(store.profile?.role);
  let deptMap = {};
  try {
    const { rows: depts } = await dbList('departments', { select: 'id, name, code' });
    deptMap = Object.fromEntries(depts.map((d) => [d.id, `${d.code} ${d.name}`]));
  } catch { /* noop */ }

  root.innerHTML = pageHeader(
    'Position Management',
    'Jabatan, level, dan tanggung jawab yang menjadi acuan karyawan AI.',
    editable ? `<button class="btn btn-primary" id="btn-add-pos">${icon('plus')} Tambah Jabatan</button>` : '',
  );
  const tableWrap = document.createElement('div');
  root.appendChild(tableWrap);

  dataTable(tableWrap, {
    columns: [
      { key: 'title', label: 'Jabatan', tdClass: 't-main' },
      { key: 'level', label: 'Level', render: (r) => `<span class="badge b-navy">${escapeHtml(LEVELS[r.level] ?? r.level)}</span>` },
      { key: 'department_id', label: 'Departemen', render: (r) => escapeHtml(deptMap[r.department_id] ?? 'Umum') },
      { key: 'description', label: 'Deskripsi', render: (r) => escapeHtml((r.description ?? '—').slice(0, 70)) },
      { key: 'responsibilities', label: 'Tanggung Jawab', render: (r) => {
        const items = Array.isArray(r.responsibilities) ? r.responsibilities : [];
        return `<span class="muted small">${items.length} butir</span>`;
      } },
    ],
    searchPlaceholder: 'Cari jabatan…',
    emptyMessage: 'Belum ada jabatan.',
    emptyIcon: 'badge',
    pageSize: 10,
    fetchData: async ({ page, pageSize, search }) => dbList('positions', {
      count: true,
      ilike: search ? ['title', search] : null,
      order: ['created_at', true],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    }),
    rowActions: editable ? (r) => `
      <button class="icon-btn" style="width:30px;height:30px" data-edit="${r.id}" title="Edit">${icon('edit')}</button>
      <button class="icon-btn" style="width:30px;height:30px" data-del="${r.id}" title="Hapus">${icon('trash')}</button>` : null,
  });

  document.getElementById('btn-add-pos')?.addEventListener('click', () => posForm(null, () => render(root)));
  tableWrap.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit]');
    const delBtn = e.target.closest('[data-del]');
    if (editBtn) {
      const row = (await dbList('positions', { eq: { id: editBtn.dataset.edit } })).rows[0];
      posForm(row, () => render(root));
    }
    if (delBtn) {
      const ok = await confirmDialog('Hapus Jabatan', 'Yakin menghapus jabatan ini?', { danger: true, confirmText: 'Hapus' });
      if (!ok) return;
      try {
        await dbDelete('positions', delBtn.dataset.del);
        toast('Jabatan dihapus', '', 'success');
        render(root);
      } catch (err) {
        toast('Gagal menghapus', err.message, 'error');
      }
    }
  });
}

function posForm(row, onDone) {
  const isEdit = !!row;
  let deptOptions = '';
  dbList('departments', { select: 'id, name, code', order: ['code', true] })
    .then(({ rows }) => {
      deptOptions = rows.map((d) => `<option value="${d.id}" ${row?.department_id === d.id ? 'selected' : ''}>${escapeHtml(d.code)} — ${escapeHtml(d.name)}</option>`).join('');
      const sel = m.overlay.querySelector('#f-dept');
      if (sel) sel.innerHTML = `<option value="">Umum (lintas departemen)</option>` + deptOptions;
    });
  const resp = Array.isArray(row?.responsibilities) ? row.responsibilities.join('\n') : '';
  const m = modal({
    title: isEdit ? 'Edit Jabatan' : 'Tambah Jabatan',
    body: `
      <div class="field"><label class="req">Judul Jabatan</label><input id="f-title" maxlength="100" placeholder="Product Manager" value="${escapeHtml(row?.title ?? '')}"/></div>
      <div class="form-row">
        <div class="field"><label>Level</label>
          <select id="f-level">
            ${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}" ${row?.level === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>Departemen</label>
          <select id="f-dept"><option value="">Umum (lintas departemen)</option></select>
        </div>
      </div>
      <div class="field"><label>Deskripsi</label><textarea id="f-desc" style="min-height:70px">${escapeHtml(row?.description ?? '')}</textarea></div>
      <div class="field"><label>Tanggung Jawab (satu per baris)</label><textarea id="f-resp" style="min-height:80px" placeholder="Memimpin rapat mingguan&#10;Menyusun laporan bulanan">${escapeHtml(resp)}</textarea></div>`,
    footer: `
      <button class="btn btn-ghost" data-cancel>Batal</button>
      <button class="btn btn-primary" data-save>${icon('check')} Simpan</button>`,
  });
  m.overlay.querySelector('[data-cancel]').addEventListener('click', m.close);
  m.overlay.querySelector('[data-save]').addEventListener('click', async () => {
    const title = m.overlay.querySelector('#f-title').value.trim();
    if (!title) { toast('Validasi', 'Judul jabatan wajib diisi.', 'warning'); return; }
    const respLines = m.overlay.querySelector('#f-resp').value.split('\n').map((s) => s.trim()).filter(Boolean);
    const payload = {
      title,
      level: m.overlay.querySelector('#f-level').value,
      department_id: m.overlay.querySelector('#f-dept').value || null,
      description: m.overlay.querySelector('#f-desc').value.trim(),
      responsibilities: respLines,
    };
    try {
      if (isEdit) await dbUpdate('positions', row.id, payload);
      else await dbInsert('positions', payload);
      toast(isEdit ? 'Jabatan diperbarui' : 'Jabatan dibuat', title, 'success');
      m.close();
      onDone();
    } catch (err) {
      toast('Gagal menyimpan', err.message, 'error');
    }
  });
}
