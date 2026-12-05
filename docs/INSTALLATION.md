# Panduan Instalasi — GENORA DIGITAL

Panduan ini menjalankan aplikasi dari nol di komputer lokal. Untuk deployment produksi, lanjut ke [DEPLOYMENT.md](DEPLOYMENT.md).

## Prasyarat

| Alat | Kebutuhan | Catatan |
| --- | --- | --- |
| Browser modern | Chrome / Edge / Firefox / Safari terbaru | ES6 modules, WebSocket |
| Akun Supabase | Gratis (free tier cukup) | supabase.com |
| API key AI | Gemini (gratis) dan/atau OpenAI | Lihat [AI_PROVIDERS_SETUP.md](AI_PROVIDERS_SETUP.md) |
| Node.js ≥ 18 | Opsional — hanya untuk Supabase CLI | Frontend tidak butuh build step |
| Supabase CLI | Opsional, untuk deploy Edge Functions via terminal | `npm i -g supabase` atau brew |
| Static server lokal | Python / `npx serve` / Live Server | Untuk menjalankan tanpa deploy |

## Langkah 1 — Salin Proyek

```bash
# dari hasil unduhan/clone
cd genora-digital
```

Struktur sudah lengkap: frontend statis + SQL migration + Edge Functions + dokumentasi.

## Langkah 2 — Siapkan Proyek Supabase

