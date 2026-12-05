// GENORA DIGITAL — Modul: AI Workspace
// Percakapan profesional CEO <-> AI. Dua mode:
//  1) Chat Langsung  -> Edge Function ai-chat (riwayat + usage dicatat)
//  2) Delegasi Task  -> Edge Function ai-orchestrator (routing) + ai-execute (backend)
import { dbList, dbInsert, dbUpdate, edge, getSb } from '../core/api.js';
import { store } from '../core/store.js';
import { pageHeader, toast, stateBox, loadingBlock } from '../lib/ui.js';
import { escapeHtml, fmtDateTime, timeAgo, TASK_STATUS, badge, truncate } from '../lib/utils.js';
import { icon } from '../lib/icons.js';
import { mdToHtml } from '../lib/markdown.js';

let aiList = [];
let convCache = [];

export async function render(root, params = {}) {
  if (!aiList.length) {
    try {
      aiList = (await dbList('ai_employees', { select: 'id, employee_code, full_name, job_title, avatar_color, status', order: ['employee_code', true] })).rows;
    } catch { /* noop */ }
  }
  try {
    convCache = (await dbList('conversations', { select: 'id, title, ai_employee_id, mode, updated_at', order: ['updated_at', false], limit: 40 })).rows;
  } catch { convCache = []; }

  const activeConvId = params?.conversationId ?? convCache[0]?.id ?? null;

  root.innerHTML = `
    ${pageHeader('AI Workspace',
      'Ketik perintah seperti ke karyawan sungguhan. Sistem memilih AI, membuat task, menjalankan di backend, lalu melaporkan hasil.',
      `<span class="chip chip-provider">${escapeHtml(store.providerChip || 'AI backend')}</span>`)}
    <div class="ws-layout">
      <div class="card pad-sm">
        <button class="btn btn-primary btn-block" id="btn-new-conv">${icon('plus')} Percakapan Baru</button>
        <div class="ws-list mt" id="conv-list"></div>
      </div>
      <div class="card chat-panel" id="chat-panel">
        <div class="flex-between" style="padding:12px 16px;border-bottom:1px solid var(--border)">
          <div id="chat-head"><span class="muted small">Memuat…</span></div>
          <div style="display:flex;gap:8px;align-items:center">
            <select id="mode-select" class="ws-mode" style="border:1px solid var(--border-strong);border-radius:8px;padding:6px 8px;font-size:12.5px;background:#fff">
              <option value="chat">Chat Langsung</option>
              <option value="task">Delegasikan sebagai Task</option>
            </select>
            <select id="ai-select" style="border:1px solid var(--border-strong);border-radius:8px;padding:6px 8px;font-size:12.5px;background:#fff;max-width:210px">
              ${aiList.map((a) => `<option value="${a.id}">${escapeHtml(a.employee_code)} · ${escapeHtml(a.full_name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="chat-body" id="chat-body"></div>
        <div class="chat-composer">
          <div class="composer-row">
            <textarea id="chat-input" rows="1" placeholder="Contoh: AI Market Researcher, lakukan riset produk digital yang potensial untuk pasar Indonesia."></textarea>
            <button class="btn btn-primary" id="btn-send" title="Kirim">${icon('send')}</button>
          </div>
          <div class="composer-opts">
            ${icon('lock')} Semua pemanggilan AI dijalankan di backend (Edge Function) — API key tidak pernah ada di browser.
            Provider &amp; model ditentukan konfigurasi backend / profil AI.
          </div>
        </div>
      </div>
    </div>`;

  renderConvList(activeConvId);
  if (activeConvId) await openConversation(activeConvId);
  else renderEmptyChat();

  document.getElementById('btn-new-conv').addEventListener('click', () => {
    location.hash = '#/workspace';
    openConversation(null);
  });
  document.getElementById('conv-list').addEventListener('click', (e) => {
    const item = e.target.closest('[data-conv]');
    if (!item) return;
    location.hash = `#/workspace/${item.dataset.conv}`;
    openConversation(item.dataset.conv);
  });
  document.getElementById('btn-send').addEventListener('click', sendMessage);
  document.getElementById('chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });
  const input = document.getElementById('chat-input');
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
  });
}

