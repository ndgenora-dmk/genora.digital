// GENORA DIGITAL — Modul: Executive Dashboard
// Data 100% dari database aktual (RPC rpc_dashboard_stats) — bukan simulasi.
import { rpc } from '../core/api.js';
import { store, on } from '../core/store.js';
import { isExec } from '../core/store.js';
import { can } from '../core/rbac.js';
import { pageHeader, stateBox, loadingBlock, toast, progressBar } from '../lib/ui.js';
import { escapeHtml, fmtNumber, fmtTokens, fmtUsd, fmtDateTime, TASK_STATUS, TASK_PRIORITY, truncate, badge } from '../lib/utils.js';
import { icon } from '../lib/icons.js';
import { lineChart, doughnutChart, barChart, PALETTE } from '../lib/charts.js';
import { decideApprovalFlow, requestRevisionFlow } from './approvals.js';
import {
  runAutopilotOnce, automationEnabled, setAutomationEnabled,
  canTriggerAutomation, automationRunning, lastAutomationError,
} from '../core/automation.js';
import { mdToHtml } from '../lib/markdown.js';

const ROLE_COLORS = {
  owner: PALETTE.blue, admin: PALETTE.purple, ops_manager: PALETTE.teal,
  dept_manager: PALETTE.orange, viewer: PALETTE.gray,
};

