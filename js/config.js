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

export const SUPABASE_URL = override('url') ?? FALLBACK_URL;
export const SUPABASE_ANON_KEY = override('key') ?? FALLBACK_KEY;

export const APP_NAME = 'GENORA DIGITAL';
export const APP_VERSION = '1.1.0';
export const APP_TAGLINE = 'AI Company Management System';

/** True bila kredensial placeholder masih belum diganti. */
export function isConfigured() {
  const urlOk = /^https:\/\/[a-z0-9-]+\.supabase\.co/i.test(SUPABASE_URL) && !SUPABASE_URL.includes('YOUR-PROJECT-REF');
  const keyOk = SUPABASE_ANON_KEY.length > 80 && !SUPABASE_ANON_KEY.includes('YOUR-SUPABASE-ANON-KEY');
  return urlOk && keyOk;
}

/** Hapus kredensial tersimpan (dipakai tombol "Hapus konfigurasi"). */
export function clearStoredConfig() {
  try {
    localStorage.removeItem(LS_URL);
    localStorage.removeItem(LS_KEY);
  } catch (_e) { /* diabaikan */ }
}
