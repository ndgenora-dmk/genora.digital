// GENORA DIGITAL — Modul: AI Usage Monitoring
// Token, biaya, durasi, dan error — dari ai_usage_logs (aktual).
import { dbList } from '../core/api.js';
import { store } from '../core/store.js';
import { can } from '../core/rbac.js';
import { pageHeader, dataTable, stateBox, loadingBlock } from '../lib/ui.js';
import { escapeHtml, fmtNumber, fmtTokens, fmtUsd, fmtDuration, fmtDateTime, timeAgo } from '../lib/utils.js';
import { icon } from '../lib/icons.js';
import { lineChart, doughnutChart, PALETTE } from '../lib/charts.js';

const RANGES = {
  '7': 7, '30': 30, '90': 90,
};

export async function render(root) {
  if (!can.usageView(store.profile?.role)) {
    root.innerHTML = stateBox('Modul ini tersedia untuk Owner, Administrator, dan Operations Manager.', 'Akses terbatas', 'lock');
    return;
  }

  root.innerHTML = `
    ${pageHeader('AI Usage Monitoring',
      'Seluruh panggilan AI (task, chat, kolaborasi, routing) tercatat dengan token & estimasi biaya aktual.',
      `<select id="range-select" style="border:1px solid var(--border-strong);border-radius:10px;padding:8px 10px;background:#fff">
        <option value="7">7 hari terakhir</option>
        <option value="30" selected>30 hari terakhir</option>
        <option value="90">90 hari terakhir</option>
      </select>`)}
    <div id="usage-summary">${loadingBlock('Menghitung penggunaan…')}</div>
    <div class="grid grid-cols-2 mt mb">
      <div class="card">
        <div class="card-title">Token per Hari</div>
        <div class="chart-box"><canvas id="chart-usage-day"></canvas></div>
      </div>
      <div class="card">
        <div class="card-title">Biaya per Provider</div>
        <div class="chart-box"><canvas id="chart-usage-provider"></canvas></div>
      </div>
    </div>
    <div id="usage-table"></div>`;

  const load = async () => {
    const days = Number(document.getElementById('range-select').value || 30);
    const since = new Date(Date.now() - days * 86400000).toISOString();

    const { rows: logs } = await dbList('ai_usage_logs', {
      select: '*, ai_employees(employee_code, full_name, avatar_color)',
      gte: { created_at: since },
      order: ['created_at', false],
      limit: 500,
    });

    const ok = logs.filter((l) => l.status === 'success');
    const errs = logs.filter((l) => l.status === 'error');
    const totalTokens = ok.reduce((s, l) => s + Number(l.total_tokens || 0), 0);
    const totalCost = ok.reduce((s, l) => s + Number(l.cost_usd || 0), 0);
    const promptTokens = ok.reduce((s, l) => s + Number(l.prompt_tokens || 0), 0);
    const completionTokens = ok.reduce((s, l) => s + Number(l.completion_tokens || 0), 0);
    const avgDur = ok.length ? ok.reduce((s, l) => s + Number(l.duration_ms || 0), 0) / ok.length : 0;
    const errRate = logs.length ? (errs.length / logs.length) * 100 : 0;

    // agregasi harian
    const byDay = new Map();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      byDay.set(d, 0);
    }
    for (const l of ok) {
      const d = l.created_at.slice(0, 10);
      if (byDay.has(d)) byDay.set(d, byDay.get(d) + Number(l.total_tokens || 0));
    }
    // agregasi provider
    const byProvider = new Map();
    for (const l of ok) {
      const cur = byProvider.get(l.provider) ?? { tokens: 0, cost: 0 };
      cur.tokens += Number(l.total_tokens || 0);
      cur.cost += Number(l.cost_usd || 0);
      byProvider.set(l.provider, cur);
    }

    document.getElementById('usage-summary').innerHTML = `
      <div class="grid grid-stats">
        ${kpi('Total Token', fmtTokens(totalTokens), `${fmtNumber(promptTokens)} prompt · ${fmtNumber(completionTokens)} completion`)}
        ${kpi('Estimasi Biaya', fmtUsd(totalCost), `${days} hari terakhir`)}
        ${kpi('Panggilan API', fmtNumber(logs.length), `${ok.length} sukses · ${errs.length} gagal`)}
        ${kpi('Error Rate', `${fmtNumber(errRate)}%`, errRate > 10 ? 'periksa konfigurasi provider' : 'dalam batas wajar')}
        ${kpi('Rata-rata Durasi', fmtDuration(avgDur), 'waktu respons provider')}
        ${kpi('Provider Aktif', String(byProvider.size || 0), [...byProvider.keys()].join(', ') || '—')}
      </div>`;

    lineChart('chart-usage-day', [...byDay.keys()].map((d) => d.slice(5)),
      [{ label: 'Token/hari', data: [...byDay.values()], color: PALETTE.blue }]);
    const provKeys = [...byProvider.keys()];
    if (provKeys.length) {
      doughnutChart('chart-usage-provider', provKeys,
        provKeys.map((p) => byProvider.get(p).cost),
        provKeys.map((p) => (p === 'openai' ? PALETTE.green : PALETTE.blue)));
    }

    // tabel log
    const tableWrap = document.getElementById('usage-table');
    tableWrap.innerHTML = `
      <div class="card-title mb">${icon('logs')} Log Panggilan Terakhir (maks 500)</div>
      <div id="usage-logs"></div>`;
    const { dataTable } = await import('../lib/ui.js');
    const logTable = document.createElement('div');
    document.getElementById('usage-logs').appendChild(logTable);
    dataTable(logTable, {
      columns: [
        { key: 'created_at', label: 'Waktu', render: (r) => `<span class="muted small">${fmtDateTime(r.created_at)}<br/>${timeAgo(r.created_at)}</span>` },
        { key: 'ai', label: 'AI', render: (r) => r.ai_employees ? `${escapeHtml(r.ai_employees.employee_code)} ${escapeHtml(r.ai_employees.full_name)}` : '<span class="muted">—</span>' },
        { key: 'operation', label: 'Operasi', render: (r) => `<span class="badge b-navy">${escapeHtml(r.operation)}</span>` },
        { key: 'provider', label: 'Provider/Model', render: (r) => `
          <span class="badge ${r.provider === 'openai' ? 'b-green' : 'b-blue'}">${escapeHtml(r.provider)}</span>
          <div class="muted small">${escapeHtml(r.model)}</div>` },
        { key: 'prompt_tokens', label: 'Token', render: (r) => `${fmtNumber(r.prompt_tokens)} / ${fmtNumber(r.completion_tokens)}` },
        { key: 'cost_usd', label: 'Biaya', render: (r) => fmtUsd(r.cost_usd) },
        { key: 'duration_ms', label: 'Durasi', render: (r) => fmtDuration(r.duration_ms) },
        { key: 'status', label: 'Status', render: (r) => r.status === 'success'
          ? '<span class="badge b-green">Sukses</span>'
          : `<span class="badge b-red" title="${escapeHtml(r.error_message ?? '')}">Gagal</span>` },
      ],
      searchPlaceholder: 'Cari model / operasi…',
      emptyMessage: 'Belum ada panggilan AI pada rentang waktu ini. Jalankan task atau chat terlebih dahulu.',
      emptyIcon: 'coins',
      pageSize: 12,
      fetchData: async () => ({ rows: logs, total: logs.length }),
    });
  };

  await load();
  document.getElementById('range-select').addEventListener('change', load);
}

function kpi(label, value, hint) {
  return `
    <div class="stat-card">
      <div class="stat-ico" style="background:var(--navy-700)">${icon('coins')}</div>
      <div class="stat-body">
        <div class="stat-label">${escapeHtml(label)}</div>
        <div class="stat-value" style="font-size:19px">${escapeHtml(String(value))}</div>
        <div class="stat-hint">${escapeHtml(hint ?? '')}</div>
      </div>
    </div>`;
}
