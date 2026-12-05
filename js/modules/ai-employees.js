// GENORA DIGITAL — Modul: AI Employee Management + AI Employee Profile
import { dbList, dbInsert, dbUpdate, dbDelete } from '../core/api.js';
import { store } from '../core/store.js';
import { can } from '../core/rbac.js';
import { pageHeader, modal, confirmDialog, toast, stateBox, loadingBlock, progressBar, kvList, drawer } from '../lib/ui.js';
import { escapeHtml, initials, fmtDateTime, fmtNumber, fmtUsd, fmtDuration, AI_STATUS, TASK_STATUS, truncate } from '../lib/utils.js';
import { icon } from '../lib/icons.js';
import { mdToHtml } from '../lib/markdown.js';

let deptCache = [];
let posCache = [];
let aiCache = [];

export async function render(root, params = {}) {
  if (params?.id) return renderProfile(root, params.id);

  root.innerHTML = loadingBlock('Memuat karyawan AI…');
  try {
    const [{ rows: depts }, { rows: ais }] = await Promise.all([
      dbList('departments', { order: ['code', true] }),
      dbList('ai_employees', {
        select: '*, departments!ai_employees_department_id_fkey(name, code), positions(title)',
        order: ['employee_code', true],
      }),
    ]);
    deptCache = depts;
    aiCache = ais;
  } catch (err) {
    root.innerHTML = stateBox(String(err.message ?? err), 'Gagal memuat data', 'alert');
    return;
  }

  const editable = can.aiManage(store.profile?.role);
  const deptName = (id) => deptCache.find((d) => d.id === id)?.name ?? '—';

  root.innerHTML = `
    ${pageHeader(
      'AI Employee Management',
      `${aiCache.length} karyawan AI terdaftar. Klik kartu untuk membuka profil lengkap.`,
      `<select id="f-dept" class="toolbar-select" style="border:1px solid var(--border-strong);border-radius:10px;padding:8px 10px;background:#fff">
         <option value="">Semua Departemen</option>
         ${deptCache.map((d) => `<option value="${d.id}">${escapeHtml(d.code)} — ${escapeHtml(d.name)}</option>`).join('')}
       </select>
       <select id="f-status" style="border:1px solid var(--border-strong);border-radius:10px;padding:8px 10px;background:#fff">
         <option value="">Semua Status</option>
         <option value="active">Aktif</option><option value="inactive">Nonaktif</option><option value="on_leave">Cuti</option>
       </select>
       ${editable ? `<button class="btn btn-primary" id="btn-add-ai">${icon('plus')} Rekrut AI Baru</button>` : ''}`,
    )}
    <div id="ai-grid" class="grid grid-cards"></div>`;

  const grid = document.getElementById('ai-grid');
  const applyFilter = () => {
    const fd = document.getElementById('f-dept').value;
    const fs = document.getElementById('f-status').value;
    const list = aiCache.filter((a) => (!fd || a.department_id === fd) && (!fs || a.status === fs));
    grid.innerHTML = list.length ? list.map((a) => `
      <div class="ai-card" data-id="${a.id}" role="button" tabindex="0">
        <div class="ai-top">
          <div class="ai-avatar" style="background:${escapeHtml(a.avatar_color)}">${escapeHtml(a.employee_code.replace('AI', ''))}</div>
          <div style="min-width:0">
            <div class="ai-name">${escapeHtml(a.full_name)}</div>
            <div class="ai-title">${escapeHtml(a.employee_code)} · ${escapeHtml(a.job_title)}</div>
          </div>
        </div>
        <div class="ai-meta">
          <span class="badge b-navy">${escapeHtml(deptName(a.department_id))}</span>
          ${badgeStatus(a.status)}
          <span class="badge ${a.provider === 'openai' ? 'b-green' : 'b-blue'}">${escapeHtml(a.provider)}</span>
        </div>
        <div class="muted small" style="font-size:12px">${escapeHtml(a.positions?.title ?? '')} · ${escapeHtml((Array.isArray(a.skills) ? a.skills : []).slice(0, 3).join(', '))}</div>
        <div class="ai-foot">
          <button class="btn btn-sm btn-outline" data-view="${a.id}">${icon('eye')} Profil</button>
          ${editable ? `<button class="btn btn-sm btn-outline" data-edit="${a.id}">${icon('edit')} Edit</button>` : ''}
        </div>
      </div>`).join('') : stateBox('Tidak ada karyawan AI yang cocok dengan filter.', 'Tidak ditemukan', 'robot');
  };
  applyFilter();
  document.getElementById('f-dept').addEventListener('change', applyFilter);
  document.getElementById('f-status').addEventListener('change', applyFilter);

  document.getElementById('btn-add-ai')?.addEventListener('click', () => aiForm(null, () => render(root)));
  grid.addEventListener('click', (e) => {
    const view = e.target.closest('[data-view]');
    const edit = e.target.closest('[data-edit]');
    if (view) location.hash = `#/ai-employees/${view.dataset.view}`;
    else if (edit) {
      e.stopPropagation();
      aiForm(aiCache.find((a) => a.id === edit.dataset.edit), () => render(root));
    } else {
      const card = e.target.closest('.ai-card');
      if (card) location.hash = `#/ai-employees/${card.dataset.id}`;
    }
  });
}