export async function render(root) {
  root.innerHTML = loadingBlock('Memuat data dashboard dari database…');
  let stats;
  let autoStatus = null;
  let autoStatusErr = null;
  let pipeStatus = null;
  try {
    stats = await rpc('rpc_dashboard_stats');
    autoStatus = await rpc('rpc_automation_status').catch((e) => { autoStatusErr = e; return null; });
    pipeStatus = await rpc('rpc_pipeline_status').catch(() => null);
  } catch (err) {
    root.innerHTML = stateBox(String(err.message ?? err), 'Gagal memuat data', 'alert');
    return;
  }

  const role = store.profile?.role;
  const firstName = (store.profile?.full_name ?? 'CEO').split(' ')[0];
  const tbs = stats.tasks_by_status ?? {};
  const activeTasks = (tbs.queued ?? 0) + (tbs.in_progress ?? 0);
  const completed = tbs.completed ?? 0;
  const failed = tbs.failed ?? 0;
  const awaiting = tbs.awaiting_review ?? 0;

  const statsHtml = `
    <div class="grid grid-stats">
      ${statCard('robot', `var(--blue-600)`, `${stats.ai_active}/${stats.ai_total}`, 'Karyawan AI Aktif', 'dari 15 unit terdaftar')}
      ${statCard('tasks', `var(--navy-700)`, fmtNumber(activeTasks), 'Task Berjalan', `${completed} selesai · ${failed} gagal · ${awaiting} menunggu approval`)}
      ${statCard('approval', `var(--orange-500)`, fmtNumber(stats.approvals_pending ?? 0), 'Menunggu Persetujuan', 'tindakan berisiko di Approval Center')}
      ${statCard('coins', `var(--purple)`, fmtTokens(stats.tokens_month), 'Token Bulan Ini', `estimasi biaya ${fmtUsd(stats.cost_month)} · ${fmtNumber(stats.tasks_month)} task bulan ini`)}
    </div>`;

  const canDecide = can.approvalDecide(role);
  const pendingList = (stats.approvals_pending_list ?? []);
  const recentTasks = stats.recent_tasks ?? [];
  const activity = stats.recent_activity ?? [];

  root.innerHTML = `
    ${pageHeader(
      `Selamat datang, ${escapeHtml(firstName)} (CEO)`,
      'Ringkasan operasional perusahaan berbasis Multi-Agent AI — data langsung dari database.',
      `<button class="btn btn-outline" id="btn-dash-refresh">${icon('refresh')} Refresh</button>
       <a class="btn btn-primary" href="#/workspace">${icon('chat')} Buka AI Workspace</a>`,
    )}
    ${statsHtml}

    ${pipeStatus ? pipelineCardHtml(pipeStatus) : ''}

    <div class="grid grid-cols-2 mt" id="auto-section">
      ${briefingCardHtml(autoStatus)}
      ${autopilotCardHtml(autoStatus, autoStatusErr)}
    </div>

    <div class="grid grid-cols-2 mt">
      <div class="card">
        <div class="card-title">Volume Pekerjaan AI — 14 Hari Terakhir</div>
        <div class="card-sub">Jumlah task dibuat vs selesai (semua karyawan AI)</div>
        <div class="chart-box"><canvas id="chart-tasks-day"></canvas></div>
      </div>
      <div class="card">
        <div class="card-title">Distribusi Status Task</div>
        <div class="card-sub">Seluruh task pada sistem</div>
        <div class="chart-box"><canvas id="chart-status"></canvas></div>
      </div>
    </div>

    <div class="grid grid-cols-2 mt">
      <div class="card">
        <div class="card-title">Top Karyawan AI (Task Selesai)</div>
        <div class="card-sub">Peringkat produktivitas berdasarkan data aktual</div>
        <div class="chart-box"><canvas id="chart-top-ai"></canvas></div>
      </div>
      <div class="card">
        <div class="card-title">Penggunaan API per Provider</div>
        <div class="card-sub">Total token sukses per provider (Gemini / OpenAI)</div>
        <div class="chart-box"><canvas id="chart-provider"></canvas></div>
      </div>
    </div>

    <div class="split mt">
      <div class="stack">
        <div class="card">
          <div class="flex-between">
            <div>
              <div class="card-title">Task Terbaru</div>
              <div class="card-sub" style="margin-bottom:0">8 pekerjaan terakhir yang didelegasikan</div>
            </div>
            <a class="btn btn-sm btn-outline" href="#/tasks">${icon('arrowRight')} Semua Task</a>
          </div>
          <div class="mt">
            ${recentTasks.length ? `
            <div class="table-wrap"><table class="data-table" style="min-width:520px">
              <thead><tr><th>Task</th><th>AI</th><th>Status</th><th>Prioritas</th><th>Dibuat</th></tr></thead>
              <tbody>
                ${recentTasks.map((t) => `
                <tr style="cursor:pointer" data-task="${t.id}">
                  <td class="t-main"><a href="#/tasks/${t.id}">${escapeHtml(truncate(t.title, 46))}</a>
                    <div class="muted small">${escapeHtml(t.task_number)}</div></td>
                  <td>${escapeHtml(t.ai_name)}</td>
                  <td>${badgeStatus(t.status)}</td>
                  <td>${badgePriority(t.priority)}</td>
                  <td class="muted small">${fmtDateTime(t.created_at)}</td>
                </tr>`).join('')}
              </tbody>
            </table></div>` : stateBox('Belum ada task. Mulai dengan mengetik perintah di AI Workspace.', 'Belum ada pekerjaan', 'tasks')}
          </div>
        </div>
      </div>

      <div class="stack">
        ${canDecide && pendingList.length ? `
        <div class="card">
          <div class="flex-between">
            <div class="card-title" style="margin-bottom:0">Perlu Keputusan CEO</div>
            <a class="btn btn-sm btn-outline" href="#/approvals">Approval Center</a>
          </div>
          <div class="stack mt" style="gap:10px">
            ${pendingList.map((a) => `
              <div class="approval-card risk-${escapeHtml(a.risk_level)}" style="padding:12px">
                <div class="flex-between">
                  <div style="min-width:0">
                    <div class="ap-title" style="font-size:13.5px">${escapeHtml(truncate(a.title, 60))}</div>
                    <div class="muted small">${escapeHtml(a.approval_number)}</div>
                  </div>
                  <div class="row-actions" style="flex:none">
                    <button class="btn-xs btn btn-success" data-approve="${a.id}" title="Setujui">${icon('check')}</button>
                    <button class="btn-xs btn btn-outline" data-revise="${a.id}" title="Minta Revisi">${icon('edit')}</button>
                    <button class="btn-xs btn btn-danger" data-reject="${a.id}" title="Tolak">${icon('x')}</button>
                  </div>
                </div>
              </div>`).join('')}
          </div>
        </div>` : ''}

        <div class="card">
          <div class="card-title">Aktivitas Terbaru</div>
          <div class="card-sub">Audit trail sistem (terbatas sesuai role Anda)</div>
          ${activity.length ? `
            <div class="timeline">
              ${activity.map((a) => `
                <div class="timeline-item ${a.actor_type === 'ai' ? 'success' : ''}">
                  <div class="flex-between">
                    <strong style="font-size:12.5px">${escapeHtml(a.action)}</strong>
                    <span class="t-time">${timeAgoSafe(a.created_at)}</span>
                  </div>
                  <div class="t-msg">${escapeHtml(truncate(a.description ?? '', 90))}</div>
                  <div class="t-time">oleh ${escapeHtml(a.actor_name ?? 'SYSTEM')}</div>
                </div>`).join('')}
            </div>` : stateBox('Log aktivitas hanya terlihat oleh Owner/Administrator, atau belum ada aktivitas tercatat.', 'Tidak ada aktivitas', 'logs')}
        </div>
      </div>
    </div>`;

  // ---- Charts ----
  const days = stats.tasks_by_day ?? [];
  if (days.length) {
    lineChart('chart-tasks-day', days.map((d) => d.day.slice(5)), [
      { label: 'Dibuat', data: days.map((d) => d.count), color: PALETTE.blue },
      { label: 'Selesai', data: days.map((d) => d.completed), color: PALETTE.green },
    ]);
  }
  const statusLabels = Object.keys(tbs).filter((k) => tbs[k] > 0);
  if (statusLabels.length) {
    doughnutChart('chart-status', statusLabels.map((s) => TASK_STATUS[s]?.label ?? s),
      statusLabels.map((s) => tbs[s]),
      statusLabels.map((s) => ({ queued: PALETTE.gray, in_progress: PALETTE.blue, awaiting_review: PALETTE.orange, completed: PALETTE.green, failed: PALETTE.red, cancelled: PALETTE.gray }[s])));
  }
  const topAi = stats.top_ai ?? [];
  if (topAi.length) {
    barChart('chart-top-ai', topAi.map((a) => `${a.employee_code}`), [
      { label: 'Task selesai', data: topAi.map((a) => a.completed), color: PALETTE.blue },
    ]);
  }
  const providers = stats.usage_by_provider ?? {};
  const provKeys = Object.keys(providers);
  if (provKeys.length) {
    doughnutChart('chart-provider', provKeys, provKeys.map((p) => providers[p].tokens ?? 0),
      provKeys.map((p) => (p === 'openai' ? PALETTE.green : PALETTE.blue)));
  }

  // ---- Events ----
  root.querySelector('#btn-dash-refresh')?.addEventListener('click', () => render(root));
  wireAutomationWidget(root);
  root.querySelectorAll('[data-task]').forEach((tr) => {
    tr.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      location.hash = `#/tasks/${tr.dataset.task}`;
    });
  });
  root.querySelectorAll('[data-order-link]').forEach((tr) => {
    tr.addEventListener('click', (e) => {
      if (e.target.closest('a, button')) return;
      location.hash = '#/orders';
    });
  });
  root.querySelectorAll('[data-approve]').forEach((b) => {
    b.addEventListener('click', async () => {
      b.disabled = true;
      const ok = await decideApprovalFlow(b.dataset.approve, 'approved', 'Disetujui dari dashboard oleh CEO.');
      if (ok) render(root);
    });
  });
  root.querySelectorAll('[data-reject]').forEach((b) => {
    b.addEventListener('click', async () => {
      b.disabled = true;
      const ok = await decideApprovalFlow(b.dataset.approve, 'rejected', 'Ditolak dari dashboard oleh CEO.');
      if (ok) render(root);
    });
  });
  root.querySelectorAll('[data-revise]').forEach((b) => {
    b.addEventListener('click', async () => {
      b.disabled = true;
      const ok = await requestRevisionFlow(b.dataset.revise);
      if (ok) render(root);
      else b.disabled = false;
    });
  });
}