function renderConvList(activeId) {
  const list = document.getElementById('conv-list');
  list.innerHTML = convCache.length ? convCache.map((c) => {
    const ai = aiList.find((a) => a.id === c.ai_employee_id);
    return `
      <button class="ws-conv ${c.id === activeId ? 'active' : ''}" data-conv="${c.id}">
        <div class="c-title">${escapeHtml(c.title)}</div>
        <div class="c-meta">${c.mode === 'task' ? 'Delegasi' : 'Chat'} · ${ai ? escapeHtml(ai.employee_code) : 'Orchestrator'} · ${timeAgo(c.updated_at)}</div>
      </button>`;
  }).join('') : '<p class="muted pad small">Belum ada percakapan.</p>';
}

function renderEmptyChat() {
  document.getElementById('chat-head').innerHTML = '<strong style="font-size:14px">Percakapan Baru</strong>';
  document.getElementById('chat-body').innerHTML = `
    <div class="state-box">
      <div class="empty-ico">${icon('chat')}</div>
      <h4>Mulai percakapan dengan tim AI Anda</h4>
      <p>Pilih mode di kanan atas: <strong>Chat Langsung</strong> untuk berbicara dengan satu AI,
      atau <strong>Delegasikan sebagai Task</strong> agar AI Orchestrator memilih karyawan AI yang tepat,
      membuat task, dan menjalankannya di backend.</p>
    </div>`;
}

let currentConvId = null;
let pollTimer = null;

async function openConversation(convId) {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  currentConvId = convId;
  const head = document.getElementById('chat-head');
  const body = document.getElementById('chat-body');
  body.innerHTML = loadingBlock('Memuat percakapan…');

  if (!convId) { renderEmptyChat(); return; }

  let msgs = [];
  let conv = null;
  try {
    const { rows } = await dbList('conversations', { eq: { id: convId } });
    conv = rows[0];
    msgs = (await dbList('messages', { select: '*, ai_employees(employee_code, full_name, avatar_color), ai_tasks(task_number, title, status, progress, result_summary)', eq: { conversation_id: convId }, order: ['created_at', true] })).rows;
    // refresh cache judul
    const cached = convCache.find((c) => c.id === convId);
    if (cached && conv) cached.title = conv.title;
    renderConvList(convId);
  } catch (err) {
    body.innerHTML = stateBox(String(err.message ?? err), 'Gagal memuat percakapan', 'alert');
    return;
  }

  const convAi = aiList.find((a) => a.id === conv?.ai_employee_id);
  head.innerHTML = `
    <strong style="font-size:14px">${escapeHtml(conv?.title ?? 'Percakapan')}</strong>
    <span class="muted small" style="margin-left:8px">${convAi ? `dengan ${escapeHtml(convAi.employee_code)} ${escapeHtml(convAi.full_name)}` : 'via AI Orchestrator'}</span>`;

  body.innerHTML = msgs.length ? msgs.map((m) => renderMessage(m)).join('') : renderEmptyChat();

  body.scrollTop = body.scrollHeight;
  if (conv?.ai_employee_id) document.getElementById('ai-select').value = conv.ai_employee_id;

  // pantau task yang masih berjalan pada percakapan ini
  const activeTaskIds = [...new Set(msgs.filter((m) => m.task_id && m.ai_tasks && ['queued', 'in_progress'].includes(m.ai_tasks.status)).map((m) => m.task_id))];
  if (activeTaskIds.length) pollTasks(activeTaskIds);
}

