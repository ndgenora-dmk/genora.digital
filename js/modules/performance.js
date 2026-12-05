// GENORA DIGITAL — Modul: AI Performance Management
// KPI dihitung dari data aktivitas aktual (view v_ai_performance) — bukan simulasi.
import { dbList } from '../core/api.js';
import { pageHeader, loadingBlock, stateBox, toast } from '../lib/ui.js';
import { escapeHtml, fmtNumber, fmtUsd, fmtDuration } from '../lib/utils.js';
import { icon } from '../lib/icons.js';
import { barChart, PALETTE } from '../lib/charts.js';

export async function render(root) {
  root.innerHTML = loadingBlock('Menghitung KPI dari data aktivitas aktual…');
  let rows;
  try {
    rows = (await dbList('v_ai_performance', { order: ['completed_tasks', false] })).rows;
  } catch (err) {
    root.innerHTML = stateBox(String(err.message ?? err), 'Gagal menghitung kinerja', 'alert');
    return;
  }

  const totals = rows.reduce((acc, r) => ({
    tasks: acc.tasks + Number(r.total_tasks || 0),
    completed: acc.completed + Number(r.completed_tasks || 0),
    failed: acc.failed + Number(r.failed_tasks || 0),
    tokens: acc.tokens + Number(r.total_tokens || 0),
    cost: acc.cost + Number(r.total_cost_usd || 0),
    qualitySum: acc.qualitySum + Number(r.quality_score || 0),
    qualityN: acc.qualityN + (Number(r.quality_score) > 0 ? 1 : 0),
  }), { tasks: 0, completed: 0, failed: 0, tokens: 0, cost: 0, qualitySum: 0, qualityN: 0 });
  const avgQuality = totals.qualityN ? totals.qualitySum / totals.qualityN : 0;

  root.innerHTML = `
    ${pageHeader('AI Performance Management',
      'Seluruh KPI dihitung langsung dari tabel ai_tasks & ai_usage_logs. Beri rating kualitas pada task selesai untuk melengkapi Quality Score.',
      `<button class="btn btn-outline" id="btn-refresh">${icon('refresh')} Hitung Ulang</button>`)}
    <div class="grid grid-stats mb">
      ${kpi('Total Task', fmtNumber(totals.tasks))}
      ${kpi('Task Selesai', fmtNumber(totals.completed), 'var(--success)')}
      ${kpi('Task Gagal', fmtNumber(totals.failed), 'var(--danger)')}
      ${kpi('Completion Rate', totals.tasks ? `${fmtNumber((totals.completed / totals.tasks) * 100)}%` : '0%')}
      ${kpi('Token Terpakai', fmtNumber(totals.tokens))}
      ${kpi('Estimasi Biaya', fmtUsd(totals.cost), 'var(--orange-500)')}
      ${kpi('Avg Quality Score', avgQuality ? `${fmtNumber(avgQuality)} / 5` : 'Belum dinilai', 'var(--purple)')}
    </div>

    <div class="split mb">
      <div class="card">
        <div class="card-title">Completion Rate per Karyawan AI</div>
        <div class="card-sub">Persentase task selesai dari seluruh task yang ditugaskan</div>
        <div class="chart-box"><canvas id="chart-completion"></canvas></div>
      </div>
      <div class="card">
        <div class="card-title">Token per Karyawan AI</div>
        <div class="card-sub">Total API usage (prompt + completion)</div>
        <div class="chart-box"><canvas id="chart-tokens"></canvas></div>
      </div>
    </div>

    <div class="table-wrap"><table class="data-table" style="min-width:980px">
      <thead><tr>
        <th>AI</th><th>Departemen</th><th>Total</th><th>Selesai</th><th>Gagal</th><th>Completion</th>
        <th>Success</th><th>Avg Waktu</th><th>Revision</th><th>API Calls</th><th>Token</th><th>Biaya</th><th>Quality</th>
      </tr></thead>
      <tbody>
        ${rows.length ? rows.map((r) => `
          <tr>
            <td class="t-main"><a href="#/ai-employees/${r.id}">${escapeHtml(r.employee_code)} ${escapeHtml(r.full_name)}</a>
              <div class="muted small">${escapeHtml(r.job_title)}</div></td>
            <td class="muted">${escapeHtml(r.department_name ?? '')}</td>
            <td>${fmtNumber(r.total_tasks)}</td>
            <td style="color:var(--success)">${fmtNumber(r.completed_tasks)}</td>
            <td style="color:var(--danger)">${fmtNumber(r.failed_tasks)}</td>
            <td><strong>${fmtNumber(r.completion_rate)}%</strong></td>
            <td>${fmtNumber(r.success_rate)}%</td>
            <td>${fmtDuration((r.avg_processing_seconds ?? 0) * 1000)}</td>
            <td>${fmtNumber(r.revision_rate)}%</td>
            <td>${fmtNumber(r.api_calls)}</td>
            <td>${fmtNumber(r.total_tokens)}</td>
            <td>${fmtUsd(r.total_cost_usd)}</td>
            <td>${r.quality_score ? `<strong>${fmtNumber(r.quality_score)}</strong>/5` : '<span class="muted">—</span>'}</td>
          </tr>`).join('') : '<tr><td colspan="13"><div class="table-empty">Belum ada data aktivitas. Delegasikan task terlebih dahulu.</div></td></tr>'}
      </tbody>
    </table></div>
    <p class="muted small mt">${icon('alert')} Success Rate = selesai / (selesai + gagal). Revision Rate = total revisi / total task.
    Quality Score adalah rata-rata rating 1-5 yang diberikan CEO pada hasil pekerjaan.</p>`;

  const withTasks = rows.filter((r) => Number(r.total_tasks) > 0);
  if (withTasks.length) {
    barChart('chart-completion', withTasks.map((r) => r.employee_code),
      [{ label: 'Completion %', data: withTasks.map((r) => Number(r.completion_rate || 0)) }]);
    barChart('chart-tokens', withTasks.map((r) => r.employee_code),
      [{ label: 'Token', data: withTasks.map((r) => Number(r.total_tokens || 0)), color: PALETTE.orange }]);
  }

  document.getElementById('btn-refresh').addEventListener('click', () => render(root));
}

function kpi(label, value, color = 'var(--blue-600)') {
  return `
    <div class="stat-card">
      <div class="stat-ico" style="background:${color}">${icon('chart')}</div>
      <div class="stat-body">
        <div class="stat-label">${escapeHtml(label)}</div>
        <div class="stat-value" style="font-size:19px">${escapeHtml(String(value))}</div>
      </div>
    </div>`;
}
