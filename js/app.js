// GENORA DIGITAL — Bootstrap aplikasi (auth screen <-> app shell)
import { isConfigured, APP_VERSION, clearStoredConfig } from './config.js';
import { initClient, getSb } from './core/api.js';
import { store } from './core/store.js';
import { getSession, signIn, signUp, sendReset, signOut, loadProfile, loadSettings, roleLabel } from './core/auth.js';
import { buildNav, initRouter, renderRoute, refreshNavBadges, closeSidebarMobile } from './core/router.js';
import { startNotifications, stopNotifications, togglePanel, closePanel, markAllRead } from './core/notifications.js';
import { startAutomation, stopAutomation } from './core/automation.js';
import { toast } from './lib/ui.js';
import { icon, hydrateIcons } from './lib/icons.js';
import { initials } from './lib/utils.js';
import { destroyAllCharts } from './lib/charts.js';

let authMode = 'login';

function show(id) {
  ['setup-screen', 'auth-screen', 'app-shell'].forEach((s) => {
    document.getElementById(s)?.classList.toggle('hidden', s !== id);
  });
}

// ---------------------------------------------------------------------------
// Layar setup: form kredensial Supabase (tanpa perlu edit file / build ulang)
// ---------------------------------------------------------------------------
function wireSetupForm() {
  const form = document.getElementById('setup-form');
  if (!form || form.dataset.wired === '1') return;
  form.dataset.wired = '1';
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const urlEl = document.getElementById('setup-url');
    const keyEl = document.getElementById('setup-key');
    const errEl = document.getElementById('setup-error');
    const url = (urlEl.value || '').trim().replace(/\/+$/, '');
    const key = (keyEl.value || '').trim();
    const urlOk = /^https:\/\/[a-z0-9-]+\.supabase\.co/i.test(url);
    const keyOk = key.length > 80 && !key.includes('YOUR-SUPABASE-ANON-KEY');
    errEl.classList.add('hidden');
    if (!urlOk) {
      errEl.textContent = 'Project URL harus berformat https://xxxxx.supabase.co (tanpa garis miring di akhir).';
      errEl.classList.remove('hidden');
      urlEl.focus();
      return;
    }
    if (!keyOk) {
      errEl.textContent = 'Anon key tidak valid: minimal 80 karakter dan BUKAN service_role key. Salin dari Supabase → Project Settings → API → anon public.';
      errEl.classList.remove('hidden');
      keyEl.focus();
      return;
    }
    try {
      localStorage.setItem('genora_sb_url', url);
      localStorage.setItem('genora_sb_key', key);
    } catch (err) {
      errEl.textContent = 'Browser menolak penyimpanan lokal: ' + String(err?.message ?? err);
      errEl.classList.remove('hidden');
      return;
    }
    location.reload();
  });
  const clearLink = document.getElementById('link-clear-config');
  if (clearLink) {
    clearLink.addEventListener('click', (e) => {
      e.preventDefault();
      clearStoredConfig();
      location.reload();
    });
  }
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
async function boot() {
  if (!isConfigured()) {
    wireSetupForm();
    show('setup-screen');
    return;
  }
  initClient();
  wireAuthForm();
  wireShell();
  // PENTING: listener TIDAK boleh async-await enterApp. auth-js menjalankan
  // subscriber di dalam Web Locks; await di sini akan mendeadlock query database
  // yang juga membutuhkan session lock. Jalankan sebagai fire-and-forget.
  getSb().auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN' && session?.user) {
      enterApp(session.user);
    } else if (event === 'SIGNED_OUT') {
      leaveApp();
    }
  });
  const session = await getSession();
  if (session?.user) await enterApp(session.user);
  else show('auth-screen');
}

// ---------------------------------------------------------------------------
// Masuk aplikasi
// ---------------------------------------------------------------------------
let lastEnteredUserId = null;

async function enterApp(user) {
  if (lastEnteredUserId === user?.id) return; // cegah enterApp ganda
  lastEnteredUserId = user?.id ?? null;
  try {
    await loadProfile(user);
    if (!store.profile.is_active) {
      await signOut();
      show('auth-screen');
      const err = document.getElementById('auth-error');
      err.classList.remove('hidden');
      err.textContent = 'Akun Anda dinonaktifkan. Hubungi Administrator.';
      return;
    }
    await loadSettings();
    show('app-shell');
    buildNav();
    renderUserCard();
    await initRouter();
    startNotifications();
    // Company Autopilot: hidupkan mesin otomasi perusahaan (abaikan jika viewer)
    startAutomation();
    const chip = document.getElementById('chip-provider');
    if (chip) chip.textContent = store.providerChip || 'AI backend';
    // cek persetujuan tertunda (hanya exec)
    refreshNavBadges();
    toast(`Selamat datang, ${store.profile.full_name}`, `Anda masuk sebagai ${roleLabel(store.profile.role)}.`, 'success');
  } catch (err) {
    console.error(err);
    show('auth-screen');
    const errBox = document.getElementById('auth-error');
    errBox.classList.remove('hidden');
    errBox.textContent = String(err.message ?? err);
  }
}

function leaveApp() {
  stopNotifications();
  stopAutomation();
  destroyAllCharts();
  store.user = null;
  store.profile = null;
  lastEnteredUserId = null;
  show('auth-screen');
  authMode = 'login';
  renderAuthTab();
}

