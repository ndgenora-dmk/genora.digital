// GENORA DIGITAL — Modul: Organization Management
// Visualisasi struktur organisasi: CEO (manusia) -> kepala departemen (AI) -> anggota AI.
import { dbList } from '../core/api.js';
import { store } from '../core/store.js';
import { pageHeader, loadingBlock, stateBox } from '../lib/ui.js';
import { escapeHtml, initials } from '../lib/utils.js';
import { icon } from '../lib/icons.js';

export async function render(root) {
  root.innerHTML = loadingBlock('Menyusun struktur organisasi…');
  try {
    const [{ rows: departments }, { rows: ais }] = await Promise.all([
      dbList('departments', { order: ['created_at', true] }),
      dbList('ai_employees', {
        select: 'id, employee_code, full_name, job_title, department_id, reporting_manager_id, status, avatar_color, position_id, positions(title)',
        order: ['employee_code', true],
      }),
    ]);
    const ownerRows = store.profile?.role === 'owner'
      ? [store.profile]
      : (await dbList('profiles', { select: 'id, full_name, role', eq: { role: 'owner' }, limit: 1 })).rows;
    const ceo = ownerRows[0] ?? null;

    const headsByDept = new Map();
    const membersByDept = new Map();
    for (const d of departments) {
      headsByDept.set(d.id, ais.find((a) => a.id === d.head_ai_id) ?? null);
      membersByDept.set(d.id, ais.filter((a) => a.department_id === d.id && a.id !== d.head_ai_id));
    }

    root.innerHTML = `
      ${pageHeader('Organization Management',
        'Struktur Semi-Autonomous AI Business: CEO manusia di puncak, departemen dijalankan karyawan AI.',
        `<span class="chip">${icon('users')} ${ais.length} Karyawan AI</span>
         <span class="chip">${icon('building')} ${departments.length} Departemen</span>`)}
      <div class="card">
        <div class="org-tree">
          <div class="org-level">
            <div class="org-node">
              <div class="org-card ceo">
                <div class="o-role">Chief Executive Officer (Manusia)</div>
                <div class="o-name">${ceo ? escapeHtml(ceo.full_name) : 'CEO (belum ada akun owner)'}</div>
                <div class="o-sub">Pengambil keputusan tertinggi · ${ais.length + 1} anggota di bawahnya</div>
              </div>
            </div>
          </div>
          <div class="org-level">
            ${departments.filter((d) => d.status === 'active').map((d) => {
              const head = headsByDept.get(d.id);
              const members = membersByDept.get(d.id) ?? [];
              return `
              <div class="org-node">
                <div class="org-card head">
                  <div class="o-role">${escapeHtml(d.code)} · ${escapeHtml(d.name)}</div>
                  ${head ? `
                    <div class="o-name">${escapeHtml(head.full_name)}</div>
                    <div class="o-sub">${escapeHtml(head.employee_code)} · ${escapeHtml(head.job_title)}</div>` : `
                    <div class="o-name muted">Kepala belum ditetapkan</div>`}
                  <div class="o-sub">${members.length} anggota AI</div>
                </div>
                <div class="org-level" style="flex-direction:column;align-items:center;gap:8px">
                  ${members.map((m) => `
                    <div class="org-node" style="display:inline-block">
                      <div class="org-card" style="min-width:170px;padding:9px 12px">
                        <div class="o-name" style="font-size:13px">${escapeHtml(m.full_name)}</div>
                        <div class="o-sub">${escapeHtml(m.employee_code)} · ${escapeHtml(m.job_title)}</div>
                        <div class="o-sub">${escapeHtml(m.positions?.title ?? '')}</div>
                      </div>
                    </div>`).join('')}
                </div>
              </div>`;
            }).join('')}
          </div>
        </div>
      </div>

      <div class="grid grid-cols-3 mt">
        ${departments.map((d) => {
          const head = headsByDept.get(d.id);
          const members = membersByDept.get(d.id) ?? [];
          return `
          <div class="card pad-sm">
            <div class="flex-between">
              <div>
                <div class="card-title" style="margin-bottom:0">${escapeHtml(d.name)}</div>
                <div class="muted small">${escapeHtml(d.code)} · ${escapeHtml(d.description ?? '')}</div>
              </div>
              <span class="badge ${d.status === 'active' ? 'b-green' : 'b-gray'}">${d.status === 'active' ? 'Aktif' : 'Nonaktif'}</span>
            </div>
            <div class="divider" style="margin:10px 0"></div>
            <div class="muted small">
              ${icon('robot', '')} Kepala: <strong>${head ? escapeHtml(head.full_name) : '—'}</strong><br/>
              Anggota AI: ${members.length ? members.map((m) => escapeHtml(m.employee_code)).join(', ') : '—'}
            </div>
          </div>`;
        }).join('')}
      </div>`;
  } catch (err) {
    root.innerHTML = stateBox(String(err.message ?? err), 'Gagal memuat struktur organisasi', 'alert');
  }
}
