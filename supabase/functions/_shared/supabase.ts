// GENORA DIGITAL — Shared Supabase client, autentikasi server-side & rate limiting
// KEAMANAN: service_role key HANYA tersedia di backend (Edge Function runtime).
// Frontend tidak pernah mengirim role/user_id yang dipercaya — semuanya diverifikasi di sini.
import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2';

export function getAdmin(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) {
    throw new Error('Konfigurasi server belum lengkap (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).');
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

export interface ServerContext {
  userId: string;
  email: string | null;
  role: string;
  fullName: string;
  isActive: boolean;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

const ROLES = ['owner', 'admin', 'ops_manager', 'dept_manager', 'viewer'];

/**
 * Verifikasi JWT dari header Authorization, muat profile dari database,
 * dan cek apakah role diizinkan. Role TIDAK PERNAH dibaca dari body request.
 */
export async function requireUser(
  admin: SupabaseClient,
  req: Request,
  allowedRoles: string[] = ROLES,
): Promise<ServerContext> {
  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.replace('Bearer ', '').trim();
  if (!token) throw new AuthError('Tidak terautentikasi: token tidak ditemukan.', 401);

  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) throw new AuthError('Token tidak valid atau kedaluwarsa.', 401);

  const { data: profile, error: profErr } = await admin
    .from('profiles')
    .select('id, email, role, full_name, is_active')
    .eq('id', userData.user.id)
    .single();
  if (profErr || !profile) throw new AuthError('Profil pengguna tidak ditemukan.', 403);
  if (!profile.is_active) throw new AuthError('Akun Anda dinonaktifkan oleh Administrator.', 403);
  if (!ROLES.includes(profile.role)) throw new AuthError('Role pengguna tidak dikenal.', 403);
  if (!allowedRoles.includes(profile.role)) {
    throw new AuthError('Role Anda tidak memiliki izin untuk aksi ini.', 403);
  }

  return {
    userId: profile.id,
    email: profile.email,
    role: profile.role,
    fullName: profile.full_name,
    isActive: profile.is_active,
  };
}

// ---------------------------------------------------------------------------
// Rate limiting sederhana per pengguna (in-memory per isolate Edge Function).
// Untuk pembatasan global lintas-instance, gunakan tabel + cron (lihat docs).
// ---------------------------------------------------------------------------
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(userId: string, limitPerMinute: number): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(userId);
  if (!bucket || bucket.resetAt < now) {
    rateBuckets.set(userId, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= Math.max(1, limitPerMinute);
}

/** Validasi input dasar server-side */
export function validateString(value: unknown, field: string, min = 1, max = 8000): string {
  if (typeof value !== 'string') throw new AuthError(`Kolom "${field}" wajib berupa teks.`, 422);
  const trimmed = value.trim();
  if (trimmed.length < min) throw new AuthError(`Kolom "${field}" minimal ${min} karakter.`, 422);
  if (trimmed.length > max) throw new AuthError(`Kolom "${field}" maksimal ${max} karakter.`, 422);
  return trimmed;
}

export function validateEnum<T extends string>(value: unknown, field: string, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new AuthError(`Kolom "${field}" harus salah satu dari: ${allowed.join(', ')}.`, 422);
  }
  return value as T;
}