export async function renderProfile(root, aiId) {
  root.innerHTML = loadingBlock('Memuat profil karyawan AI…');
  let ai;
  try {
    const { rows } = await dbList('ai_employees', { select: '*, departments!ai_employees_department_id_fkey(name, code), positions(title)', eq: { id: aiId } });
    ai = rows[0];
    if (!ai) throw new Error('Karyawan AI tidak ditemukan.');
  } catch (err) {
    root.innerHTML = stateBox(String(err.message ?? err), 'Profil tidak ditemukan', 'alert');
    return;
  }

  const editable = can.aiManage(store.profile?.role);
  const [{ rows: perf }, { rows: recentTasks }, { rows: instructions }, { rows: allAis }, { rows: depts }, { rows: poss }] = await Promise.all([
    dbList('v_ai_performance', { eq: { id: aiId } }),
    dbList('ai_tasks', { select: 'id, task_number, title, status, priority, created_at', eq: { assigned_ai_id: aiId }, order: ['created_at', false], limit: 8 }),
    dbList('ai_instructions', { eq: { ai_employee_id: aiId }, order: ['priority', false] }),
    dbList('ai_employees', { select: 'id, employee_code, full_name', order: ['employee_code', true] }),
    dbList('departments', { order: ['code', true] }),
    dbList('positions', { order: ['title', true] }),
  ]).catch((err) => { throw err; });

  const p = perf[0] ?? {};
  const manager = allAis.find((a) => a.id === ai.reporting_manager_id);
  const skills = Array.isArray(ai.skills) ? ai.skills : [];

  root.innerHTML = `
    <div class="flex-between mb">
      <a class="btn btn-sm btn-ghost" href="#/ai-employees">${icon('arrowRight')} Kembali ke daftar</a>
      <div style="display:flex;gap:8px">
        ${editable ? `<button class="btn btn-outline" id="btn-edit-ai">${icon('edit')} Edit Profil</button>` : ''}
        <a class="btn btn-primary" href="#/workspace">${icon('chat')} Chat dengan AI ini</a>
      </div>
    </div>

    <div class="card mb">
      <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
        <div class="ai-avatar" style="background:${escapeHtml(ai.avatar_color)};width:64px;height:64px;border-radius:16px;font-size:20px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800">
          ${escapeHtml(ai.employee_code.replace('AI', ''))}
        </div>
        <div style="flex:1;min-width:220px">
          <h2 style="font-size:20px">${escapeHtml(ai.full_name)}</h2>
          <div class="muted">${escapeHtml(ai.employee_code)} · ${escapeHtml(ai.job_title)} · ${escapeHtml(ai.departments?.name ?? '')}</div>
          <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">
            ${badgeStatus(ai.status)}
            <span class="badge ${ai.provider === 'openai' ? 'b-green' : 'b-blue'}">${escapeHtml(ai.provider)} · ${escapeHtml(ai.model)}</span>
            <span class="badge b-navy">${escapeHtml(ai.positions?.title ?? '')}</span>
            ${manager ? `<span class="badge b-gray">Melapor ke ${escapeHtml(manager.employee_code)} ${escapeHtml(manager.full_name)}</span>` : '<span class="badge b-gray">Melapor ke CEO (manusia)</span>'}
          </div>
        </div>
        <div class="muted small" style="text-align:right">
          Dibuat ${fmtDateTime(ai.created_at)}<br/>Diperbarui ${fmtDateTime(ai.updated_at)}
        </div>
      </div>
    </div>

    <div class="grid grid-stats mb">
      ${miniStat('Task Total', fmtNumber(p.total_tasks ?? 0), 'tasks')}
      ${miniStat('Completion Rate', `${fmtNumber(p.completion_rate ?? 0)}%`, 'check')}
      ${miniStat('Success Rate', `${fmtNumber(p.success_rate ?? 0)}%`, 'zap')}
      ${miniStat('Quality Score', `${fmtNumber(p.quality_score ?? 0)}/5`, 'star')}
      ${miniStat('Token Terpakai', fmtNumber(p.total_tokens ?? 0), 'coins')}
      ${miniStat('Estimasi Biaya', fmtUsd(p.total_cost_usd ?? 0), 'coins')}
    </div>

    <div class="tabs" id="profile-tabs">
      <button class="tab-btn active" data-tab="info">Ringkasan</button>
      <button class="tab-btn" data-tab="sysinst">Instruksi Sistem</button>
      <button class="tab-btn" data-tab="lib">Pustaka Instruksi (${instructions.length})</button>
      <button class="tab-btn" data-tab="perf">Kinerja</button>
      <button class="tab-btn" data-tab="tasks">Task Terbaru (${recentTasks.length})</button>
    </div>
    <div id="tab-body"></div>`;

  const tabBody = document.getElementById('tab-body');
  const renderTab = (tab) => {
    if (tab === 'info') {
      tabBody.innerHTML = `
        <div class="split-even">
          <div class="card">
            <div class="card-title">Deskripsi Pekerjaan</div>
            <p class="muted" style="font-size:13.5px">${escapeHtml(ai.job_description || '—')}</p>
            <div class="divider"></div>
            <div class="card-title">Keahlian</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              ${skills.map((s) => `<span class="chip">${escapeHtml(s)}</span>`).join('') || '<span class="muted">—</span>'}
            </div>
          </div>
          <div class="card">
            <div class="card-title">Konfigurasi AI</div>
            ${kvList([
              ['Provider', escapeHtml(ai.provider)],
              ['Model', `<code class="inline">${escapeHtml(ai.model)}</code>`],
              ['Temperature', escapeHtml(String(ai.temperature))],
              ['Max Output Token', fmtNumber(ai.max_output_tokens)],
              ['Status', escapeHtml(AI_STATUS[ai.status]?.label ?? ai.status)],
              ['Departemen', escapeHtml(ai.departments?.name ?? '')],
              ['Posisi', escapeHtml(ai.positions?.title ?? '')],
            ])}
          </div>
        </div>`;
    } else if (tab === 'sysinst') {
      tabBody.innerHTML = `
        <div class="card">
          <div class="flex-between">
            <div>
              <div class="card-title">System Instructions</div>
              <div class="card-sub" style="margin-bottom:0">Prompt identitas &amp; perilaku yang dikirim ke provider setiap eksekusi.</div>
            </div>
            ${editable ? '<button class="btn btn-sm btn-primary" id="btn-save-sysinst">' + icon('check') + ' Simpan</button>' : ''}
          </div>
          ${editable ? `
            <div class="field mt"><textarea id="sysinst-text" style="min-height:220px;font-family:var(--font-mono);font-size:12.5px">${escapeHtml(ai.system_instructions)}</textarea></div>`
            : `<pre class="code-block mt">${escapeHtml(ai.system_instructions || '—')}</pre>`}
        </div>`;
      document.getElementById('btn-save-sysinst')?.addEventListener('click', async () => {
        try {
          await dbUpdate('ai_employees', aiId, { system_instructions: document.getElementById('sysinst-text').value });
          toast('Instruksi sistem tersimpan', 'Perubahan berlaku untuk eksekusi berikutnya.', 'success');
        } catch (err) {
          toast('Gagal menyimpan', err.message, 'error');
        }
      });
    } else if (tab === 'lib') {
      const canManage = can.instructionsManage(store.profile?.role);
      tabBody.innerHTML = `
        <div class="card">
          <div class="flex-between">
            <div>
              <div class="card-title">Pustaka Instruksi</div>
              <div class="card-sub" style="margin-bottom:0">Instruksi tambahan yang digabung ke system prompt (status aktif saja).</div>
            </div>
            ${canManage ? `<button class="btn btn-sm btn-primary" id="btn-add-ins">${icon('plus')} Tambah</button>` : ''}
          </div>
          <div class="stack mt" style="gap:10px">
            ${instructions.length ? instructions.map((i) => `
              <div class="card pad-sm" style="border-left:3px solid ${i.is_active ? 'var(--success)' : 'var(--border-strong)'}">
                <div class="flex-between">
                  <div style="min-width:0">
                    <strong style="font-size:13.5px">${escapeHtml(i.title)}</strong>
                    <span class="badge ${i.is_active ? 'b-green' : 'b-gray'}" style="margin-left:8px">${i.is_active ? 'Aktif' : 'Nonaktif'}</span>
                    <span class="badge b-navy" style="margin-left:4px">${escapeHtml(i.instruction_type)}</span>
                  </div>
                  ${canManage ? `
                  <div style="display:flex;gap:6px;flex:none">
                    <button class="icon-btn" style="width:30px;height:30px" data-ins-toggle="${i.id}" title="${i.is_active ? 'Nonaktifkan' : 'Aktifkan'}">${icon(i.is_active ? 'stop' : 'play')}</button>
                    <button class="icon-btn" style="width:30px;height:30px" data-ins-del="${i.id}" title="Hapus">${icon('trash')}</button>
                  </div>` : ''}
                </div>
                <p class="muted small" style="margin-top:6px;white-space:pre-wrap">${escapeHtml(i.content)}</p>
                <div class="muted small">Prioritas ${i.priority} · v${i.version} · ${fmtDateTime(i.created_at)}</div>
              </div>`).join('') : stateBox('Belum ada instruksi di pustaka.', 'Pustaka kosong', 'file')}
          </div>
        </div>`;

      document.getElementById('btn-add-ins')?.addEventListener('click', () => {
        instructionForm(aiId, () => renderTab('lib'));
      });
      tabBody.querySelectorAll('[data-ins-toggle]').forEach((b) => {
        b.addEventListener('click', async () => {
          const item = instructions.find((x) => x.id === b.dataset.insToggle);
          try {
            await dbUpdate('ai_instructions', item.id, { is_active: !item.is_active });
            toast('Status instruksi diubah', item.title, 'success');
            renderTab('lib');
          } catch (err) { toast('Gagal', err.message, 'error'); }
        });
      });
      tabBody.querySelectorAll('[data-ins-del]').forEach((b) => {
        b.addEventListener('click', async () => {
          const ok = await confirmDialog('Hapus Instruksi', 'Yakin menghapus instruksi ini?', { danger: true });
          if (!ok) return;
          try {
            await dbDelete('ai_instructions', b.dataset.insDel);
            toast('Instruksi dihapus', '', 'success');
            renderTab('lib');
          } catch (err) { toast('Gagal', err.message, 'error'); }
        });
      });
    } else if (tab === 'perf') {
      tabBody.innerHTML = `
        <div class="card">
          <div class="card-title">Metrik Kinerja (dihitung dari data aktivitas aktual)</div>
          ${kvList([
            ['Total Task', fmtNumber(p.total_tasks)],
            ['Selesai / Gagal', `${fmtNumber(p.completed_tasks)} / ${fmtNumber(p.failed_tasks)}`],
            ['Aktif (antrian/berjalan)', fmtNumber(p.active_tasks)],
            ['Completion Rate', `${fmtNumber(p.completion_rate)}%`],
            ['Success Rate', `${fmtNumber(p.success_rate)}%`],
            ['Rata-rata Waktu Proses', fmtDuration((p.avg_processing_seconds ?? 0) * 1000)],
            ['Revision Rate', `${fmtNumber(p.revision_rate)}%`],
            ['API Calls', fmtNumber(p.api_calls)],
            ['Rata-rata Durasi API', fmtDuration(p.avg_api_duration_ms)],
            ['Token (prompt+completion)', fmtNumber(p.total_tokens)],
            ['Estimasi Biaya', fmtUsd(p.total_cost_usd)],
            ['Quality Score (rating CEO)', p.quality_score ? `${fmtNumber(p.quality_score)} / 5` : 'Belum dinilai'],
          ])}
          <p class="muted small mt">${icon('alert')} Metrik dihitung langsung dari tabel ai_tasks &amp; ai_usage_logs — bukan angka simulasi.</p>
        </div>`;
    } else if (tab === 'tasks') {
      tabBody.innerHTML = recentTasks.length ? `
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>Task</th><th>Judul</th><th>Status</th><th>Prioritas</th><th>Dibuat</th></tr></thead>
          <tbody>
            ${recentTasks.map((t) => `
              <tr style="cursor:pointer" data-task="${t.id}">
                <td class="t-main">${escapeHtml(t.task_number)}</td>
                <td>${escapeHtml(truncate(t.title, 50))}</td>
                <td><span class="badge ${(TASK_STATUS[t.status] ?? {}).cls ?? 'b-gray'}">${escapeHtml((TASK_STATUS[t.status] ?? {}).label ?? t.status)}</span></td>
                <td class="muted">${escapeHtml(t.priority)}</td>
                <td class="muted small">${fmtDateTime(t.created_at)}</td>
              </tr>`).join('')}
          </tbody></table></div>`
        : stateBox('Belum ada tugas untuk AI ini. Delegasikan lewat AI Workspace atau Task Management.', 'Belum ada task', 'tasks');
      tabBody.querySelectorAll('[data-task]').forEach((tr) => {
        tr.addEventListener('click', () => location.hash = `#/tasks/${tr.dataset.task}`);
      });
    }
  };
  renderTab('info');
  document.getElementById('profile-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-btn');
    if (!btn) return;
    document.querySelectorAll('#profile-tabs .tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    renderTab(btn.dataset.tab);
  });

  document.getElementById('btn-edit-ai')?.addEventListener('click', () => {
    aiForm(ai, () => renderProfile(root, aiId), depts, poss, allAis);
  });
}

