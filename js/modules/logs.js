// GENORA DIGITAL — Modul: Activity Logs (audit trail, Owner/Admin)
import { dbList } from '../core/api.js';
import { store } from '../core/store.js';
import { can } from '../core/rbac.js';
import { pageHeader, dataTable, stateBox, drawer } from '../lib/ui.js';
import { escapeHtml, fmtDateTime, timeAgo, truncate } from '../lib/utils.js';
import { icon } from '../lib/icons.js';

const ACTOR_BADGE = { human: 'b-blue', ai: 'b-green', system: 'b-gray' };

export async function render(root) {
  if (!can.logsView(store.profile?.role)) {
    root.innerHTML = stateBox('Audit trail hanya dapat diakses Owner/Administrator.', 'Akses terbatas', 'lock');
    return;
  }

  root.innerHTML = pageHeader('Activity Logs',
    'Seluruh perubahan penting tercatat otomatis oleh audit trigger database + aktivitas aplikasi & AI.');
  const wrap = document.createElement('div');
  root.appendChild(wrap);

  dataTable(wrap, {
    columns: [
      { key: 'created_at', label: 'Waktu', render: (r) => `<span class="muted small">${fmtDateTime(r.created_at)}<br/>${timeAgo(r.created_at)}</span>` },
      { key: 'actor', label: 'Aktor', render: (r) => `
        <span class="badge ${ACTOR_BADGE[r.actor_type] ?? 'b-gray'}">${escapeHtml(r.actor_type)}</span>
        <div class="small" style="margin-top:3px">${escapeHtml(truncate(r.actor_name ?? '', 24))}</div>` },
      { key: 'action', label: 'Aksi', render: (r) => `<code class="inline">${escapeHtml(r.action)}</code>` },
      { key: 'entity_type', label: 'Entitas', render: (r) => `<span class="chip">${escapeHtml(r.entity_type)}</span>` },
      { key: 'description', label: 'Deskripsi', tdClass: 't-main', render: (r) => escapeHtml(truncate(r.description ?? '', 70)) },
    ],
    searchPlaceholder: 'Cari deskripsi / aksi…',
    emptyMessage: 'Belum ada aktivitas tercatat.',
    emptyIcon: 'logs',
    pageSize: 15,
    filters: [
      { key: 'actor', label: 'Aktor', options: [
        { value: 'human', label: 'Human' }, { value: 'ai', label: 'AI' }, { value: 'system', label: 'System' },
      ] },
      { key: 'entity', label: 'Entitas', options: [
        { value: 'ai_tasks', label: 'Tasks' }, { value: 'approvals', label: 'Approvals' },
        { value: 'ai_employees', label: 'AI Employees' }, { value: 'departments', label: 'Departments' },
        { value: 'positions', label: 'Positions' }, { value: 'profiles', label: 'Profiles' },
        { value: 'ai_collaborations', label: 'Collaborations' }, { value: 'app_settings', label: 'Settings' },
        { value: 'ai_instructions', label: 'Instructions' },
      ] },
    ],
    fetchData: async ({ page, pageSize, search, filters }) => {
      const q = { count: true, order: ['created_at', false], limit: pageSize, offset: (page - 1) * pageSize };
      const eq = {};
      if (filters.actor) eq.actor_type = filters.actor;
      if (filters.entity) eq.entity_type = filters.entity;
      if (Object.keys(eq).length) q.eq = eq;
      if (search) q.or = `description.ilike.%${search}%,action.ilike.%${search}%,actor_name.ilike.%${search}%`;
      return dbList('activity_logs', q);
    },
    onRowClick: (r) => {
      drawer({
        title: r.action,
        body: `
          <div class="flex-between mb">
            <div style="display:flex;gap:6px">
              <span class="badge ${ACTOR_BADGE[r.actor_type] ?? 'b-gray'}">${escapeHtml(r.actor_type)}</span>
              <span class="chip">${escapeHtml(r.entity_type)}</span>
            </div>
            <span class="muted small">${fmtDateTime(r.created_at)}</span>
          </div>
          <dl class="kv">
            <dt>Aktor</dt><dd>${escapeHtml(r.actor_name ?? '—')}</dd>
            <dt>Entity ID</dt><dd><code class="inline">${escapeHtml(r.entity_id ?? '—')}</code></dd>
            <dt>Deskripsi</dt><dd>${escapeHtml(r.description ?? '—')}</dd>
          </dl>
          ${r.metadata && Object.keys(r.metadata).length ? `
            <div class="divider"></div>
            <div class="card-title">Metadata</div>
            <pre class="code-block" style="max-height:320px;overflow:auto">${escapeHtml(JSON.stringify(r.metadata, null, 2))}</pre>` : ''}`,
      });
    },
  });
}
