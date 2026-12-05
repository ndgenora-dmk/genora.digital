// GENORA DIGITAL — Global store (profil, settings, status notifikasi)
const listeners = new Map();

export const store = {
  user: null,          // auth user (id, email)
  profile: null,       // baris profiles (role, full_name, ...)
  settings: {},        // app_settings key -> value
  unread: 0,
  providerChip: '',
};

export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event).delete(fn);
}

export function emit(event, payload) {
  (listeners.get(event) ?? []).forEach((fn) => {
    try { fn(payload); } catch (e) { console.error('listener error', e); }
  });
}

export function isExec() {
  return ['owner', 'admin'].includes(store.profile?.role);
}

export function myRole() {
  return store.profile?.role ?? 'viewer';
}

export function setting(key, fallback = null) {
  const v = store.settings[key];
  return v === undefined || v === null ? fallback : v;
}
