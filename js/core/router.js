// GENORA DIGITAL — Hash router + sidebar navigation
import { MODULES, modulesForRole, canAccessModule } from './rbac.js';
import { store, emit } from './store.js';
import { icon, hydrateIcons } from '../lib/icons.js';
import { escapeHtml } from '../lib/utils.js';
import { getSb } from './api.js';

import * as dashboard from '../modules/dashboard.js';
import * as organization from '../modules/organization.js';
import * as departments from '../modules/departments.js';
import * as positions from '../modules/positions.js';
import * as aiEmployees from '../modules/ai-employees.js';
import * as instructions from '../modules/instructions.js';
import * as tasks from '../modules/tasks.js';
import * as orders from '../modules/orders.js';
import * as workspace from '../modules/workspace.js';
import * as collaboration from '../modules/collaboration.js';
import * as approvals from '../modules/approvals.js';
import * as performance from '../modules/performance.js';
import * as usage from '../modules/usage.js';
import * as logs from '../modules/logs.js';
import * as settings from '../modules/settings.js';

const MODULE_IMPL = {
  dashboard, organization, departments, positions,
  'ai-employees': aiEmployees, instructions, tasks, orders, workspace,
  collaboration, approvals, performance, usage, logs, settings,
};

const ROUTES = [
  { pattern: '#/dashboard', module: 'dashboard' },
  { pattern: '#/organization', module: 'organization' },
  { pattern: '#/departments', module: 'departments' },
  { pattern: '#/positions', module: 'positions' },
  { pattern: '#/ai-employees', module: 'ai-employees' },
  { pattern: '#/ai-employees/:id', module: 'ai-employees' },
  { pattern: '#/instructions', module: 'instructions' },
  { pattern: '#/tasks', module: 'tasks' },
  { pattern: '#/tasks/:id', module: 'tasks' },
  { pattern: '#/orders', module: 'orders' },
  { pattern: '#/orders/:id', module: 'orders' },
  { pattern: '#/workspace', module: 'workspace' },
  { pattern: '#/workspace/:conversationId', module: 'workspace' },
  { pattern: '#/collaboration', module: 'collaboration' },
  { pattern: '#/collaboration/:id', module: 'collaboration' },
  { pattern: '#/approvals', module: 'approvals' },
  { pattern: '#/performance', module: 'performance' },
  { pattern: '#/performance/:aiId', module: 'performance' },
  { pattern: '#/usage', module: 'usage' },
  { pattern: '#/logs', module: 'logs' },
  { pattern: '#/settings', module: 'settings' },
];

function matchRoute(hash) {
  const clean = (hash.split('?')[0] || '#/dashboard').replace(/\/+$/, '') || '#/dashboard';
  for (const r of ROUTES) {
    const rp = r.pattern.split('/');
    const hp = clean.split('/');
    if (rp.length !== hp.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < rp.length; i++) {
      if (rp[i].startsWith(':')) params[rp[i].slice(1)] = decodeURIComponent(hp[i]);
      else if (rp[i] !== hp[i]) { ok = false; break; }
    }
    if (ok) return { ...r, params };
  }
  return null;
}

export function buildNav() {
  const nav = document.getElementById('sidebar-nav');
  const role = store.profile?.role ?? 'viewer';
  const mods = modulesForRole(role);
  const groups = [];
  for (const m of mods) {
    if (!groups.includes(m.group)) groups.push(m.group);
  }
  nav.innerHTML = groups.map((g) => `
    <div class="nav-group">
      <div class="nav-group-label">${escapeHtml(g)}</div>
      ${mods.filter((m) => m.group === g).map((m) => `
        <button type="button" class="nav-item" data-route="#/${m.id}">
          ${icon(m.icon, 'nav-ico')}
          <span>${escapeHtml(m.title)}</span>
          ${m.id === 'approvals' ? '<span class="nav-badge hidden" id="nav-badge-approvals"></span>' : ''}
        </button>`).join('')}
    </div>`).join('');
  nav.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      location.hash = btn.dataset.route;
      closeSidebarMobile();
    });
  });
  hydrateIcons(nav);
  refreshNavBadges();
}

export async function refreshNavBadges() {
  const badge = document.getElementById('nav-badge-approvals');
  if (!badge) return;
  try {
    const { count, error } = await getSb()
      .from('approvals').select('id', { count: 'exact', head: true }).eq('status', 'pending');
    if (!error && count) {
      badge.textContent = count > 9 ? '9+' : count;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  } catch { /* senyap */ }
}

function setActiveNav(moduleId) {
  document.querySelectorAll('.nav-item').forEach((b) => {
    b.classList.toggle('active', b.dataset.route === `#/${moduleId}`);
  });
}

export function closeSidebarMobile() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebar-backdrop')?.classList.remove('show');
}

export async function renderRoute() {
  const root = document.getElementById('page-content');
  const matched = matchRoute(location.hash || '#/dashboard');
  const role = store.profile?.role ?? 'viewer';

  if (!matched || !canAccessModule(role, matched.module)) {
    setActiveNav('');
    setPage('Akses Ditolak', 'Halaman ini tidak tersedia untuk role Anda');
    root.innerHTML = `
      <div class="card" style="max-width:520px">
        <div class="state-box">
          <div class="empty-ico">${icon('lock')}</div>
          <h4>403 — Akses Ditolak</h4>
          <p>Halaman tidak tersedia untuk role <strong>${escapeHtml(role)}</strong>, atau alamat tidak dikenal.
          Hubungi Owner/Administrator bila Anda membutuhkan akses.</p>
          <a class="btn btn-primary" href="#/dashboard">${icon('dashboard')} Kembali ke Dashboard</a>
        </div>
      </div>`;
    return;
  }

  setActiveNav(matched.module);
  const impl = MODULE_IMPL[matched.module];
  setPage(matched.module, '');
  try {
    await impl.render(root, matched.params ?? {});
  } catch (err) {
    console.error('render error', err);
    root.innerHTML = `<div class="card"><div class="state-box">
      <div class="empty-ico" style="color:var(--danger)">${icon('alert')}</div>
      <h4>Gagal memuat halaman</h4><p>${escapeHtml(String(err?.message ?? err))}</p>
      <button class="btn btn-outline" onclick="location.reload()">Muat Ulang</button></div></div>`;
  }
  hydrateIcons(root);
  emit('route:rendered', matched);
}

const SUBTITLES = Object.fromEntries(MODULES.map((m) => [m.id, m.subtitle]));

export function setPage(moduleId, subtitle) {
  const mod = MODULES.find((m) => m.id === moduleId);
  const title = mod ? mod.title : (moduleId === 'ai-employees' ? 'AI Employee Profile' : moduleId);
  document.getElementById('page-title').textContent = title;
  document.getElementById('page-subtitle').textContent = subtitle || SUBTITLES[moduleId] || '';
  document.title = `${title} — GENORA DIGITAL`;
}

export function initRouter() {
  window.addEventListener('hashchange', () => { renderRoute(); window.scrollTo(0, 0); });
  emit('route:rendered', { module: 'dashboard' });
  return renderRoute();
}