function miniStat(label, value, iconName) {
  return `
    <div class="stat-card pad-sm">
      <div class="stat-ico" style="background:var(--navy-700);width:38px;height:38px">${icon(iconName)}</div>
      <div class="stat-body">
        <div class="stat-label">${escapeHtml(label)}</div>
        <div class="stat-value" style="font-size:18px">${escapeHtml(String(value))}</div>
      </div>
    </div>`;
}

function badgeStatus(s) {
  const d = AI_STATUS[s] ?? { label: s, cls: 'b-gray' };
  return `<span class="badge ${d.cls}">${escapeHtml(d.label)}</span>`;
}

// ---------------------------------------------------------------------------
// Form tambah/edit AI Employee
// ---------------------------------------------------------------------------
export function aiForm(row, onDone, depts, poss, allAis) {
  const isEdit = !!row;
  const skillsStr = Array.isArray(row?.skills) ? row.skills.join(', ') : '';
  const m = modal({
    title: isEdit ? `Edit ${row.employee_code} — ${row.full_name}` : 'Rekrut Karyawan AI Baru',
    size: 'wide',
    body: `
      <div class="form-row">
        <div class="field"><label class="req">Employee ID</label><input id="f-code" placeholder="AI016" value="${escapeHtml(row?.employee_code ?? '')}" ${isEdit ? 'readonly style="background:var(--surface-2)"' : ''}/></div>
        <div class="field"><label class="req">Nama Lengkap</label><input id="f-name" value="${escapeHtml(row?.full_name ?? '')}"/></div>
      </div>
      <div class="form-row">
        <div class="field"><label class="req">Job Title</label><input id="f-title" value="${escapeHtml(row?.job_title ?? '')}"/></div>
        <div class="field"><label>Departemen</label>
          <select id="f-dept">${(depts ?? []).map((d) => `<option value="${d.id}" ${row?.department_id === d.id ? 'selected' : ''}>${escapeHtml(d.code)} — ${escapeHtml(d.name)}</option>`).join('')}</select>
        </div>
      </div>
      <div class="form-row">
        <div class="field"><label>Posisi</label>
          <select id="f-pos"><option value="">—</option>${(poss ?? []).map((p) => `<option value="${p.id}" ${row?.position_id === p.id ? 'selected' : ''}>${escapeHtml(p.title)}</option>`).join('')}</select>
        </div>
        <div class="field"><label>Reporting Manager (AI)</label>
          <select id="f-mgr"><option value="">— CEO (manusia) —</option>${(allAis ?? []).filter((a) => a.id !== row?.id).map((a) => `<option value="${a.id}" ${row?.reporting_manager_id === a.id ? 'selected' : ''}>${escapeHtml(a.employee_code)} ${escapeHtml(a.full_name)}</option>`).join('')}</select>
        </div>
      </div>
      <div class="field"><label class="req">Job Description</label><textarea id="f-desc" style="min-height:70px">${escapeHtml(row?.job_description ?? '')}</textarea></div>
      <div class="field"><label>Skills (pisahkan dengan koma)</label><input id="f-skills" value="${escapeHtml(skillsStr)}"/></div>
      <div class="field"><label class="req">System Instructions</label><textarea id="f-sys" style="min-height:130px;font-family:var(--font-mono);font-size:12.5px">${escapeHtml(row?.system_instructions ?? '')}</textarea></div>
      <div class="form-row">
        <div class="field"><label>Provider</label>
          <select id="f-provider">
            <option value="gemini" ${row?.provider !== 'openai' ? 'selected' : ''}>Gemini</option>
            <option value="openai" ${row?.provider === 'openai' ? 'selected' : ''}>OpenAI</option>
          </select>
        </div>
        <div class="field"><label>Model</label><input id="f-model" placeholder="gemini-2.5-flash / gpt-4o-mini" value="${escapeHtml(row?.model ?? 'gemini-2.5-flash')}"/></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Temperature (0-2)</label><input id="f-temp" type="number" min="0" max="2" step="0.05" value="${row?.temperature ?? 0.7}"/></div>
        <div class="field"><label>Max Output Token</label><input id="f-maxtok" type="number" min="256" max="65536" step="256" value="${row?.max_output_tokens ?? 4096}"/></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Status</label>
          <select id="f-status">
            <option value="active" ${row?.status !== 'active' ? '' : 'selected'}>Aktif</option>
            <option value="inactive" ${row?.status === 'inactive' ? 'selected' : ''}>Nonaktif</option>
            <option value="on_leave" ${row?.status === 'on_leave' ? 'selected' : ''}>Cuti</option>
          </select>
        </div>
        <div class="field"><label>Warna Avatar</label><input id="f-color" type="color" value="${escapeHtml(row?.avatar_color ?? '#2563EB')}"/></div>
      </div>`,
    footer: `
      <button class="btn btn-ghost" data-cancel>Batal</button>
      <button class="btn btn-primary" data-save>${icon('check')} Simpan</button>`,
  });

  m.overlay.querySelector('[data-cancel]').addEventListener('click', m.close);
  m.overlay.querySelector('[data-save]').addEventListener('click', async () => {
    const code = m.overlay.querySelector('#f-code').value.trim().toUpperCase();
    const name = m.overlay.querySelector('#f-name').value.trim();
    const title = m.overlay.querySelector('#f-title').value.trim();
    const dept = m.overlay.querySelector('#f-dept').value;
    const desc = m.overlay.querySelector('#f-desc').value.trim();
    const sys = m.overlay.querySelector('#f-sys').value.trim();
    if (!code || !name || !title || !dept || !desc || !sys) {
      toast('Validasi', 'Employee ID, nama, job title, departemen, deskripsi, dan system instructions wajib diisi.', 'warning');
      return;
    }
    if (!/^AI\d{3}$/.test(code)) {
      toast('Validasi', 'Employee ID harus format AI + 3 digit, contoh: AI016.', 'warning');
      return;
    }
    const payload = {
      employee_code: code,
      full_name: name,
      job_title: title,
      department_id: dept,
      position_id: m.overlay.querySelector('#f-pos').value || null,
      reporting_manager_id: m.overlay.querySelector('#f-mgr').value || null,
      job_description: desc,
      skills: m.overlay.querySelector('#f-skills').value.split(',').map((s) => s.trim()).filter(Boolean),
      system_instructions: sys,
      provider: m.overlay.querySelector('#f-provider').value,
      model: m.overlay.querySelector('#f-model').value.trim() || 'gemini-2.5-flash',
      temperature: Number(m.overlay.querySelector('#f-temp').value || 0.7),
      max_output_tokens: Number(m.overlay.querySelector('#f-maxtok').value || 4096),
      status: m.overlay.querySelector('#f-status').value,
      avatar_color: m.overlay.querySelector('#f-color').value,
    };
    try {
      if (isEdit) await dbUpdate('ai_employees', row.id, payload);
      else await dbInsert('ai_employees', payload);
      toast(isEdit ? 'Profil AI diperbarui' : 'Karyawan AI baru direkrut', `${code} — ${name}`, 'success');
      m.close();
      onDone();
    } catch (err) {
      toast('Gagal menyimpan', err.message, 'error');
    }
  });
}

// ---------------------------------------------------------------------------
// Form instruksi pustaka
// ---------------------------------------------------------------------------
function instructionForm(aiId, onDone) {
  const m = modal({
    title: 'Tambah Instruksi',
    body: `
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
    const title = m.overlay.querySelector('#f-title').value.trim();
    const content = m.overlay.querySelector('#f-content').value.trim();
    if (!title || !content) { toast('Validasi', 'Judul dan isi instruksi wajib diisi.', 'warning'); return; }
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
    } catch (err) {
      toast('Gagal menyimpan', err.message, 'error');
    }
  });
}
