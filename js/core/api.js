// GENORA DIGITAL — API layer: Supabase client + helper DB + Edge Function
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';

let sb = null;

export function initClient() {
  if (!sb) {
    sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
  }
  return sb;
}

export function getSb() {
  if (!sb) throw new Error('Supabase client belum diinisialisasi.');
  return sb;
}

/**
 * Helper query generik supaya modul tetap ringkas.
 * q = { select, eq:{col:val}, neq, in:[col,[vals]], gte, lte, ilike:[col,val],
 *       order:[col, asc], limit, offset, count }
 */
export function buildQuery(table, q = {}) {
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

export async function dbList(table, q = {}) {
  const { data, error, count } = await buildQuery(table, q);
  if (error) throw new Error(error.message);
  return { rows: data ?? [], total: count ?? (data?.length ?? 0) };
}

export async function dbOne(table, q = {}) {
  const { data, error } = await buildQuery(table, q).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function dbInsert(table, payload) {
  const { data, error } = await sb.from(table).insert(payload).select().single();
  if (error) throw new Error(error.message);
  return data;
}

export async function dbUpdate(table, id, patch, idCol = 'id') {
  const { data, error } = await sb.from(table).update(patch).eq(idCol, id).select().single();
  if (error) throw new Error(error.message);
  return data;
}

export async function dbDelete(table, id, idCol = 'id') {
  const { error } = await sb.from(table).delete().eq(idCol, id);
  if (error) throw new Error(error.message);
  return true;
}

export async function rpc(name, params = {}) {
  const { data, error } = await sb.rpc(name, params);
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Panggil Edge Function dan buka kemasan {ok, data|error}.
 * Semua pemanggilan AI lewat fungsi ini — token AI tidak pernah menyentuh browser.
 */
export async function edge(name, body = {}) {
  const { data, error } = await sb.functions.invoke(name, { body });
  if (error) throw new Error(error.message);
  if (data && data.ok === false) throw new Error(data.error ?? 'Terjadi kesalahan di backend.');
  return data?.data ?? data;
}