function renderMessage(m) {
  if (m.sender_type === 'system') {
    return `<div class="text-center muted small" style="padding:4px 10px">${escapeHtml(m.content)}</div>`;
  }
  if (m.sender_type === 'user') {
    return `
      <div class="chat-msg me">
        <div class="m-avatar" style="background:var(--orange-500)">${escapeHtml(initialsOf(store.profile?.full_name))}</div>
        <div>
          <div class="m-meta">Anda (CEO) · ${fmtDateTime(m.created_at)}</div>
          <div class="bubble"><div class="md">${mdToHtml(m.content)}</div></div>
        </div>
      </div>`;
  }
  // AI message
  const ai = m.ai_employees ?? {};
  const taskCard = m.task_id ? taskCardHtml(m.task_id, m.ai_tasks) : '';
  return `
    <div class="chat-msg" data-msg-task="${m.task_id ?? ''}">
      <div class="m-avatar" style="background:${escapeHtml(ai.avatar_color ?? '#2563EB')}">${escapeHtml((ai.employee_code ?? 'AI').replace('AI', ''))}</div>
      <div style="min-width:0">
        <div class="m-meta">${escapeHtml(ai.employee_code ?? 'AI')} ${escapeHtml(ai.full_name ?? 'Assistant')} · ${fmtDateTime(m.created_at)}</div>
        <div class="bubble"><div class="md">${mdToHtml(m.content)}</div></div>
        ${taskCard}
      </div>
    </div>`;
}

function taskCardHtml(taskId, t) {
  if (!t) return '';
  const st = TASK_STATUS[t.status] ?? { label: t.status, cls: 'b-gray' };
  const resultLink = ['completed', 'awaiting_review'].includes(t.status)
    ? `<a class="btn btn-xs btn-primary" href="#/tasks/${taskId}">Lihat hasil</a>` : '';
  return `
    <div class="task-card-inline" data-task-card="${taskId}" style="margin-top:8px;border:1px solid var(--border);border-radius:10px;padding:10px 12px;background:var(--surface)">
      <div class="flex-between">
        <div style="min-width:0">
          <div style="font-size:12.5px;font-weight:700">${escapeHtml(t.title)}</div>
          <div class="muted small">${escapeHtml(t.task_number)} · ${escapeHtml(t.result_summary ? truncate(t.result_summary, 90) : st.label)}</div>
        </div>
        <div style="display:flex;gap:6px;align-items:center;flex:none">
          ${badge(TASK_STATUS, t.status)}
          ${resultLink}
        </div>
      </div>
    </div>`;
}

function initialsOf(name) {
  return String(name ?? 'CEO').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
}

function pollTasks(taskIds) {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    try {
      const { rows } = await dbList('ai_tasks', {
        select: 'id, task_number, title, status, progress, result_summary',
        in: ['id', taskIds],
      });
      for (const t of rows) {
        const card = document.querySelector(`[data-task-card="${t.id}"]`);
        if (card) {
          card.outerHTML = taskCardHtml(t.id, t);
        }
        if (!['queued', 'in_progress'].includes(t.status)) {
          taskIds = taskIds.filter((id) => id !== t.id);
          if (t.status === 'completed') toast('Pekerjaan selesai', `${t.task_number}: ${truncate(t.result_summary ?? '', 80)}`, 'success');
          if (t.status === 'awaiting_review') toast('Menunggu persetujuan', `${t.task_number} masuk Approval Center.`, 'warning');
        }
      }
      if (!taskIds.length && pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    } catch { /* senyap */ }
  }, 3000);
}

