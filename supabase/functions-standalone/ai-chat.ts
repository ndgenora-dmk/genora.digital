// ============================================================================
// GENORA DIGITAL — Edge Function: ai-chat (STANDALONE — SATU FILE)
// ============================================================================
// Versi single-file untuk deploy via Supabase Dashboard editor:
//   Edge Functions -> pilih/buat 'ai-chat' -> paste SELURUH isi file ini
//   ke index.ts -> Save & Deploy.
// Sumber asli: supabase/functions/ai-chat/index.ts + _shared/*.ts
// (modul _shared sudah digabung ke sini — tidak ada import relatif).
// ============================================================================

import { SupabaseClient, createClient } from 'npm:@supabase/supabase-js@2';

// ============================================================================
// MODUL INLINED: _shared/cors.ts (kode identik dengan file asli)
// ============================================================================

// GENORA DIGITAL — Shared CORS helper untuk semua Edge Functions
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

function handleOptions(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  return null;
}

function jsonOk(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ ok: true, data }), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function jsonError(message: string, status = 400, extra: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({ ok: false, error: message, ...extra }), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}


// ============================================================================
// MODUL INLINED: _shared/supabase.ts (kode identik dengan file asli)
// ============================================================================

// GENORA DIGITAL — Shared Supabase client, autentikasi server-side & rate limiting
// KEAMANAN: service_role key HANYA tersedia di backend (Edge Function runtime).
// Frontend tidak pernah mengirim role/user_id yang dipercaya — semuanya diverifikasi di sini.

function getAdmin(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) {
    throw new Error('Konfigurasi server belum lengkap (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).');
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

interface ServerContext {
  userId: string;
  email: string | null;
  role: string;
  fullName: string;
  isActive: boolean;
}

class AuthError extends Error {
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
async function requireUser(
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

function checkRateLimit(userId: string, limitPerMinute: number): boolean {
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
function validateString(value: unknown, field: string, min = 1, max = 8000): string {
  if (typeof value !== 'string') throw new AuthError(`Kolom "${field}" wajib berupa teks.`, 422);
  const trimmed = value.trim();
  if (trimmed.length < min) throw new AuthError(`Kolom "${field}" minimal ${min} karakter.`, 422);
  if (trimmed.length > max) throw new AuthError(`Kolom "${field}" maksimal ${max} karakter.`, 422);
  return trimmed;
}

function validateEnum<T extends string>(value: unknown, field: string, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new AuthError(`Kolom "${field}" harus salah satu dari: ${allowed.join(', ')}.`, 422);
  }
  return value as T;
}


// ============================================================================
// MODUL INLINED: _shared/providers.ts (kode identik dengan file asli)
// ============================================================================

// GENORA DIGITAL — Shared AI provider layer (Gemini & OpenAI)
// API key dibaca dari environment secrets Supabase — TIDAK PERNAH dikirim ke frontend.

interface AIRequest {
  provider: 'gemini' | 'openai';
  model: string;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxOutputTokens?: number;
  history?: { role: 'user' | 'assistant'; content: string }[];
  operation?: string;
}

interface AIResponse {
  text: string;
  promptTokens: number;
  completionTokens: number;
  modelUsed: string;
  durationMs: number;
}

class ProviderError extends Error {}

async function fetchWithRetry(url: string, init: RequestInit, attempts = 2, baseDelayMs = 600): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, init);
      // 429/5xx: layak diulang
      if (res.status === 429 || res.status >= 500) {
        if (i < attempts - 1) {
          await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, i)));
          continue;
        }
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, i)));
      }
    }
  }
  throw new ProviderError(`Koneksi ke provider AI gagal: ${String(lastErr)}`);
}

async function callGemini(req: AIRequest, apiKey: string): Promise<AIResponse> {
  const started = Date.now();
  const contents = [
    ...(req.history ?? []).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: req.userPrompt }] },
  ];
  const body = {
    systemInstruction: { parts: [{ text: req.systemPrompt }] },
    contents,
    generationConfig: {
      temperature: req.temperature ?? 0.7,
      maxOutputTokens: req.maxOutputTokens ?? 4096,
    },
  };
  const res = await fetchWithRetry(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
  );
  const data = await res.json();
  if (!res.ok) {
    const msg = data?.error?.message ?? `Gemini HTTP ${res.status}`;
    throw new ProviderError(`Gemini: ${msg}`);
  }
  const candidate = data?.candidates?.[0];
  const text = (candidate?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('').trim();
  if (!text) {
    const reason = candidate?.finishReason ?? data?.promptFeedback?.blockReason ?? 'EMPTY';
    throw new ProviderError(`Gemini tidak mengembalikan teks (finishReason: ${reason}).`);
  }
  return {
    text,
    promptTokens: data?.usageMetadata?.promptTokenCount ?? 0,
    completionTokens: data?.usageMetadata?.candidatesTokenCount ?? 0,
    modelUsed: req.model,
    durationMs: Date.now() - started,
  };
}