function renderUserCard() {
  const name = store.profile?.full_name ?? '—';
  document.getElementById('sidebar-user-name').textContent = name;
  document.getElementById('sidebar-user-role').textContent = roleLabel(store.profile?.role);
  document.getElementById('sidebar-avatar').textContent = initials(name);
  document.getElementById('topbar-avatar').textContent = initials(name);
}

// ---------------------------------------------------------------------------
// Form auth
// ---------------------------------------------------------------------------
function renderAuthTab() {
  document.querySelectorAll('.auth-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === authMode));
  document.getElementById('field-name').classList.toggle('hidden', authMode !== 'signup');
  document.getElementById('auth-submit').textContent =
    authMode === 'login' ? 'Masuk' : 'Daftar Akun Baru';
  document.getElementById('auth-hint').innerHTML = authMode === 'login'
    ? 'Pengguna pertama yang mendaftar otomatis menjadi <strong>Owner/CEO</strong>; pengguna berikutnya bergabung sebagai <strong>Viewer</strong>.'
    : 'Pastikan Anda menggunakan email perusahaan. Role awal <strong>Viewer</strong>, dapat diubah oleh Owner/Administrator.';
}

function wireAuthForm() {
  document.querySelectorAll('.auth-tab').forEach((t) => {
    t.addEventListener('click', () => {
      authMode = t.dataset.tab;
      renderAuthTab();
      document.getElementById('auth-error').classList.add('hidden');
    });
  });
  document.getElementById('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('auth-submit');
    const errBox = document.getElementById('auth-error');
    errBox.classList.add('hidden');
    const email = document.getElementById('input-email').value.trim();
    const password = document.getElementById('input-password').value;
    const name = document.getElementById('input-name').value.trim();

    if (!email || !password || (authMode === 'signup' && !name)) {
      errBox.textContent = 'Lengkapi semua kolom terlebih dahulu.';
      errBox.classList.remove('hidden');
      return;
    }
    btn.disabled = true;
    const original = btn.textContent;
    btn.innerHTML = '<span class="spinner"></span> Memproses…';
    try {
      if (authMode === 'login') {
        await signIn(email, password);
        // onAuthStateChange akan mengambil alih
      } else {
        const data = await signUp(email, password, name);
        if (!data.session) {
          errBox.textContent = 'Akun dibuat. Periksa email Anda untuk konfirmasi sebelum masuk.';
          errBox.classList.remove('hidden');
          authMode = 'login';
          renderAuthTab();
        }
        // bila session langsung ada, onAuthStateChange menangani
      }
    } catch (err) {
      errBox.textContent = String(err.message ?? err);
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = original;
    }
  });
  document.getElementById('link-reset').addEventListener('click', async (e) => {
    e.preventDefault();
    const email = document.getElementById('input-email').value.trim();
    const errBox = document.getElementById('auth-error');
    if (!email) {
      errBox.textContent = 'Isi kolom email terlebih dahulu, lalu klik "Lupa kata sandi?".';
      errBox.classList.remove('hidden');
      return;
    }
    try {
      await sendReset(email);
      errBox.classList.add('hidden');
      toast('Email terkirim', 'Tautan pengaturan ulang kata sandi telah dikirim.', 'success');
    } catch (err) {
      errBox.textContent = String(err.message ?? err);
      errBox.classList.remove('hidden');
    }
  });
}

// ---------------------------------------------------------------------------
// Shell (sidebar, topbar, notifikasi, logout)
// ---------------------------------------------------------------------------
function wireShell() {
  document.getElementById('btn-menu').innerHTML = icon('menu');
  document.getElementById('btn-menu').addEventListener('click', () => {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebar-backdrop').classList.add('show');
  });
  document.getElementById('sidebar-close').addEventListener('click', closeSidebarMobile);
  document.getElementById('sidebar-backdrop').addEventListener('click', closeSidebarMobile);
  document.getElementById('btn-logout').innerHTML = icon('logout');
  document.getElementById('btn-logout').addEventListener('click', async () => {
    const { confirmDialog } = await import('./lib/ui.js');
    const ok = await confirmDialog('Keluar Aplikasi', 'Anda yakin ingin keluar dari GENORA DIGITAL?', { danger: true, confirmText: 'Keluar' });
    if (ok) await signOut();
  });
  document.getElementById('btn-notif').innerHTML = `${icon('bell')}<span class="notif-dot hidden" id="notif-dot"></span>`;
  document.getElementById('btn-notif').addEventListener('click', (e) => {
    e.stopPropagation();
    togglePanel();
  });
  document.getElementById('notif-mark-all').addEventListener('click', markAllRead);
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#notif-wrap')) closePanel();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closePanel(); closeSidebarMobile(); }
  });
  // refresh badge approval saat notifikasi baru datang
  import('./core/store.js').then(({ on }) => {
    on('settings:loaded', () => {
      const chip = document.getElementById('chip-provider');
      if (chip) chip.textContent = store.providerChip || 'AI backend';
    });
  });
}

// Error global -> toast
window.addEventListener('unhandledrejection', (e) => {
  console.error('unhandled rejection', e.reason);
});

boot();
