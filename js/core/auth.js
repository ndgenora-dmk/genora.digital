// GENORA DIGITAL — Autentikasi (Supabase Auth)
// Role user TIDAK pernah ditentukan dari frontend: diambil dari tabel profiles
// yang diisi oleh trigger database (pengguna pertama = owner).
import { getSb } from './api.js';
import { store, emit } from './store.js';
import { ROLE_DISPLAY } from './rbac.js';

export async function getSession() {
  const sb = getSb();
  const { data, error } = await sb.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function signIn(email, password) {
  const sb = getSb();
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw translateAuthError(error);
  await sb.auth.updateUser({ data: { last_login: new Date().toISOString() } }).catch(() => {});
  return data;
}

export async function signUp(email, password, fullName) {
  const sb = getSb();
  const { data, error } = await sb.auth.signUp({
    email, password,
    options: { data: { full_name: fullName } },
  });
  if (error) throw translateAuthError(error);
  return data;
}

export async function sendReset(email) {
  const sb = getSb();
  const { error } = await sb.auth.resetPasswordForEmail(email, {
    redirectTo: location.origin + location.pathname + '#/settings',
  });
  if (error) throw translateAuthError(error);
  return true;
}

export async function signOut() {
  const sb = getSb();
  await sb.auth.signOut();
  store.user = null;
  store.profile = null;
  emit('auth:signedout');
}

/** Muat profil dari tabel profiles + settings; update last_login. */
export async function loadProfile(user) {
  const sb = getSb();
  const { data, error } = await sb.from('profiles').select('*').eq('id', user.id).single();
  if (error) throw new Error('Profil tidak ditemukan: ' + error.message);
  store.user = user;
  store.profile = data;
  return data;
}

export async function loadSettings() {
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

export function roleLabel(role) {
  return ROLE_DISPLAY[role] ?? role;
}

export function updateMyProfile(patch) {
  const sb = getSb();
  return sb.from('profiles').update(patch).eq('id', store.user.id).select().single();
}

export async function changePassword(newPassword) {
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
