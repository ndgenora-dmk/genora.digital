// GENORA DIGITAL — Modul: AI Collaboration (kerja tim multi-agent)
import { dbList, dbInsert, edge } from '../core/api.js';
import { store } from '../core/store.js';
import { pageHeader, modal, toast, stateBox, loadingBlock } from '../lib/ui.js';
import { escapeHtml, fmtDateTime, timeAgo, truncate, initials, badge } from '../lib/utils.js';
import { icon } from '../lib/icons.js';
import { mdToHtml } from '../lib/markdown.js';

const COLLAB_STATUS = {
  planning: { label: 'Perencanaan', cls: 'b-gray' },
  in_progress: { label: 'Berjalan', cls: 'b-blue' },
  completed: { label: 'Selesai', cls: 'b-green' },
  failed: { label: 'Gagal', cls: 'b-red' },
};
const PART_STATUS = {
  pending: { label: 'Menunggu', cls: 'b-gray' },
  running: { label: 'Bekerja', cls: 'b-blue' },
  done: { label: 'Selesai', cls: 'b-green' },
  failed: { label: 'Gagal', cls: 'b-red' },
};

export async function render(root, params = {}) {
  if (params?.id) return renderDetail(root, params.id);

  let collabs = [];
  try {
    collabs = (await dbList('ai_collaborations', {
      select: '*, ai_collaboration_participants(id, ai_employee_id, status, role_in_team)',
      order: ['created_at', false], limit: 50,
    })).rows;
  } catch (err) {
    root.innerHTML = stateBox(String(err.message ?? err), 'Gagal memuat kolaborasi', 'alert');
    return;
  }

  root.innerHTML = `
    ${pageHeader('AI Collaboration',
      'Satu tujuan, dikerjakan tim multi-agent: orchestrator menyusun tim, anggota berkontribusi bergantian, ketua menyintesis output final.',
      `<button class="btn btn-primary" id="btn-new-collab">${icon('brain')} Mulai Kolaborasi</button>`)}
    ${collabs.length ? `<div class="grid grid-cards">
      ${collabs.map((c) => {
        const parts = c.ai_collaboration_participants ?? [];
        const done = parts.filter((p) => p.status === 'done').length;
        return `
        <div class="ai-card" data-id="${c.id}" role="button" tabindex="0">
          <div class="flex-between">
            <div class="ai-name" style="font-size:14px">${escapeHtml(truncate(c.title, 48))}</div>
            ${badge(COLLAB_STATUS, c.status)}
          </div>
          <div class="muted small">${escapeHtml(truncate(c.objective, 110))}</div>
          <div class="ai-meta">
            <span class="chip">${icon('users')} ${parts.length} anggota</span>
            <span class="chip">${done}/${parts.length} kontribusi</span>
            <span class="muted small">${timeAgo(c.created_at)}</span>
          </div>
        </div>`;
      }).join('')}
    </div>` : stateBox('Belum ada kolaborasi. Buat tujuan, dan orchestrator akan menyusun tim AI terbaik.', 'Belum ada kolaborasi', 'brain')}`;

  document.getElementById('btn-new-collab').addEventListener('click', () => {
    const m = modal({
      title: 'Mulai Kolaborasi Multi-Agent',
      body: `
        <div class="field"><label class="req">Tujuan Kolaborasi</label>
          <textarea id="f-objective" style="min-height:130px" placeholder="Contoh: Susun paket peluncuran e-book produk digital pertama kita: riset pasar, blueprint produk, materi marketing, dan estimasi keuangan."></textarea>
        </div>
        <p class="muted small">${icon('brain')} AI Orchestrator akan memilih 2-4 karyawan AI (ketua, kontributor, reviewer) sesuai tujuan. Setiap anggota berkontribusi bergantian di backend, lalu ketua menyintesis output final.</p>`,
      footer: `
        <button class="btn btn-ghost" data-cancel>Batal</button>
        <button class="btn btn-primary" data-save>${icon('play')} Susun Tim &amp; Mulai</button>`,
    });
    m.overlay.querySelector('[data-cancel]').addEventListener('click', m.close);
    m.overlay.querySelector('[data-save]').addEventListener('click', async () => {
      const objective = m.overlay.querySelector('#f-objective').value.trim();
      if (objective.length < 10) { toast('Validasi', 'Tujuan kolaborasi minimal 10 karakter.', 'warning'); return; }
      const btn = m.overlay.querySelector('[data-save]');
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> Menyusun tim…';
      try {
        const collab = await edge('ai-collab-run', { action: 'create', objective });
        m.close();
        toast('Tim tersusun', `${collab.title} — ${collab.status === 'in_progress' ? 'siap dijalankan' : collab.status}`, 'success');
        location.hash = `#/collaboration/${collab.id}`;
      } catch (err) {
        toast('Gagal membuat kolaborasi', err.message, 'error');
        btn.disabled = false;
        btn.innerHTML = `${icon('play')} Susun Tim &amp; Mulai`;
      }
    });
  });

  root.querySelectorAll('[data-id]').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('button, a')) return;
      location.hash = `#/collaboration/${card.dataset.id}`;
    });
  });
}