async function callOpenAI(req: AIRequest, apiKey: string): Promise<AIResponse> {
  const started = Date.now();
  const messages = [
    { role: 'system', content: req.systemPrompt },
    ...(req.history ?? []).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
    { role: 'user', content: req.userPrompt },
  ];
  const body = {
    model: req.model,
    messages,
    temperature: req.temperature ?? 0.7,
    max_tokens: req.maxOutputTokens ?? 4096,
  };
  const res = await fetchWithRetry(
    'https://api.openai.com/v1/chat/completions',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
    },
  );
  const data = await res.json();
  if (!res.ok) {
    const msg = data?.error?.message ?? `OpenAI HTTP ${res.status}`;
    throw new ProviderError(`OpenAI: ${msg}`);
  }
  const text = (data?.choices?.[0]?.message?.content ?? '').trim();
  if (!text) throw new ProviderError('OpenAI tidak mengembalikan teks.');
  return {
    text,
    promptTokens: data?.usage?.prompt_tokens ?? 0,
    completionTokens: data?.usage?.completion_tokens ?? 0,
    modelUsed: req.model,
    durationMs: Date.now() - started,
  };
}

/** Titik masuk tunggal: panggil provider sesuai konfigurasi. */
async function callAI(req: AIRequest): Promise<AIResponse> {
  if (req.provider === 'gemini') {
    const key = Deno.env.get('GEMINI_API_KEY');
    if (!key) throw new ProviderError('Secret GEMINI_API_KEY belum diatur di backend. Lihat docs/AI_PROVIDERS_SETUP.md.');
    return await callGemini(req, key);
  }
  const key = Deno.env.get('OPENAI_API_KEY');
  if (!key) throw new ProviderError('Secret OPENAI_API_KEY belum diatur di backend. Lihat docs/AI_PROVIDERS_SETUP.md.');
  return await callOpenAI(req, key);
}

// ---------------------------------------------------------------------------
// Biaya: estimasi berbasis tabel harga per 1M token dari app_settings
// ---------------------------------------------------------------------------
type PricingMap = Record<string, { input: number; output: number }>;