function statCard(iconName, color, value, label, hint) {
  return `
    <div class="stat-card">
      <div class="stat-ico" style="background:${color}">${icon(iconName)}</div>
      <div class="stat-body">
        <div class="stat-label">${escapeHtml(label)}</div>
        <div class="stat-value">${escapeHtml(String(value))}</div>
        <div class="stat-hint">${escapeHtml(hint)}</div>
      </div>
    </div>`;
}

function badgeStatus(s) {
  const d = TASK_STATUS[s] ?? { label: s, cls: 'b-gray' };
  return `<span class="badge ${d.cls}">${escapeHtml(d.label)}</span>`;
}
function badgePriority(p) {
  const d = TASK_PRIORITY[p] ?? { label: p, cls: 'b-gray' };
  return `<span class="badge ${d.cls}">${escapeHtml(d.label)}</span>`;
}
function timeAgoSafe(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'baru saja';
  if (m < 60) return `${m} mnt lalu`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} jam lalu`;
  return new Date(iso).toLocaleDateString('id-ID');
}

// ---------------------------------------------------------------------------
// PIPELINE BISNIS — kartu ringkasan perjalanan pesanan (order -> pemasaran)
// ---------------------------------------------------------------------------
const PIPE_STAGE_LABELS = {
  research: 'Riset Pasar', blueprint: 'Blueprint', production: 'Produksi', design: 'Desain',
  qa: 'Pemeriksaan Mutu', approval: 'Persetujuan', publishing: 'Publikasi',
  marketing: 'Pemasaran', fulfillment: 'Serah Terima',
};

function pipelineCardHtml(pipe) {
  const orders = pipe.recent_orders ?? [];
  const products = pipe.published_products ?? [];
  const stagesActive = Object.entries(pipe.stage_in_progress ?? {});
  const chip = (label, value, cls = 'b-gray') =>
    `<span class="badge ${cls}" style="font-size:12px;padding:5px 9px">${escapeHtml(label)}: <strong>${fmtNumber(value ?? 0)}</strong></span>`;
  return `
    <div class="card" id="card-pipeline">
      <div class="flex-between">
        <div>
          <div class="card-title">Pipeline Perusahaan — Pemesanan hingga Pemasaran</div>
          <div class="card-sub" style="margin-bottom:0">Pesanan pelanggan diproses otomatis: riset → blueprint → produksi → desain → QA → persetujuan Anda → publikasi → pemasaran → serah terima</div>
        </div>
        <a class="btn btn-sm btn-primary" href="#/orders">${icon('zap')} Buka Pipeline</a>
      </div>
      <div class="mt" style="display:flex;gap:8px;flex-wrap:wrap">
        ${chip('Pesanan aktif', pipe.orders_active, 'b-blue')}
        ${chip('Menunggu persetujuan', pipe.awaiting_approval, pipe.awaiting_approval ? 'b-orange' : 'b-gray')}
        ${chip('Selesai end-to-end', pipe.orders_completed, 'b-green')}
        ${chip('Produk terbit', pipe.products_published, 'b-purple')}
        ${chip('Siap terbit', pipe.products_in_launch, 'b-navy')}
      </div>
      ${stagesActive.length ? `<div class="muted small mt">Tahap sedang berjalan: ${stagesActive.map(([s, n]) => `${escapeHtml(PIPE_STAGE_LABELS[s] ?? s)} (${n})`).join(' · ')}</div>` : '<div class="muted small mt">Tidak ada tahap berjalan — pesanan menunggu eksekusi autopilot berikutnya.</div>'}
      ${orders.length ? `
      <div class="table-wrap mt"><table class="data-table" style="min-width:520px">
        <thead><tr><th>Nomor</th><th>Produk</th><th>Nilai</th><th>Status</th><th>Masuk</th></tr></thead>
        <tbody>
          ${orders.map((o) => `
          <tr style="cursor:pointer" data-order-link>
            <td><code class="inline">${escapeHtml(o.order_number)}</code></td>
            <td class="t-main">${escapeHtml(truncate(o.product_title, 42))}<div class="muted small">${escapeHtml(o.customer_name ?? '')}</div></td>
            <td class="muted small">Rp ${fmtNumber(o.agreed_price ?? 0)}</td>
            <td>${badge(PIPE_ORDER_STATUS, o.status)}</td>
            <td class="muted small">${fmtDateTime(o.created_at)}</td>
          </tr>`).join('')}
        </tbody>
      </table></div>` : stateBox('Belum ada pesanan. Buka modul Order & Production Pipeline untuk menerima pesanan pertama — tim AI langsung mengerjakannya.', 'Pipeline menunggu pesanan', 'tasks')}
      ${products.length ? `<div class="muted small mt">Produk terbit: ${products.map((p) => escapeHtml(truncate(p.name, 36))).join(' · ')}</div>` : ''}
    </div>`;
}

const PIPE_ORDER_STATUS = {
  received: { label: 'Masuk', cls: 'b-gray' }, in_production: { label: 'Produksi', cls: 'b-blue' },
  in_qa: { label: 'QA', cls: 'b-purple' }, awaiting_approval: { label: 'Persetujuan', cls: 'b-orange' },
  in_launch: { label: 'Publikasi', cls: 'b-navy' }, in_marketing: { label: 'Pemasaran', cls: 'b-orange' },
  fulfillment: { label: 'Serah Terima', cls: 'b-blue' }, completed: { label: 'Selesai', cls: 'b-green' },
  cancelled: { label: 'Dibatalkan', cls: 'b-red' },
};

function briefingCardHtml(autoStatus) {
  const b = autoStatus?.latest_briefing ?? null;
  const stats = b?.stats ?? null;
  const chips = stats ? `
    <div class="chips mt" style="display:flex;gap:8px;flex-wrap:wrap">
      <span class="badge b-gray">${fmtNumber(stats.tasks_created_today ?? 0)} task dibuat hari ini</span>
      <span class="badge b-gray">${fmtNumber(stats.tasks_completed_today ?? 0)} selesai</span>
      <span class="badge b-gray">${fmtTokens(stats.tokens_today ?? 0)} token · ${fmtUsd(stats.estimated_cost_usd_today ?? 0)}</span>
    </div>` : '';
  return `
    <div class="card" id="card-briefing">
      <div class="flex-between">
        <div>
          <div class="card-title">Briefing Harian CEO</div>
          <div class="card-sub">Disusun otomatis oleh AI001 Nara Ayudya dari data aktual perusahaan</div>
        </div>
        <span class="badge ${b ? 'b-green' : 'b-gray'}">${b ? 'Tersedia' : 'Menunggu autopilot'}</span>
      </div>
      <div class="mt">
        ${b ? `
        <div class="briefing-box" style="max-height:280px;overflow:auto;padding-right:4px">
          <div class="muted small" style="margin-bottom:8px">${escapeHtml(b.title ?? '')} · ${fmtDateTime(b.created_at)}</div>
          ${mdToHtml(b.content || b.summary || '')}
        </div>${chips}` : stateBox(
          'Briefing harian akan dibuat otomatis oleh Company Autopilot pada siklus berikutnya ' +
          '(sekali per hari). Pastikan secret GEMINI_API_KEY/OPENAI_API_KEY sudah diatur di backend.',
          'Belum ada briefing hari ini', 'logs')}
      </div>
    </div>`;
}

function autopilotCardHtml(autoStatus, autoStatusErr) {
  if (autoStatusErr) {
    return `
      <div class="card" id="card-autopilot">
        <div class="card-title">Pusat Otomasi — Company Autopilot</div>
        ${stateBox('RPC rpc_automation_status belum tersedia. Jalankan migrasi <code>005_company_autopilot.sql</code> di Supabase SQL Editor untuk mengaktifkan otomasi penuh.', 'Migrasi 005 belum dijalankan', 'alert')}
      </div>`;
  }
  const enabled = automationEnabled();
  const running = automationRunning();
  const canTrigger = canTriggerAutomation();
  const last = autoStatus?.last_run ?? null;
  const err = lastAutomationError();
  const dotCls = running && enabled ? 'success' : (enabled ? '' : 'muted');
  const mini = (v, l) => `
    <div style="text-align:center;padding:8px 4px">
      <div style="font-size:18px;font-weight:700">${fmtNumber(v ?? 0)}</div>
      <div class="muted" style="font-size:11px">${l}</div>
    </div>`;
  return `
    <div class="card" id="card-autopilot">
      <div class="flex-between">
        <div>
          <div class="card-title">Pusat Otomasi — Company Autopilot</div>
          <div class="card-sub" style="margin-bottom:0">Setiap siklus: kewajiban rutin 15 pegawai AI dijalankan, persetujuan tertunda dieskalasi, antrian dieksekusi, briefing disusun</div>
        </div>
        <span class="timeline-item ${dotCls}" style="padding:6px 12px;border-radius:999px;display:inline-flex;align-items:center;gap:6px">
          <strong style="font-size:12px">${enabled ? (running ? 'AUTOPILOT AKTIF' : 'AKTIF (loop terhenti)') : 'NONAKTIF'}</strong>
        </span>
      </div>
      <div class="grid grid-stats mt" style="grid-template-columns:repeat(4,1fr);gap:8px">
        ${mini(autoStatus?.queue_pending, 'Antrian menunggu')}
        ${mini(autoStatus?.due_routines, 'Rutinitas jatuh tempo')}
        ${mini(autoStatus?.active_routines, 'Rutinitas aktif')}
        ${mini(autoStatus?.routine_tasks_total, 'Tugas rutin total')}
      </div>
      <div class="muted small mt">
        Detak terakhir: ${last?.created_at ? `${escapeHtml(timeAgoSafe(last.created_at))} — spawn ${last.tasks_spawned ?? 0}, proses ${last.tasks_processed ?? 0}, eskalasi ${last.escalations ?? 0}${last.briefing_created ? ', briefing dibuat' : ''}` : 'belum pernah berjalan'}
      </div>
      ${autoStatus?.briefing_today ? '<div class="muted small">Briefing hari ini: <span class="badge b-green">sudah tersedia</span></div>' : '<div class="muted small">Briefing hari ini: <span class="badge b-gray">belum dibuat</span></div>'}
      ${autoStatus?.overdue_approvals ? `<div class="muted small">Persetujuan lewat 24 jam: <span class="badge b-orange">${fmtNumber(autoStatus.overdue_approvals)} — dieskalasi otomatis ke CEO</span></div>` : ''}
      ${err ? `<div class="muted small" style="color:var(--orange-500)">Catatan: ${escapeHtml(truncate(err, 120))}</div>` : ''}
      ${canTrigger ? `
      <div class="row-actions mt">
        <button class="btn ${enabled ? 'btn-outline' : 'btn-primary'}" id="btn-auto-toggle">
          ${enabled ? `${icon('pause')} Nonaktifkan Otomasi` : `${icon('play')} Aktifkan Otomasi`}
        </button>
        <button class="btn btn-outline" id="btn-auto-run">${icon('refresh')} Jalankan Sekarang</button>
      </div>` : '<div class="muted small mt">Mode Viewer: otomasi dipicu oleh Owner/Manager; Anda dapat melihat status di sini.</div>'}
    </div>`;
}

let autoUnsubTick = null;
let autoUnsubState = null;

function wireAutomationWidget(root) {
  // Bersihkan langganan lama agar tidak menumpuk saat halaman dirender ulang
  autoUnsubTick?.(); autoUnsubState?.();
  autoUnsubTick = on('automation:tick', () => updateAutomationCards(root));
  autoUnsubState = on('automation:state', () => updateAutomationCards(root));

  root.querySelector('#btn-auto-toggle')?.addEventListener('click', () => {
    setAutomationEnabled(!automationEnabled());
    toast('Otomasi diperbarui', `Company Autopilot kini ${automationEnabled() ? 'AKTIF — perusahaan berjalan sendiri' : 'NONAKTIF'}.`, automationEnabled() ? 'success' : 'info');
  });
  root.querySelector('#btn-auto-run')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span> Menjalankan…`;
    const summary = await runAutopilotOnce('manual');
    btn.disabled = false;
    btn.innerHTML = `${icon('refresh')} Jalankan Sekarang`;
    if (summary) {
      toast('Autopilot selesai',
        `Spawn ${summary.tasks_spawned ?? 0} tugas rutin · proses ${summary.tasks_processed ?? 0} antrian · eskalasi ${summary.escalations ?? 0}${summary.briefing_created ? ' · briefing harian dibuat' : ''}`,
        'success');
    } else {
      toast('Autopilot gagal', lastAutomationError() ?? 'Periksa koneksi backend.', 'error');
    }
    updateAutomationCards(root);
  });
}

async function updateAutomationCards(root) {
  if (!root.querySelector('#card-autopilot')) return;
  let st = null;
  let err2 = null;
  try { st = await rpc('rpc_automation_status'); } catch (e) { err2 = e; }
  const section = root.querySelector('#auto-section');
  if (!section) return;
  section.innerHTML = `${briefingCardHtml(st)}${autopilotCardHtml(st, err2)}`;
  wireAutomationWidget(root);
}