// ---------------------------------------------------------------------------
// Detail kolaborasi
// ---------------------------------------------------------------------------
async function renderDetail(root, collabId) {
  root.innerHTML = loadingBlock('Memuat kolaborasi…');
  let collab, participants, messages;
  try {
    const { rows } = await dbList('ai_collaborations', { eq: { id: collabId } });
    collab = rows[0];
    if (!collab) throw new Error('Kolaborasi tidak ditemukan.');
    participants = (await dbList('ai_collaboration_participants', {
      select: '*, ai_employees(employee_code, full_name, job_title, avatar_color)',
      eq: { collaboration_id: collabId }, order: ['sequence', true],
    })).rows;
    messages = (await dbList('ai_collaboration_messages', {
      select: '*, ai_employees(employee_code, full_name, avatar_color)',
      eq: { collaboration_id: collabId }, order: ['created_at', true],
    })).rows;
  } catch (err) {
    root.innerHTML = stateBox(String(err.message ?? err), 'Gagal memuat', 'alert');
    return;
  }

  const pendingCount = participants.filter((p) => p.status === 'pending').length;
  const running = collab.status === 'in_progress';

  root.innerHTML = `
    <div class="flex-between mb">
      <a class="btn btn-sm btn-ghost" href="#/collaboration">${icon('arrowRight')} Kembali</a>
      <div style="display:flex;gap:8px">
        ${running && pendingCount > 0 ? `
          <button class="btn btn-outline" id="btn-step">${icon('play')} Jalankan 1 Langkah</button>
          <button class="btn btn-primary" id="btn-run-all">${icon('zap')} Jalankan Sampai Selesai</button>` : ''}
        ${running && pendingCount === 0 ? `<button class="btn btn-primary" id="btn-step">${icon('zap')} Sintesis Output Final</button>` : ''}
      </div>
    </div>

    <div class="card mb">
      <div class="flex-between">
        <div style="min-width:0">
          <h2 style="font-size:18px">${escapeHtml(collab.title)}</h2>
          <div class="muted small">${escapeHtml(collab.objective)}</div>
        </div>
        <div style="text-align:right">
          ${badge(COLLAB_STATUS, collab.status)}
          <div class="muted small" style="margin-top:6px">${pendingCount} langkah tersisa · dibuat ${timeAgo(collab.created_at)}</div>
        </div>
      </div>
    </div>

    <div class="split">
      <div class="card">
        <div class="card-title">Diskusi Tim</div>
        <div class="stack" style="gap:12px;max-height:60vh;overflow-y:auto" id="collab-thread">
          ${messages.map((msg) => renderCollabMsg(msg)).join('')}
        </div>
      </div>
      <div class="stack">
        <div class="card">
          <div class="card-title">Tim (${participants.length})</div>
          <div class="stack" style="gap:10px">
            ${participants.map((p) => {
              const ai = p.ai_employees ?? {};
              return `
              <div style="display:flex;gap:10px;align-items:center">
                <div class="avatar avatar-sm" style="background:${escapeHtml(ai.avatar_color ?? '#2563EB')}">${escapeHtml((ai.employee_code ?? 'AI').replace('AI', ''))}</div>
                <div style="flex:1;min-width:0">
                  <div style="font-size:13px;font-weight:600">${escapeHtml(ai.full_name ?? '')}</div>
                  <div class="muted small">${escapeHtml(p.role_in_team)} · ${escapeHtml(truncate(p.focus, 40))}</div>
                </div>
                ${badge(PART_STATUS, p.status)}
              </div>`;
            }).join('')}
          </div>
        </div>
        ${collab.final_output ? `
        <div class="card" style="border-left:4px solid var(--success)">
          <div class="card-title">Output Final</div>
          <div class="md" style="max-height:40vh;overflow-y:auto">${mdToHtml(collab.final_output)}</div>
        </div>` : ''}
      </div>
    </div>`;

  const runSteps = async (all) => {
    const btn = document.getElementById('btn-step') ?? document.getElementById('btn-run-all');
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Backend bekerja…'; }
    try {
      do {
        const res = await edge('ai-collab-run', { action: 'step', collaboration_id: collabId });
        toast('Langkah selesai', res.message, 'success');
        if (res.status === 'completed' || !all) break;
        const { rows } = await dbList('ai_collaborations', { select: 'status', eq: { id: collabId } });
        if (rows[0]?.status === 'completed') break;
      } while (true);
    } catch (err) {
      toast('Langkah gagal', String(err.message ?? err), 'error');
    }
    renderDetail(root, collabId);
  };
  document.getElementById('btn-step')?.addEventListener('click', () => runSteps(false));
  document.getElementById('btn-run-all')?.addEventListener('click', () => runSteps(true));
}

function renderCollabMsg(msg) {
  if (msg.sender_type === 'system') {
    return `<div class="text-center muted small" style="padding:4px">${escapeHtml(msg.content)}</div>`;
  }
  const ai = msg.ai_employees ?? {};
  return `
    <div style="display:flex;gap:10px">
      <div class="avatar avatar-sm" style="background:${escapeHtml(ai.avatar_color ?? '#2563EB')}">${escapeHtml((ai.employee_code ?? 'AI').replace('AI', ''))}</div>
      <div style="flex:1;min-width:0;border:1px solid var(--border);border-radius:10px;padding:10px 12px;background:var(--surface)">
        <div class="flex-between">
          <strong style="font-size:12.5px">${escapeHtml(ai.employee_code ?? '')} ${escapeHtml(ai.full_name ?? '')}</strong>
          <span class="muted small">${timeAgo(msg.created_at)}</span>
        </div>
        <div class="md" style="font-size:13px">${mdToHtml(msg.content)}</div>
      </div>
    </div>`;
}