function estimateCost(
  model: string,
  promptTokens: number,
  completionTokens: number,
  pricing: PricingMap | null,
): number {
  const map = pricing && Object.keys(pricing).length > 0 ? pricing : DEFAULT_PRICING;
  const rate = map[model] ?? map['default'] ?? { input: 0.5, output: 1.5 };
  const cost = (promptTokens / 1_000_000) * rate.input + (completionTokens / 1_000_000) * rate.output;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

const DEFAULT_PRICING: PricingMap = {
  'gemini-2.5-flash': { input: 0.3, output: 2.5 },
  'gemini-2.5-pro': { input: 1.25, output: 10.0 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  'gpt-4o': { input: 2.5, output: 10.0 },
  'gpt-4.1': { input: 2.0, output: 8.0 },
  'gpt-4.1-mini': { input: 0.4, output: 1.6 },
  'gpt-4.1-nano': { input: 0.1, output: 0.4 },
  default: { input: 0.5, output: 1.5 },
};

// ---------------------------------------------------------------------------
// Muat seluruh app_settings menjadi objek sederhana
// ---------------------------------------------------------------------------
async function loadSettings(admin: SupabaseClient): Promise<Record<string, any>> {
  const { data, error } = await admin.from('app_settings').select('key, value');
  if (error) return {};
  const out: Record<string, any> = {};
  for (const row of data ?? []) out[row.key] = row.value;
  return out;
}

/** Ambil angka dari settings dengan fallback aman */
function numSetting(settings: Record<string, any>, key: string, fallback: number): number {
  const v = settings?.[key];
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}


// ============================================================================
// MODUL INLINED: _shared/ai-core.ts (kode identik dengan file asli)
// ============================================================================

// GENORA DIGITAL — Shared AI Orchestrator & Task Execution core
// Semua pemanggilan AI berjalan di backend; frontend hanya memicu dan memantau.

const APPROVAL_TYPES = [
  'product_publishing', 'marketing_campaign', 'advertising_budget',
  'product_pricing', 'customer_refund', 'marketplace_publishing',
] as const;

const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;

const APPROVAL_KEYWORDS: Record<string, string[]> = {
  product_publishing: ['publikasikan', 'publikasi', 'publish', 'rilis', 'launching', 'tayangkan', 'unggah produk'],
  marketing_campaign: ['kampanye', 'campaign', 'luncurkan promosi'],
  advertising_budget: ['anggaran iklan', 'biaya iklan', 'ad budget', 'iklan berbayar', 'budget iklan'],
  product_pricing: ['tetapkan harga', 'penetapan harga', 'harga jual', 'pricing', 'daftar harga'],
  customer_refund: ['refund', 'pengembalian dana', 'kembalikan dana'],
  marketplace_publishing: ['marketplace', 'shopee', 'tokopedia', 'lazada', 'tiktok shop', 'toko eksternal'],
};

const FALLBACK_ROUTES: { code: string; keywords: string[] }[] = [
  { code: 'AI003', keywords: ['riset', 'research', 'pasar', 'kompetitor', 'tren', 'peluang', 'survey'] },
  { code: 'AI004', keywords: ['produk', 'fitur', 'roadmap', 'prd', 'blueprint', 'mvp'] },
  { code: 'AI005', keywords: ['artikel', 'tuliskan', 'tulis', 'konten', 'copywriting', 'naskah', 'caption panjang'] },
  { code: 'AI006', keywords: ['e-book', 'ebook', 'buku digital', 'buku'] },
  { code: 'AI007', keywords: ['desain', 'logo', 'grafis', 'visual', 'thumbnail', 'banner'] },
  { code: 'AI008', keywords: ['kode', 'program', 'aplikasi', 'website', 'script', 'bug', 'integrasi', 'api'] },
  { code: 'AI009', keywords: ['kualitas', 'mutu', 'review', 'periksa', 'audit'] },
  { code: 'AI010', keywords: ['seo', 'keyword', 'peringkat', 'google', 'serp'] },
  { code: 'AI011', keywords: ['kampanye', 'strategi pemasaran', 'iklan', 'promosi', 'anggaran marketing', 'marketing'] },
  { code: 'AI012', keywords: ['medsos', 'sosial', 'instagram', 'tiktok', 'feed', 'reels'] },
  { code: 'AI013', keywords: ['penjualan', 'sales', 'closing', 'penawaran', 'prospek', 'deal'] },
  { code: 'AI014', keywords: ['pelanggan', 'komplain', 'keluhan', 'tiket', 'layanan', 'cs'] },
  { code: 'AI015', keywords: ['keuangan', 'harga', 'biaya', 'margin', 'anggaran', 'profit', 'laba', 'finansial', 'budget'] },
  { code: 'AI002', keywords: ['operasional', 'proses', 'sop', 'alur kerja', 'sl a', 'efisiensi'] },
  { code: 'AI001', keywords: ['agenda', 'jadwal', 'ringkas', 'laporan', 'email', 'surat'] },
];

// ---------------------------------------------------------------------------
// MODE SIMULASI — bila secret AI belum diatur, perusahaan TETAP berjalan:
// setiap pegawai menghasilkan kerangka kerja deterministik sesuai perannya
// (ditandai jelas "MODE SIMULASI"). Setelah API key diatur, semua eksekusi
// otomatis memakai model bahasa nyata tanpa perubahan kode.
// ---------------------------------------------------------------------------
function providerKeyPresent(provider: 'gemini' | 'openai'): boolean {
  return provider === 'openai' ? !!Deno.env.get('OPENAI_API_KEY') : !!Deno.env.get('GEMINI_API_KEY');
}

const ROLE_SIM_ACTIONS: Record<string, string> = {
  AI001: 'Menyusun ringkasan eksekutif, agenda prioritas (Segera/Minggu Ini/Pantau), dan daftar keputusan yang dibutuhkan CEO.',
  AI002: 'Memetakan langkah kerja, penanggung jawab tiap item, indikator keberhasilan, serta risiko dan mitigasinya.',
  AI003: 'Merangkum peluang pasar, 3-5 kompetitor relevan, segmentasi pembeli, dan rekomendasi go/adjust/no-go (angka ditandai estimasi).',
  AI004: 'Menyusun blueprint produk: masalah, solusi, fitur MVP (MoSCoW), user story utama, metrik keberhasilan, dan tahapan produksi.',
  AI005: 'Menulis konten dengan judul kuat, struktur subjudul jelas, dan CTA wajar sesuai target pembaca.',
  AI006: 'Menyusun kerangka e-book dan menulis bagian terpenting lebih dulu, menandai [LANJUTAN] untuk bagian berikutnya.',
  AI007: 'Menghasilkan spesifikasi desain: konsep, komposisi, palet hex brand, tipografi, dan prompt image generator siap pakai.',
  AI008: 'Menyiapkan solusi teknis sederhana: pendekatan, dependensi, dan langkah implementasi tanpa kredensial.',
  AI009: 'Mengaudit output: skor mutu 1-10 + justifikasi, temuan kritis/mayor/minor, dan rekomendasi perbaikan konkret.',
  AI010: 'Menyusun rencana SEO: keyword + intent, struktur H1-H3, meta title (maks 60 char) dan meta description (maks 155 char).',
  AI011: 'Menyusun rencana kampanye: tujuan, audiens, channel + alokasi anggaran Rupiah berasumsi eksplisit, KPI, dan timeline.',
  AI012: 'Menyusun kalender konten sosial: hook 3 detik, caption + hashtag siap pakai, ide Reels/Shorts, dan CTA per platform.',
  AI013: 'Menyusun materi penjualan: struktur penawaran, penanganan keberatan umum, dan catatan PERLU PERSETUJUAN untuk harga.',
  AI014: 'Menyusun respons pelanggan yang empatik: akui masalah, solusi bertingkat, dan komitmen tindak lanjut.',
  AI015: 'Menyusun rekap keuangan: struktur biaya, rentang optimis/baseline/pesimis dengan asumsi, dan catatan butuh approval.',
};

function simulateAIResult(ai: any, task: any): string {
  const action = ROLE_SIM_ACTIONS[ai.employee_code] ?? 'Menyelesaikan pekerjaan sesuai standar output perusahaan.';
  return `SUMMARY: [Mode Simulasi] ${ai.employee_code} ${ai.full_name} menyelesaikan "${task.title}" dengan kerangka kerja standar perusahaan.
---
> **[MODE SIMULASI]** Secret AI belum diatur di backend Supabase, sehingga output ini adalah\n> kerangka kerja deterministik — bukan hasil model bahasa. Atur GEMINI_API_KEY atau\n> OPENAI_API_KEY (lihat docs/AI_PROVIDERS_SETUP.md) agar seluruh karyawan AI menghasilkan pekerjaan nyata.

## Konteks Pekerjaan
- **Pekerjaan:** ${task.title}
- **Peran:** ${ai.employee_code} ${ai.full_name} — ${ai.job_title}
- **Prioritas:** ${task.priority}${task.order_id ? '\n- **Bagian dari:** pipeline pesanan produk (modul Order & Production Pipeline)' : ''}

## Langkah Kerja yang Dilakukan
1. ${action}
2. Menerapkan standar output dari pustaka instruksi perusahaan.
3. Menyiapkan hasil untuk tahap/review berikutnya.

## Hasil
Pada mode nyata (API key terpasang), bagian ini berisi pekerjaan lengkap sesuai peran: riset, blueprint, konten, spesifikasi desain, review mutu, rencana kampanye, atau materi serah terima.

## Rekomendasi Tindak Lanjut
- Tinjau hasil pada halaman Task — pipeline pesanan berlanjut otomatis.
- Atur API key backend agar hasil menjadi pekerjaan AI nyata.`;
}

// ---------------------------------------------------------------------------
// Helpers: notifikasi, audit, log task
// ---------------------------------------------------------------------------
async function notifyUser(admin: SupabaseClient, userId: string | null, n: {
  title: string; message: string; type?: string; link?: string;
}): Promise<void> {
  if (!userId) return;
  await admin.from('notifications').insert({
    user_id: userId, title: n.title, message: n.message,
    notification_type: n.type ?? 'info', link: n.link ?? null,
  });
}

async function notifyRole(admin: SupabaseClient, role: string, n: {
  title: string; message: string; type?: string; link?: string;
}): Promise<void> {
  await admin.from('notifications').insert({
    user_id: null, target_role: role, title: n.title, message: n.message,
    notification_type: n.type ?? 'info', link: n.link ?? null,
  });
}

async function logActivity(admin: SupabaseClient, entry: {
  actorType: 'human' | 'ai' | 'system'; actorId?: string | null; actorName?: string;
  action: string; entityType: string; entityId?: string | null; description?: string; metadata?: Record<string, unknown>;
}): Promise<void> {
  await admin.from('activity_logs').insert({
    actor_type: entry.actorType,
    actor_id: entry.actorId ?? null,
    actor_name: entry.actorName ?? 'SYSTEM',
    action: entry.action,
    entity_type: entry.entityType,
    entity_id: entry.entityId ?? null,
    description: entry.description ?? '',
    metadata: entry.metadata ?? {},
  });
}

async function logTask(admin: SupabaseClient, taskId: string, level: string, message: string, payload?: Record<string, unknown>): Promise<void> {
  await admin.from('ai_task_logs').insert({ task_id: taskId, log_level: level, message, payload: payload ?? null });
}

// ---------------------------------------------------------------------------
// Muat karyawan AI + instruksi aktif, lalu bangun system prompt
// ---------------------------------------------------------------------------
async function getAIWithInstructions(admin: SupabaseClient, aiId: string) {
  const { data: ai, error } = await admin.from('ai_employees').select('*').eq('id', aiId).single();
  if (error || !ai) throw new Error('Karyawan AI tidak ditemukan.');
  const { data: instructions } = await admin
    .from('ai_instructions')
    .select('title, content')
    .eq('ai_employee_id', aiId)
    .eq('is_active', true)
    .order('priority', { ascending: false });
  return { ai, instructions: instructions ?? [] };
}

function buildSystemPrompt(ai: any, instructions: any[]): string {
  const skills = Array.isArray(ai.skills) ? ai.skills.join(', ') : '';
  const extra = instructions.length
    ? '\n\nINSTRUKSI STANDAR PERUSAHAAN (WAJIB DIIKUTI):\n' +
      instructions.map((i: any) => `- ${i.title}: ${i.content}`).join('\n')
    : '';
  return `${ai.system_instructions}${extra}\n\nKONTEKS: Anda adalah karyawan AI resmi ${ai.employee_code} (${ai.job_title}) di GENORA DIGITAL. Keahlian utama: ${skills || '-'}.`;
}

function buildTaskPrompt(title: string, description: string, priority: string, deadline: string | null): string {
  return `Selesaikan pekerjaan berikut sebagai bagian dari perusahaan GENORA DIGITAL.

JUDUL: ${title}
DESKRIPSI / KONTEKS DARI CEO:
${description}
PRIORITAS: ${priority}
DEADLINE: ${deadline ?? 'tidak ditetapkan'}

FORMAT JAWABAN (WAJIB):
Baris pertama: \`SUMMARY: <ringkasan hasil 1-2 kalimat>\`
Baris kedua: \`---\`
Kemudian isi pekerjaan lengkap dalam format Markdown yang terstruktur dan siap digunakan CEO.`;
}

function parseAIResult(text: string): { summary: string; content: string } {
  const m = text.match(/^SUMMARY:\s*(.+?)\s*$/im);
  if (m) {
    const after = text.slice((m.index ?? 0) + m[0].length);
    const dashIdx = after.indexOf('---');
    const content = dashIdx >= 0 ? after.slice(dashIdx + 3).trim() : after.trim();
    return { summary: m[1].trim().slice(0, 500), content: content || text.trim() };
  }
  const firstSentence = text.split(/(?<=\.)\s/)[0] ?? text;
  return { summary: firstSentence.slice(0, 300), content: text.trim() };
}

function extractJson(text: string): any | null {
  const cleaned = text.replace(/```json|```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function detectApproval(description: string): { requires: boolean; type: string | null } {
  const lower = description.toLowerCase();
  for (const [type, kws] of Object.entries(APPROVAL_KEYWORDS)) {
    if (kws.some((k) => lower.includes(k))) return { requires: true, type };
  }
  return { requires: false, type: null };
}

// ---------------------------------------------------------------------------
// AI ORCHESTRATOR: analisis perintah CEO -> pilih AI -> buat task + queue
// ---------------------------------------------------------------------------
interface RoutingDecision {
  aiId: string;
  aiCode: string;
  aiName: string;
  taskTitle: string;
  taskDescription: string;
  priority: string;
  requiresApproval: boolean;
  approvalType: string | null;
  reason: string;
  routedBy: 'llm' | 'keyword';
}

async function analyzeAndRoute(
  admin: SupabaseClient,
  settings: Record<string, any>,
  command: string,
): Promise<RoutingDecision> {
  const { data: ais, error } = await admin
    .from('ai_employees')
    .select('id, employee_code, full_name, job_title, job_description, skills, status')
    .eq('status', 'active')
    .order('employee_code');
  if (error || !ais?.length) throw new Error('Tidak ada karyawan AI aktif.');

  const catalog = ais.map((a: any) => {
    const skills = Array.isArray(a.skills) ? a.skills.slice(0, 6).join(', ') : '';
    return `[${a.employee_code}] ${a.full_name} — ${a.job_title} | keahlian: ${skills}`;
  }).join('\n');

  const orch = settings?.orchestrator_model ?? { provider: 'gemini', model: 'gemini-2.5-flash' };
  const routerPrompt = `Anda adalah AI Orchestrator GENORA DIGITAL. Tugas Anda memilih SATU karyawan AI terbaik untuk mengeksekusi perintah CEO.

DAFTAR KARYAWAN AI:
${catalog}

PERINTAH CEO:
"""
${command}
"""

Jawab HANYA dengan JSON valid (tanpa penjelasan, tanpa blok kode):
{"ai_code":"AI00X","task_title":"judul pekerjaan singkat (maks 80 karakter)","task_description":"deskripsi pekerjaan lengkap 2-6 kalimat yang memuat konteks, target, dan ekspektasi hasil","priority":"low|medium|high|urgent","requires_approval":false,"approval_type":null,"reason":"alasan pemilihan 1 kalimat"}

ATURAN WAJIB:
- requires_approval = true dan approval_type diisi BILA perintah menyangkut: publikasi produk (product_publishing), kampanye marketing (marketing_campaign), anggaran iklan (advertising_budget), penetapan harga (product_pricing), pengembalian dana pelanggan (customer_refund), atau publikasi ke marketplace eksternal (marketplace_publishing). Jika tidak, approval_type = null.`;

  let decision: RoutingDecision | null = null;
  try {
    const res = await callAI({
      provider: orch.provider === 'openai' ? 'openai' : 'gemini',
      model: orch.model ?? 'gemini-2.5-flash',
      systemPrompt: 'Anda adalah router tugas GENORA DIGITAL. Jawab HANYA dengan JSON valid sesuai skema yang diminta. temperature rendah, presisi tinggi.',
      userPrompt: routerPrompt,
      temperature: 0.1,
      maxOutputTokens: 800,
      operation: 'orchestration',
    });
    const parsed = extractJson(res.text);
    const found = parsed?.ai_code ? ais.find((a: any) => a.employee_code === parsed.ai_code) : null;
    if (found) {
      decision = {
        aiId: found.id, aiCode: found.employee_code, aiName: found.full_name,
        taskTitle: String(parsed.task_title ?? command.slice(0, 80)).slice(0, 200),
        taskDescription: String(parsed.task_description ?? command).slice(0, 4000),
        priority: PRIORITIES.includes(parsed.priority) ? parsed.priority : 'medium',
        requiresApproval: !!parsed.requires_approval,
        approvalType: APPROVAL_TYPES.includes(parsed.approval_type) ? parsed.approval_type : null,
        reason: String(parsed.reason ?? '').slice(0, 300),
        routedBy: 'llm',
      };
      // Paksa persetujuan bila keyword risiko terdeteksi (double-check)
      const kw = detectApproval(command + ' ' + decision.taskDescription);
      if (kw.requires && !decision.approvalType) {
        decision.requiresApproval = true;
        decision.approvalType = kw.type;
      }
    }
  } catch {
    // jatuh ke fallback keyword
  }

  if (!decision) {
    const lower = command.toLowerCase();
    let code = 'AI001';
    for (const r of FALLBACK_ROUTES) {
      if (r.keywords.some((k) => lower.includes(k))) { code = r.code; break; }
    }
    const found = ais.find((a: any) => a.employee_code === code) ?? ais[0];
    const kw = detectApproval(command);
    decision = {
      aiId: found.id, aiCode: found.employee_code, aiName: found.full_name,
      taskTitle: command.slice(0, 80),
      taskDescription: command.slice(0, 4000),
      priority: 'medium',
      requiresApproval: kw.requires,
      approvalType: kw.type,
      reason: 'Dipilih via pencocokan kata kunci (fallback).',
      routedBy: 'keyword',
    };
  }
  return decision;
}

async function createTaskFromRouting(
  admin: SupabaseClient,
  decision: RoutingDecision,
  opts: { userId: string | null; conversationId?: string | null; deadline?: string | null; requiresApproval?: boolean },
): Promise<any> {
  const { data: task, error } = await admin.from('ai_tasks').insert({
    title: decision.taskTitle,
    description: decision.taskDescription,
    assigned_ai_id: decision.aiId,
    created_by: opts.userId,
    conversation_id: opts.conversationId ?? null,
    priority: decision.priority,
    deadline: opts.deadline ?? null,
    status: 'queued',
    progress: 0,
    requires_approval: opts.requiresApproval ?? decision.requiresApproval,
    approval_type: decision.approvalType,
  }).select().single();
  if (error) throw new Error(`Gagal membuat task: ${error.message}`);

  const { data: qrow } = await admin.from('task_queue').select('max_attempts').eq('task_id', task.id).single();
  const { error: qerr } = await admin.from('task_queue').upsert({
    task_id: task.id, status: 'pending', attempts: 0,
    max_attempts: qrow?.max_attempts ?? 3, next_attempt_at: new Date().toISOString(),
  });
  if (qerr) throw new Error(`Gagal memasukkan task ke antrian: ${qerr.message}`);

  await logTask(admin, task.id, 'info',
    `Task dibuat oleh AI Orchestrator -> dialihkan ke ${decision.aiCode} ${decision.aiName} (routing: ${decision.routedBy}). Alasan: ${decision.reason}`);
  await logActivity(admin, {
    actorType: 'system', actorName: 'AI Orchestrator', action: 'TASK_CREATED',
    entityType: 'ai_tasks', entityId: task.id,
    description: `Task ${task.task_number} dibuat untuk ${decision.aiCode} — ${decision.taskTitle}`,
    metadata: { routedBy: decision.routedBy, priority: decision.priority, requiresApproval: task.requires_approval },
  });
  return task;
}

// ---------------------------------------------------------------------------
// TASK EXECUTION: klaim queue -> panggil provider -> simpan hasil + usage
// ---------------------------------------------------------------------------
async function executeTask(admin: SupabaseClient, taskId: string): Promise<{ status: string; message: string }> {
  const nowIso = new Date().toISOString();

  const { data: task, error: terr } = await admin.from('ai_tasks').select('*').eq('id', taskId).single();
  if (terr || !task) return { status: 'not_found', message: 'Task tidak ditemukan.' };
  if (['completed', 'cancelled', 'awaiting_review'].includes(task.status)) {
    return { status: task.status, message: 'Task sudah berada pada status final/terkunci.' };
  }

  // 1. Klaim antrian secara atomik (optimistic lock)
  const { data: queue, error: qerr } = await admin.from('task_queue').select('*').eq('task_id', taskId).single();
  if (!queue) {
    const { error: qins } = await admin.from('task_queue').insert({ task_id: taskId, status: 'pending', attempts: 0 });
    if (qins) return { status: 'already_running', message: 'Task sedang diproses.' };
  }
  const currentAttempts = queue?.attempts ?? 0;
  const maxAttempts = queue?.max_attempts ?? 3;
  const claimable = !queue || ['pending', 'failed'].includes(queue.status);
  if (!claimable) return { status: 'already_running', message: `Task sedang berstatus ${queue?.status}.` };
  if (queue && new Date(queue.next_attempt_at).getTime() > Date.now()) {
    return { status: 'scheduled', message: `Retry berikutnya dijadwalkan ${queue.next_attempt_at}.` };
  }

  const claimed = await admin.from('task_queue')
    .update({ status: 'processing', attempts: currentAttempts + 1, locked_at: nowIso })
    .eq('task_id', taskId)
    .in('status', ['pending', 'failed'])
    .select()
    .single();
  if (!claimed.data) return { status: 'already_running', message: 'Antrian sudah diklaim proses lain.' };
  const attemptNo = currentAttempts + 1;

  // 2. Muat konfigurasi AI
  const { ai, instructions } = await getAIWithInstructions(admin, task.assigned_ai_id);
  if (ai.status !== 'active') {
    await admin.from('ai_tasks').update({ status: 'failed', error_message: `AI ${ai.employee_code} berstatus ${ai.status}.` }).eq('id', taskId);
    await admin.from('task_queue').update({ status: 'dead', last_error: 'AI tidak aktif' }).eq('task_id', taskId);
    return { status: 'failed', message: 'Karyawan AI tidak aktif.' };
  }

  const settings = await loadSettings(admin);
  const pricing: PricingMap | null = settings?.model_pricing ?? null;

  await admin.from('ai_tasks')
    .update({ status: 'in_progress', progress: 10, started_at: task.started_at ?? nowIso, error_message: null })
    .eq('id', taskId);
  await logTask(admin, taskId, 'info',
    `Eksekusi dimulai (percobaan ${attemptNo}/${maxAttempts}) — provider ${ai.provider}, model ${ai.model}.`);

  // 3. Panggil provider AI (fallback simulasi bila secret belum diatur)
  try {
    let res: AIResponse;
    let simulated = false;
    if (!providerKeyPresent(ai.provider)) {
      simulated = true;
      res = {
        text: simulateAIResult(ai, task),
        promptTokens: 0, completionTokens: 0,
        modelUsed: 'simulasi-template', durationMs: 0,
      };
    } else {
      res = await callAI({
        provider: ai.provider,
        model: ai.model,
        systemPrompt: buildSystemPrompt(ai, instructions),
        userPrompt: buildTaskPrompt(task.title, task.description, task.priority, task.deadline),
        temperature: Number(ai.temperature ?? 0.7),
        maxOutputTokens: ai.max_output_tokens ?? 4096,
        operation: 'task',
      });
    }

    const parsed = parseAIResult(res.text);
    const cost = estimateCost(res.modelUsed, res.promptTokens, res.completionTokens, pricing);

    // 4. Simpan hasil
    const finalStatus = task.requires_approval ? 'awaiting_review' : 'completed';
    const { error: upErr } = await admin.from('ai_tasks').update({
      status: finalStatus,
      progress: task.requires_approval ? 90 : 100,
      result: { summary: parsed.summary, content: parsed.content, format: 'markdown' },
      result_summary: parsed.summary,
      provider_used: simulated ? 'simulated' : ai.provider,
      model_used: res.modelUsed,
      tokens_prompt: res.promptTokens,
      tokens_completion: res.completionTokens,
      cost_usd: cost,
      duration_ms: res.durationMs,
      completed_at: task.requires_approval ? null : new Date().toISOString(),
      retry_count: attemptNo - 1,
    }).eq('id', taskId);
    if (upErr) throw new Error(`Gagal menyimpan hasil: ${upErr.message}`);

    // 5. Catat penggunaan token & biaya
    await admin.from('ai_usage_logs').insert({
      ai_employee_id: ai.id, task_id: taskId, conversation_id: task.conversation_id,
      provider: simulated ? 'simulated' : ai.provider, model: res.modelUsed, operation: 'task',
      prompt_tokens: res.promptTokens, completion_tokens: res.completionTokens,
      cost_usd: cost, duration_ms: res.durationMs, status: 'success',
    });

    if (simulated) {
      await logTask(admin, taskId, 'warning',
        'MODE SIMULASI: secret AI belum diatur — hasil berupa kerangka kerja standar. Atur GEMINI_API_KEY/OPENAI_API_KEY untuk hasil nyata.');
    }

    // 6. Persetujuan bila diperlukan
    if (task.requires_approval && !task.approval_id) {
      const risk = ['advertising_budget', 'marketplace_publishing', 'customer_refund'].includes(task.approval_type ?? '')
        ? 'high' : 'medium';
      const { data: appr, error: aerr } = await admin.from('approvals').insert({
        approval_type: task.approval_type ?? 'product_publishing',
        title: `Persetujuan: ${task.title}`,
        description: `Hasil pekerjaan ${task.task_number} menunggu persetujuan sebelum ditindaklanjuti.`,
        payload: { task_number: task.task_number, summary: parsed.summary },
        risk_level: risk,
        requested_by_ai_id: ai.id,
        requested_by_user_id: task.created_by,
        task_id: taskId,
        assigned_role: 'owner',
        status: 'pending',
      }).select().single();
      if (!aerr && appr) {
        await admin.from('ai_tasks').update({ approval_id: appr.id }).eq('id', taskId);
        await notifyRole(admin, 'owner', {
          title: 'Persetujuan Diperlukan',
          message: `${task.task_number} — ${task.title} menunggu keputusan Anda di Approval Center.`,
          type: 'approval',
          link: '#/approvals',
        });
        await logTask(admin, taskId, 'warning', `Approval ${appr.approval_number} dibuat (tipe ${appr.approval_type}, risiko ${risk}).`);
      }
    }

    // 7. Selesaikan antrian, log, notifikasi
    await admin.from('task_queue').update({ status: 'done', last_error: null, locked_at: null }).eq('task_id', taskId);
    await logTask(admin, taskId, 'success',
      `Selesai: ${res.promptTokens} prompt + ${res.completionTokens} completion token, biaya est. $${cost.toFixed(6)}, durasi ${(res.durationMs / 1000).toFixed(1)}s.`);
    await logActivity(admin, {
      actorType: 'ai', actorId: ai.id, actorName: `${ai.employee_code} ${ai.full_name}`,
      action: finalStatus === 'completed' ? 'TASK_COMPLETED' : 'TASK_AWAITING_APPROVAL',
      entityType: 'ai_tasks', entityId: taskId,
      description: `${task.task_number} — ${task.title}`,
      metadata: { model: res.modelUsed, tokens: res.promptTokens + res.completionTokens, costUsd: cost },
    });
    if (task.created_by) {
      await notifyUser(admin, task.created_by, {
        title: finalStatus === 'completed' ? 'Pekerjaan Selesai' : 'Hasil Menunggu Persetujuan',
        message: `${ai.employee_code} ${ai.full_name} menyelesaikan ${task.task_number}: ${parsed.summary.slice(0, 140)}`,
        type: finalStatus === 'completed' ? 'success' : 'approval',
        link: `#/tasks/${taskId}`,
      });
    }
    if (task.conversation_id) {
      await admin.from('messages').insert({
        conversation_id: task.conversation_id, sender_type: 'ai', ai_employee_id: ai.id,
        content: `Pekerjaan **${task.task_number}** selesai dikerjakan. ${task.requires_approval ? 'Hasil menunggu persetujuan di Approval Center.' : 'Hasil sudah dapat dilihat.'}`,
        task_id: taskId,
      });
    }
    return { status: finalStatus, message: 'Task berhasil dieksekusi.' };

  } catch (err: any) {
    // 8. Kegagalan: retry dengan backoff atau tandai gagal permanen
    const msg = String(err?.message ?? err).slice(0, 1000);
    const canRetry = attemptNo < maxAttempts;
    const backoffMinutes = Math.pow(2, attemptNo - 1); // 1, 2, 4, ... menit
    const nextAt = new Date(Date.now() + backoffMinutes * 60_000).toISOString();

    await admin.from('ai_usage_logs').insert({
      ai_employee_id: ai.id, task_id: taskId, conversation_id: task.conversation_id,
      provider: ai.provider, model: ai.model, operation: 'task',
      prompt_tokens: 0, completion_tokens: 0, cost_usd: 0, status: 'error', error_message: msg,
    });
    await admin.from('ai_tasks').update({
      status: 'queued', error_message: msg, retry_count: attemptNo - 1,
    }).eq('id', taskId);
    await admin.from('task_queue').update({
      status: 'failed', last_error: msg, next_attempt_at: nextAt, locked_at: null,
    }).eq('task_id', taskId);
    await logTask(admin, taskId, 'error',
      `Percobaan ${attemptNo} gagal: ${msg}${canRetry ? ` Retry ke-${attemptNo} dijadwalkan ${nextAt}.` : ' Batas percobaan tercapai.'}`);

    if (!canRetry) {
      await admin.from('ai_tasks').update({ status: 'failed', completed_at: null }).eq('id', taskId);
      await admin.from('task_queue').update({ status: 'dead' }).eq('task_id', taskId);
      await logActivity(admin, {
        actorType: 'system', actorName: 'Task Queue', action: 'TASK_FAILED',
        entityType: 'ai_tasks', entityId: taskId,
        description: `${task.task_number} gagal permanen setelah ${maxAttempts} percobaan`,
        metadata: { error: msg },
      });
      if (task.created_by) {
        await notifyUser(admin, task.created_by, {
          title: 'Pekerjaan Gagal',
          message: `${task.task_number} gagal dieksekusi: ${msg.slice(0, 140)}`,
          type: 'error', link: `#/tasks/${taskId}`,
        });
      }
    }
    return { status: canRetry ? 'retry_scheduled' : 'failed', message: msg };
  }
}


// GENORA DIGITAL — Edge Function: ai-chat
// Percakapan langsung CEO <-> AI Employee di backend (riwayat + usage dicatat).

Deno.serve(async (req: Request) => {
  const opt = handleOptions(req);
  if (opt) return opt;
  try {
    const admin = getAdmin();
    const ctx = await requireUser(admin, req, ['owner', 'admin', 'ops_manager', 'dept_manager']);

    const settings = await loadSettings(admin);
    if (!checkRateLimit(ctx.userId, numSetting(settings, 'rate_limit_per_minute', 20))) {
      return jsonError('Rate limit tercapai. Coba lagi beberapa saat lagi.', 429);
    }

    const body = await req.json().catch(() => ({}));
    const message = validateString(body.message, 'message', 1, 4000);
    const aiEmployeeId = typeof body.ai_employee_id === 'string' && body.ai_employee_id.length === 36
      ? body.ai_employee_id : null;
    let conversationId = typeof body.conversation_id === 'string' && body.conversation_id.length === 36
      ? body.conversation_id : null;

    // 1. Siapkan percakapan
    if (!conversationId) {
      const { data: conv, error } = await admin.from('conversations').insert({
        user_id: ctx.userId,
        title: message.slice(0, 60),
        ai_employee_id: aiEmployeeId,
        mode: 'chat',
      }).select().single();
      if (error) throw new Error(`Gagal membuat percakapan: ${error.message}`);
      conversationId = conv.id;
    }

    // 2. Pilih AI (default: AI001 Executive Assistant)
    let aiId = aiEmployeeId;
    if (!aiId) {
      const { data: def } = await admin.from('ai_employees')
        .select('id').eq('employee_code', 'AI001').single();
      aiId = def?.id ?? null;
    }
    if (!aiId) throw new Error('Karyawan AI default tidak ditemukan.');
    const { ai, instructions } = await getAIWithInstructions(admin, aiId);
    if (ai.status !== 'active') throw new Error(`AI ${ai.employee_code} sedang tidak aktif.`);

    // 3. Riwayat percakapan (12 pesan terakhir)
    const { data: historyRows } = await admin.from('messages')
      .select('sender_type, content')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(12);
    const history = (historyRows ?? [])
      .filter((m: any) => m.sender_type === 'user' || m.sender_type === 'ai')
      .reverse()
      .map((m: any) => ({ role: m.sender_type === 'user' ? 'user' as const : 'assistant' as const, content: m.content }));

    // 4. Simpan pesan user, panggil provider, simpan balasan
    await admin.from('messages').insert({ conversation_id: conversationId, sender_type: 'user', content: message });

    const res = await callAI({
      provider: ai.provider, model: ai.model,
      systemPrompt: buildSystemPrompt(ai, instructions),
      userPrompt: message,
      history,
      temperature: Number(ai.temperature ?? 0.7),
      maxOutputTokens: ai.max_output_tokens ?? 4096,
      operation: 'chat',
    });
    const cost = estimateCost(res.modelUsed, res.promptTokens, res.completionTokens, settings?.model_pricing ?? null);

    await admin.from('messages').insert({
      conversation_id: conversationId, sender_type: 'ai', ai_employee_id: ai.id, content: res.text,
    });
    await admin.from('ai_usage_logs').insert({
      ai_employee_id: ai.id, conversation_id: conversationId,
      provider: ai.provider, model: res.modelUsed, operation: 'chat',
      prompt_tokens: res.promptTokens, completion_tokens: res.completionTokens,
      cost_usd: cost, duration_ms: res.durationMs, status: 'success',
    });
    await admin.from('conversations').update({ updated_at: new Date().toISOString() }).eq('id', conversationId);
    await logActivity(admin, {
      actorType: 'human', actorId: ctx.userId, actorName: ctx.fullName, action: 'CHAT_SENT',
      entityType: 'conversations', entityId: conversationId,
      description: `Chat dengan ${ai.employee_code} ${ai.full_name}`,
    });

    return jsonOk({
      conversation_id: conversationId,
      reply: { content: res.text, ai_code: ai.employee_code, ai_name: ai.full_name, ai_id: ai.id },
      usage: { tokens: res.promptTokens + res.completionTokens, cost_usd: cost, duration_ms: res.durationMs },
    });
  } catch (err: any) {
    if (err instanceof AuthError) return jsonError(err.message, err.status);
    return jsonError(String(err?.message ?? err), 500);
  }
});