1. Buka [supabase.com](https://supabase.com) → **New project**.
2. Isi nama (mis. `genora-digital`), password database, region terdekat (Singapore).
3. Tunggu provisioning ± 2 menit.

Detail lengkap (migrasi SQL, auth, storage): [SUPABASE_SETUP.md](SUPABASE_SETUP.md).

## Langkah 3 — Jalankan Migration Database

Buka **Supabase Dashboard → SQL Editor** dan jalankan **berurutan**:

1. `supabase/migrations/001_initial_schema.sql`
2. `supabase/migrations/002_rls_security.sql`
3. `supabase/migrations/003_seed_data.sql`
4. `supabase/migrations/004_queue_cron_optional.sql` *(opsional — baca komentar di dalamnya)*

Verifikasi akhir seed: query verifikasi di bagian bawah 003 harus menampilkan
`Departments 7 · Positions 5 · AI Employees 15 · AI Instructions 15 · App Settings 7`.

## Langkah 4 — Konfigurasi Kredensial Frontend

Buka **Project Settings → API** di Supabase, salin:

- **Project URL** → bentuk `https://xxxxx.supabase.co`
- **anon public** key (bukan service_role!)

Masukkan kredensial dengan salah satu cara berikut (urutan prioritas):

**Cara 1 — Form di aplikasi (PALING MUDAH, tanpa edit file):**
buka `index.html` → layar **Selesaikan Konfigurasi** → isi form → *Simpan & Hubungkan*.
Kredensial tersimpan aman di browser (localStorage).

**Cara 2 — File `js/config.user.js`:**

```js
window.GENORA_CONFIG = {
  SUPABASE_URL: 'https://xxxxx.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIs...',
};
```

**Cara 3 — Nilai fallback di `js/config.js`** (untuk deploy; bila diubah, jalankan ulang
`python3 scripts/build_bundle.py` agar bundle ikut terbarui).

> Sampai salah satu cara diisi, aplikasi menampilkan **layar konfigurasi** berisi form yang sama.

## Langkah 5 — Set Secrets AI di Backend

Pilih salah satu cara:

**Cara A — Dashboard (paling cepat):**
Supabase Dashboard → **Edge Functions → Secrets** (atau Project Settings → Edge Functions) → tambah secret:
- `GEMINI_API_KEY` = key dari Google AI Studio
- `OPENAI_API_KEY` = key dari OpenAI Platform

**Cara B — CLI:**
```bash
supabase login
supabase link --project-ref <PROJECT_REF>
supabase secrets set GEMINI_API_KEY=xxx OPENAI_API_KEY=xxx
```

> Edge Functions akan otomatis membaca `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` di runtime; Anda hanya perlu menambahkan dua secret di atas.

## Langkah 6 — Deploy Edge Functions

> **PENTING — kenapa "Module not found .../shared/cors.ts" muncul:** editor Dashboard
> Supabase hanya mem-bundle **satu file** (`index.ts`) per fungsi. Fungsi di folder
> `supabase/functions/` meng-import modul bersama `../_shared/*.ts`, sehingga paste
> file `index.ts` saja PASTI gagal saat di-deploy dari Dashboard.
>
> Karena itu tersedia dua cara yang benar:

**Cara A — Dashboard, pakai versi STANDALONE (paling cepat, tanpa instalasi):**

Folder `supabase/functions-standalone/` berisi setiap fungsi sebagai **SATU FILE**
(modul `_shared` sudah digabung ke dalamnya — tanpa import relatif):

1. Dashboard Supabase → **Edge Functions → Create a new function** (atau pilih fungsi yang sudah ada).
2. Nama fungsi **harus sama persis** dengan nama file: `health`, `process-queue`, `ai-execute`,
   `ai-orchestrator`, `ai-chat`, `ai-collab-run`.
3. Hapus isi editor, paste **seluruh isi** `supabase/functions-standalone/<nama>.ts` → **Save & Deploy**.
4. Ulangi untuk keenam fungsi.

| Fungsi | File yang di-paste |
| --- | --- |
| `ai-orchestrator` | `functions-standalone/ai-orchestrator.ts` |
| `ai-execute` | `functions-standalone/ai-execute.ts` |
| `ai-chat` | `functions-standalone/ai-chat.ts` |
| `ai-collab-run` | `functions-standalone/ai-collab-run.ts` |
| `process-queue` | `functions-standalone/process-queue.ts` |
| `health` | `functions-standalone/health.ts` |

**Cara B — CLI (direkomendasikan untuk pengembangan berkelanjutan):**
CLI meng-bundle seluruh folder `supabase/functions/` **beserta `_shared/`**, jadi struktur
multi-file asli tetap dipakai:

```bash
npm i -g supabase          # sekali saja
supabase login
supabase link --project-ref <PROJECT_REF>
supabase functions deploy ai-orchestrator
supabase functions deploy ai-execute
supabase functions deploy ai-chat
supabase functions deploy ai-collab-run
supabase functions deploy process-queue
supabase functions deploy health
```

> Jangan mengubah isi file di `functions-standalone/` secara manual saat masih mengembangkan
> di lokal — ubah `supabase/functions/` + `_shared/`, lalu regenerasi standalone dengan
> `python3 scripts/build_standalone_functions.py` (bila tersedia) atau deploy via CLI.

## Langkah 7 — Jalankan Frontend

**Cara cepat — klik dua kali `index.html`.** Seluruh aplikasi sudah di-bundle menjadi
satu file (`js/genora-bundle.js`) sehingga aman dibuka langsung lewat protokol
`file://` tanpa server. Cocok untuk pemakaian harian.

**Cara produksi/development — static server:**

```bash
# Python
python3 -m http.server 8080
# atau
npx serve .
```

Buka `http://localhost:8080` (atau deploy ke Vercel — lihat docs/DEPLOYMENT.md).

> Catatan: bila Anda mengubah kode di `js/`, jalankan ulang
> `python3 scripts/build_bundle.py` untuk membangun ulang bundle. Versi modul ES
> tetap bisa dipakai lewat static server — `js/` adalah sumber tunggal kode.
>
> Anti-cache otomatis: setiap build, bundler menghitung hash konten bundle dan
> memperbarui tag `<script src="js/genora-bundle.js?v=XXXXXXXX">` di index.html.
> Saat konten berubah, URL-nya ikut berubah sehingga browser dan CDN (GitHub
> Pages / Vercel) selalu mengambil bundle terbaru — pengguna tidak perlu
> membersihkan cache secara manual.

## Langkah 8 — Akun Pertama (Owner/CEO)

1. Klik tab **Daftar** → isi nama, email, kata sandi.
2. Trigger database otomatis menetapkan akun pertama sebagai **owner** (pengguna berikutnya menjadi `viewer`).
3. Masuk → Anda diarahkan ke **Executive Dashboard**.
4. Untuk memberi role lain: **System Settings → Pengguna** (khusus Owner/Admin).

> Bila Anda perlu menaikkan role secara manual: SQL Editor → `update public.profiles set role='owner' where email='email-anda';`

## Langkah 9 — Uji Alur AI

1. **AI Workspace** → mode *Delegasikan sebagai Task* → ketik:
   *"AI Market Researcher, lakukan riset produk digital yang potensial untuk pasar Indonesia."*
2. Task dibuat → orchestrator memilih AI003 → backend mengeksekusi → hasil muncul dengan kartu status.
3. Cek **AI Task Management** → detail task: hasil Markdown, timeline log, token, biaya.
4. Cek **AI Usage Monitoring** → token & biaya tercatat.
5. Cek **Activity Logs** → audit trail tercatat.

## Pemecahan Masalah Cepat

| Gejala | Penyebab & Solusi |
| --- | --- |
| Layar "Selesaikan Konfigurasi" terus muncul | Kredensial belum diisi — pakai **form di layar itu** (tersimpan di browser), atau isi `js/config.user.js`; periksa format URL & key |
| Login gagal "Email not confirmed" | Nonaktifkan konfirmasi email: Supabase → Authentication → Providers → Email → hilangkan centang *Confirm email* (untuk development) |
| Task stuck di *Dalam Antrian* | Secret provider belum diset / Edge Function belum dideploy — cek **System Settings → Status Konfigurasi** |
| "GEMINI_API_KEY belum diatur" | Set secret lalu deploy ulang functions yang memakainya |
| Dashboard kosong/error RLS | Migration 002 belum dijalankan penuh — jalankan ulang dan cek pesan error SQL |
| "Could not embed because more than one relationship was found" (PGRST201) | Pakai bundle **versi terbaru** — semua query embed ambigu kini memakai hint nama constraint (`ai_employees_department_id_fkey`, `fk_approvals_task`). Jika masih muncul, jalankan `supabase/FIX_ambiguous_embed.sql` di SQL Editor untuk memeriksa nama FK & memuat ulang cache skema |
| Tombol aksi mati (abu-abu) | Role Anda read-only (viewer/dept_manager) — minta Owner menaikkan role |
| Retry tidak jalan otomatis | Aktifkan pg_cron (migration 004) atau jalankan manual dari halaman Task |

## Berikutnya

- Deploy ke internet: [DEPLOYMENT.md](DEPLOYMENT.md)
- Memahami arsitektur & keamanan: [ARCHITECTURE.md](ARCHITECTURE.md)
