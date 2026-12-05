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
import { edge, getSb } from './api.js';
import { store, emit } from './store.js';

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

export function automationEnabled() {
  return localStorage.getItem(LS_KEY) !== 'off'; // default: aktif
}

export function automationRunning() {
  return !!timer;
}

export function lastAutomationResult() {
  return lastResult;
}

export function lastAutomationError() {
  return lastError;
}

export function canTriggerAutomation() {
  return EXEC_ROLES.includes(store.profile?.role);
}

/** Setel on/off otomasi dan terapkan seketika. */
export function setAutomationEnabled(enabled) {
  localStorage.setItem(LS_KEY, enabled ? 'on' : 'off');
  emit('automation:state', { enabled });
  if (enabled) startAutomation();
  else stopAutomation();
}

/** Satu siklus autopilot (aman dipanggil manual dari tombol Dashboard). */
export async function runAutopilotOnce(triggeredBy = 'manual') {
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
export function startAutomation() {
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
export function stopAutomation() {
  if (firstTimer) { clearTimeout(firstTimer); firstTimer = null; }
  if (timer) { clearInterval(timer); timer = null; }
  emit('automation:state', { enabled: automationEnabled(), running: false });
}
