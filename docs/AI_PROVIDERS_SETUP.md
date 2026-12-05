# Konfigurasi AI Provider — Gemini & OpenAI

GENORA DIGITAL memanggil AI **hanya dari backend** (Supabase Edge Functions). API key tidak pernah
berada di frontend, tidak masuk Git, dan tidak dikirim ke browser.

## 1. Google Gemini (Google AI Studio)

1. Buka [aistudio.google.com](https://aistudio.google.com) → login akun Google.
2. **Get API key → Create API key** → pilih/buat project → salin key (format `AIza...`).
3. Free tier tersedia dengan quota per menit/hari — cukup untuk evaluasi.

Set secret:

```bash
supabase secrets set GEMINI_API_KEY=AIza...
```

atau Dashboard → Edge Functions → Secrets → `GEMINI_API_KEY`.

**Endpoint yang dipakai aplikasi:**
```
POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
```
Edge Function `_shared/providers.ts` (`callGemini`) mengirim `systemInstruction`, `contents`,
`generationConfig.temperature/maxOutputTokens` dan membaca `usageMetadata` untuk pencatatan token.

## 2. OpenAI

1. Buka [platform.openai.com](https://platform.openai.com) → **API keys → Create new secret key**.
2. Pastikan billing aktif (prepaid credit) — OpenAI tidak punya free tier permanen.
3. Salin key (format `sk-...`).

Set secret:

```bash
supabase secrets set OPENAI_API_KEY=sk-...
```

**Endpoint yang dipakai aplikasi:**
```
POST https://api.openai.com/v1/chat/completions
```
Edge Function `callOpenAI` mengirim `messages` (system + history + user), `temperature`,
`max_tokens` dan membaca `usage.prompt_tokens/completion_tokens`.

## 3. Model Default & Pemilihan

Seed `app_settings` (dapat diubah dari **System Settings → Preferensi Sistem**):

| Setting | Default | Keterangan |
| --- | --- | --- |
| `default_provider` | `gemini` | Provider untuk AI baru & orchestrator |
| `default_models.gemini` | `gemini-2.5-flash` | Cepat & murah untuk mayoritas tugas |
| `default_models.openai` | `gpt-4o-mini` | Alternatif murah OpenAI |
| `orchestrator_model` | `gemini-2.5-flash` | Routing perintah CEO (butuh JSON presisi, temperature 0.1) |

Rekomendasi per karakter AI (bisa diubah per AI di **AI Employee Management**):

| Kebutuhan | Gemini | OpenAI |
| --- | --- | --- |
| Tugas rutin, riset, konten | `gemini-2.5-flash` | `gpt-4.1-mini` |
| Analisis dalam / strategi berat | `gemini-2.5-pro` | `gpt-4.1` |
| Kode (AI008) | — | `gpt-4o-mini` / `gpt-4.1` |
| Routing orchestrator | `gemini-2.5-flash` | — |

> Model mana pun yang Anda isi akan diteruskan apa adanya ke provider — pastikan nama model valid
> dan tersedia untuk API key Anda. Daftar model: `docs` resmi Google/OpenAI, atau uji dengan
> `curl` cepat sebelum mengisi profil AI.

## 4. Tabel Estimasi Harga (USD per 1 juta token)

Tersimpan di `app_settings.key = 'model_pricing'` (bisa diedit dari UI Preferensi Sistem bila
harga provider berubah). Digunakan Edge Function untuk menghitung `cost_usd` pada `ai_usage_logs`.

| Model | Input | Output |
| --- | --- | --- |
| gemini-2.5-flash | 0.30 | 2.50 |
| gemini-2.5-pro | 1.25 | 10.00 |
| gpt-4o-mini | 0.15 | 0.60 |
| gpt-4o | 2.50 | 10.00 |
| gpt-4.1 | 2.00 | 8.00 |
| gpt-4.1-mini | 0.40 | 1.60 |
| gpt-4.1-nano | 0.10 | 0.40 |
| default (fallback) | 0.50 | 1.50 |

Angka ini adalah **estimasi**; selalu cek halaman pricing resmi provider untuk angka terkini.

Rumus: `cost = prompt_tokens/1jt × harga_input + completion_tokens/1jt × harga_output`.

## 5. Rate Limiting & Keandalan

- **Rate limit per pengguna**: `rate_limit_per_minute` (default 20 panggilan AI/menit) — ditegakkan
  di Edge Functions (`checkRateLimit`) sebelum pemanggilan provider.
- **Retry transport**: `fetchWithRetry` mengulang otomatis bila provider memberi `429/5xx` (2 percobaan, backoff).
- **Retry task**: kegagalan eksekusi → `task_queue` kembali `failed` dengan
  `next_attempt_at = now + 2^(attempt-1) menit`, maksimum `max_queue_attempts` (3).
  Proses otomatis via `process-queue` + pg_cron, atau manual via tombol **Coba Lagi**.

## 6. Verifikasi Konfigurasi

1. **System Settings → Status Konfigurasi** → badge hijau untuk provider yang key-nya tersedia.
2. Jalankan task kecil dari AI Workspace → lihat **AI Usage Monitoring**:
   harus muncul baris log dengan token > 0.
3. Logs Edge Functions (Dashboard) menampilkan detail error bila ada.

## 7. Rotasi & Keamanan Key

- Simpan key hanya di Supabase secrets — **jangan** di kode, `.env` repo, atau frontend.
- Rotasi berkala: buat key baru → `supabase secrets set` → hapus key lama di provider.
- Bila key bocor: cabut di provider dashboard, buat baru, set ulang secret (tanpa deploy ulang).
