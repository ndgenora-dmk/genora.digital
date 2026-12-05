/* ===========================================================================
 * GENORA DIGITAL — genora-bundle.js  (BUILD OTOMATIS — jangan edit manual)
 * Dibuat oleh scripts/build_bundle.py. Sumber: folder js/ (ES Modules).
 * Bundle ini membuat aplikasi bisa dibuka langsung via file:// (klik dua
 * kali index.html) maupun lewat server http:// (Vercel / localhost).
 * Untuk mengubah kode: edit file di js/ lalu jalankan ulang bundler.
 * =========================================================================== */
(function () {
  'use strict';
  var __defs = Object.create(null);
  var __cache = Object.create(null);
  function __define(id, fn) { __defs[id] = fn; }
  function __require(id) {
    if (id in __cache) return __cache[id];
    if (!(id in __defs)) throw new Error('Module tidak ditemukan: ' + id);
    var module = { exports: {} };
    __cache[id] = module.exports; // set sebelum eksekusi -> aman utk siklus
    __defs[id](module, module.exports, __require);
    return module.exports;
  }
  window.__genoraRequire = __require; // debugging
__define('js/app.js', function (module, exports, __require) {
// GENORA DIGITAL — Bootstrap aplikasi (auth screen <-> app shell)
const { isConfigured, APP_VERSION, clearStoredConfig } = __require('js/config.js');
const { initClient, getSb } = __require('js/core/api.js');
const { store } = __require('js/core/store.js');
const { getSession, signIn, signUp, sendReset, signOut, loadProfile, loadSettings, roleLabel } = __require('js/core/auth.js');
const { buildNav, initRouter, renderRoute, refreshNavBadges, closeSidebarMobile } = __require('js/core/router.js');
const { startNotifications, stopNotifications, togglePanel, closePanel, markAllRead } = __require('js/core/notifications.js');
const { startAutomation, stopAutomation } = __require('js/core/automation.js');
const { toast } = __require('js/lib/ui.js');
const { icon, hydrateIcons } = __require('js/lib/icons.js');
const { initials } = __require('js/lib/utils.js');
const { destroyAllCharts } = __require('js/lib/charts.js');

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
    const { confirmDialog } = await Promise.resolve(__require('js/lib/ui.js'));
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
  Promise.resolve(__require('js/core/store.js')).then(({ on }) => {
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
});
__define('js/config.js', function (module, exports, __require) {
// ============================================================================
// GENORA DIGITAL — Konfigurasi Frontend
// CATATAN KEAMANAN: Hanya SUPABASE_ANON_KEY (anon public key) yang boleh ada
// di frontend. service_role key dan API key Gemini/OpenAI WAJIB hanya di
// backend (Supabase Edge Function secrets). Lihat docs/ARCHITECTURE.md.
//
// CARA MENGISI KREDENSIAL (pilih salah satu, urutan prioritas):
//   1. Form di layar "Selesaikan Konfigurasi" aplikasi (disimpan di browser).
//   2. File js/config.user.js — isi window.GENORA_CONFIG (tidak perlu build ulang).
//   3. Nilai fallback di file ini (perlu build ulang bundle bila diubah).
// ============================================================================
const LS_URL = 'genora_sb_url';
const LS_KEY = 'genora_sb_key';

const FALLBACK_URL = 'https://YOUR-PROJECT-REF.supabase.co';
const FALLBACK_KEY = 'YOUR-SUPABASE-ANON-KEY';

function override(kind) {
  // 1) localStorage (diisi lewat form setup di aplikasi)
  try {
    const v = localStorage.getItem(kind === 'url' ? LS_URL : LS_KEY);
    if (v) return v;
  } catch (_e) { /* localStorage tidak tersedia (mode privat dsb.) */ }
  // 2) js/config.user.js (window.GENORA_CONFIG)
  try {
    if (window.GENORA_CONFIG) {
      const v = kind === 'url' ? window.GENORA_CONFIG.SUPABASE_URL : window.GENORA_CONFIG.SUPABASE_ANON_KEY;
      if (v && !String(v).includes('YOUR-')) return String(v).trim();
    }
  } catch (_e) { /* diabaikan */ }
  return null;
}

const SUPABASE_URL = override('url') ?? FALLBACK_URL;
const SUPABASE_ANON_KEY = override('key') ?? FALLBACK_KEY;

const APP_NAME = 'GENORA DIGITAL';
const APP_VERSION = '1.1.0';
const APP_TAGLINE = 'AI Company Management System';

/** True bila kredensial placeholder masih belum diganti. */
function isConfigured() {
  const urlOk = /^https:\/\/[a-z0-9-]+\.supabase\.co/i.test(SUPABASE_URL) && !SUPABASE_URL.includes('YOUR-PROJECT-REF');
  const keyOk = SUPABASE_ANON_KEY.length > 80 && !SUPABASE_ANON_KEY.includes('YOUR-SUPABASE-ANON-KEY');
  return urlOk && keyOk;
}

/** Hapus kredensial tersimpan (dipakai tombol "Hapus konfigurasi"). */
function clearStoredConfig() {
  try {
    localStorage.removeItem(LS_URL);
    localStorage.removeItem(LS_KEY);
  } catch (_e) { /* diabaikan */ }
}

/*__exports__ js/config.js*/
Object.assign(exports, { SUPABASE_URL: SUPABASE_URL, SUPABASE_ANON_KEY: SUPABASE_ANON_KEY, APP_NAME: APP_NAME, APP_VERSION: APP_VERSION, APP_TAGLINE: APP_TAGLINE, isConfigured: isConfigured, clearStoredConfig: clearStoredConfig });
});
__define('js/core/api.js', function (module, exports, __require) {
// GENORA DIGITAL — API layer: Supabase client + helper DB + Edge Function
/* dari CDN: https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm -> window.supabase (lazy: CDN dimuat asinkron) */
let createClient = (...__args) => { const __g = (typeof window.supabase === 'object' && window.supabase) || null; if (!__g || typeof __g.createClient !== 'function') throw new Error('Library CDN (createClient) belum termuat - periksa koneksi internet lalu muat ulang halaman.'); return __g.createClient(...__args);};
const { SUPABASE_URL, SUPABASE_ANON_KEY } = __require('js/config.js');

let sb = null;

function initClient() {
  if (!sb) {
    sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
  }
  return sb;
}

function getSb() {
  if (!sb) throw new Error('Supabase client belum diinisialisasi.');
  return sb;
}

/**
 * Helper query generik supaya modul tetap ringkas.
 * q = { select, eq:{col:val}, neq, in:[col,[vals]], gte, lte, ilike:[col,val],
 *       order:[col, asc], limit, offset, count }
 */
function buildQuery(table, q = {}) {
  let query = sb.from(table).select(q.select ?? '*', { count: q.count ? 'exact' : null });
  if (q.eq) for (const [k, v] of Object.entries(q.eq)) query = query.eq(k, v);
  if (q.neq) for (const [k, v] of Object.entries(q.neq)) query = query.neq(k, v);
  if (q.in) query = query.in(q.in[0], q.in[1]);
  if (q.gte) for (const [k, v] of Object.entries(q.gte)) query = query.gte(k, v);
  if (q.lte) for (const [k, v] of Object.entries(q.lte)) query = query.lte(k, v);
  if (q.ilike) query = query.ilike(q.ilike[0], `%${q.ilike[1]}%`);
  if (q.or) query = query.or(q.or);
  if (q.order) query = query.order(q.order[0], { ascending: q.order[1] !== false });
  if (q.limit) query = query.limit(q.limit);
  if (q.offset) query = query.range(q.offset, q.offset + (q.limit ?? 10) - 1);
  return query;
}

async function dbList(table, q = {}) {
  const { data, error, count } = await buildQuery(table, q);
  if (error) throw new Error(error.message);
  return { rows: data ?? [], total: count ?? (data?.length ?? 0) };
}

async function dbOne(table, q = {}) {
  const { data, error } = await buildQuery(table, q).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function dbInsert(table, payload) {
  const { data, error } = await sb.from(table).insert(payload).select().single();
  if (error) throw new Error(error.message);
  return data;
}

async function dbUpdate(table, id, patch, idCol = 'id') {
  const { data, error } = await sb.from(table).update(patch).eq(idCol, id).select().single();
  if (error) throw new Error(error.message);
  return data;
}

async function dbDelete(table, id, idCol = 'id') {
  const { error } = await sb.from(table).delete().eq(idCol, id);
  if (error) throw new Error(error.message);
  return true;
}

async function rpc(name, params = {}) {
  const { data, error } = await sb.rpc(name, params);
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Panggil Edge Function dan buka kemasan {ok, data|error}.
 * Semua pemanggilan AI lewat fungsi ini — token AI tidak pernah menyentuh browser.
 */
async function edge(name, body = {}) {
  const { data, error } = await sb.functions.invoke(name, { body });
  if (error) throw new Error(error.message);
  if (data && data.ok === false) throw new Error(data.error ?? 'Terjadi kesalahan di backend.');
  return data?.data ?? data;
}

/*__exports__ js/core/api.js*/
Object.assign(exports, { initClient: initClient, getSb: getSb, buildQuery: buildQuery, dbList: dbList, dbOne: dbOne, dbInsert: dbInsert, dbUpdate: dbUpdate, dbDelete: dbDelete, rpc: rpc, edge: edge });
});
__define('js/core/auth.js', function (module, exports, __require) {
// GENORA DIGITAL — Autentikasi (Supabase Auth)
// Role user TIDAK pernah ditentukan dari frontend: diambil dari tabel profiles
// yang diisi oleh trigger database (pengguna pertama = owner).
const { getSb } = __require('js/core/api.js');
const { store, emit } = __require('js/core/store.js');
const { ROLE_DISPLAY } = __require('js/core/rbac.js');

async function getSession() {
  const sb = getSb();
  const { data, error } = await sb.auth.getSession();
  if (error) throw error;
  return data.session;
}

async function signIn(email, password) {
  const sb = getSb();
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw translateAuthError(error);
  await sb.auth.updateUser({ data: { last_login: new Date().toISOString() } }).catch(() => {});
  return data;
}

async function signUp(email, password, fullName) {
  const sb = getSb();
  const { data, error } = await sb.auth.signUp({
    email, password,
    options: { data: { full_name: fullName } },
  });
  if (error) throw translateAuthError(error);
  return data;
}

async function sendReset(email) {
  const sb = getSb();
  const { error } = await sb.auth.resetPasswordForEmail(email, {
    redirectTo: location.origin + location.pathname + '#/settings',
  });
  if (error) throw translateAuthError(error);
  return true;
}

async function signOut() {
  const sb = getSb();
  await sb.auth.signOut();
  store.user = null;
  store.profile = null;
  emit('auth:signedout');
}

/** Muat profil dari tabel profiles + settings; update last_login. */
async function loadProfile(user) {
  const sb = getSb();
  const { data, error } = await sb.from('profiles').select('*').eq('id', user.id).single();
  if (error) throw new Error('Profil tidak ditemukan: ' + error.message);
  store.user = user;
  store.profile = data;
  return data;
}

async function loadSettings() {
  const sb = getSb();
  const { data, error } = await sb.from('app_settings').select('key, value');
  if (!error) {
    store.settings = {};
    (data ?? []).forEach((r) => { store.settings[r.key] = r.value; });
    const p = store.settings.default_provider ?? 'gemini';
    const models = store.settings.default_models ?? {};
    store.providerChip = `AI: ${p}${models[p] ? ' · ' + models[p] : ''}`;
    emit('settings:loaded', store.settings);
  }
  return store.settings;
}

function roleLabel(role) {
  return ROLE_DISPLAY[role] ?? role;
}

function updateMyProfile(patch) {
  const sb = getSb();
  return sb.from('profiles').update(patch).eq('id', store.user.id).select().single();
}

async function changePassword(newPassword) {
  const sb = getSb();
  const { error } = await sb.auth.updateUser({ password: newPassword });
  if (error) throw translateAuthError(error);
  return true;
}

function translateAuthError(error) {
  const map = {
    'Invalid login credentials': 'Email atau kata sandi salah.',
    'Email not confirmed': 'Email belum dikonfirmasi. Periksa kotak masuk Anda.',
    'User already registered': 'Email sudah terdaftar. Silakan masuk.',
    'Password should be at least 6 characters': 'Kata sandi minimal 6 karakter.',
    'Email rate limit exceeded': 'Terlalu banyak percobaan. Coba lagi nanti.',
  };
  const msg = error?.message ?? '';
  return new Error(map[msg] ?? msg);
}

/*__exports__ js/core/auth.js*/
Object.assign(exports, { getSession: getSession, signIn: signIn, signUp: signUp, sendReset: sendReset, signOut: signOut, loadProfile: loadProfile, loadSettings: loadSettings, roleLabel: roleLabel, updateMyProfile: updateMyProfile, changePassword: changePassword });
});
__define('js/core/automation.js', function (module, exports, __require) {
// GENORA DIGITAL — Company Autopilot Engine (sisi klien)
// Menghidupkan perusahaan secara otomatis:
//   - DETAK UTAMA: cron server-side (pg_cron, migration 007) memicu Edge
//     Function `autopilot` setiap 5 menit — berjalan 24/7 tanpa browser.
//   - DETAK CADANGAN: loop browser ini berdetak tiap 60 detik HANYA bila
//     cron server-side tidak terdeteksi aktif (lihat serverCronActive()),
//     sehingga tidak pernah ada eksekusi ganda.
//   - toggle disimpan di localStorage; default AKTIF
//   - hanya role operasional (owner/admin/ops_manager/dept_manager) yang
//     memicu eksekusi — viewer hanya melihat status di Dashboard
// Seluruh pemrosesan AI tetap berjalan di backend (Edge Function).
const { edge, getSb } = __require('js/core/api.js');
const { store, emit } = __require('js/core/store.js');

const LS_KEY = 'genora_autopilot_enabled';
const TICK_INTERVAL_MS = 60_000;
const FIRST_TICK_DELAY_MS = 4_000;
const EXEC_ROLES = ['owner', 'admin', 'ops_manager', 'dept_manager'];

// Deteksi cron server-side: bila automation_runs terakhir di-trigger 'cron'
// dalam 6 menit terakhir (cron berdetak tiap 5 menit), loop browser menahan
// diri agar tidak mengeksekusi dua kali. Hasil cek di-cache 10 menit.
const SERVER_CRON_WINDOW_MS = 6 * 60_000;
const SERVER_CRON_CHECK_MS = 10 * 60_000;
let lastCronCheck = 0;
let lastCronActive = false;

let timer = null;
let firstTimer = null;
let inFlight = false;
let lastResult = null;
let lastError = null;

async function serverCronActive() {
  const now = Date.now();
  if (now - lastCronCheck < SERVER_CRON_CHECK_MS) return lastCronActive;
  lastCronCheck = now;
  try {
    const { data, error } = await getSb()
      .from('automation_runs')
      .select('created_at, triggered_by')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    lastCronActive =
      !error &&
      !!data?.created_at &&
      data.triggered_by === 'cron' &&
      now - new Date(data.created_at).getTime() < SERVER_CRON_WINDOW_MS;
  } catch (_e) {
    lastCronActive = false; // gagal cek -> loop browser tetap jalan (fallback)
  }
  return lastCronActive;
}

function automationEnabled() {
  return localStorage.getItem(LS_KEY) !== 'off'; // default: aktif
}

function automationRunning() {
  return !!timer;
}

function lastAutomationResult() {
  return lastResult;
}

function lastAutomationError() {
  return lastError;
}

function canTriggerAutomation() {
  return EXEC_ROLES.includes(store.profile?.role);
}

/** Setel on/off otomasi dan terapkan seketika. */
function setAutomationEnabled(enabled) {
  localStorage.setItem(LS_KEY, enabled ? 'on' : 'off');
  emit('automation:state', { enabled });
  if (enabled) startAutomation();
  else stopAutomation();
}

/** Satu siklus autopilot (aman dipanggil manual dari tombol Dashboard). */
async function runAutopilotOnce(triggeredBy = 'manual') {
  if (inFlight) return lastResult;
  if (!canTriggerAutomation()) {
    lastError = 'Role Anda tidak memiliki izin memicu autopilot.';
    emit('automation:tick', { ok: false, error: lastError });
    return null;
  }
  inFlight = true;
  try {
    const summary = await edge('autopilot', { triggered_by: triggeredBy });
    lastResult = summary;
    lastError = null;
    emit('automation:tick', { ok: true, summary, at: new Date().toISOString() });
    return summary;
  } catch (err) {
    // Kegagalan jaringan/secret AI yang belum diatur tidak boleh mengganggu UX:
    // dicatat diam-diam dan ditampilkan pada widget status.
    lastError = String(err?.message ?? err);
    // Token sesi bisa kedaluwarsa saat tab dibiarkan terbuka -> detak berikutnya
    // akan 401 terus. Segarkan sesi sekarang agar detak berikutnya memakai
    // access token baru (mengatasi HTTP 401 di console).
    if (/401|jwt|token|expired|kedaluwarsa/i.test(lastError)) {
      try { await getSb().auth.refreshSession(); } catch (_e) { /* abaikan */ }
    }
    emit('automation:tick', { ok: false, error: lastError, at: new Date().toISOString() });
    return null;
  } finally {
    inFlight = false;
  }
}

/** Mulai loop otomatis CADANGAN (dipanggil saat masuk aplikasi). */
function startAutomation() {
  if (timer) return;                                   // sudah berjalan
  if (!automationEnabled()) return;                    // dimatikan pengguna
  if (!canTriggerAutomation()) return;                 // viewer tidak memicu
  firstTimer = setTimeout(async () => {
    if (await serverCronActive()) return;              // cron server yang menangani
    runAutopilotOnce('client').catch(() => {});
  }, FIRST_TICK_DELAY_MS);
  timer = setInterval(async () => {
    if (document.hidden) return;                       // hemat saat tab tidak aktif
    if (await serverCronActive()) return;              // cron server yang menangani
    runAutopilotOnce('client').catch(() => {});
  }, TICK_INTERVAL_MS);
  emit('automation:state', { enabled: true, running: true });
}

/** Hentikan loop otomatis (dipanggil saat keluar aplikasi). */
function stopAutomation() {
  if (firstTimer) { clearTimeout(firstTimer); firstTimer = null; }
  if (timer) { clearInterval(timer); timer = null; }
  emit('automation:state', { enabled: automationEnabled(), running: false });
}

/*__exports__ js/core/automation.js*/
Object.assign(exports, { automationEnabled: automationEnabled, automationRunning: automationRunning, lastAutomationResult: lastAutomationResult, lastAutomationError: lastAutomationError, canTriggerAutomation: canTriggerAutomation, setAutomationEnabled: setAutomationEnabled, runAutopilotOnce: runAutopilotOnce, startAutomation: startAutomation, stopAutomation: stopAutomation });
});
__define('js/core/notifications.js', function (module, exports, __require) {
// GENORA DIGITAL — Notification center (polling 30 detik + dropdown)
const { getSb } = __require('js/core/api.js');
const { store, emit } = __require('js/core/store.js');
const { escapeHtml, timeAgo } = __require('js/lib/utils.js');
const { toast } = __require('js/lib/ui.js');

let timer = null;
let loaded = false;

const TYPE_COLOR = {
  info: 'var(--blue-600)', success: 'var(--success)',
  warning: 'var(--warning)', error: 'var(--danger)', approval: 'var(--orange-500)',
};

function startNotifications() {
  stopNotifications();
  loadUnread();
  timer = setInterval(loadUnread, 30_000);
}

function stopNotifications() {
  if (timer) clearInterval(timer);
  timer = null;
  loaded = false;
}

async function loadUnread() {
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

function togglePanel() {
  const panel = document.getElementById('notif-panel');
  if (!panel) return;
  const willShow = panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !willShow);
  if (willShow) renderList();
}

function closePanel() {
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

async function markAllRead() {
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

/*__exports__ js/core/notifications.js*/
Object.assign(exports, { emit: emit, startNotifications: startNotifications, stopNotifications: stopNotifications, loadUnread: loadUnread, togglePanel: togglePanel, closePanel: closePanel, markAllRead: markAllRead });
});
__define('js/core/rbac.js', function (module, exports, __require) {
// GENORA DIGITAL — Role-Based Access Control (frontend).
// Catatan: RBAC frontend hanya untuk UX/visibilitas. Keputusan final tetap
// ditegakkan di DATABASE (RLS) dan EDGE FUNCTIONS (requireUser) — role yang
// dikirim dari browser tidak pernah dipercaya server.

const MODULES = [
  {
    id: 'dashboard', title: 'Executive Dashboard', subtitle: 'Ringkasan kinerja perusahaan real-time',
    icon: 'dashboard', group: 'Utama', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'organization', title: 'Organization Management', subtitle: 'Struktur organisasi perusahaan',
    icon: 'org', group: 'Organisasi', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'departments', title: 'Department Management', subtitle: 'Kelola departemen dan kepala unit',
    icon: 'building', group: 'Organisasi', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'positions', title: 'Position Management', subtitle: 'Jabatan, level, dan tanggung jawab',
    icon: 'badge', group: 'Organisasi', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'ai-employees', title: 'AI Employee Management', subtitle: '15 karyawan AI perusahaan',
    icon: 'robot', group: 'AI Workforce', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'instructions', title: 'AI Instruction Management', subtitle: 'Pustaka instruksi standar kerja AI',
    icon: 'file', group: 'AI Workforce', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'tasks', title: 'AI Task Management', subtitle: 'Delegasi, pantau, dan tinjau pekerjaan AI',
    icon: 'tasks', group: 'Operasional', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'orders', title: 'Order & Production Pipeline', subtitle: 'Pemesanan hingga pemasaran — dijalankan tim AI secara otomatis',
    icon: 'zap', group: 'Operasional', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'workspace', title: 'AI Workspace', subtitle: 'Percakapan & delegasi langsung ke AI',
    icon: 'chat', group: 'Operasional', roles: ['owner', 'admin', 'ops_manager', 'dept_manager'],
  },
  {
    id: 'collaboration', title: 'AI Collaboration', subtitle: 'Kerja multi-agent lintas departemen',
    icon: 'brain', group: 'Operasional', roles: ['owner', 'admin', 'ops_manager', 'dept_manager'],
  },
  {
    id: 'approvals', title: 'Approval Center', subtitle: 'Keputusan atas tindakan berisiko',
    icon: 'approval', group: 'Tata Kelola', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'performance', title: 'AI Performance Management', subtitle: 'KPI dari data aktivitas aktual',
    icon: 'chart', group: 'Tata Kelola', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
  {
    id: 'usage', title: 'AI Usage Monitoring', subtitle: 'Token, biaya, dan panggilan API',
    icon: 'coins', group: 'Tata Kelola', roles: ['owner', 'admin', 'ops_manager'],
  },
  {
    id: 'logs', title: 'Activity Logs', subtitle: 'Audit trail seluruh aktivitas sistem',
    icon: 'logs', group: 'Tata Kelola', roles: ['owner', 'admin'],
  },
  {
    id: 'settings', title: 'System Settings', subtitle: 'Profil, pengguna, dan konfigurasi sistem',
    icon: 'settings', group: 'Sistem', roles: ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'],
  },
];

function canAccessModule(role, moduleId) {
  const mod = MODULES.find((m) => m.id === moduleId);
  if (!mod) return false;
  return mod.roles.includes(role);
}

function modulesForRole(role) {
  return MODULES.filter((m) => m.roles.includes(role));
}

// Izin level aksi
const can = {
  aiManage: (r) => ['owner', 'admin', 'ops_manager'].includes(r),
  aiDelete: (r) => ['owner', 'admin'].includes(r),
  instructionsManage: (r) => ['owner', 'admin', 'ops_manager', 'dept_manager'].includes(r),
  taskCreate: (r) => ['owner', 'admin', 'ops_manager', 'dept_manager'].includes(r),
  taskDelete: (r) => ['owner', 'admin'].includes(r),
  approvalDecide: (r) => ['owner', 'admin'].includes(r),
  usageView: (r) => ['owner', 'admin', 'ops_manager'].includes(r),
  logsView: (r) => ['owner', 'admin'].includes(r),
  settingsWrite: (r) => ['owner', 'admin'].includes(r),
  userManage: (r) => ['owner', 'admin'].includes(r),
  chat: (r) => ['owner', 'admin', 'ops_manager', 'dept_manager'].includes(r),
  rateTask: (r) => ['owner', 'admin', 'ops_manager', 'dept_manager'].includes(r),
  deptManage: (r) => ['owner', 'admin', 'ops_manager'].includes(r),
  orgWrite: (r) => ['owner', 'admin', 'ops_manager'].includes(r),
};

const ROLE_DISPLAY = {
  owner: 'Owner / CEO', admin: 'Administrator', ops_manager: 'Operations Manager',
  dept_manager: 'Department Manager', viewer: 'Viewer',
};

/*__exports__ js/core/rbac.js*/
Object.assign(exports, { MODULES: MODULES, canAccessModule: canAccessModule, modulesForRole: modulesForRole, can: can, ROLE_DISPLAY: ROLE_DISPLAY });
});
__define('js/core/router.js', function (module, exports, __require) {
// GENORA DIGITAL — Hash router + sidebar navigation
const { MODULES, modulesForRole, canAccessModule } = __require('js/core/rbac.js');
const { store, emit } = __require('js/core/store.js');
const { icon, hydrateIcons } = __require('js/lib/icons.js');
const { escapeHtml } = __require('js/lib/utils.js');
const { getSb } = __require('js/core/api.js');

const dashboard = __require('js/modules/dashboard.js');
const organization = __require('js/modules/organization.js');
const departments = __require('js/modules/departments.js');
const positions = __require('js/modules/positions.js');
const aiEmployees = __require('js/modules/ai-employees.js');
const instructions = __require('js/modules/instructions.js');
const tasks = __require('js/modules/tasks.js');
const orders = __require('js/modules/orders.js');
const workspace = __require('js/modules/workspace.js');
const collaboration = __require('js/modules/collaboration.js');
const approvals = __require('js/modules/approvals.js');
const performance = __require('js/modules/performance.js');
const usage = __require('js/modules/usage.js');
const logs = __require('js/modules/logs.js');
const settings = __require('js/modules/settings.js');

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

function buildNav() {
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

async function refreshNavBadges() {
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

function closeSidebarMobile() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebar-backdrop')?.classList.remove('show');
}

async function renderRoute() {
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

function setPage(moduleId, subtitle) {
  const mod = MODULES.find((m) => m.id === moduleId);
  const title = mod ? mod.title : (moduleId === 'ai-employees' ? 'AI Employee Profile' : moduleId);
  document.getElementById('page-title').textContent = title;
  document.getElementById('page-subtitle').textContent = subtitle || SUBTITLES[moduleId] || '';
  document.title = `${title} — GENORA DIGITAL`;
}

function initRouter() {
  window.addEventListener('hashchange', () => { renderRoute(); window.scrollTo(0, 0); });
  emit('route:rendered', { module: 'dashboard' });
  return renderRoute();
}

/*__exports__ js/core/router.js*/
Object.assign(exports, { buildNav: buildNav, refreshNavBadges: refreshNavBadges, closeSidebarMobile: closeSidebarMobile, renderRoute: renderRoute, setPage: setPage, initRouter: initRouter });
});
__define('js/core/store.js', function (module, exports, __require) {
// GENORA DIGITAL — Global store (profil, settings, status notifikasi)
const listeners = new Map();

const store = {
  user: null,          // auth user (id, email)
  profile: null,       // baris profiles (role, full_name, ...)
  settings: {},        // app_settings key -> value
  unread: 0,
  providerChip: '',
};

function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event).delete(fn);
}

function emit(event, payload) {
  (listeners.get(event) ?? []).forEach((fn) => {
    try { fn(payload); } catch (e) { console.error('listener error', e); }
  });
}

function isExec() {
  return ['owner', 'admin'].includes(store.profile?.role);
}

function myRole() {
  return store.profile?.role ?? 'viewer';
}

function setting(key, fallback = null) {
  const v = store.settings[key];
  return v === undefined || v === null ? fallback : v;
}

/*__exports__ js/core/store.js*/
Object.assign(exports, { store: store, on: on, emit: emit, isExec: isExec, myRole: myRole, setting: setting });
});
__define('js/lib/charts.js', function (module, exports, __require) {
// GENORA DIGITAL — Wrapper Chart.js dengan tema GENORA
// window.Chart dimuat dari CDN (chart.umd.min.js) di index.html.
const instances = new Map();
let themeReady = false;

const PALETTE = {
  navy: '#0A1E3F',
  blue: '#2563EB',
  blueLight: '#60A5FA',
  orange: '#F97316',
  orangeLight: '#FB923C',
  green: '#16A34A',
  red: '#DC2626',
  purple: '#7C3AED',
  teal: '#0D9488',
  pink: '#DB2777',
  gray: '#94A3B8',
};

const SERIES_COLORS = [
  PALETTE.blue, PALETTE.orange, PALETTE.green, PALETTE.purple,
  PALETTE.teal, PALETTE.pink, PALETTE.blueLight, PALETTE.red, PALETTE.gray,
];

function ensureTheme() {
  if (themeReady || !window.Chart) return false;
  const css = getComputedStyle(document.documentElement);
  const fam = css.getPropertyValue('--font-sans') || 'sans-serif';
  Chart.defaults.font.family = fam.trim();
  Chart.defaults.font.size = 11.5;
  Chart.defaults.color = '#64748B';
  Chart.defaults.borderColor = 'rgba(226, 232, 240, .8)';
  Chart.defaults.plugins.legend.labels.usePointStyle = true;
  Chart.defaults.plugins.legend.labels.boxWidth = 8;
  Chart.defaults.plugins.tooltip.backgroundColor = '#0A1E3F';
  Chart.defaults.plugins.tooltip.padding = 10;
  Chart.defaults.plugins.tooltip.cornerRadius = 8;
  Chart.defaults.plugins.tooltip.titleFont = { weight: '700' };
  themeReady = true;
  return true;
}

function register(canvasId, instance) {
  destroyChart(canvasId);
  instances.set(canvasId, instance);
}

function destroyChart(canvasId) {
  if (instances.has(canvasId)) {
    try { instances.get(canvasId).destroy(); } catch { /* noop */ }
    instances.delete(canvasId);
  }
}

function destroyAllCharts() {
  for (const id of [...instances.keys()]) destroyChart(id);
}

function makeChart(canvasId, config) {
  if (!window.Chart) return null;
  ensureTheme();
  const canvas = document.getElementById(canvasId);
  if (!canvas) return null;
  const inst = new Chart(canvas.getContext('2d'), config);
  register(canvasId, inst);
  return inst;
}

/** Grafik garis — tren harian (task, token, dsb.) */
function lineChart(canvasId, labels, datasets, { yFormat = null, stacked = false } = {}) {
  return makeChart(canvasId, {
    type: 'line',
    data: { labels, datasets: datasets.map((d, i) => ({
      label: d.label,
      data: d.data,
      borderColor: d.color ?? SERIES_COLORS[i % SERIES_COLORS.length],
      backgroundColor: (d.fillColor ?? d.color ?? SERIES_COLORS[i % SERIES_COLORS.length]) + '22',
      fill: d.fill !== false,
      tension: 0.35,
      borderWidth: 2.5,
      pointRadius: 2.5,
      pointHoverRadius: 5,
      pointBackgroundColor: d.color ?? SERIES_COLORS[i % SERIES_COLORS.length],
    })) },
    options: {
      responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      scales: {
        x: { grid: { display: false }, stacked },
        y: { beginAtZero: true, stacked, ticks: yFormat ? { callback: yFormat } : {} },
      },
      plugins: { legend: { position: 'bottom' } },
    },
  });
}

/** Grafik batang — perbandingan */
function barChart(canvasId, labels, datasets, { horizontal = false, stacked = false } = {}) {
  return makeChart(canvasId, {
    type: 'bar',
    data: { labels, datasets: datasets.map((d, i) => ({
      label: d.label,
      data: d.data,
      backgroundColor: d.color ?? SERIES_COLORS[i % SERIES_COLORS.length],
      borderRadius: 6,
      maxBarThickness: 34,
    })) },
    options: {
      responsive: true, maintainAspectRatio: false, indexAxis: horizontal ? 'y' : 'x',
      scales: {
        x: { grid: { display: false }, stacked },
        y: { beginAtZero: true, stacked, grid: { drawBorder: false } },
      },
      plugins: { legend: { position: 'bottom', display: datasets.length > 1 || datasets[0]?.label } },
    },
  });
}

/** Grafik donat — proporsi */
function doughnutChart(canvasId, labels, values, colors) {
  return makeChart(canvasId, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data: values,
        backgroundColor: colors ?? SERIES_COLORS,
        borderWidth: 2,
        borderColor: '#fff',
        hoverOffset: 6,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '62%',
      plugins: { legend: { position: 'bottom' } },
    },
  });
}

/*__exports__ js/lib/charts.js*/
Object.assign(exports, { PALETTE: PALETTE, SERIES_COLORS: SERIES_COLORS, destroyChart: destroyChart, destroyAllCharts: destroyAllCharts, makeChart: makeChart, lineChart: lineChart, barChart: barChart, doughnutChart: doughnutChart });
});
__define('js/lib/icons.js', function (module, exports, __require) {
// GENORA DIGITAL — Ikon SVG inline (stroke currentColor, 24x24)
const P = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;

const ICONS = {
  dashboard: P('<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/>'),
  org: P('<circle cx="12" cy="4.5" r="2.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/><path d="M12 7v3.5M12 10.5H7v3.5M12 10.5h5v3.5"/>'),
  building: P('<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h3a1 1 0 0 1 1 1v11M3 21h18M8 7h2M8 11h2M8 15h2"/>'),
  badge: P('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h6M7 13h4"/><circle cx="16.5" cy="12.5" r="2"/>'),
  robot: P('<rect x="5" y="8" width="14" height="11" rx="2.5"/><path d="M12 8V4.5M9.5 4.5h5M9 13h.01M15 13h.01M9.5 16.5h5"/>'),
  chat: P('<path d="M21 12a8 8 0 0 1-8 8H4l2.3-3.4A8 8 0 1 1 21 12z"/><path d="M9 11h6M9 14.5h3.5"/>'),
  tasks: P('<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3.5 6l1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2"/>'),
  users: P('<circle cx="9" cy="8" r="3.2"/><path d="M3.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.8 15.2c2.7.3 4.7 2 4.7 4.8"/>'),
  approval: P('<circle cx="12" cy="9" r="5.5"/><path d="M9.8 8.8l1.6 1.6 3-3M8.5 13.9L7 21l5-2.5L17 21l-1.5-7.1"/>'),
  chart: P('<path d="M4 20V9M10 20V4M16 20v-7M22 20H2"/>'),
  coins: P('<circle cx="8.5" cy="8.5" r="5"/><path d="M14.8 6.3a5 5 0 1 1-5.9 8.4"/><path d="M6.8 8.5h3.4M8.5 6.8v3.4"/><path d="M3 21c1.5-1 3-1.3 5-1.3s3.5.3 5 1.3"/>'),
  logs: P('<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h6M9 16h6"/>'),
  settings: P('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.09a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55h.09a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.09a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1z"/>'),
  bell: P('<path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>'),
  menu: P('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  logout: P('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>'),
  plus: P('<path d="M12 5v14M5 12h14"/>'),
  edit: P('<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>'),
  trash: P('<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/>'),
  eye: P('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>'),
  refresh: P('<path d="M21 12a9 9 0 1 1-2.6-6.3"/><path d="M21 3v6h-6"/>'),
  send: P('<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>'),
  check: P('<path d="M5 13l4 4L19 7"/>'),
  x: P('<path d="M6 6l12 12M18 6L6 18"/>'),
  search: P('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
  alert: P('<path d="M12 3 1.8 20h20.4z"/><path d="M12 9v5M12 17.5h.01"/>'),
  brain: P('<circle cx="12" cy="12" r="3"/><circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="18" r="2"/><path d="M6.7 7.4 9.9 10M13.9 10l3.4-2.6M6.7 16.6 9.9 14M13.9 14l3.4 2.6"/>'),
  clock: P('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>'),
  file: P('<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6"/>'),
  download: P('<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>'),
  zap: P('<path d="M13 2 4 14h6l-1 8 9-12h-6z"/>'),
  lock: P('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  star: P('<path d="m12 3 2.7 5.8 6.3.8-4.6 4.4 1.2 6.2L12 17.3 6.4 20.2l1.2-6.2L3 9.6l6.3-.8z"/>'),
  arrowRight: P('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  play: P('<path d="M7 4.5 19 12 7 19.5z"/>'),
  pause: P('<rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/>'),
  stop: P('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  external: P('<path d="M14 4h6v6M20 4 10 14M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  key: P('<circle cx="8" cy="15" r="4.5"/><path d="M11 12 20 3M17 6l2.5 2.5M14.5 8.5 17 11"/>'),
};

/** Ganti semua <i data-icon="name"></i> dalam container dengan SVG. */
function hydrateIcons(root = document) {
  root.querySelectorAll('i[data-icon]').forEach((el) => {
    const name = el.getAttribute('data-icon');
    if (ICONS[name]) {
      el.outerHTML = ICONS[name];
    } else {
      el.outerHTML = ICONS.alert;
    }
  });
}

function icon(name, cls = '') {
  const svg = ICONS[name] ?? ICONS.alert;
  return cls ? svg.replace('<svg ', `<svg class="${cls}" `) : svg;
}

/*__exports__ js/lib/icons.js*/
Object.assign(exports, { ICONS: ICONS, hydrateIcons: hydrateIcons, icon: icon });
});
__define('js/lib/markdown.js', function (module, exports, __require) {
// GENORA DIGITAL — Renderer Markdown ringan & aman (escape dulu, format belakangan)
const { escapeHtml } = __require('js/lib/utils.js');

function inlineMd(s) {
  let out = s;
  // code inline dulu (agar konten di dalamnya tidak diformat lain)
  out = out.replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`);
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|\W)\*([^*]+)\*(?=\W|$)/g, '$1<em>$2</em>');
  // link http(s) saja — sanitasi href
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  out = out.replace(/(^|\s)(https?:\/\/[^\s<]+[^\s<.,)])/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  return out;
}

function mdToHtml(src) {
  const text = escapeHtml(String(src ?? ''));
  const lines = text.split(/\r?\n/);
  const out = [];
  let inList = null; // 'ul' | 'ol' | null
  let inCode = false;
  let codeBuf = [];
  let inTable = false;
  let tableBuf = [];

  const closeList = () => { if (inList) { out.push(`</${inList}>`); inList = null; } };
  const closeTable = () => {
    if (!inTable) return;
    const rows = tableBuf;
    if (rows.length) {
      const head = rows[0].split('|').map((c) => c.trim()).filter((c) => c !== '');
      let bodyStart = 1;
      if (rows[1] && /^[\s|:-]+$/.test(rows[1])) bodyStart = 2;
      let html = '<table><thead><tr>' + head.map((c) => `<th>${inlineMd(c)}</th>`).join('') + '</tr></thead><tbody>';
      for (let i = bodyStart; i < rows.length; i++) {
        const cells = rows[i].split('|').map((c) => c.trim());
        if (cells.length && cells[0] === '' && cells[cells.length - 1] === '') cells.splice(0, 1).pop?.();
        const rowCells = cells.filter((c) => c !== '').length ? cells : [];
        if (rowCells.length) {
          html += '<tr>' + rowCells.filter((c) => c !== '').map((c) => `<td>${inlineMd(c)}</td>`).join('') + '</tr>';
        }
      }
      html += '</tbody></table>';
      out.push(html);
    }
    tableBuf = [];
    inTable = false;
  };

  for (const raw of lines) {
    const line = raw;

    if (inCode) {
      if (/^```/.test(line.trim())) {
        out.push(`<pre><code>${codeBuf.join('\n')}</code></pre>`);
        codeBuf = [];
        inCode = false;
      } else {
        codeBuf.push(line);
      }
      continue;
    }
    if (/^```/.test(line.trim())) {
      closeList(); closeTable();
      inCode = true;
      continue;
    }

    if (/^\s*\|.*\|\s*$/.test(line)) {
      closeList();
      inTable = true;
      tableBuf.push(line.trim());
      continue;
    }
    closeTable();

    if (/^\s*$/.test(line)) { closeList(); continue; }

    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { closeList(); const lvl = h[1].length; out.push(`<h${lvl}>${inlineMd(h[2])}</h${lvl}>`); continue; }

    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { closeList(); out.push('<hr>'); continue; }

    const quote = line.match(/^\s*&gt;\s?(.*)$/);
    if (quote) { closeList(); out.push(`<blockquote>${inlineMd(quote[1])}</blockquote>`); continue; }

    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    const ol = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if (ul) {
      if (inList !== 'ul') { closeList(); out.push('<ul>'); inList = 'ul'; }
      out.push(`<li>${inlineMd(ul[1])}</li>`);
      continue;
    }
    if (ol) {
      if (inList !== 'ol') { closeList(); out.push('<ol>'); inList = 'ol'; }
      out.push(`<li>${inlineMd(ol[2])}</li>`);
      continue;
    }

    closeList();
    out.push(`<p>${inlineMd(line)}</p>`);
  }
  if (inCode && codeBuf.length) out.push(`<pre><code>${codeBuf.join('\n')}</code></pre>`);
  closeList();
  closeTable();
  return out.join('\n');
}

/*__exports__ js/lib/markdown.js*/
Object.assign(exports, { mdToHtml: mdToHtml });
});
__define('js/lib/ui.js', function (module, exports, __require) {
// GENORA DIGITAL — UI Kit: toast, modal, drawer, data table, state helper
const { escapeHtml, debounce, fmtNumber } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');

// ---------------------------------------------------------------------------
// TOAST
// ---------------------------------------------------------------------------
function toast(title, desc = '', type = 'info', timeout = 4200) {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `
    <div style="flex:1;min-width:0">
      <div class="t-title">${escapeHtml(title)}</div>
      ${desc ? `<div class="t-desc">${escapeHtml(desc)}</div>` : ''}
    </div>
    <button class="t-close" aria-label="Tutup">&times;</button>`;
  const close = () => { el.style.opacity = '0'; el.style.transform = 'translateX(20px)'; setTimeout(() => el.remove(), 200); };
  el.querySelector('.t-close').addEventListener('click', close);
  root.appendChild(el);
  if (timeout) setTimeout(close, timeout);
}

// ---------------------------------------------------------------------------
// MODAL
// ---------------------------------------------------------------------------
function modal({ title, body, footer = '', size = '', onOpen, onClose } = {}) {
  const root = document.getElementById('modal-root');
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-card ${size}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="modal-head">
        <h3>${escapeHtml(title)}</h3>
        <button class="modal-close" aria-label="Tutup">&times;</button>
      </div>
      <div class="modal-body">${body}</div>
      ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
    </div>`;
  const close = () => {
    overlay.remove();
    if (onClose) onClose();
  };
  overlay.querySelector('.modal-close').addEventListener('click', close);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
  root.appendChild(overlay);
  if (onOpen) onOpen(overlay, close);
  hydrateIconsIn(overlay);
  return { overlay, close };
}

function confirmDialog(title, message, { confirmText = 'Ya, Lanjutkan', danger = false } = {}) {
  return new Promise((resolve) => {
    const m = modal({
      title,
      body: `<p style="font-size:14px;color:var(--text-700)">${escapeHtml(message)}</p>`,
      size: 'slim',
      footer: `
        <button class="btn btn-ghost" data-act="cancel">Batal</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${escapeHtml(confirmText)}</button>`,
      onClose: () => resolve(false),
    });
    m.overlay.querySelector('[data-act="cancel"]').addEventListener('click', () => { resolve(false); m.close(); });
    m.overlay.querySelector('[data-act="ok"]').addEventListener('click', () => { resolve(true); m.close(); });
  });
}

// ---------------------------------------------------------------------------
// DRAWER (panel detail)
// ---------------------------------------------------------------------------
function drawer({ title, body, footer = '', onClose } = {}) {
  const root = document.getElementById('drawer-root');
  const overlay = document.createElement('div');
  overlay.className = 'drawer-overlay';
  const card = document.createElement('div');
  card.className = 'drawer-card';
  card.innerHTML = `
    <div class="drawer-head">
      <h3>${escapeHtml(title)}</h3>
      <button class="modal-close" aria-label="Tutup">&times;</button>
    </div>
    <div class="drawer-body">${body}</div>
    ${footer ? `<div class="drawer-foot">${footer}</div>` : ''}`;
  const close = () => { overlay.remove(); card.remove(); if (onClose) onClose(); };
  overlay.addEventListener('click', close);
  card.querySelector('.modal-close').addEventListener('click', close);
  root.appendChild(overlay);
  root.appendChild(card);
  hydrateIconsIn(card);
  return { card, close };
}

// ---------------------------------------------------------------------------
// STATE HELPERS
// ---------------------------------------------------------------------------
function pageHeader(title, subtitle = '', actionsHtml = '') {
  return `
    <div class="page-header">
      <div>
        <h2>${escapeHtml(title)}</h2>
        ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
      </div>
      ${actionsHtml ? `<div class="header-actions">${actionsHtml}</div>` : ''}
    </div>`;
}

function stateBox(message, title = 'Belum ada data', iconName = 'file') {
  return `
    <div class="state-box">
      <div class="empty-ico">${icon(iconName)}</div>
      <h4>${escapeHtml(title)}</h4>
      <p>${escapeHtml(message)}</p>
    </div>`;
}

function errorBox(err) {
  return `
    <div class="card">
      <div class="state-box">
        <div class="empty-ico" style="color:var(--danger)">${icon('alert')}</div>
        <h4>Terjadi Kesalahan</h4>
        <p>${escapeHtml(String(err?.message ?? err))}</p>
        <button class="btn btn-outline" onclick="location.reload()">${icon('refresh')} Muat Ulang</button>
      </div>
    </div>`;
}

function skeletonRows(n = 6, cols = 5) {
  let rows = '';
  for (let i = 0; i < n; i++) {
    let cells = '';
    for (let c = 0; c < cols; c++) cells += `<td><div class="skeleton" style="height:14px;width:${60 + ((i * 13 + c * 17) % 40)}%"></div></td>`;
    rows += `<tr>${cells}</tr>`;
  }
  return `<div class="table-wrap"><table class="data-table"><tbody>${rows}</tbody></table></div>`;
}

function loadingBlock(label = 'Memuat data…') {
  return `<div class="state-box"><div class="spinner spinner-lg" style="margin:0 auto 12px"></div><p>${escapeHtml(label)}</p></div>`;
}

function progressBar(value, cls = '') {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return `
    <div class="progress-flex">
      <div class="progress-track"><div class="progress-fill ${cls}" style="width:${v}%"></div></div>
      <span class="progress-num">${v}%</span>
    </div>`;
}

// ---------------------------------------------------------------------------
// DATA TABLE: search + filter + sort + pagination
// ---------------------------------------------------------------------------
function dataTable(container, opts) {
  const {
    columns,          // [{ key, label, render?, thStyle? }]
    fetchData,        // async ({page, pageSize, search, filters, sort}) => {rows, total}
    filters = [],     // [{ key, label, options:[{value,label}], value }]
    searchPlaceholder = 'Cari…',
    pageSize = 10,
    emptyMessage = 'Belum ada data yang cocok.',
    emptyIcon = 'file',
    rowActions,       // (row) => html | null
    onRowClick,       // (row) => void
  } = opts;

  const state = { page: 1, search: '', filters: {}, loading: false };
  let rows = [];
  let total = 0;
  const searchKeys = opts.searchKeys ?? [];

  const html = `
    <div class="toolbar">
      <div class="search-box">
        ${icon('search')}
        <input type="search" placeholder="${escapeHtml(searchPlaceholder)}" aria-label="Pencarian"/>
      </div>
      ${filters.map((f) => `
        <select data-filter="${escapeHtml(f.key)}" aria-label="${escapeHtml(f.label)}">
          <option value="">${escapeHtml(f.label)}: Semua</option>
          ${f.options.map((o) => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('')}
        </select>`).join('')}
      <span class="tb-count"></span>
    </div>
    <div class="table-zone"></div>
    <div class="pagination">
      <span class="pg-info"></span>
      <button class="pg-prev">‹</button>
      <span class="pg-pages"></span>
      <button class="pg-next">›</button>
    </div>`;

  container.innerHTML = html;
  const $zone = container.querySelector('.table-zone');
  const $search = container.querySelector('.search-box input');
  const $count = container.querySelector('.tb-count');
  const $pgInfo = container.querySelector('.pg-info');
  const $pages = container.querySelector('.pg-pages');

  function renderRows() {
    if (!rows.length) {
      $zone.innerHTML = `<div class="table-wrap"><div class="table-empty">
        <div class="empty-ico">${icon(emptyIcon)}</div>
        <p>${escapeHtml(emptyMessage)}</p></div></div>`;
      return;
    }
    const head = columns.map((c) => `<th style="${c.thStyle ?? ''}">${escapeHtml(c.label)}</th>`).join('') +
      (rowActions ? '<th style="text-align:right">Aksi</th>' : '');
    const body = rows.map((r, idx) => {
      const cells = columns.map((c) => {
        const val = c.render ? c.render(r) : escapeHtml(r[c.key] ?? '—');
        return `<td class="${c.tdClass ?? ''}">${val}</td>`;
      }).join('');
      const actions = rowActions ? `<td><div class="row-actions">${rowActions(r) ?? ''}</div></td>` : '';
      return `<tr data-idx="${idx}" ${onRowClick ? 'style="cursor:pointer"' : ''}>${cells}${actions}</tr>`;
    }).join('');
    $zone.innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;

    if (onRowClick) {
      $zone.querySelectorAll('tbody tr').forEach((tr) => {
        tr.addEventListener('click', (e) => {
          if (e.target.closest('button, a, input, select, .row-actions')) return;
          onRowClick(rows[Number(tr.dataset.idx)]);
        });
      });
    }
  }

  function renderPagination() {
    const pageCount = Math.max(1, Math.ceil(total / pageSize));
    $pgInfo.textContent = total ? `${fmtNumber(total)} data` : '';
    $pages.innerHTML = '';
    const window = 2;
    let start = Math.max(1, state.page - window);
    const end = Math.min(pageCount, start + window * 2);
    if (end - start < window * 2) start = Math.max(1, end - window * 2);
    for (let p = start; p <= end; p++) {
      const b = document.createElement('button');
      b.textContent = p;
      if (p === state.page) b.classList.add('active');
      b.addEventListener('click', () => { state.page = p; load(); });
      $pages.appendChild(b);
    }
    container.querySelector('.pg-prev').disabled = state.page <= 1;
    container.querySelector('.pg-next').disabled = state.page >= pageCount;
  }

  async function load() {
    state.loading = true;
    $zone.innerHTML = skeletonRows(5, columns.length);
    try {
      const res = await fetchData({
        page: state.page, pageSize, search: state.search, filters: state.filters,
      });
      rows = res.rows ?? [];
      total = res.total ?? rows.length;
      renderRows();
    } catch (err) {
      $zone.innerHTML = `<div class="table-wrap"><div class="table-empty">
        <div class="empty-ico" style="color:var(--danger)">${icon('alert')}</div>
        <p>${escapeHtml(String(err?.message ?? err))}</p></div></div>`;
    } finally {
      state.loading = false;
      renderPagination();
    }
  }

  $search.addEventListener('input', debounce(() => {
    state.search = $search.value.trim();
    state.page = 1;
    load();
  }, 350));

  container.querySelectorAll('[data-filter]').forEach((sel) => {
    sel.addEventListener('change', () => {
      state.filters[sel.dataset.filter] = sel.value;
      state.page = 1;
      load();
    });
  });
  container.querySelector('.pg-prev').addEventListener('click', () => { if (state.page > 1) { state.page--; load(); } });
  container.querySelector('.pg-next').addEventListener('click', () => {
    if (state.page < Math.ceil(total / pageSize)) { state.page++; load(); }
  });

  load();

  return { reload: load, getState: () => state, setRows: (r, t) => { rows = r; total = t; renderRows(); renderPagination(); } };
}

// ---------------------------------------------------------------------------
// Detail list sederhana (key: value)
// ---------------------------------------------------------------------------
function kvList(pairs) {
  return `<dl class="kv">${pairs.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${v ?? '—'}</dd>`).join('')}</dl>`;
}

function hydrateIconsIn(root) {
  root.querySelectorAll('i[data-icon]').forEach((el) => {
    const name = el.getAttribute('data-icon');
    el.outerHTML = icon(name);
  });
}

/*__exports__ js/lib/ui.js*/
Object.assign(exports, { toast: toast, modal: modal, confirmDialog: confirmDialog, drawer: drawer, pageHeader: pageHeader, stateBox: stateBox, errorBox: errorBox, skeletonRows: skeletonRows, loadingBlock: loadingBlock, progressBar: progressBar, dataTable: dataTable, kvList: kvList, hydrateIconsIn: hydrateIconsIn });
});
__define('js/lib/utils.js', function (module, exports, __require) {
// GENORA DIGITAL — Utilitas umum & pemetaan label/status
function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function timeAgo(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'baru saja';
  if (m < 60) return `${m} mnt lalu`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} jam lalu`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} hari lalu`;
  return fmtDate(iso);
}

function fmtNumber(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '0';
  return Number(n).toLocaleString('id-ID');
}

function fmtTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return (v / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' jt';
  if (v >= 1_000) return (v / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' rb';
  return fmtNumber(v);
}

function fmtUsd(n) {
  const v = Number(n) || 0;
  if (v > 0 && v < 0.01) return '$' + v.toFixed(6);
  return '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDuration(ms) {
  const v = Number(ms) || 0;
  if (v < 1000) return `${v} ms`;
  const s = v / 1000;
  if (s < 60) return `${s.toLocaleString('id-ID', { maximumFractionDigits: 1 })} dtk`;
  const m = Math.floor(s / 60);
  return `${m} mnt ${Math.round(s % 60)} dtk`;
}

function debounce(fn, wait = 350) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

function initials(name) {
  return String(name ?? '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
}

function truncate(s, n = 120) {
  const str = String(s ?? '');
  return str.length > n ? str.slice(0, n) + '…' : str;
}

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2);
}

// ---------------------------------------------------------------------------
// Pemetaan status -> label Indonesia + kelas badge
// ---------------------------------------------------------------------------
const TASK_STATUS = {
  queued: { label: 'Dalam Antrian', cls: 'b-gray' },
  in_progress: { label: 'Dikerjakan', cls: 'b-blue' },
  awaiting_review: { label: 'Menunggu Persetujuan', cls: 'b-orange' },
  completed: { label: 'Selesai', cls: 'b-green' },
  failed: { label: 'Gagal', cls: 'b-red' },
  cancelled: { label: 'Dibatalkan', cls: 'b-gray' },
};

const TASK_PRIORITY = {
  low: { label: 'Rendah', cls: 'b-gray' },
  medium: { label: 'Sedang', cls: 'b-blue' },
  high: { label: 'Tinggi', cls: 'b-orange' },
  urgent: { label: 'Mendesak', cls: 'b-red' },
};

const APPROVAL_TYPE_LABELS = {
  product_publishing: 'Publikasi Produk',
  marketing_campaign: 'Kampanye Marketing',
  advertising_budget: 'Anggaran Iklan',
  product_pricing: 'Penetapan Harga',
  customer_refund: 'Refund Pelanggan',
  marketplace_publishing: 'Publikasi Marketplace',
};

const APPROVAL_STATUS = {
  pending: { label: 'Menunggu', cls: 'b-orange' },
  revision_requested: { label: 'Revisi Diminta', cls: 'b-yellow' },
  approved: { label: 'Disetujui', cls: 'b-green' },
  rejected: { label: 'Ditolak', cls: 'b-red' },
  expired: { label: 'Kedaluwarsa', cls: 'b-gray' },
  cancelled: { label: 'Dibatalkan', cls: 'b-gray' },
};

const RISK_LEVEL = {
  low: { label: 'Risiko Rendah', cls: 'b-blue' },
  medium: { label: 'Risiko Sedang', cls: 'b-orange' },
  high: { label: 'Risiko Tinggi', cls: 'b-red' },
};

const ROLE_LABELS = {
  owner: 'Owner / CEO',
  admin: 'Administrator',
  ops_manager: 'Operations Manager',
  dept_manager: 'Department Manager',
  viewer: 'Viewer',
};

const AI_STATUS = {
  active: { label: 'Aktif', cls: 'b-green' },
  inactive: { label: 'Nonaktif', cls: 'b-gray' },
  on_leave: { label: 'Cuti', cls: 'b-yellow' },
};

function badge(map, value) {
  const def = map[value] ?? { label: value ?? '—', cls: 'b-gray' };
  return `<span class="badge ${def.cls}">${escapeHtml(def.label)}</span>`;
}

function providerChip(provider, model) {
  const cls = provider === 'openai' ? 'b-green' : 'b-blue';
  return `<span class="badge ${cls}">${escapeHtml(provider ?? '—')}</span> <span class="muted small">${escapeHtml(model ?? '')}</span>`;
}

/*__exports__ js/lib/utils.js*/
Object.assign(exports, { escapeHtml: escapeHtml, fmtDate: fmtDate, fmtDateTime: fmtDateTime, timeAgo: timeAgo, fmtNumber: fmtNumber, fmtTokens: fmtTokens, fmtUsd: fmtUsd, fmtDuration: fmtDuration, debounce: debounce, initials: initials, truncate: truncate, uid: uid, TASK_STATUS: TASK_STATUS, TASK_PRIORITY: TASK_PRIORITY, APPROVAL_TYPE_LABELS: APPROVAL_TYPE_LABELS, APPROVAL_STATUS: APPROVAL_STATUS, RISK_LEVEL: RISK_LEVEL, ROLE_LABELS: ROLE_LABELS, AI_STATUS: AI_STATUS, badge: badge, providerChip: providerChip });
});
__define('js/modules/ai-employees.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: AI Employee Management + AI Employee Profile
const { dbList, dbInsert, dbUpdate, dbDelete } = __require('js/core/api.js');
const { store } = __require('js/core/store.js');
const { can } = __require('js/core/rbac.js');
const { pageHeader, modal, confirmDialog, toast, stateBox, loadingBlock, progressBar, kvList, drawer } = __require('js/lib/ui.js');
const { escapeHtml, initials, fmtDateTime, fmtNumber, fmtUsd, fmtDuration, AI_STATUS, TASK_STATUS, truncate } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');
const { mdToHtml } = __require('js/lib/markdown.js');

let deptCache = [];
let posCache = [];
let aiCache = [];

async function render(root, params = {}) {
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

async function renderProfile(root, aiId) {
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
function aiForm(row, onDone, depts, poss, allAis) {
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

/*__exports__ js/modules/ai-employees.js*/
Object.assign(exports, { render: render, renderProfile: renderProfile, aiForm: aiForm });
});
__define('js/modules/approvals.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: Approval Center
// AI tidak boleh mengeksekusi tindakan berisiko tanpa keputusan Owner/Admin di sini.
const { dbList, dbUpdate, rpc, getSb } = __require('js/core/api.js');
const { store, emit } = __require('js/core/store.js');
const { can } = __require('js/core/rbac.js');
const { pageHeader, modal, toast, stateBox, loadingBlock, dataTable } = __require('js/lib/ui.js');
const { escapeHtml, fmtDateTime, truncate, APPROVAL_TYPE_LABELS, APPROVAL_STATUS, RISK_LEVEL, badge } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');

async function render(root) {
  const role = store.profile?.role;
  const canDecide = can.approvalDecide(role);

  root.innerHTML = `
    ${pageHeader('Approval Center',
      canDecide
        ? 'Keputusan Anda bersifat final: setujui atau tolak tindakan berisiko yang diusulkan karyawan AI.'
        : 'Anda dapat melihat seluruh usulan & keputusan, namun hanya Owner/Administrator yang dapat memutuskan.',
      `<span class="chip">${icon('lock')} ${canDecide ? 'Wewenang: Owner/Admin' : 'Mode pantau'}</span>`)}

    <div class="tabs" id="appr-tabs">
      <button class="tab-btn active" data-tab="pending">Menunggu Keputusan</button>
      <button class="tab-btn" data-tab="history">Riwayat Keputusan</button>
    </div>
    <div id="appr-body">${loadingBlock('Memuat usulan persetujuan…')}</div>`;

  const body = document.getElementById('appr-body');
  const renderTab = async (tab) => {
    if (tab === 'pending') await renderPending(body, canDecide);
    else await renderHistory(body);
  };
  await renderTab('pending');
  document.getElementById('appr-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-btn');
    if (!btn) return;
    document.querySelectorAll('#appr-tabs .tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    renderTab(btn.dataset.tab);
  });
}

async function renderPending(body, canDecide) {
  body.innerHTML = loadingBlock('Memuat usulan…');
  let rows;
  try {
    rows = (await dbList('approvals', {
      select: '*, ai_employees(employee_code, full_name, avatar_color), ai_tasks!fk_approvals_task(id, task_number, title)',
      eq: { status: 'pending' },
      order: ['created_at', false],
      limit: 50,
    })).rows;
  } catch (err) {
    body.innerHTML = stateBox(String(err.message ?? err), 'Gagal memuat', 'alert');
    return;
  }

  if (!rows.length) {
    body.innerHTML = stateBox(
      'Tidak ada usulan yang menunggu keputusan. Setiap kali karyawan AI menghasilkan tindakan berisiko (publikasi, kampanye, anggaran, harga, refund, marketplace), usulan akan muncul di sini.',
      'Antrian bersih', 'approval');
    return;
  }

  body.innerHTML = `<div class="grid grid-cols-2">
    ${rows.map((a) => {
      const ai = a.ai_employees ?? {};
      return `
      <div class="approval-card risk-${escapeHtml(a.risk_level)}">
        <div class="flex-between">
          <div style="min-width:0">
            <div class="ap-title">${escapeHtml(a.title)}</div>
            <div class="muted small"><code class="inline">${escapeHtml(a.approval_number)}</code> · usulan ${fmtDateTime(a.created_at)}</div>
          </div>
          <div style="display:flex;gap:6px;flex-direction:column;align-items:flex-end">
            ${badge(RISK_LEVEL, a.risk_level)}
            <span class="badge b-navy">${escapeHtml(APPROVAL_TYPE_LABELS[a.approval_type] ?? a.approval_type)}</span>
          </div>
        </div>
        <div class="ap-desc">${escapeHtml(a.description ?? '')}</div>
        ${ai.employee_code ? `
        <div style="display:flex;gap:8px;align-items:center">
          <div class="avatar avatar-sm" style="background:${escapeHtml(ai.avatar_color ?? '#2563EB')}">${escapeHtml(ai.employee_code.replace('AI', ''))}</div>
          <span class="muted small">Diusejukan oleh <strong>${escapeHtml(ai.employee_code)} ${escapeHtml(ai.full_name)}</strong></span>
        </div>` : ''}
        ${a.payload && Object.keys(a.payload).length ? `
          <div class="card pad-sm" style="background:var(--surface);font-size:12.5px">
            ${Object.entries(a.payload).map(([k, v]) => `<div><strong>${escapeHtml(k)}:</strong> ${escapeHtml(String(v ?? '').slice(0, 160))}</div>`).join('')}
          </div>` : ''}
        ${a.task_id ? `<a class="btn btn-xs btn-outline" href="#/tasks/${a.task_id}" style="align-self:flex-start">${icon('tasks')} Lihat task terkait</a>` : ''}
        ${canDecide ? `
        <div style="display:flex;gap:8px;margin-top:4px;flex-wrap:wrap">
          <button class="btn btn-success btn-sm" data-decide="${a.id}" data-action="approved">${icon('check')} Setujui</button>
          <button class="btn btn-outline btn-sm" data-revise="${a.id}" title="Kembalikan pekerjaan ke pegawai AI dengan catatan perbaikan Anda">${icon('edit')} Minta Revisi</button>
          <button class="btn btn-danger btn-sm" data-decide="${a.id}" data-action="rejected">${icon('x')} Tolak</button>
        </div>` : `<div class="muted small">Menunggu keputusan Owner/Administrator.</div>`}
      </div>`;
    }).join('')}
  </div>`;

  body.querySelectorAll('[data-decide]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const ok = await decideApprovalFlow(btn.dataset.decide, btn.dataset.action, null);
      if (ok) {
        const pendingBody = document.getElementById('appr-body');
        if (pendingBody) renderPending(pendingBody, canDecide);
        Promise.resolve(__require('js/core/router.js')).then((r) => r.refreshNavBadges());
      }
    });
  });

  body.querySelectorAll('[data-revise]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const ok = await requestRevisionFlow(btn.dataset.revise);
      if (ok) {
        const pendingBody = document.getElementById('appr-body');
        if (pendingBody) renderPending(pendingBody, canDecide);
        Promise.resolve(__require('js/core/router.js')).then((r) => r.refreshNavBadges());
      } else {
        btn.disabled = false;
      }
    });
  });
}

async function renderHistory(body) {
  body.innerHTML = '<div id="appr-history"></div>';
  const wrap = document.getElementById('appr-history');
  dataTable(wrap, {
    columns: [
      { key: 'approval_number', label: 'Nomor', render: (r) => `<code class="inline">${escapeHtml(r.approval_number)}</code>` },
      { key: 'title', label: 'Usulan', tdClass: 't-main', render: (r) => `
        <div>${escapeHtml(truncate(r.title, 44))}</div>
        <div class="muted small">${escapeHtml(APPROVAL_TYPE_LABELS[r.approval_type] ?? r.approval_type)}</div>` },
      { key: 'risk_level', label: 'Risiko', render: (r) => badge(RISK_LEVEL, r.risk_level) },
      { key: 'status', label: 'Keputusan', render: (r) => badge(APPROVAL_STATUS, r.status) },
      { key: 'decision_note', label: 'Catatan', render: (r) => `<span class="muted small">${escapeHtml(truncate(r.decision_note ?? '—', 60))}</span>` },
      { key: 'decided_at', label: 'Diputuskan', render: (r) => `<span class="muted small">${r.decided_at ? fmtDateTime(r.decided_at) : '—'}</span>` },
    ],
    searchPlaceholder: 'Cari usulan…',
    emptyMessage: 'Belum ada keputusan tercatat.',
    emptyIcon: 'approval',
    pageSize: 10,
    filters: [
      { key: 'status', label: 'Status', options: Object.entries(APPROVAL_STATUS).map(([v, d]) => ({ value: v, label: d.label })) },
      { key: 'type', label: 'Tipe', options: Object.entries(APPROVAL_TYPE_LABELS).map(([v, l]) => ({ value: v, label: l })) },
    ],
    fetchData: async ({ page, pageSize, search, filters }) => {
      const q = { count: true, order: ['created_at', false], limit: pageSize, offset: (page - 1) * pageSize };
      const eq = {};
      if (filters.status) eq.status = filters.status;
      if (filters.type) eq.approval_type = filters.type;
      if (Object.keys(eq).length) q.eq = eq;
      if (search) q.ilike = ['title', search];
      return dbList('approvals', q);
    },
  });
}

// ---------------------------------------------------------------------------
// Alur MINTA REVISI: pekerjaan dikembalikan ke pegawai AI dengan catatan CEO
// tanpa membatalkan pesanan. Gerbang approval dibuka ulang otomatis setelah
// pekerjaan revisi selesai (lihat supabase/migrations/008_approval_revision.sql)
// return: null = dibatalkan; true = sukses; false = gagal
// ---------------------------------------------------------------------------
async function requestRevisionFlow(approvalId) {
  const role = store.profile?.role;
  if (!can.approvalDecide(role)) {
    toast('Akses ditolak', 'Hanya Owner/Administrator yang dapat meminta revisi.', 'error');
    return false;
  }

  const note = await new Promise((resolve) => {
    const m = modal({
      title: 'Minta Revisi ke Pegawai AI',
      size: 'slim',
      body: `
        <div class="form-alert info">
          Pekerjaan <strong>dikembalikan ke pegawai AI</strong> bersama catatan Anda — pesanan <strong>tidak dibatalkan</strong>.
          Setelah revisi selesai dan lolos audit mutu, usulan persetujuan <strong>baru muncul kembali otomatis</strong> di sini.
        </div>
        <div class="field"><label>Catatan Revisi (wajib)</label>
          <textarea id="f-revise-note" style="min-height:110px" placeholder="Contoh: Ganti warna cover menjadi biru navy, perbesar judul, dan tambahkan ringkasan di bab pembuka."></textarea>
        </div>`,
      footer: `
        <button class="btn btn-ghost" data-cancel>Batal</button>
        <button class="btn btn-outline" data-ok>${icon('edit')} Kirim Perintah Revisi</button>`,
    });
    m.overlay.querySelector('[data-cancel]').addEventListener('click', () => { resolve(null); m.close(); });
    m.overlay.querySelector('[data-ok]').addEventListener('click', () => {
      resolve(m.overlay.querySelector('#f-revise-note').value.trim());
      m.close();
    });
  });
  if (note === null) return null;
  if (!note || note.length < 5) {
    toast('Catatan wajib diisi', 'Tulis instruksi perbaikan (minimal 5 karakter) agar pegawai AI paham revisinya.', 'warning');
    return false;
  }

  try {
    const res = await rpc('rpc_request_revision', { p_approval_id: approvalId, p_note: note });
    const mode = res?.mode === 'pipeline' ? 'pesanan kembali ke tahap pemeriksaan mutu' : 'task kembali ke antrian eksekusi';
    toast('Perintah revisi terkirim',
      `${res?.approval_number ?? 'Usulan'} — ${res?.ai_code ? `dikerjakan ulang oleh ${res.ai_code}${res.ai_name ? ` ${res.ai_name}` : ''}` : 'pegawai AI terkait'}; ${mode}.`,
      'success');
    emit('approvals:changed');
    return true;
  } catch (err) {
    toast('Gagal mengirim revisi', String(err.message ?? err), 'error');
    return false;
  }
}

// ---------------------------------------------------------------------------
// Alur keputusan (dipakai juga oleh Dashboard & halaman Task)
// return: null = dibatalkan; true = sukses; false = gagal
// ---------------------------------------------------------------------------
async function decideApprovalFlow(approvalId, action, presetNote = null) {
  const role = store.profile?.role;
  if (!can.approvalDecide(role)) {
    toast('Akses ditolak', 'Hanya Owner/Administrator yang dapat memutuskan.', 'error');
    return false;
  }
  let note = presetNote;
  if (!note) {
    note = await new Promise((resolve) => {
      const m = modal({
        title: action === 'approved' ? 'Setujui Usulan' : 'Tolak Usulan',
        size: 'slim',
        body: `
          <div class="form-alert ${action === 'approved' ? 'info' : 'warn'}">
            ${action === 'approved'
              ? 'Menyetujui berarti tindakan dianggap sah untuk dieksekusi. Task terkait akan ditandai selesai.'
              : 'Menolak berarti tindakan dilarang dilakukan. Task terkait akan ditandai gagal.'}
          </div>
          <div class="field"><label>Catatan Keputusan</label>
            <textarea id="f-note" style="min-height:80px" placeholder="${action === 'approved' ? 'Opsional' : 'Jelaskan alasan penolakan (disarankan)'}"></textarea>
          </div>`,
        footer: `
          <button class="btn btn-ghost" data-cancel>Batal</button>
          <button class="btn ${action === 'approved' ? 'btn-success' : 'btn-danger'}" data-ok>${icon('check')} Konfirmasi ${action === 'approved' ? 'Persetujuan' : 'Penolakan'}</button>`,
      });
      m.overlay.querySelector('[data-cancel]').addEventListener('click', () => { resolve(null); m.close(); });
      m.overlay.querySelector('[data-ok]').addEventListener('click', () => {
        resolve(m.overlay.querySelector('#f-note').value.trim() || (action === 'approved' ? 'Disetujui tanpa catatan.' : 'Ditolak tanpa catatan.'));
        m.close();
      });
    });
    if (note === null) return null;
    if (action === 'rejected' && !note) {
      toast('Catatan disarankan', 'Mohon isi alasan penolakan.', 'warning');
      return false;
    }
  }

  try {
    const { rows } = await dbList('approvals', { select: '*, ai_tasks!fk_approvals_task(id, task_number)', eq: { id: approvalId } });
    const appr = rows[0];
    if (!appr) throw new Error('Usulan tidak ditemukan.');

    await dbUpdate('approvals', approvalId, {
      status: action,
      decision_note: note,
      decided_by: store.user?.id ?? null,
      decided_at: new Date().toISOString(),
    });

    // Tindak lanjut task
    if (appr.ai_tasks?.id) {
      if (action === 'approved') {
        await dbUpdate('ai_tasks', appr.ai_tasks.id, {
          status: 'completed', progress: 100, completed_at: new Date().toISOString(),
        });
      } else {
        await dbUpdate('ai_tasks', appr.ai_tasks.id, {
          status: 'failed',
          error_message: `Hasil ditolak pada Approval Center: ${note}`.slice(0, 1000),
        });
      }
    }
    toast(action === 'approved' ? 'Disetujui' : 'Ditolak',
      `${appr.approval_number} — ${action === 'approved' ? 'task ditandai selesai.' : 'task ditandai gagal.'}`,
      action === 'approved' ? 'success' : 'warning');
    emit('approvals:changed');
    return true;
  } catch (err) {
    toast('Gagal menyimpan keputusan', String(err.message ?? err), 'error');
    return false;
  }
}

/*__exports__ js/modules/approvals.js*/
Object.assign(exports, { render: render, requestRevisionFlow: requestRevisionFlow, decideApprovalFlow: decideApprovalFlow });
});
__define('js/modules/collaboration.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: AI Collaboration (kerja tim multi-agent)
const { dbList, dbInsert, edge } = __require('js/core/api.js');
const { store } = __require('js/core/store.js');
const { pageHeader, modal, toast, stateBox, loadingBlock } = __require('js/lib/ui.js');
const { escapeHtml, fmtDateTime, timeAgo, truncate, initials, badge } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');
const { mdToHtml } = __require('js/lib/markdown.js');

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

async function render(root, params = {}) {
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

/*__exports__ js/modules/collaboration.js*/
Object.assign(exports, { render: render });
});
__define('js/modules/dashboard.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: Executive Dashboard
// Data 100% dari database aktual (RPC rpc_dashboard_stats) — bukan simulasi.
const { rpc } = __require('js/core/api.js');
const { store, on } = __require('js/core/store.js');
const { isExec } = __require('js/core/store.js');
const { can } = __require('js/core/rbac.js');
const { pageHeader, stateBox, loadingBlock, toast, progressBar } = __require('js/lib/ui.js');
const { escapeHtml, fmtNumber, fmtTokens, fmtUsd, fmtDateTime, TASK_STATUS, TASK_PRIORITY, truncate, badge } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');
const { lineChart, doughnutChart, barChart, PALETTE } = __require('js/lib/charts.js');
const { decideApprovalFlow, requestRevisionFlow } = __require('js/modules/approvals.js');
const { runAutopilotOnce, automationEnabled, setAutomationEnabled, canTriggerAutomation, automationRunning, lastAutomationError } = __require('js/core/automation.js');
const { mdToHtml } = __require('js/lib/markdown.js');

const ROLE_COLORS = {
  owner: PALETTE.blue, admin: PALETTE.purple, ops_manager: PALETTE.teal,
  dept_manager: PALETTE.orange, viewer: PALETTE.gray,
};

async function render(root) {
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

/*__exports__ js/modules/dashboard.js*/
Object.assign(exports, { render: render });
});
__define('js/modules/departments.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: Department Management (CRUD departemen)
const { dbList, dbInsert, dbUpdate, dbDelete } = __require('js/core/api.js');
const { store } = __require('js/core/store.js');
const { can } = __require('js/core/rbac.js');
const { pageHeader, dataTable, modal, confirmDialog, toast, stateBox } = __require('js/lib/ui.js');
const { escapeHtml } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');

let cachedAis = [];

async function render(root) {
  const role = store.profile?.role;
  const editable = can.deptManage(role);
  let headMap = {};
  try {
    cachedAis = (await dbList('ai_employees', { select: 'id, employee_code, full_name, job_title', order: ['employee_code', true] })).rows;
    headMap = Object.fromEntries(cachedAis.map((a) => [a.id, `${a.employee_code} ${a.full_name}`]));
  } catch { /* tabel tetap tampil */ }

  const canWrite = editable;
  root.innerHTML = pageHeader(
    'Department Management',
    'Departmen adalah unit kerja yang menampung karyawan AI dan human user.',
    canWrite ? `<button class="btn btn-primary" id="btn-add-dept">${icon('plus')} Tambah Departemen</button>` : '',
  );
  const tableWrap = document.createElement('div');
  root.appendChild(tableWrap);

  dataTable(tableWrap, {
    columns: [
      { key: 'code', label: 'Kode', render: (r) => `<span class="chip">${escapeHtml(r.code)}</span>` },
      { key: 'name', label: 'Departemen', tdClass: 't-main' },
      { key: 'description', label: 'Deskripsi', render: (r) => escapeHtml((r.description ?? '—').slice(0, 70)) },
      { key: 'head_ai_id', label: 'Kepala (AI)', render: (r) => escapeHtml(headMap[r.head_ai_id] ?? '—') },
      { key: 'status', label: 'Status', render: (r) => r.status === 'active'
        ? '<span class="badge b-green">Aktif</span>' : '<span class="badge b-gray">Nonaktif</span>' },
    ],
    searchPlaceholder: 'Cari departemen…',
    searchKeys: ['name', 'code'],
    emptyMessage: 'Belum ada departemen. Tambahkan departemen pertama.',
    emptyIcon: 'building',
    pageSize: 10,
    fetchData: async ({ page, pageSize, search }) => {
      const res = await dbList('departments', {
        count: true,
        ilike: search ? ['name', search] : null,
        or: search ? `name.ilike.%${search}%,code.ilike.%${search}%` : null,
        order: ['created_at', true],
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      return res;
    },
    rowActions: editable ? (r) => `
      <button class="icon-btn" style="width:30px;height:30px" data-edit="${r.id}" title="Edit">${icon('edit')}</button>
      <button class="icon-btn" style="width:30px;height:30px" data-del="${r.id}" title="Hapus">${icon('trash')}</button>` : null,
  });

  document.getElementById('btn-add-dept')?.addEventListener('click', () => deptForm(null, () => render(root)));
  tableWrap.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit]');
    const delBtn = e.target.closest('[data-del]');
    if (editBtn) {
      const row = (await dbList('departments', { eq: { id: editBtn.dataset.edit } })).rows[0];
      deptForm(row, () => render(root));
    }
    if (delBtn) {
      const ok = await confirmDialog('Hapus Departemen',
        'Departemen akan dihapus. Karyawan AI pada departemen ini akan gagal jika masih terikat (FK restrict). Yakin?',
        { danger: true, confirmText: 'Hapus' });
      if (!ok) return;
      try {
        await dbDelete('departments', delBtn.dataset.del);
        toast('Departemen dihapus', '', 'success');
        render(root);
      } catch (err) {
        toast('Gagal menghapus', err.message, 'error');
      }
    }
  });
}

function deptForm(row, onDone) {
  const isEdit = !!row;
  const options = cachedAis.map((a) => `<option value="${a.id}" ${row?.head_ai_id === a.id ? 'selected' : ''}>${escapeHtml(a.employee_code)} — ${escapeHtml(a.full_name)} (${escapeHtml(a.job_title)})</option>`).join('');
  const m = modal({
    title: isEdit ? 'Edit Departemen' : 'Tambah Departemen',
    body: `
      <div class="form-row">
        <div class="field"><label class="req">Kode</label><input id="f-code" maxlength="10" placeholder="OPS" value="${escapeHtml(row?.code ?? '')}"/></div>
        <div class="field"><label class="req">Nama Departemen</label><input id="f-name" maxlength="100" placeholder="Operations" value="${escapeHtml(row?.name ?? '')}"/></div>
      </div>
      <div class="field"><label>Deskripsi</label><textarea id="f-desc" placeholder="Tanggung jawab utama departemen…">${escapeHtml(row?.description ?? '')}</textarea></div>
      <div class="form-row">
        <div class="field"><label>Kepala Departemen (AI)</label>
          <select id="f-head"><option value="">— Belum ditetapkan —</option>${options}</select>
        </div>
        <div class="field"><label>Status</label>
          <select id="f-status">
            <option value="active" ${row?.status !== 'inactive' ? 'selected' : ''}>Aktif</option>
            <option value="inactive" ${row?.status === 'inactive' ? 'selected' : ''}>Nonaktif</option>
          </select>
        </div>
      </div>
      <div class="field"><label>Anggaran (opsional, Rp)</label><input id="f-budget" type="number" min="0" step="1000000" value="${Number(row?.budget ?? 0)}"/></div>`,
    footer: `
      <button class="btn btn-ghost" data-cancel>Batal</button>
      <button class="btn btn-primary" data-save>${icon('check')} Simpan</button>`,
  });

  m.overlay.querySelector('[data-cancel]').addEventListener('click', m.close);
  m.overlay.querySelector('[data-save]').addEventListener('click', async () => {
    const code = m.overlay.querySelector('#f-code').value.trim().toUpperCase();
    const name = m.overlay.querySelector('#f-name').value.trim();
    if (!code || !name) { toast('Validasi', 'Kode dan nama departemen wajib diisi.', 'warning'); return; }
    const payload = {
      code, name,
      description: m.overlay.querySelector('#f-desc').value.trim(),
      head_ai_id: m.overlay.querySelector('#f-head').value || null,
      status: m.overlay.querySelector('#f-status').value,
      budget: Number(m.overlay.querySelector('#f-budget').value || 0),
    };
    try {
      if (isEdit) await dbUpdate('departments', row.id, payload);
      else await dbInsert('departments', payload);
      toast(isEdit ? 'Departemen diperbarui' : 'Departemen dibuat', name, 'success');
      m.close();
      onDone();
    } catch (err) {
      toast('Gagal menyimpan', err.message, 'error');
    }
  });
}

/*__exports__ js/modules/departments.js*/
Object.assign(exports, { render: render });
});
__define('js/modules/instructions.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: AI Instruction Management (pustaka lintas AI)
const { dbList, dbInsert, dbUpdate, dbDelete } = __require('js/core/api.js');
const { store } = __require('js/core/store.js');
const { can } = __require('js/core/rbac.js');
const { pageHeader, dataTable, modal, confirmDialog, toast, drawer } = __require('js/lib/ui.js');
const { escapeHtml, fmtDateTime } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');

const TYPE_LABELS = { system: 'system', behavior: 'behavior', task_template: 'task_template', constraint: 'constraint' };

async function render(root) {
  const manageable = can.instructionsManage(store.profile?.role);
  let aiMap = {};
  try {
    const { rows: ais } = await dbList('ai_employees', { select: 'id, employee_code, full_name, job_title, avatar_color', order: ['employee_code', true] });
    aiMap = Object.fromEntries(ais.map((a) => [a.id, a]));
  } catch { /* noop */ }

  root.innerHTML = pageHeader(
    'AI Instruction Management',
    'Pustaka instruksi standar yang digabung ke system prompt setiap karyawan AI saat eksekusi.',
    manageable ? `<button class="btn btn-primary" id="btn-add-ins">${icon('plus')} Tambah Instruksi</button>` : '',
  );
  const wrap = document.createElement('div');
  root.appendChild(wrap);

  dataTable(wrap, {
    columns: [
      { key: 'title', label: 'Instruksi', tdClass: 't-main', render: (r) => `
        <div>${escapeHtml(r.title)}</div>
        <div class="muted small">${escapeHtml((r.content ?? '').slice(0, 80))}…</div>` },
      { key: 'ai_employee_id', label: 'Karyawan AI', render: (r) => {
        const ai = aiMap[r.ai_employee_id];
        return ai ? `<span class="chip" style="background:${escapeHtml(ai.avatar_color)};color:#fff">${escapeHtml(ai.employee_code)}</span> ${escapeHtml(ai.full_name)}` : '—';
      } },
      { key: 'instruction_type', label: 'Tipe', render: (r) => `<span class="badge b-navy">${escapeHtml(TYPE_LABELS[r.instruction_type] ?? r.instruction_type)}</span>` },
      { key: 'priority', label: 'Prioritas' },
      { key: 'is_active', label: 'Status', render: (r) => r.is_active
        ? '<span class="badge b-green">Aktif</span>' : '<span class="badge b-gray">Nonaktif</span>' },
      { key: 'version', label: 'Versi', render: (r) => `v${r.version}` },
    ],
    searchPlaceholder: 'Cari instruksi…',
    emptyMessage: 'Belum ada instruksi terdaftar.',
    emptyIcon: 'file',
    pageSize: 12,
    filters: [
      { key: 'ai', label: 'AI', options: Object.entries(aiMap).map(([id, a]) => ({ value: id, label: `${a.employee_code} ${a.full_name}` })) },
      { key: 'state', label: 'Status', options: [{ value: 'true', label: 'Aktif' }, { value: 'false', label: 'Nonaktif' }] },
    ],
    fetchData: async ({ page, pageSize, search, filters }) => {
      const q = {
        count: true,
        order: ['priority', false],
        limit: pageSize,
        offset: (page - 1) * pageSize,
      };
      if (search) q.ilike = ['title', search];
      const eq = {};
      if (filters.ai) eq.ai_employee_id = filters.ai;
      if (filters.state) eq.is_active = filters.state === 'true';
      if (Object.keys(eq).length) q.eq = eq;
      return dbList('ai_instructions', q);
    },
    onRowClick: async (row) => {
      const ai = aiMap[row.ai_employee_id];
      drawer({
        title: row.title,
        body: `
          <div class="flex-between mb">
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <span class="badge b-navy">${escapeHtml(ai ? ai.employee_code : '—')} ${escapeHtml(ai?.full_name ?? '')}</span>
              <span class="badge ${row.is_active ? 'b-green' : 'b-gray'}">${row.is_active ? 'Aktif' : 'Nonaktif'}</span>
              <span class="badge b-purple">v${row.version}</span>
            </div>
            <span class="muted small">${fmtDateTime(row.created_at)}</span>
          </div>
          <pre class="code-block">${escapeHtml(row.content)}</pre>`,
        footer: manageable ? `
          <button class="btn btn-outline" id="dw-toggle">${icon(row.is_active ? 'stop' : 'play')} ${row.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button>
          <button class="btn btn-danger" id="dw-del">${icon('trash')} Hapus</button>` : '',
      });
      document.getElementById('dw-toggle')?.addEventListener('click', async () => {
        try {
          await dbUpdate('ai_instructions', row.id, { is_active: !row.is_active });
          toast('Status diubah', row.title, 'success');
          document.querySelector('.drawer-overlay')?.click();
          render(root);
        } catch (err) { toast('Gagal', err.message, 'error'); }
      });
      document.getElementById('dw-del')?.addEventListener('click', async () => {
        const ok = await confirmDialog('Hapus Instruksi', 'Yakin menghapus instruksi ini?', { danger: true });
        if (!ok) return;
        try {
          await dbDelete('ai_instructions', row.id);
          toast('Instruksi dihapus', '', 'success');
          document.querySelector('.drawer-overlay')?.click();
          render(root);
        } catch (err) { toast('Gagal', err.message, 'error'); }
      });
    },
  });

  document.getElementById('btn-add-ins')?.addEventListener('click', () => insForm(aiMap, () => render(root)));
}

function insForm(aiMap, onDone) {
  const options = Object.entries(aiMap).map(([id, a]) => `<option value="${id}">${escapeHtml(a.employee_code)} — ${escapeHtml(a.full_name)}</option>`).join('');
  const m = modal({
    title: 'Tambah Instruksi',
    body: `
      <div class="field"><label class="req">Karyawan AI</label><select id="f-ai"><option value="">— Pilih AI —</option>${options}</select></div>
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
    const aiId = m.overlay.querySelector('#f-ai').value;
    const title = m.overlay.querySelector('#f-title').value.trim();
    const content = m.overlay.querySelector('#f-content').value.trim();
    if (!aiId || !title || !content) { toast('Validasi', 'AI, judul, dan isi instruksi wajib diisi.', 'warning'); return; }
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
    } catch (err) { toast('Gagal menyimpan', err.message, 'error'); }
  });
}

/*__exports__ js/modules/instructions.js*/
Object.assign(exports, { render: render });
});
__define('js/modules/logs.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: Activity Logs (audit trail, Owner/Admin)
const { dbList } = __require('js/core/api.js');
const { store } = __require('js/core/store.js');
const { can } = __require('js/core/rbac.js');
const { pageHeader, dataTable, stateBox, drawer } = __require('js/lib/ui.js');
const { escapeHtml, fmtDateTime, timeAgo, truncate } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');

const ACTOR_BADGE = { human: 'b-blue', ai: 'b-green', system: 'b-gray' };

async function render(root) {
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

/*__exports__ js/modules/logs.js*/
Object.assign(exports, { render: render });
});
__define('js/modules/orders.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: Order & Production Pipeline
// Perusahaan berjalan seperti bisnis sungguhan: pesanan pelanggan masuk ->
// riset pasar -> blueprint -> produksi -> desain -> QA -> persetujuan CEO ->
// publikasi -> pemasaran -> serah terima. Semua tahap dikerjakan pegawai AI
// yang tepat secara otomatis (engine di database, eksekusi di backend).
const { dbList, dbInsert, rpc } = __require('js/core/api.js');
const { store } = __require('js/core/store.js');
const { can } = __require('js/core/rbac.js');
const { pageHeader, modal, toast, stateBox, loadingBlock, dataTable } = __require('js/lib/ui.js');
const { escapeHtml, fmtDateTime, fmtNumber, truncate, badge } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');

const ORDER_STATUS = {
  received:          { label: 'Pesanan Masuk',       cls: 'b-gray' },
  in_production:     { label: 'Dalam Produksi',      cls: 'b-blue' },
  in_qa:             { label: 'Pemeriksaan Mutu',    cls: 'b-purple' },
  awaiting_approval: { label: 'Menunggu Persetujuan', cls: 'b-orange' },
  in_launch:         { label: 'Publikasi',           cls: 'b-navy' },
  in_marketing:      { label: 'Pemasaran',           cls: 'b-orange' },
  fulfillment:       { label: 'Serah Terima',        cls: 'b-blue' },
  completed:         { label: 'Selesai',             cls: 'b-green' },
  cancelled:         { label: 'Dibatalkan',          cls: 'b-red' },
};

const STAGE_META = {
  research:    { label: 'Riset Pasar',       icon: 'search' },
  blueprint:   { label: 'Blueprint Produk',  icon: 'file' },
  production:  { label: 'Produksi Konten',   icon: 'tasks' },
  design:      { label: 'Desain Visual',     icon: 'edit' },
  qa:          { label: 'Pemeriksaan Mutu',  icon: 'check' },
  approval:    { label: 'Persetujuan CEO',   icon: 'approval' },
  publishing:  { label: 'Publikasi',         icon: 'external' },
  marketing:   { label: 'Pemasaran',         icon: 'zap' },
  fulfillment: { label: 'Serah Terima',      icon: 'download' },
};

const STAGE_STATUS = {
  pending:     { label: 'Menunggu',    cls: 'b-gray' },
  in_progress: { label: 'Berjalan',    cls: 'b-blue' },
  done:        { label: 'Selesai',     cls: 'b-green' },
  failed:      { label: 'Bermasalah',  cls: 'b-red' },
  skipped:     { label: 'Dilewati',    cls: 'b-gray' },
};

const PRODUCT_TYPE = {
  ebook: 'E-book', article_pack: 'Paket Artikel', design_pack: 'Paket Desain',
  online_course: 'Kursus Online', template_pack: 'Paket Template', other: 'Lainnya',
};

const ORDER_SOURCE = { direct: 'Langsung', website: 'Website', marketplace: 'Marketplace', partnership: 'Partner' };

const TASK_STATUS_MINI = {
  queued: { label: 'Antre', cls: 'b-gray' }, in_progress: { label: 'Dikerjakan', cls: 'b-blue' },
  awaiting_review: { label: 'Menunggu Review', cls: 'b-orange' }, completed: { label: 'Selesai', cls: 'b-green' },
  failed: { label: 'Gagal', cls: 'b-red' }, cancelled: { label: 'Dibatalkan', cls: 'b-gray' },
};

function rupiah(v) { return 'Rp ' + fmtNumber(Number(v ?? 0)); }
function canManageOrder(role) { return can.orgWrite(role); }

// ---------------------------------------------------------------------------
// HALAMAN: daftar pesanan + katalog produk
// ---------------------------------------------------------------------------
async function render(root, params = {}) {
  if (params.id) return renderOrderPage(root, params.id);

  const role = store.profile?.role;
  const manage = canManageOrder(role);

  root.innerHTML = `
    ${pageHeader('Order & Production Pipeline',
      manage
        ? 'Masukkan pesanan pelanggan — seluruh tahap produksi hingga pemasaran dikerjakan otomatis oleh tim AI dan berhenti di gerbang persetujuan Anda.'
        : 'Pantau perjalanan pesanan dari pemesanan, produksi, hingga pemasaran produk. Pembuatan pesanan hanya oleh Owner/Admin/Ops Manager.',
      manage ? `<button class="btn btn-primary" id="btn-new-order">${icon('plus')} Pesanan Baru</button>` : '')}
    <div id="pipe-stats" class="mb">${loadingBlock('Memuat status pipeline…')}</div>
    <div class="card">
      <div class="card-title">Daftar Pesanan</div>
      <div class="card-sub">Setiap pesanan otomatis melewati 9 tahap; klik baris untuk melihat detail tahapan</div>
      <div id="orders-table" class="mt"></div>
    </div>
    <div class="card mt">
      <div class="flex-between">
        <div>
          <div class="card-title">Katalog Produk Terbit</div>
          <div class="card-sub" style="margin-bottom:0">Produk yang lahir dari pipeline dan sudah dipublikasikan</div>
        </div>
      </div>
      <div id="products-list" class="mt"></div>
    </div>`;

  document.getElementById('btn-new-order')?.addEventListener('click', () => openNewOrderModal(() => render(root)));
  loadStats(document.getElementById('pipe-stats'));
  loadOrdersTable(document.getElementById('orders-table'));
  loadProducts(document.getElementById('products-list'));
}

async function loadStats(el) {
  if (!el) return;
  let st = null;
  let err = null;
  try { st = await rpc('rpc_pipeline_status'); } catch (e) { err = e; }
  if (!el.isConnected) return;
  if (err || !st) {
    el.innerHTML = `<div class="card">${stateBox('RPC rpc_pipeline_status belum tersedia. Jalankan migrasi 006_business_pipeline.sql di Supabase SQL Editor untuk mengaktifkan pipeline bisnis.', 'Migrasi 006 belum dijalankan', 'alert')}</div>`;
    return;
  }
  const chip = (label, value, cls = 'b-gray') =>
    `<span class="badge ${cls}" style="font-size:12.5px;padding:6px 10px">${escapeHtml(label)}: <strong>${fmtNumber(value ?? 0)}</strong></span>`;
  el.innerHTML = `
    <div class="card">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        ${chip('Pesanan aktif', st.orders_active, 'b-blue')}
        ${chip('Menunggu persetujuan', st.awaiting_approval, st.awaiting_approval ? 'b-orange' : 'b-gray')}
        ${chip('Selesai end-to-end', st.orders_completed, 'b-green')}
        ${chip('Produk terbit', st.products_published, 'b-purple')}
        ${chip('Siap terbit', st.products_in_launch, 'b-navy')}
        ${st.orders_cancelled ? chip('Dibatalkan', st.orders_cancelled, 'b-red') : ''}
      </div>
      ${stageFunnelHtml(st.stage_in_progress)}
    </div>`;
}

function stageFunnelHtml(stageMap) {
  const entries = Object.entries(stageMap ?? {});
  if (!entries.length) {
    return '<div class="muted small mt">Tidak ada tahap yang sedang berjalan — semua pesanan sedang menunggu eksekusi berikutnya atau selesai.</div>';
  }
  return `<div class="mt" style="display:flex;gap:8px;flex-wrap:wrap">
    ${entries.map(([s, n]) => `
      <span class="chip" style="display:inline-flex;align-items:center;gap:6px">
        ${icon(STAGE_META[s]?.icon ?? 'clock', '', 14)} ${escapeHtml(STAGE_META[s]?.label ?? s)}
        <strong>${fmtNumber(n)}</strong>
      </span>`).join('')}
  </div>`;
}

async function loadOrdersTable(el) {
  dataTable(el, {
    columns: [
      { key: 'order_number', label: 'Nomor', render: (r) => `<code class="inline">${escapeHtml(r.order_number)}</code>
        <div class="muted small">${escapeHtml(ORDER_SOURCE[r.source] ?? r.source)}</div>` },
      { key: 'product_title', label: 'Produk', tdClass: 't-main', render: (r) => `
        <div>${escapeHtml(truncate(r.product_title, 44))}</div>
        <div class="muted small">${escapeHtml(r.customer_name)} · ${escapeHtml(PRODUCT_TYPE[r.product_type] ?? r.product_type)}</div>` },
      { key: 'agreed_price', label: 'Nilai', render: (r) => `<span class="small">${escapeHtml(rupiah(r.agreed_price))}</span>` },
      { key: 'status', label: 'Status', render: (r) => badge(ORDER_STATUS, r.status) },
      { key: 'created_at', label: 'Masuk', render: (r) => `<span class="muted small">${fmtDateTime(r.created_at)}</span>` },
    ],
    searchPlaceholder: 'Cari pesanan / produk / pelanggan…',
    emptyMessage: 'Belum ada pesanan. Buat "Pesanan Baru" — tim AI akan langsung mengerjakannya dari riset pasar hingga pemasaran.',
    emptyIcon: 'tasks',
    pageSize: 10,
    filters: [
      { key: 'status', label: 'Status', options: Object.entries(ORDER_STATUS).map(([v, d]) => ({ value: v, label: d.label })) },
      { key: 'type', label: 'Tipe', options: Object.entries(PRODUCT_TYPE).map(([v, l]) => ({ value: v, label: l })) },
    ],
    rowActions: (r) => `<a class="btn btn-xs btn-outline" href="#/orders/${r.id}">${icon('eye')} Detail</a>`,
    onRowClick: (r) => { location.hash = `#/orders/${r.id}`; },
    fetchData: async ({ page, pageSize, search, filters }) => {
      const q = { count: true, order: ['created_at', false], limit: pageSize, offset: (page - 1) * pageSize };
      const eq = {};
      if (filters.status) eq.status = filters.status;
      if (filters.type) eq.product_type = filters.type;
      if (Object.keys(eq).length) q.eq = eq;
      if (search) q.or = [`order_number.ilike.%${search}%`, `product_title.ilike.%${search}%`, `customer_name.ilike.%${search}%`].join(',');
      return dbList('sales_orders', q);
    },
  });
}

async function loadProducts(el) {
  let rows = [];
  let err = null;
  try {
    rows = (await dbList('products', { select: '*', order: ['created_at', false], limit: 8 })).rows;
  } catch (e) { err = e; }
  if (!el.isConnected) return;
  if (err) { el.innerHTML = stateBox(String(err.message ?? err), 'Gagal memuat katalog', 'alert'); return; }
  if (!rows.length) {
    el.innerHTML = stateBox('Belum ada produk. Produk otomatis masuk katalog ketika CEO menyetujui publikasi pada pipeline pesanan.', 'Katalog kosong', 'file');
    return;
  }
  el.innerHTML = `<div class="grid grid-cols-2">
    ${rows.map((p) => `
      <div class="card pad-sm">
        <div class="flex-between">
          <div style="min-width:0">
            <div style="font-weight:600">${escapeHtml(truncate(p.name, 60))}</div>
            <div class="muted small"><code class="inline">${escapeHtml(p.product_code)}</code> · ${escapeHtml(PRODUCT_TYPE[p.product_type] ?? p.product_type)} · ${escapeHtml(rupiah(p.price))}</div>
          </div>
          ${badge({ in_launch: { label: 'Siap Terbit', cls: 'b-navy' }, published: { label: 'Terbit', cls: 'b-green' }, archived: { label: 'Diarsipkan', cls: 'b-gray' } }, p.status)}
        </div>
        ${p.published_at ? `<div class="muted small" style="margin-top:6px">Dipublikasikan ${fmtDateTime(p.published_at)}</div>` : ''}
      </div>`).join('')}
  </div>`;
}

// ---------------------------------------------------------------------------
// HALAMAN DETAIL PESANAN: timeline 9 tahap + pekerjaan AI per tahap
// ---------------------------------------------------------------------------
async function renderOrderPage(root, orderId) {
  root.innerHTML = loadingBlock('Memuat detail pesanan…');
  let order = null;
  let err = null;
  try {
    const { rows } = await dbList('sales_orders', {
      select: `*, order_stages(*,
                 ai_tasks(id, task_number, title, status, progress, result_summary, assigned_ai_id,
                          ai_employees(employee_code, full_name, avatar_color)),
                 approvals(approval_number, status, title)),
               products(product_code, name, status, price, currency, published_at)`,
      eq: { id: orderId },
    });
    order = rows[0];
    if (!order) err = new Error('Pesanan tidak ditemukan atau akses ditolak.');
  } catch (e) { err = e; }

  if (err || !order) {
    root.innerHTML = `<a class="btn btn-outline mb" href="#/orders">${icon('arrowRight')} Kembali</a>` +
      stateBox(String(err?.message ?? err), 'Gagal memuat pesanan', 'alert');
    return;
  }

  const manage = canManageOrder(store.profile?.role);
  const stages = (order.order_stages ?? []).slice().sort((a, b) => a.sequence - b.sequence);
  const doneCount = stages.filter((s) => s.status === 'done').length;
  const progress = Math.round((doneCount / 9) * 100);

  root.innerHTML = `
    ${pageHeader(`Pesanan ${order.order_number}`,
      `${order.product_title} — perjalanan lengkap dari pemesanan hingga pemasaran`,
      `<a class="btn btn-outline" href="#/orders">${icon('arrowRight')} Kembali</a>
       ${manage && !['completed', 'cancelled'].includes(order.status)
         ? `<button class="btn btn-danger" id="btn-cancel-order">${icon('x')} Batalkan Pesanan</button>` : ''}`)}
    <div class="grid grid-cols-2">
      <div class="card">
        <div class="card-title">Ringkasan Pesanan</div>
        <dl class="kv mt">
          <dt>Status</dt><dd>${badge(ORDER_STATUS, order.status)}</dd>
          <dt>Pelanggan</dt><dd>${escapeHtml(order.customer_name)}${order.customer_email ? ` · ${escapeHtml(order.customer_email)}` : ''}</dd>
          <dt>Produk</dt><dd>${escapeHtml(order.product_title)} (${escapeHtml(PRODUCT_TYPE[order.product_type] ?? order.product_type)})</dd>
          <dt>Nilai</dt><dd>${escapeHtml(rupiah(order.agreed_price))} × ${fmtNumber(order.quantity)}</dd>
          <dt>Asal</dt><dd>${escapeHtml(ORDER_SOURCE[order.source] ?? order.source)}</dd>
          <dt>Masuk</dt><dd>${fmtDateTime(order.created_at)}</dd>
          ${order.products?.length ? `<dt>Produk terkait</dt><dd>${order.products.map((p) =>
            `<code class="inline">${escapeHtml(p.product_code)}</code> ${escapeHtml(truncate(p.name, 40))} ${badge({ in_launch: { label: 'Siap Terbit', cls: 'b-navy' }, published: { label: 'Terbit', cls: 'b-green' }, archived: { label: 'Arsip', cls: 'b-gray' } }, p.status)}`).join('<br>')}</dd>` : ''}
        </dl>
        <div class="card-sub mt">Brief Pelanggan</div>
        <div class="card pad-sm" style="background:var(--surface);white-space:pre-wrap">${escapeHtml(order.brief)}</div>
      </div>
      <div class="card">
        <div class="card-title">Progres Pipeline — ${doneCount}/9 tahap selesai</div>
        <div class="progress-track mt" style="height:10px"><div class="progress-fill" style="width:${progress}%"></div></div>
        <div class="stack mt">
          ${stages.map((s) => stageRowHtml(s)).join('')}
        </div>
      </div>
    </div>`;

  root.querySelector('#btn-cancel-order')?.addEventListener('click', () => {
    modal({
      title: 'Batalkan Pesanan',
      size: 'slim',
      body: `<div class="form-alert warn">Membatalkan pesanan menghentikan seluruh tahap pipeline dan pekerjaan AI terkait. Tindakan ini tidak dapat dibatalkan.</div>
        <div class="field"><label>Alasan Pembatalan</label>
          <textarea id="f-cancel-reason" style="min-height:70px" placeholder="Contoh: pelanggan membatalkan permintaan"></textarea></div>`,
      footer: `<button class="btn btn-ghost" data-cancel>Tutup</button>
        <button class="btn btn-danger" data-ok>${icon('x')} Batalkan Pesanan</button>`,
      onOpen: (overlay, close) => {
        overlay.querySelector('[data-cancel]').addEventListener('click', close);
        overlay.querySelector('[data-ok]').addEventListener('click', async (e) => {
          const reason = overlay.querySelector('#f-cancel-reason').value.trim();
          e.currentTarget.disabled = true;
          try {
            await rpc('rpc_order_cancel', { p_order_id: orderId, p_reason: reason || null });
            toast('Pesanan dibatalkan', 'Seluruh tahap dihentikan dan pekerjaan terkait dibersihkan.', 'warning');
            close();
            renderOrderPage(root, orderId);
          } catch (err2) {
            toast('Gagal membatalkan', String(err2?.message ?? err2), 'error');
            e.currentTarget.disabled = false;
          }
        });
      },
    });
  });
}

function stageRowHtml(s) {
  const meta = STAGE_META[s.stage] ?? { label: s.stage, icon: 'clock' };
  const tasks = s.ai_tasks ?? [];
  const appr = s.approvals ?? (s.approval_id ? null : null);
  const taskLine = tasks.length ? tasks.map((t) => {
    const ai = t.ai_employees ?? {};
    return `<div class="muted small" style="margin-top:4px;display:flex;gap:6px;align-items:center">
      ${ai.employee_code ? `<span class="avatar avatar-sm" style="background:${escapeHtml(ai.avatar_color ?? '#2563EB')};font-size:10px">${escapeHtml(ai.employee_code.replace('AI', ''))}</span>` : ''}
      <a href="#/tasks/${t.id}" style="min-width:0">${escapeHtml(truncate(t.title, 52))}</a>
      ${badge(TASK_STATUS_MINI, t.status)}
    </div>${t.result_summary ? `<div class="muted small" style="margin-left:26px;font-size:11.5px">${escapeHtml(truncate(t.result_summary, 110))}</div>` : ''}`;
  }).join('') : (s.stage === 'approval' ? '' : '<div class="muted small">Belum ada pekerjaan — akan dibuat otomatis.</div>');
  return `
    <div class="card pad-sm" style="border-left:3px solid ${s.status === 'done' ? 'var(--success)' : s.status === 'in_progress' ? 'var(--blue-600)' : s.status === 'failed' ? 'var(--danger)' : 'var(--surface-2)'}">
      <div class="flex-between">
        <div style="display:flex;gap:8px;align-items:center;min-width:0">
          <span class="badge b-gray">${s.sequence}/9</span>
          ${icon(meta.icon, '', 15)}
          <strong style="font-size:13px">${escapeHtml(meta.label)}</strong>
        </div>
        <div style="display:flex;gap:6px;align-items:center">
          ${appr?.approval_number ? `<a class="muted small" href="#/approvals">${escapeHtml(appr.approval_number)} ${badge({ pending: { label: 'Menunggu', cls: 'b-orange' }, approved: { label: 'Disetujui', cls: 'b-green' }, rejected: { label: 'Ditolak', cls: 'b-red' } }, appr.status)}</a>` : ''}
          ${badge(STAGE_STATUS, s.status)}
        </div>
      </div>
      ${taskLine}
    </div>`;
}

// ---------------------------------------------------------------------------
// Modal: pesanan baru
// ---------------------------------------------------------------------------
function openNewOrderModal(onDone) {
  modal({
    title: 'Pesanan Baru',
    size: '',
    body: `
      <div class="form-alert info">Setelah disimpan, perusahaan langsung bekerja: riset pasar -> blueprint -> produksi -> desain -> QA. Anda akan dimintai keputusan ketika produk siap dipublikasikan.</div>
      <div class="grid grid-cols-2" style="gap:12px">
        <div class="field"><label>Nama Pelanggan *</label><input id="f-cname" placeholder="Contoh: Toko Maju Jaya"/></div>
        <div class="field"><label>Email Pelanggan</label><input id="f-cemail" type="email" placeholder="opsional"/></div>
      </div>
      <div class="field"><label>Judul Produk *</label><input id="f-ptitle" placeholder="Contoh: E-book Strategi Konten TikTok 2026"/></div>
      <div class="grid grid-cols-2" style="gap:12px">
        <div class="field"><label>Tipe Produk</label>
          <select id="f-ptype">${Object.entries(PRODUCT_TYPE).map(([v, l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div>
        <div class="field"><label>Asal Pesanan</label>
          <select id="f-src">${Object.entries(ORDER_SOURCE).map(([v, l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div>
      </div>
      <div class="grid grid-cols-2" style="gap:12px">
        <div class="field"><label>Harga Kesepakatan (Rp)</label><input id="f-price" type="number" min="0" step="1000" value="0"/></div>
        <div class="field"><label>Jumlah</label><input id="f-qty" type="number" min="1" value="1"/></div>
      </div>
      <div class="field"><label>Brief / Spesifikasi dari Pelanggan *</label>
        <textarea id="f-brief" style="min-height:110px" placeholder="Jelaskan produk yang dipesan: tujuan, target pembaca, panjang, gaya, contoh kasus… (minimal 10 karakter)"></textarea></div>`,
    footer: `<button class="btn btn-ghost" data-cancel>Batal</button>
      <button class="btn btn-primary" data-ok>${icon('send')} Terima Pesanan & Mulai Pipeline</button>`,
    onOpen: (overlay, close) => {
      overlay.querySelector('[data-cancel]').addEventListener('click', close);
      overlay.querySelector('[data-ok]').addEventListener('click', async (e) => {
        const get = (id) => overlay.querySelector(id).value.trim();
        const payload = {
          customer_name: get('#f-cname'),
          customer_email: get('#f-cemail') || null,
          product_title: get('#f-ptitle'),
          product_type: get('#f-ptype'),
          source: get('#f-src'),
          agreed_price: Number(get('#f-price') || 0),
          quantity: Math.max(1, parseInt(get('#f-qty') || '1', 10) || 1),
          brief: get('#f-brief'),
        };
        if (!payload.customer_name || !payload.product_title || payload.brief.length < 10) {
          toast('Data belum lengkap', 'Nama pelanggan, judul produk, dan brief (min. 10 karakter) wajib diisi.', 'warning');
          return;
        }
        e.currentTarget.disabled = true;
        try {
          await dbInsert('sales_orders', payload);
          toast('Pesanan diterima', 'Pipeline produksi dimulai otomatis — pantau progresnya di halaman ini.', 'success');
          close();
          onDone?.();
        } catch (err) {
          toast('Gagal membuat pesanan', String(err?.message ?? err), 'error');
          e.currentTarget.disabled = false;
        }
      });
    },
  });
}

/*__exports__ js/modules/orders.js*/
Object.assign(exports, { render: render, renderOrderPage: renderOrderPage });
});
__define('js/modules/organization.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: Organization Management
// Visualisasi struktur organisasi: CEO (manusia) -> kepala departemen (AI) -> anggota AI.
const { dbList } = __require('js/core/api.js');
const { store } = __require('js/core/store.js');
const { pageHeader, loadingBlock, stateBox } = __require('js/lib/ui.js');
const { escapeHtml, initials } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');

async function render(root) {
  root.innerHTML = loadingBlock('Menyusun struktur organisasi…');
  try {
    const [{ rows: departments }, { rows: ais }] = await Promise.all([
      dbList('departments', { order: ['created_at', true] }),
      dbList('ai_employees', {
        select: 'id, employee_code, full_name, job_title, department_id, reporting_manager_id, status, avatar_color, position_id, positions(title)',
        order: ['employee_code', true],
      }),
    ]);
    const ownerRows = store.profile?.role === 'owner'
      ? [store.profile]
      : (await dbList('profiles', { select: 'id, full_name, role', eq: { role: 'owner' }, limit: 1 })).rows;
    const ceo = ownerRows[0] ?? null;

    const headsByDept = new Map();
    const membersByDept = new Map();
    for (const d of departments) {
      headsByDept.set(d.id, ais.find((a) => a.id === d.head_ai_id) ?? null);
      membersByDept.set(d.id, ais.filter((a) => a.department_id === d.id && a.id !== d.head_ai_id));
    }

    root.innerHTML = `
      ${pageHeader('Organization Management',
        'Struktur Semi-Autonomous AI Business: CEO manusia di puncak, departemen dijalankan karyawan AI.',
        `<span class="chip">${icon('users')} ${ais.length} Karyawan AI</span>
         <span class="chip">${icon('building')} ${departments.length} Departemen</span>`)}
      <div class="card">
        <div class="org-tree">
          <div class="org-level">
            <div class="org-node">
              <div class="org-card ceo">
                <div class="o-role">Chief Executive Officer (Manusia)</div>
                <div class="o-name">${ceo ? escapeHtml(ceo.full_name) : 'CEO (belum ada akun owner)'}</div>
                <div class="o-sub">Pengambil keputusan tertinggi · ${ais.length + 1} anggota di bawahnya</div>
              </div>
            </div>
          </div>
          <div class="org-level">
            ${departments.filter((d) => d.status === 'active').map((d) => {
              const head = headsByDept.get(d.id);
              const members = membersByDept.get(d.id) ?? [];
              return `
              <div class="org-node">
                <div class="org-card head">
                  <div class="o-role">${escapeHtml(d.code)} · ${escapeHtml(d.name)}</div>
                  ${head ? `
                    <div class="o-name">${escapeHtml(head.full_name)}</div>
                    <div class="o-sub">${escapeHtml(head.employee_code)} · ${escapeHtml(head.job_title)}</div>` : `
                    <div class="o-name muted">Kepala belum ditetapkan</div>`}
                  <div class="o-sub">${members.length} anggota AI</div>
                </div>
                <div class="org-level" style="flex-direction:column;align-items:center;gap:8px">
                  ${members.map((m) => `
                    <div class="org-node" style="display:inline-block">
                      <div class="org-card" style="min-width:170px;padding:9px 12px">
                        <div class="o-name" style="font-size:13px">${escapeHtml(m.full_name)}</div>
                        <div class="o-sub">${escapeHtml(m.employee_code)} · ${escapeHtml(m.job_title)}</div>
                        <div class="o-sub">${escapeHtml(m.positions?.title ?? '')}</div>
                      </div>
                    </div>`).join('')}
                </div>
              </div>`;
            }).join('')}
          </div>
        </div>
      </div>

      <div class="grid grid-cols-3 mt">
        ${departments.map((d) => {
          const head = headsByDept.get(d.id);
          const members = membersByDept.get(d.id) ?? [];
          return `
          <div class="card pad-sm">
            <div class="flex-between">
              <div>
                <div class="card-title" style="margin-bottom:0">${escapeHtml(d.name)}</div>
                <div class="muted small">${escapeHtml(d.code)} · ${escapeHtml(d.description ?? '')}</div>
              </div>
              <span class="badge ${d.status === 'active' ? 'b-green' : 'b-gray'}">${d.status === 'active' ? 'Aktif' : 'Nonaktif'}</span>
            </div>
            <div class="divider" style="margin:10px 0"></div>
            <div class="muted small">
              ${icon('robot', '')} Kepala: <strong>${head ? escapeHtml(head.full_name) : '—'}</strong><br/>
              Anggota AI: ${members.length ? members.map((m) => escapeHtml(m.employee_code)).join(', ') : '—'}
            </div>
          </div>`;
        }).join('')}
      </div>`;
  } catch (err) {
    root.innerHTML = stateBox(String(err.message ?? err), 'Gagal memuat struktur organisasi', 'alert');
  }
}

/*__exports__ js/modules/organization.js*/
Object.assign(exports, { render: render });
});
__define('js/modules/performance.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: AI Performance Management
// KPI dihitung dari data aktivitas aktual (view v_ai_performance) — bukan simulasi.
const { dbList } = __require('js/core/api.js');
const { pageHeader, loadingBlock, stateBox, toast } = __require('js/lib/ui.js');
const { escapeHtml, fmtNumber, fmtUsd, fmtDuration } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');
const { barChart, PALETTE } = __require('js/lib/charts.js');

async function render(root) {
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

/*__exports__ js/modules/performance.js*/
Object.assign(exports, { render: render });
});
__define('js/modules/positions.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: Position Management (CRUD jabatan)
const { dbList, dbInsert, dbUpdate, dbDelete } = __require('js/core/api.js');
const { store } = __require('js/core/store.js');
const { can } = __require('js/core/rbac.js');
const { pageHeader, dataTable, modal, confirmDialog, toast } = __require('js/lib/ui.js');
const { escapeHtml } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');

const LEVELS = {
  c_level: 'C-Level', managerial: 'Manajerial', senior: 'Senior', mid: 'Mid', junior: 'Junior',
};

async function render(root) {
  const editable = can.orgWrite(store.profile?.role);
  let deptMap = {};
  try {
    const { rows: depts } = await dbList('departments', { select: 'id, name, code' });
    deptMap = Object.fromEntries(depts.map((d) => [d.id, `${d.code} ${d.name}`]));
  } catch { /* noop */ }

  root.innerHTML = pageHeader(
    'Position Management',
    'Jabatan, level, dan tanggung jawab yang menjadi acuan karyawan AI.',
    editable ? `<button class="btn btn-primary" id="btn-add-pos">${icon('plus')} Tambah Jabatan</button>` : '',
  );
  const tableWrap = document.createElement('div');
  root.appendChild(tableWrap);

  dataTable(tableWrap, {
    columns: [
      { key: 'title', label: 'Jabatan', tdClass: 't-main' },
      { key: 'level', label: 'Level', render: (r) => `<span class="badge b-navy">${escapeHtml(LEVELS[r.level] ?? r.level)}</span>` },
      { key: 'department_id', label: 'Departemen', render: (r) => escapeHtml(deptMap[r.department_id] ?? 'Umum') },
      { key: 'description', label: 'Deskripsi', render: (r) => escapeHtml((r.description ?? '—').slice(0, 70)) },
      { key: 'responsibilities', label: 'Tanggung Jawab', render: (r) => {
        const items = Array.isArray(r.responsibilities) ? r.responsibilities : [];
        return `<span class="muted small">${items.length} butir</span>`;
      } },
    ],
    searchPlaceholder: 'Cari jabatan…',
    emptyMessage: 'Belum ada jabatan.',
    emptyIcon: 'badge',
    pageSize: 10,
    fetchData: async ({ page, pageSize, search }) => dbList('positions', {
      count: true,
      ilike: search ? ['title', search] : null,
      order: ['created_at', true],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    }),
    rowActions: editable ? (r) => `
      <button class="icon-btn" style="width:30px;height:30px" data-edit="${r.id}" title="Edit">${icon('edit')}</button>
      <button class="icon-btn" style="width:30px;height:30px" data-del="${r.id}" title="Hapus">${icon('trash')}</button>` : null,
  });

  document.getElementById('btn-add-pos')?.addEventListener('click', () => posForm(null, () => render(root)));
  tableWrap.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit]');
    const delBtn = e.target.closest('[data-del]');
    if (editBtn) {
      const row = (await dbList('positions', { eq: { id: editBtn.dataset.edit } })).rows[0];
      posForm(row, () => render(root));
    }
    if (delBtn) {
      const ok = await confirmDialog('Hapus Jabatan', 'Yakin menghapus jabatan ini?', { danger: true, confirmText: 'Hapus' });
      if (!ok) return;
      try {
        await dbDelete('positions', delBtn.dataset.del);
        toast('Jabatan dihapus', '', 'success');
        render(root);
      } catch (err) {
        toast('Gagal menghapus', err.message, 'error');
      }
    }
  });
}

function posForm(row, onDone) {
  const isEdit = !!row;
  let deptOptions = '';
  dbList('departments', { select: 'id, name, code', order: ['code', true] })
    .then(({ rows }) => {
      deptOptions = rows.map((d) => `<option value="${d.id}" ${row?.department_id === d.id ? 'selected' : ''}>${escapeHtml(d.code)} — ${escapeHtml(d.name)}</option>`).join('');
      const sel = m.overlay.querySelector('#f-dept');
      if (sel) sel.innerHTML = `<option value="">Umum (lintas departemen)</option>` + deptOptions;
    });
  const resp = Array.isArray(row?.responsibilities) ? row.responsibilities.join('\n') : '';
  const m = modal({
    title: isEdit ? 'Edit Jabatan' : 'Tambah Jabatan',
    body: `
      <div class="field"><label class="req">Judul Jabatan</label><input id="f-title" maxlength="100" placeholder="Product Manager" value="${escapeHtml(row?.title ?? '')}"/></div>
      <div class="form-row">
        <div class="field"><label>Level</label>
          <select id="f-level">
            ${Object.entries(LEVELS).map(([k, v]) => `<option value="${k}" ${row?.level === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>Departemen</label>
          <select id="f-dept"><option value="">Umum (lintas departemen)</option></select>
        </div>
      </div>
      <div class="field"><label>Deskripsi</label><textarea id="f-desc" style="min-height:70px">${escapeHtml(row?.description ?? '')}</textarea></div>
      <div class="field"><label>Tanggung Jawab (satu per baris)</label><textarea id="f-resp" style="min-height:80px" placeholder="Memimpin rapat mingguan&#10;Menyusun laporan bulanan">${escapeHtml(resp)}</textarea></div>`,
    footer: `
      <button class="btn btn-ghost" data-cancel>Batal</button>
      <button class="btn btn-primary" data-save>${icon('check')} Simpan</button>`,
  });
  m.overlay.querySelector('[data-cancel]').addEventListener('click', m.close);
  m.overlay.querySelector('[data-save]').addEventListener('click', async () => {
    const title = m.overlay.querySelector('#f-title').value.trim();
    if (!title) { toast('Validasi', 'Judul jabatan wajib diisi.', 'warning'); return; }
    const respLines = m.overlay.querySelector('#f-resp').value.split('\n').map((s) => s.trim()).filter(Boolean);
    const payload = {
      title,
      level: m.overlay.querySelector('#f-level').value,
      department_id: m.overlay.querySelector('#f-dept').value || null,
      description: m.overlay.querySelector('#f-desc').value.trim(),
      responsibilities: respLines,
    };
    try {
      if (isEdit) await dbUpdate('positions', row.id, payload);
      else await dbInsert('positions', payload);
      toast(isEdit ? 'Jabatan diperbarui' : 'Jabatan dibuat', title, 'success');
      m.close();
      onDone();
    } catch (err) {
      toast('Gagal menyimpan', err.message, 'error');
    }
  });
}

/*__exports__ js/modules/positions.js*/
Object.assign(exports, { render: render });
});
__define('js/modules/settings.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: System Settings
// Tab: Profil Saya, Pengguna (Owner/Admin), Preferensi Sistem (Owner/Admin),
//      Status Konfigurasi (cek secrets backend), Tentang.
const { dbList, dbUpdate, edge, getSb } = __require('js/core/api.js');
const { store } = __require('js/core/store.js');
const { can } = __require('js/core/rbac.js');
const { pageHeader, confirmDialog, toast, stateBox } = __require('js/lib/ui.js');
const { escapeHtml, fmtDateTime } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');
const { roleLabel, updateMyProfile, changePassword } = __require('js/core/auth.js');
const { APP_VERSION } = __require('js/config.js');

async function render(root) {
  const role = store.profile?.role;

  root.innerHTML = `
    ${pageHeader('System Settings', 'Profil akun, manajemen pengguna, preferensi sistem, dan status konfigurasi backend.')}
    <div class="tabs" id="set-tabs">
      <button class="tab-btn active" data-tab="profile">Profil Saya</button>
      ${can.userManage(role) ? '<button class="tab-btn" data-tab="users">Pengguna</button>' : ''}
      ${can.settingsWrite(role) ? '<button class="tab-btn" data-tab="prefs">Preferensi Sistem</button>' : ''}
      <button class="tab-btn" data-tab="health">Status Konfigurasi</button>
      <button class="tab-btn" data-tab="about">Tentang</button>
    </div>
    <div id="set-body"></div>`;

  const body = document.getElementById('set-body');
  const renderTab = async (tab) => {
    if (tab === 'profile') renderProfileTab(body);
    else if (tab === 'users') await renderUsersTab(body);
    else if (tab === 'prefs') await renderPrefsTab(body);
    else if (tab === 'health') await renderHealthTab(body);
    else renderAboutTab(body);
  };
  await renderTab('profile');
  document.getElementById('set-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab-btn');
    if (!btn) return;
    document.querySelectorAll('#set-tabs .tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    renderTab(btn.dataset.tab);
  });
}

// ---------------------------------------------------------------------------
function renderProfileTab(body) {
  const p = store.profile;
  body.innerHTML = `
    <div class="split-even">
      <div class="card">
        <div class="card-title">Data Profil</div>
        <div class="field"><label>Nama Lengkap</label><input id="f-name" value="${escapeHtml(p.full_name ?? '')}"/></div>
        <div class="form-row">
          <div class="field"><label>Telepon</label><input id="f-phone" value="${escapeHtml(p.phone ?? '')}"/></div>
          <div class="field"><label>Email (tidak dapat diubah di sini)</label><input value="${escapeHtml(p.email ?? '')}" disabled style="background:var(--surface-2)"/></div>
        </div>
        <div class="field"><label>Role</label><input value="${escapeHtml(roleLabel(p.role))}" disabled style="background:var(--surface-2)"/></div>
        <button class="btn btn-primary" id="btn-save-profile">${icon('check')} Simpan Profil</button>
      </div>
      <div class="card">
        <div class="card-title">Ganti Kata Sandi</div>
        <div class="field"><label>Kata Sandi Baru (min. 6 karakter)</label><input id="f-pass" type="password"/></div>
        <div class="field"><label>Konfirmasi Kata Sandi Baru</label><input id="f-pass2" type="password"/></div>
        <button class="btn btn-outline" id="btn-save-pass">${icon('lock')} Perbarui Kata Sandi</button>
        <div class="divider"></div>
        <p class="muted small">Terakhir masuk: ${fmtDateTime(p.last_login_at ?? p.created_at)}</p>
      </div>
    </div>`;

  document.getElementById('btn-save-profile').addEventListener('click', async () => {
    try {
      const { data, error } = await updateMyProfile({
        full_name: document.getElementById('f-name').value.trim() || p.full_name,
        phone: document.getElementById('f-phone').value.trim() || null,
      });
      if (error) throw error;
      store.profile = data;
      toast('Profil tersimpan', data.full_name, 'success');
    } catch (err) {
      toast('Gagal menyimpan', err.message, 'error');
    }
  });
  document.getElementById('btn-save-pass').addEventListener('click', async () => {
    const a = document.getElementById('f-pass').value;
    const b = document.getElementById('f-pass2').value;
    if (a.length < 6) { toast('Validasi', 'Kata sandi minimal 6 karakter.', 'warning'); return; }
    if (a !== b) { toast('Validasi', 'Konfirmasi kata sandi tidak cocok.', 'warning'); return; }
    try {
      await changePassword(a);
      toast('Kata sandi diperbarui', '', 'success');
    } catch (err) {
      toast('Gagal', err.message, 'error');
    }
  });
}

// ---------------------------------------------------------------------------
async function renderUsersTab(body) {
  let rows;
  try {
    rows = (await dbList('profiles', { select: '*, departments(name, code)', order: ['created_at', true] })).rows;
  } catch (err) {
    body.innerHTML = stateBox(String(err.message ?? err), 'Gagal memuat pengguna', 'alert');
    return;
  }
  const { rows: depts } = await dbList('departments', { order: ['code', true] }).catch(() => ({ rows: [] }));

  body.innerHTML = `
    <div class="card">
      <div class="flex-between">
        <div>
          <div class="card-title">Manajemen Pengguna</div>
          <div class="card-sub" style="margin-bottom:0">${rows.length} akun terdaftar. Role baru berlaku segera (di-upstream oleh RLS &amp; Edge Functions).</div>
        </div>
        <span class="chip">${icon('users')} ${rows.filter((r) => r.is_active).length} aktif</span>
      </div>
    </div>
    <div class="table-wrap mt"><table class="data-table" style="min-width:760px">
      <thead><tr><th>Pengguna</th><th>Role</th><th>Departemen</th><th>Status</th><th>Terdaftar</th><th style="text-align:right">Aksi</th></tr></thead>
      <tbody>
        ${rows.map((u) => `
        <tr>
          <td class="t-main">${escapeHtml(u.full_name)}
            <div class="muted small">${escapeHtml(u.email)}</div></td>
          <td>
            <select data-role="${u.id}" ${u.role === 'owner' ? 'disabled title="Role Owner tidak dapat diubah dari UI — ganti secara manual via SQL"' : ''}>
              ${['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'].map((r) =>
                `<option value="${r}" ${u.role === r ? 'selected' : ''}>${escapeHtml(roleLabel(r))}</option>`).join('')}
            </select>
          </td>
          <td>
            <select data-dept="${u.id}">
              <option value="">—</option>
              ${depts.map((d) => `<option value="${d.id}" ${u.department_id === d.id ? 'selected' : ''}>${escapeHtml(d.code)}</option>`).join('')}
            </select>
          </td>
          <td>${u.is_active ? '<span class="badge b-green">Aktif</span>' : '<span class="badge b-red">Nonaktif</span>'}</td>
          <td class="muted small">${fmtDateTime(u.created_at)}</td>
          <td><div class="row-actions">
            <button class="btn btn-xs ${u.is_active ? 'btn-outline' : 'btn-success'}" data-toggle="${u.id}" data-active="${u.is_active}">
              ${u.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button>
          </div></td>
        </tr>`).join('')}
      </tbody>
    </table></div>
    <p class="muted small mt">${icon('alert')} Jaga jumlah akun <strong>owner</strong> seminimal mungkin. Menonaktifkan akun mencegah login tanpa menghapus data.</p>`;

  body.querySelectorAll('[data-role]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      try {
        await dbUpdate('profiles', sel.dataset.role, { role: sel.value });
        toast('Role diperbarui', roleLabel(sel.value), 'success');
      } catch (err) {
        toast('Gagal mengubah role', err.message, 'error');
      }
    });
  });
  body.querySelectorAll('[data-dept]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      try {
        await dbUpdate('profiles', sel.dataset.dept, { department_id: sel.value || null });
        toast('Penempatan diperbarui', '', 'success');
      } catch (err) {
        toast('Gagal', err.message, 'error');
      }
    });
  });
  body.querySelectorAll('[data-toggle]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const active = btn.dataset.active === 'true';
      const ok = await confirmDialog(active ? 'Nonaktifkan Akun' : 'Aktifkan Akun',
        active ? 'Pengguna tidak akan bisa login sampai diaktifkan kembali.' : 'Pengguna dapat login kembali.',
        { danger: active, confirmText: active ? 'Nonaktifkan' : 'Aktifkan' });
      if (!ok) return;
      try {
        await dbUpdate('profiles', btn.dataset.toggle, { is_active: !active });
        toast('Status akun diperbarui', '', 'success');
        render(document.getElementById('page-content'));
      } catch (err) {
        toast('Gagal', err.message, 'error');
      }
    });
  });
}

// ---------------------------------------------------------------------------
async function renderPrefsTab(body) {
  const s = store.settings;
  body.innerHTML = `
    <div class="split-even">
      <div class="card">
        <div class="card-title">Preferensi AI Backend</div>
        <div class="form-row">
          <div class="field"><label>Provider Default</label>
            <select id="f-provider">
              <option value="gemini" ${s.default_provider === 'openai' ? '' : 'selected'}>Gemini</option>
              <option value="openai" ${s.default_provider === 'openai' ? 'selected' : ''}>OpenAI</option>
            </select>
          </div>
          <div class="field"><label>Model Orchestrator (routing)</label><input id="f-orch" value="${escapeHtml(s.orchestrator_model?.model ?? 'gemini-2.5-flash')}"/></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Model Gemini Default</label><input id="f-model-g" value="${escapeHtml(s.default_models?.gemini ?? 'gemini-2.5-flash')}"/></div>
          <div class="field"><label>Model OpenAI Default</label><input id="f-model-o" value="${escapeHtml(s.default_models?.openai ?? 'gpt-4o-mini')}"/></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Rate Limit (panggilan/menit/user)</label><input id="f-rate" type="number" min="1" max="120" value="${Number(s.rate_limit_per_minute ?? 20)}"/></div>
          <div class="field"><label>Max Retry Queue</label><input id="f-retry" type="number" min="1" max="10" value="${Number(s.max_queue_attempts ?? 3)}"/></div>
        </div>
        <button class="btn btn-primary" id="btn-save-prefs">${icon('check')} Simpan Preferensi</button>
        <p class="muted small mt">${icon('alert')} Preferensi dibaca Edge Functions saat setiap eksekusi — perubahan langsung berlaku tanpa deploy ulang.</p>
      </div>
      <div class="card">
        <div class="card-title">Tabel Harga Model (estimasi USD / 1 juta token)</div>
        <div class="table-wrap"><table class="data-table" style="min-width:420px">
          <thead><tr><th>Model</th><th>Input</th><th>Output</th></tr></thead>
          <tbody>
            ${Object.entries(s.model_pricing ?? {}).map(([k, v]) => `
              <tr><td><code class="inline">${escapeHtml(k)}</code></td><td>$${escapeHtml(String(v.input))}</td><td>$${escapeHtml(String(v.output))}</td></tr>`).join('')}
          </tbody>
        </table></div>
        <p class="muted small mt">Estimasi biaya dihitung di Edge Function menggunakan tabel ini. Perbarui bila harga provider berubah (lihat <code>docs/AI_PROVIDERS_SETUP.md</code>).</p>
      </div>
    </div>`;

  document.getElementById('btn-save-prefs').addEventListener('click', async () => {
    const patches = {
      default_provider: document.getElementById('f-provider').value,
      orchestrator_model: { provider: document.getElementById('f-provider').value === 'openai' ? 'openai' : 'gemini', model: document.getElementById('f-orch').value.trim() },
      default_models: { gemini: document.getElementById('f-model-g').value.trim(), openai: document.getElementById('f-model-o').value.trim() },
      rate_limit_per_minute: Number(document.getElementById('f-rate').value || 20),
      max_queue_attempts: Number(document.getElementById('f-retry').value || 3),
    };
    try {
      for (const [key, value] of Object.entries(patches)) {
        await dbUpdate('app_settings', key, { value, updated_by: store.user?.id ?? null }, 'key');
      }
      await Promise.resolve(__require('js/core/auth.js')).then((a) => a.loadSettings());
      toast('Preferensi tersimpan', 'Berlaku untuk eksekusi berikutnya.', 'success');
    } catch (err) {
      toast('Gagal menyimpan', err.message, 'error');
    }
  });
}

// ---------------------------------------------------------------------------
async function renderHealthTab(body) {
  body.innerHTML = '<div class="card">' + stateBox('Memeriksa backend…', 'Memuat', 'refresh') + '</div>';
  let health = null;
  let dbOk = false;
  let dbErr = '';
  try { health = await edge('health'); } catch (err) { health = null; }
  try { await getSb().from('ai_employees').select('id', { count: 'exact', head: true }); dbOk = true; }
  catch (err) { dbErr = err.message; }

  const gemini = health?.providers?.gemini;
  const openai = health?.providers?.openai;
  body.innerHTML = `
    <div class="grid grid-cols-2">
      <div class="card">
        <div class="card-title">Koneksi Database (Supabase)</div>
        ${dbOk
          ? '<span class="badge b-green">Terhubung — RLS aktif</span>'
          : `<span class="badge b-red">Gagal: ${escapeHtml(dbErr)}</span>`}
        <p class="muted small mt">Pemeriksaan ini menggunakan anon key — keberhasilan menandakan tabel &amp; policy siap dipakai.</p>
      </div>
      <div class="card">
        <div class="card-title">Secret AI Provider (di backend)</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${gemini === true ? '<span class="badge b-green">GEMINI_API_KEY tersedia</span>'
            : gemini === false ? '<span class="badge b-red">GEMINI_API_KEY belum diset</span>' : '<span class="badge b-gray">tidak terdeteksi</span>'}
          ${openai === true ? '<span class="badge b-green">OPENAI_API_KEY tersedia</span>'
            : openai === false ? '<span class="badge b-red">OPENAI_API_KEY belum diset</span>' : '<span class="badge b-gray">tidak terdeteksi</span>'}
        </div>
        <p class="muted small mt">Set secrets via <code class="inline">supabase secrets set GEMINI_API_KEY=... OPENAI_API_KEY=...</code> — panduan lengkap di <code>docs/AI_PROVIDERS_SETUP.md</code>. Nilai secret tidak pernah ditampilkan.</p>
      </div>
      <div class="card">
        <div class="card-title">Task Queue &amp; Retry</div>
        <p class="muted small">Retry otomatis berjalan bila pg_cron aktif (migration 004). Tanpa cron, task tertunda tetap bisa dieksekusi manual dari halaman Task (tombol "Jalankan Sekarang" / "Coba Lagi").</p>
      </div>
      <div class="card">
        <div class="card-title">Ringkasan Sistem</div>
        <dl class="kv">
          <dt>Versi</dt><dd>GENORA DIGITAL v${APP_VERSION}</dd>
          <dt>Waktu Server</dt><dd>${health?.server_time ? fmtDateTime(health.server_time) : '—'}</dd>
          <dt>Mode Auth</dt><dd>Supabase Authentication (JWT)</dd>
          <dt>Keamanan AI</dt><dd>Semua panggilan via Edge Functions</dd>
        </dl>
      </div>
    </div>`;
}

// ---------------------------------------------------------------------------
function renderAboutTab(body) {
  body.innerHTML = `
    <div class="card" style="max-width:720px">
      <div class="card-title">GENORA DIGITAL — AI Company Management System</div>
      <p class="muted">Model Semi-Autonomous AI Business dengan CEO manusia sebagai pengambil keputusan tertinggi.
      15 karyawan AI, AI Orchestrator, task queue dengan retry, Approval Center untuk tindakan berisiko,
      KPI dari data aktivitas aktual, RLS, dan audit trail penuh.</p>
      <div class="divider"></div>
      <dl class="kv">
        <dt>Versi</dt><dd>${APP_VERSION}</dd>
        <dt>Stack</dt><dd>HTML5 · CSS3 · Vanilla JS ES6+ · Supabase (PostgreSQL, Auth, Storage, Edge Functions) · Gemini &amp; OpenAI API</dd>
        <dt>Deployment</dt><dd>GitHub + Vercel (static hosting)</dd>
        <dt>Dokumentasi</dt><dd>Folder <code>docs/</code> — README, INSTALLATION, SUPABASE_SETUP, AI_PROVIDERS_SETUP, DEPLOYMENT, ARCHITECTURE</dd>
      </dl>
    </div>`;
}

/*__exports__ js/modules/settings.js*/
Object.assign(exports, { render: render });
});
__define('js/modules/tasks.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: AI Task Management
// Delegasi, pemantauan, retry, pembatalan, rating hasil, dan detail pekerjaan AI.
const { dbList, dbInsert, dbUpdate, dbDelete, edge } = __require('js/core/api.js');
const { store } = __require('js/core/store.js');
const { can } = __require('js/core/rbac.js');
const { pageHeader, dataTable, modal, confirmDialog, toast, stateBox, progressBar, kvList, drawer, loadingBlock } = __require('js/lib/ui.js');
const { escapeHtml, fmtDateTime, fmtDuration, fmtNumber, fmtUsd, truncate, TASK_STATUS, TASK_PRIORITY, APPROVAL_TYPE_LABELS, badge } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');
const { mdToHtml } = __require('js/lib/markdown.js');

let aiCache = [];

async function render(root, params = {}) {
  if (params?.id) return openTaskDetail(root, params.id);

  root.innerHTML = loadingBlock('Memuat daftar pekerjaan…');
  try {
    aiCache = (await dbList('ai_employees', { select: 'id, employee_code, full_name', order: ['employee_code', true] })).rows;
  } catch { /* noop */ }
  const role = store.profile?.role;
  const canCreate = can.taskCreate(role);

  root.innerHTML = `
    ${pageHeader(
      'AI Task Management',
      'Setiap task dieksekusi di backend (Edge Function) dengan antrian & retry otomatis.',
      canCreate ? `<button class="btn btn-primary" id="btn-new-task">${icon('plus')} Task Baru</button>` : '',
    )}
    <div id="task-table"></div>`;

  const wrap = document.getElementById('task-table');
  dataTable(wrap, {
    columns: [
      { key: 'task_number', label: 'ID', render: (r) => `<code class="inline">${escapeHtml(r.task_number)}</code>` },
      { key: 'title', label: 'Judul', tdClass: 't-main', render: (r) => `
        <div>${escapeHtml(truncate(r.title, 52))}${r.source === 'routine' ? ' <span class="badge b-blue" title="Dibuat otomatis oleh Company Autopilot">Rutin</span>' : ''}</div>
        <div class="muted small">${escapeHtml(r.ai_name ?? '')}</div>` },
      { key: 'status', label: 'Status', render: (r) => badge(TASK_STATUS, r.status) },
      { key: 'priority', label: 'Prioritas', render: (r) => badge(TASK_PRIORITY, r.priority) },
      { key: 'progress', label: 'Progres', render: (r) => progressBar(r.progress, r.status === 'completed' ? 'green' : r.status === 'failed' ? 'orange' : '') },
      { key: 'deadline', label: 'Deadline', render: (r) => `<span class="muted small">${r.deadline ? fmtDateTime(r.deadline) : '—'}</span>` },
      { key: 'created_at', label: 'Dibuat', render: (r) => `<span class="muted small">${fmtDateTime(r.created_at)}</span>` },
    ],
    searchPlaceholder: 'Cari judul / nomor task…',
    emptyMessage: 'Belum ada task. Buat task baru atau delegasikan lewat AI Workspace.',
    emptyIcon: 'tasks',
    pageSize: 10,
    filters: [
      { key: 'status', label: 'Status', options: Object.entries(TASK_STATUS).map(([v, d]) => ({ value: v, label: d.label })) },
      { key: 'priority', label: 'Prioritas', options: Object.entries(TASK_PRIORITY).map(([v, d]) => ({ value: v, label: d.label })) },
      { key: 'ai', label: 'AI', options: aiCache.map((a) => ({ value: a.id, label: `${a.employee_code} ${a.full_name}` })) },
    ],
    onRowClick: (r) => location.hash = `#/tasks/${r.id}`,
    fetchData: async ({ page, pageSize, search, filters }) => {
      const q = {
        count: true,
        select: '*, ai_employees!inner(employee_code, full_name)',
        order: ['created_at', false],
        limit: pageSize,
        offset: (page - 1) * pageSize,
      };
      const eq = {};
      if (filters.status) eq.status = filters.status;
      if (filters.priority) eq.priority = filters.priority;
      if (filters.ai) eq.assigned_ai_id = filters.ai;
      if (Object.keys(eq).length) q.eq = eq;
      if (search) q.or = `title.ilike.%${search}%,task_number.ilike.%${search}%`;
      const res = await dbList('ai_tasks', q);
      const rows = res.rows.map((t) => ({
        ...t,
        ai_name: t.ai_employees ? `${t.ai_employees.employee_code} ${t.ai_employees.full_name}` : '',
      }));
      return { rows, total: res.total };
    },
    rowActions: (r) => `<button class="btn btn-xs btn-outline" data-open="${r.id}">${icon('eye')} Detail</button>`,
  });

  wrap.addEventListener('click', (e) => {
    const open = e.target.closest('[data-open]');
    if (open) location.hash = `#/tasks/${open.dataset.open}`;
  });

  document.getElementById('btn-new-task')?.addEventListener('click', () => newTaskForm(() => render(root)));
}

// ---------------------------------------------------------------------------
// Form task baru (manual; atau lewat AI Workspace -> orchestrator)
// ---------------------------------------------------------------------------
function newTaskForm(onDone, presetAiId = null) {
  const aiOptions = aiCache.length
    ? aiCache.map((a) => `<option value="${a.id}" ${presetAiId === a.id ? 'selected' : ''}>${escapeHtml(a.employee_code)} — ${escapeHtml(a.full_name)}</option>`).join('')
    : '<option value="">Memuat…</option>';
  const m = modal({
    title: 'Delegasikan Task Baru ke AI',
    size: 'wide',
    body: `
      <div class="form-row">
        <div class="field"><label class="req">Judul Task</label><input id="f-title" placeholder="Riset produk digital potensial pasar Indonesia"/></div>
        <div class="field"><label class="req">Assign ke AI</label><select id="f-ai">${aiOptions}</select></div>
      </div>
      <div class="field"><label class="req">Deskripsi / Konteks</label>
        <textarea id="f-desc" style="min-height:110px" placeholder="Jelaskan konteks, target, dan ekspektasi hasil pekerjaan…"></textarea></div>
      <div class="form-row">
        <div class="field"><label>Prioritas</label>
          <select id="f-prio">
            <option value="medium">Sedang</option><option value="low">Rendah</option>
            <option value="high">Tinggi</option><option value="urgent">Mendesak</option>
          </select>
        </div>
        <div class="field"><label>Deadline (opsional)</label><input id="f-deadline" type="datetime-local"/></div>
      </div>
      <div class="form-row">
        <div class="field"><label>Butuh Persetujuan CEO?</label>
          <select id="f-appr">
            <option value="no">Tidak (hasil langsung selesai)</option>
            <option value="yes">Ya (hasil masuk Approval Center)</option>
          </select>
        </div>
        <div class="field"><label>Tipe Persetujuan</label>
          <select id="f-appr-type">
            ${Object.entries(APPROVAL_TYPE_LABELS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
          </select>
        </div>
      </div>
      <p class="muted small">${icon('alert')} Tindakan berisiko (publikasi, kampanye, anggaran iklan, harga, refund, marketplace) wajib melewati Approval Center — AI tidak bisa mengeksekusinya langsung.</p>`,
    footer: `
      <button class="btn btn-ghost" data-cancel>Batal</button>
      <button class="btn btn-primary" data-save>${icon('send')} Buat &amp; Jalankan</button>`,
  });

  m.overlay.querySelector('[data-cancel]').addEventListener('click', m.close);
  m.overlay.querySelector('[data-save]').addEventListener('click', async () => {
    const title = m.overlay.querySelector('#f-title').value.trim();
    const desc = m.overlay.querySelector('#f-desc').value.trim();
    const aiId = m.overlay.querySelector('#f-ai').value;
    if (!title || !desc || !aiId) { toast('Validasi', 'Judul, deskripsi, dan AI tujuan wajib diisi.', 'warning'); return; }
    const deadline = m.overlay.querySelector('#f-deadline').value
      ? new Date(m.overlay.querySelector('#f-deadline').value).toISOString() : null;
    const requiresApproval = m.overlay.querySelector('#f-appr').value === 'yes';
    const btn = m.overlay.querySelector('[data-save]');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Membuat task…';
    try {
      const task = await dbInsert('ai_tasks', {
        title, description: desc,
        assigned_ai_id: aiId,
        created_by: store.user?.id ?? null,
        priority: m.overlay.querySelector('#f-prio').value,
        deadline,
        requires_approval: requiresApproval,
        approval_type: requiresApproval ? m.overlay.querySelector('#f-appr-type').value : null,
        status: 'queued',
      });
      m.close();
      toast('Task dibuat', `${task.task_number} — dieksekusi di backend…`, 'success');
      // Memicu eksekusi backend (AI berjalan di Edge Function, bukan browser)
      edge('ai-execute', { task_id: task.id }).catch((e) => {
        toast('Eksekusi tertunda', `${e.message} — task akan diproses otomatis oleh queue.`, 'warning');
      });
      if (onDone) onDone();
      location.hash = `#/tasks/${task.id}`;
    } catch (err) {
      toast('Gagal membuat task', err.message, 'error');
      btn.disabled = false;
      btn.innerHTML = `${icon('send')} Buat &amp; Jalankan`;
    }
  });
}

// ---------------------------------------------------------------------------
// Detail task (halaman)
// ---------------------------------------------------------------------------
async function openTaskDetail(root, taskId) {
  root.innerHTML = loadingBlock('Memuat detail task…');
  let task;
  try {
    const { rows } = await dbList('ai_tasks', {
      select: '*, ai_employees(employee_code, full_name, job_title, avatar_color, provider, model)',
      eq: { id: taskId },
    });
    task = rows[0];
    if (!task) throw new Error('Task tidak ditemukan.');
    if (task.created_by) {
      const { rows: creators } = await dbList('profiles', { select: 'full_name', eq: { id: task.created_by } });
      task.created_by_name = creators[0]?.full_name ?? 'pengguna';
    } else task.created_by_name = 'sistem';
  } catch (err) {
    root.innerHTML = stateBox(String(err.message ?? err), 'Task tidak ditemukan', 'alert');
    return;
  }

  const role = store.profile?.role;
  const ai = task.ai_employees ?? {};
  const result = task.result ?? {};
  const { rows: logs } = await dbList('ai_task_logs', { eq: { task_id: taskId }, order: ['created_at', true] });
  const { rows: approval } = task.approval_id
    ? await dbList('approvals', { eq: { id: task.approval_id } })
    : { rows: [] };
  const appr = approval[0] ?? null;

  const activeStates = ['queued', 'in_progress'];
  root.innerHTML = `
    <div class="flex-between mb">
      <a class="btn btn-sm btn-ghost" href="#/tasks">${icon('arrowRight')} Kembali ke daftar task</a>
      <div style="display:flex;gap:8px;flex-wrap:wrap" id="task-actions">
        ${activeStates.includes(task.status) ? `<button class="btn btn-outline" id="btn-refresh">${icon('refresh')} Refresh</button>` : ''}
        ${task.status === 'failed' ? `<button class="btn btn-orange" id="btn-retry">${icon('refresh')} Coba Lagi (retry)</button>` : ''}
        ${task.status === 'queued' ? `<button class="btn btn-primary" id="btn-run">${icon('play')} Jalankan Sekarang</button>` : ''}
        ${['queued', 'in_progress'].includes(task.status) && can.taskDelete(role) ? `<button class="btn btn-danger" id="btn-cancel">${icon('stop')} Batalkan</button>` : ''}
        ${task.status === 'awaiting_review' && can.approvalDecide(role) && appr ? `
          <button class="btn btn-success" id="btn-approve">${icon('check')} Setujui</button>
          <button class="btn btn-outline" id="btn-revise">${icon('edit')} Minta Revisi</button>
          <button class="btn btn-danger" id="btn-reject">${icon('x')} Tolak</button>` : ''}
        ${task.status === 'awaiting_review' ? `<a class="btn btn-outline" href="#/approvals">${icon('approval')} Buka Approval Center</a>` : ''}
        ${can.taskDelete(role) ? `<button class="btn btn-ghost" id="btn-del" style="color:var(--danger)">${icon('trash')} Hapus</button>` : ''}
      </div>
    </div>

    <div class="card mb">
      <div class="flex-between">
        <div style="display:flex;gap:12px;align-items:center;min-width:0">
          <div class="avatar" style="background:${escapeHtml(ai.avatar_color ?? '#2563EB')}">${escapeHtml((ai.employee_code ?? 'AI').replace('AI', ''))}</div>
          <div style="min-width:0">
            <h2 style="font-size:18px">${escapeHtml(task.title)}${task.source === 'routine' ? ' <span class="badge b-blue" title="Dibuat otomatis oleh Company Autopilot sesuai kewajiban rutin pegawai">Tugas Rutin</span>' : ''}</h2>
            <div class="muted small"><code class="inline">${escapeHtml(task.task_number)}</code>
              · ${escapeHtml(ai.employee_code ?? '')} ${escapeHtml(ai.full_name ?? '')}
              · ${escapeHtml(ai.provider ?? '')}/${escapeHtml(ai.model ?? '')}
              · dibuat ${fmtDateTime(task.created_at)} oleh ${escapeHtml(task.created_by_name ?? 'sistem')}
            </div>
          </div>
        </div>
        <div style="text-align:right">
          ${badge(TASK_STATUS, task.status)}
          <div class="muted small" style="margin-top:6px">${badge(TASK_PRIORITY, task.priority)}</div>
        </div>
      </div>
      <div class="mt">${progressBar(task.progress, task.status === 'completed' ? 'green' : task.status === 'failed' ? 'orange' : '')}</div>
      ${task.error_message ? `<div class="form-alert mt" style="margin-top:12px">${icon('alert')} ${escapeHtml(task.error_message)}</div>` : ''}
    </div>

    <div class="split-even">
      <div class="stack">
        <div class="card">
          <div class="card-title">Deskripsi Pekerjaan</div>
          <p class="muted" style="font-size:13.5px;white-space:pre-wrap">${escapeHtml(task.description || '—')}</p>
          ${task.deadline ? `<div class="muted small mt">${icon('clock')} Deadline: ${fmtDateTime(task.deadline)}</div>` : ''}
        </div>

        ${result.content ? `
        <div class="card">
          <div class="card-title">Hasil Pekerjaan</div>
          ${result.summary ? `<div class="form-alert info" style="margin-bottom:12px"><strong>Ringkasan:</strong> ${escapeHtml(result.summary)}</div>` : ''}
          <div class="md">${mdToHtml(result.content)}</div>
          ${task.status === 'completed' && can.rateTask(role) ? `
            <div class="divider"></div>
            <div class="flex-between">
              <span class="muted small">Nilai kualitas output (1-5):</span>
              <div id="rate-stars" style="display:flex;gap:4px">
                ${[1, 2, 3, 4, 5].map((n) => `<button class="btn btn-xs ${task.quality_rating >= n ? 'btn-orange' : 'btn-outline'}" data-rate="${n}">★</button>`).join('')}
              </div>
            </div>` : task.quality_rating ? `<div class="muted small mt">Rating kualitas: ${'★'.repeat(task.quality_rating)} (${task.quality_rating}/5)</div>` : ''}
        </div>` : stateBox(
          activeStates.includes(task.status)
            ? 'AI sedang/di antre mengerjakan task ini di backend. Halaman akan diperbarui otomatis.'
            : 'Hasil belum tersedia untuk task ini.',
          'Hasil Pekerjaan', 'file',
        )}
      </div>

      <div class="stack">
        <div class="card">
          <div class="card-title">Metadata &amp; Penggunaan</div>
          ${kvList([
            ['Status', escapeHtml((TASK_STATUS[task.status] ?? {}).label ?? task.status)],
            ['Retry', `${task.retry_count}x`],
            ['Token Prompt', fmtNumber(task.tokens_prompt)],
            ['Token Completion', fmtNumber(task.tokens_completion)],
            ['Total Token', fmtNumber(task.tokens_total)],
            ['Estimasi Biaya', task.cost_usd != null ? fmtUsd(task.cost_usd) : '—'],
            ['Durasi Proses', task.duration_ms ? fmtDuration(task.duration_ms) : '—'],
            ['Mulai', fmtDateTime(task.started_at)],
            ['Selesai', fmtDateTime(task.completed_at)],
            ['Persetujuan', appr ? `${escapeHtml(appr.approval_number)} (${escapeHtml((TASK_STATUS[appr.status] ?? { label: appr.status }).label ?? '')})` : (task.requires_approval ? 'menunggu dibuat' : 'tidak diperlukan')],
          ])}
        </div>
        ${appr ? `
        <div class="card">
          <div class="card-title">Persetujuan</div>
          <div class="muted small">${escapeHtml(APPROVAL_TYPE_LABELS[appr.approval_type] ?? appr.approval_type)} · risiko ${escapeHtml(appr.risk_level)}</div>
          ${appr.decision_note ? `<p class="muted small mt">Catatan: ${escapeHtml(appr.decision_note)}</p>` : ''}
          <a class="btn btn-sm btn-outline mt" href="#/approvals">${icon('approval')} Lihat di Approval Center</a>
        </div>` : ''}
        <div class="card">
          <div class="card-title">Timeline Eksekusi</div>
          ${logs.length ? `<div class="timeline">${logs.map((l) => `
            <div class="timeline-item ${l.log_level}">
              <div class="flex-between"><strong style="font-size:12px">${escapeHtml(l.log_level)}</strong><span class="t-time">${fmtDateTime(l.created_at)}</span></div>
              <div class="t-msg">${escapeHtml(l.message)}</div>
            </div>`).join('')}</div>` : '<p class="muted small">Belum ada log.</p>'}
        </div>
      </div>
    </div>`;

  // ---- Polling status task aktif ----
  let pollTimer = null;
  if (activeStates.includes(task.status)) {
    pollTimer = setInterval(async () => {
      try {
        const { rows } = await dbList('ai_tasks', { select: 'status, progress', eq: { id: taskId } });
        const t = rows[0];
        if (t && t.status !== task.status) {
          clearInterval(pollTimer);
          if (t.status === 'completed') toast('Pekerjaan selesai', task.task_number, 'success');
          else if (t.status === 'awaiting_review') toast('Menunggu persetujuan', `${task.task_number} masuk Approval Center.`, 'warning');
          openTaskDetail(root, taskId);
        }
      } catch { /* senyap */ }
    }, 3000);
    window.addEventListener('hashchange', () => clearInterval(pollTimer), { once: true });
  }

  // ---- Aksi ----
  const rerender = () => openTaskDetail(root, taskId);
  document.getElementById('btn-refresh')?.addEventListener('click', rerender);
  document.getElementById('btn-run')?.addEventListener('click', async () => {
    try {
      toast('Eksekusi dimulai', 'AI mengerjakan task di backend…');
      await edge('ai-execute', { task_id: taskId });
    } catch (err) { toast('Gagal memicu eksekusi', err.message, 'error'); }
    setTimeout(rerender, 600);
  });
  document.getElementById('btn-retry')?.addEventListener('click', async () => {
    try {
      toast('Retry dijalankan', 'Antrian disetel ulang, eksekusi ulang di backend…');
      await edge('ai-execute', { task_id: taskId, retry: true });
    } catch (err) { toast('Gagal retry', err.message, 'error'); }
    setTimeout(rerender, 600);
  });
  document.getElementById('btn-cancel')?.addEventListener('click', async () => {
    const ok = await confirmDialog('Batalkan Task', `Yakin membatalkan ${task.task_number}?`, { danger: true, confirmText: 'Batalkan Task' });
    if (!ok) return;
    try {
      await dbUpdate('ai_tasks', taskId, { status: 'cancelled', progress: 0 });
      toast('Task dibatalkan', task.task_number, 'success');
      rerender();
    } catch (err) { toast('Gagal membatalkan', err.message, 'error'); }
  });
  document.getElementById('btn-del')?.addEventListener('click', async () => {
    const ok = await confirmDialog('Hapus Task', `Yakin menghapus ${task.task_number} beserta log-nya?`, { danger: true });
    if (!ok) return;
    try {
      await dbDelete('ai_tasks', taskId);
      toast('Task dihapus', '', 'success');
      location.hash = '#/tasks';
    } catch (err) { toast('Gagal menghapus', err.message, 'error'); }
  });
  document.getElementById('btn-approve')?.addEventListener('click', async () => {
    const { decideApprovalFlow } = await Promise.resolve(__require('js/modules/approvals.js'));
    const ok = await decideApprovalFlow(appr.id, 'approved', `Disetujui langsung dari halaman task ${task.task_number}.`);
    if (ok) rerender();
  });
  document.getElementById('btn-reject')?.addEventListener('click', async () => {
    const { decideApprovalFlow } = await Promise.resolve(__require('js/modules/approvals.js'));
    const ok = await decideApprovalFlow(appr.id, 'rejected', `Ditolak dari halaman task ${task.task_number}.`);
    if (ok) rerender();
  });
  document.getElementById('btn-revise')?.addEventListener('click', async () => {
    const { requestRevisionFlow } = await Promise.resolve(__require('js/modules/approvals.js'));
    const ok = await requestRevisionFlow(appr.id);
    if (ok) rerender();
  });
  document.querySelectorAll('[data-rate]').forEach((b) => {
    b.addEventListener('click', async () => {
      const rating = Number(b.dataset.rate);
      try {
        await dbUpdate('ai_tasks', taskId, { quality_rating: rating });
        toast('Rating tersimpan', `Kualitas ${rating}/5 — terhitung dalam KPI quality score.`, 'success');
        rerender();
      } catch (err) { toast('Gagal memberi rating', err.message, 'error'); }
    });
  });
}

/*__exports__ js/modules/tasks.js*/
Object.assign(exports, { render: render, newTaskForm: newTaskForm });
});
__define('js/modules/usage.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: AI Usage Monitoring
// Token, biaya, durasi, dan error — dari ai_usage_logs (aktual).
const { dbList } = __require('js/core/api.js');
const { store } = __require('js/core/store.js');
const { can } = __require('js/core/rbac.js');
const { pageHeader, dataTable, stateBox, loadingBlock } = __require('js/lib/ui.js');
const { escapeHtml, fmtNumber, fmtTokens, fmtUsd, fmtDuration, fmtDateTime, timeAgo } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');
const { lineChart, doughnutChart, PALETTE } = __require('js/lib/charts.js');

const RANGES = {
  '7': 7, '30': 30, '90': 90,
};

async function render(root) {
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
    const { dataTable } = await Promise.resolve(__require('js/lib/ui.js'));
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

/*__exports__ js/modules/usage.js*/
Object.assign(exports, { render: render });
});
__define('js/modules/workspace.js', function (module, exports, __require) {
// GENORA DIGITAL — Modul: AI Workspace
// Percakapan profesional CEO <-> AI. Dua mode:
//  1) Chat Langsung  -> Edge Function ai-chat (riwayat + usage dicatat)
//  2) Delegasi Task  -> Edge Function ai-orchestrator (routing) + ai-execute (backend)
const { dbList, dbInsert, dbUpdate, edge, getSb } = __require('js/core/api.js');
const { store } = __require('js/core/store.js');
const { pageHeader, toast, stateBox, loadingBlock } = __require('js/lib/ui.js');
const { escapeHtml, fmtDateTime, timeAgo, TASK_STATUS, badge, truncate } = __require('js/lib/utils.js');
const { icon } = __require('js/lib/icons.js');
const { mdToHtml } = __require('js/lib/markdown.js');

let aiList = [];
let convCache = [];

async function render(root, params = {}) {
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

/*__exports__ js/modules/workspace.js*/
Object.assign(exports, { render: render });
});
  __require('js/app.js');
})();