// ---------------------------------------------------------------------------
// Kirim pesan
// ---------------------------------------------------------------------------
async function sendMessage() {
  const input = document.getElementById('chat-input');
  const sendBtn = document.getElementById('btn-send');
  const mode = document.getElementById('mode-select').value;
  const aiId = document.getElementById('ai-select').value;
  const body = document.getElementById('chat-body');
  const text = input.value.trim();
  if (!text) return;

  input.value = '';
  input.style.height = 'auto';
  sendBtn.disabled = true;

  // tampilkan pesan user segera
  if (body.querySelector('.state-box')) body.innerHTML = '';
  body.insertAdjacentHTML('beforeend', `
    <div class="chat-msg me">
      <div class="m-avatar" style="background:var(--orange-500)">${initialsOf(store.profile?.full_name)}</div>
      <div>
        <div class="m-meta">Anda (CEO) · baru saja</div>
        <div class="bubble"><div class="md">${mdToHtml(text)}</div></div>
      </div>
    </div>
    <div class="text-center" id="chat-typing"><span class="spinner"></span> <span class="muted small">${mode === 'task' ? 'AI Orchestrator menganalisis perintah…' : 'AI sedang mengetik…'}</span></div>`);
  body.scrollTop = body.scrollHeight;

  try {
    if (mode === 'task') {
      // 1) Orchestrator: routing -> task
      const res = await edge('ai-orchestrator', {
        command: text,
        conversation_id: currentConvId ?? undefined,
      });
      if (!currentConvId) currentConvId = res.task.conversation_id ?? null;
      document.getElementById('chat-typing')?.remove();
      // 2) Munculkan pesan AI "menerima pekerjaan" + kartu task
      body.insertAdjacentHTML('beforeend', `
        <div class="chat-msg" data-msg-task="${res.task.id}">
          <div class="m-avatar" style="background:${escapeHtml(res.ai_color ?? '#2563EB')}">${escapeHtml((res.routing.ai_code ?? 'AI').replace('AI', ''))}</div>
          <div style="min-width:0">
            <div class="m-meta">${escapeHtml(res.routing.ai_code)} ${escapeHtml(res.routing.ai_name)} · baru saja</div>
            <div class="bubble"><div class="md">Baik, CEO. Saya menerima pekerjaan ini. ${res.routing.reason ? escapeHtml(res.routing.reason) : ''} Saya mulai mengerjakan sekarang.</div></div>
            ${taskCardHtml(res.task.id, res.task)}
          </div>
        </div>`);
      body.scrollTop = body.scrollHeight;
      // 3) Eksekusi backend + polling status
      edge('ai-execute', { task_id: res.task.id }).catch((e) =>
        toast('Eksekusi tertunda', `${e.message} — task tetap di antrian dan akan diproses.`, 'warning'));
      pollTasks([res.task.id]);
      if (!currentConvId) setTimeout(() => render(document.getElementById('page-content')), 1500);
    } else {
      const res = await edge('ai-chat', {
        conversation_id: currentConvId ?? undefined,
        ai_employee_id: aiId,
        message: text,
      });
      currentConvId = res.conversation_id;
      document.getElementById('chat-typing')?.remove();
      const ai = aiList.find((a) => a.id === res.reply.ai_id) ?? {};
      body.insertAdjacentHTML('beforeend', `
        <div class="chat-msg">
          <div class="m-avatar" style="background:${escapeHtml(ai.avatar_color ?? '#2563EB')}">${escapeHtml((res.reply.ai_code ?? 'AI').replace('AI', ''))}</div>
          <div style="min-width:0">
            <div class="m-meta">${escapeHtml(res.reply.ai_code)} ${escapeHtml(res.reply.ai_name)} · baru saja</div>
            <div class="bubble"><div class="md">${mdToHtml(res.reply.content)}</div></div>
            <div class="muted small" style="margin-top:4px">${res.usage.tokens} token · est. ${res.usage.cost_usd ? '$' + Number(res.usage.cost_usd).toFixed(6) : '$0'} · ${(res.usage.duration_ms / 1000).toFixed(1)}s</div>
          </div>
        </div>`);
      body.scrollTop = body.scrollHeight;
      // muat ulang daftar percakapan (judul baru)
      convCache = (await dbList('conversations', { select: 'id, title, ai_employee_id, mode, updated_at', order: ['updated_at', false], limit: 40 })).rows;
      renderConvList(currentConvId);
      history.replaceState(null, '', `#/workspace/${currentConvId}`);
    }
  } catch (err) {
    document.getElementById('chat-typing')?.remove();
    toast('Gagal mengirim', String(err.message ?? err), 'error');
    body.insertAdjacentHTML('beforeend', `<div class="text-center muted small" style="padding:6px">Gagal: ${escapeHtml(String(err.message ?? err))}</div>`);
    body.scrollTop = body.scrollHeight;
  } finally {
    sendBtn.disabled = false;
  }
}
