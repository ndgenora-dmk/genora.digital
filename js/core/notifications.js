// GENORA DIGITAL — Notification center (polling 30 detik + dropdown)
import { getSb } from './api.js';
import { store, emit } from './store.js';
import { escapeHtml, timeAgo } from '../lib/utils.js';
import { toast } from '../lib/ui.js';

let timer = null;
let loaded = false;

const TYPE_COLOR = {
  info: 'var(--blue-600)', success: 'var(--success)',
  warning: 'var(--warning)', error: 'var(--danger)', approval: 'var(--orange-500)',
};

export function startNotifications() {
  stopNotifications();
  loadUnread();
  timer = setInterval(loadUnread, 30_000);
}

export function stopNotifications() {
  if (timer) clearInterval(timer);
  timer = null;
  loaded = false;
}

export async function loadUnread() {
  if (!store.user) return;
  try {
    const sb = getSb();
    const role = store.profile?.role;
    let query = sb.from('notifications').select('id', { count: 'exact', head: true }).eq('is_read', false);
    query = query.or(`user_id.eq.${store.user.id},and(user_id.is.null,target_role.is.null),and(user_id.is.null,target_role.eq.${role})`);
    const { count, error } = await query;
    if (error) return;
    store.unread = count ?? 0;
    renderDot();
  } catch { /* senyap */ }
}

function renderDot() {
  const dot = document.getElementById('notif-dot');
  if (!dot) return;
  dot.classList.toggle('hidden', store.unread === 0);
  const navBadge = document.getElementById('nav-badge-approvals');
  if (navBadge && store.unread > 0) navBadge.textContent = store.unread > 9 ? '9+' : store.unread;
}

export function togglePanel() {
  const panel = document.getElementById('notif-panel');
  if (!panel) return;
  const willShow = panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !willShow);
  if (willShow) renderList();
}

export function closePanel() {
  document.getElementById('notif-panel')?.classList.add('hidden');
}

async function renderList() {
  const list = document.getElementById('notif-list');
  if (!list || !store.user) return;
  if (!loaded) list.innerHTML = '<p class="muted pad">Memuat…</p>';
  try {
    const sb = getSb();
    const role = store.profile?.role;
    const { data, error } = await sb.from('notifications')
      .select('*')
      .or(`user_id.eq.${store.user.id},and(user_id.is.null,target_role.is.null),and(user_id.is.null,target_role.eq.${role})`)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) throw error;
    loaded = true;
    if (!data?.length) {
      list.innerHTML = '<div class="state-box"><h4>Tidak ada notifikasi</h4><p>Semua bersih. Aktivitas penting akan muncul di sini.</p></div>';
      return;
    }
    list.innerHTML = data.map((n) => `
      <div class="notif-item ${n.is_read ? 'read' : 'unread'}" data-id="${n.id}" data-link="${escapeHtml(n.link ?? '')}">
        <span class="n-dot" style="${n.is_read ? '' : `background:${TYPE_COLOR[n.notification_type] ?? 'var(--blue-600)'}`}"></span>
        <div style="flex:1;min-width:0">
          <div class="n-title">${escapeHtml(n.title)}</div>
          <div class="n-msg">${escapeHtml(n.message)}</div>
          <div class="n-time">${timeAgo(n.created_at)}</div>
        </div>
      </div>`).join('');
    list.querySelectorAll('.notif-item').forEach((el) => {
      el.addEventListener('click', async () => {
        const id = el.dataset.id;
        const link = el.dataset.link;
        if (el.classList.contains('unread')) {
          el.classList.remove('unread');
          el.classList.add('read');
          await getSb().from('notifications').update({ is_read: true, read_at: new Date().toISOString() }).eq('id', id);
          loadUnread();
        }
        if (link) {
          closePanel();
          location.hash = link;
        }
      });
    });
  } catch (err) {
    list.innerHTML = `<p class="muted pad">${escapeHtml(String(err.message ?? err))}</p>`;
  }
}

export async function markAllRead() {
  if (!store.user) return;
  try {
    const sb = getSb();
    const role = store.profile?.role;
    await sb.from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .or(`user_id.eq.${store.user.id},and(user_id.is.null,target_role.is.null),and(user_id.is.null,target_role.eq.${role})`)
      .eq('is_read', false);
    loaded = false;
    loadUnread();
    renderList();
    toast('Notifikasi', 'Semua ditandai sudah dibaca.', 'success');
  } catch (err) {
    toast('Gagal', String(err.message ?? err), 'error');
  }
}

export { emit };
