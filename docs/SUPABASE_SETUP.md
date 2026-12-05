# Konfigurasi Supabase — GENORA DIGITAL

Supabase menyediakan seluruh backend: PostgreSQL + RLS, Authentication, Storage, dan runtime Edge Functions.

## 1. Buat Proyek

1. [supabase.com](https://supabase.com) → **New project**.
2. Nama: `genora-digital` · Database password: simpan aman · Region: **Singapore** (dekat Indonesia).
3. Salin **Project URL** & **anon public key** (Project Settings → API).

## 2. Jalankan Migration (wajib, berurutan)

Dashboard → **SQL Editor** → *New query* → paste isi file → **Run**:

| Urutan | File | Isi |
| --- | --- | --- |
| 1 | `supabase/migrations/001_initial_schema.sql` | 18 tabel, enum, FK, index, constraint, trigger nomor dokumen, trigger profil baru (user pertama = owner) |
| 2 | `supabase/migrations/002_rls_security.sql` | RLS semua tabel, helper security, audit trigger, view `v_ai_performance`, RPC `rpc_dashboard_stats`, storage bucket |
| 3 | `supabase/migrations/003_seed_data.sql` | 7 departemen, 5 posisi, 15 karyawan AI lengkap, 15 instruksi, pengaturan sistem |
| 4 | `supabase/migrations/004_queue_cron_optional.sql` | Template pg_cron (baca langkah 6) |
| 5 | `supabase/migrations/005_company_autopilot.sql` | **Company Autopilot**: tabel `task_routines` (15 kewajiban rutin pegawai AI), `company_reports` (briefing harian CEO), `automation_runs` (heartbeat), RPC `rpc_autopilot_tick` + `rpc_automation_status`, RLS + audit tabel baru |
| 6 | `supabase/migrations/006_business_pipeline.sql` | **Business Pipeline**: tabel `sales_orders` (pemesanan), `order_stages` (9 tahap produksi), `products` (katalog), engine otomatis (trigger + `rpc_pipeline_tick` + `rpc_pipeline_status` + `rpc_order_cancel`), 1 pesanan demo, RLS + audit |
| 7 | `supabase/migrations/007_server_cron.sql` | **Cron server-side 24/7**: aktifkan `pg_cron` + `pg_net` (graceful bila tidak tersedia), job `genora-autopilot` tiap 5 menit, service key aman di Vault (`fn_setup_autopilot_secret`), diagnosa `fn_server_cron_status()` |
| 8 | `supabase/migrations/008_approval_revision.sql` | **Minta Revisi**: enum `approval_status` + `revision_requested`, RPC `rpc_request_revision` (task revisi berantai dari gerbang approval / task CEO), `rpc_pipeline_tick` revisi-aware (gerbang baru memuat riwayat revisi) |

`002`, `003`, `005`, `006`, `007`, dan `008` **idempoten** (drop-if-exists / `on conflict do nothing`) — aman dijalankan ulang
bila ada yang gagal di tengah. `001` hanya untuk instalasi baru (tipe & tabel tidak boleh dibuat ulang).

> **Otomasi perusahaan:** setelah migration `005` + `006` + `007` dan Edge Function `autopilot` dideploy,
> sistem berjalan otomatis (rutinitas 15 AI, eksekusi antrian, eskalasi persetujuan,
> briefing harian CEO, serta pipeline bisnis pemesanan → produksi → QA → persetujuan →
> publikasi → pemasaran → serah terima). Migration `007` menambahkan cron server-side
> sehingga perusahaan tetap berdetak 24/7 tanpa browser. Migration `008` menambahkan pilihan
> **Minta Revisi** di gerbang persetujuan (pekerjaan kembali ke pegawai AI dengan catatan CEO,
> tanpa membatalkan pesanan). Panduan lengkap: [docs/AUTOMATION.md](AUTOMATION.md).

> **Catatan perbaikan 42703:** fungsi audit trigger versi lama merujuk `new.job_title` secara
> langsung dan gagal dengan error `record "new" has no field "job_title"` saat seed dijalankan.
> Versi terbaru 002 sudah diperbaiki (generic `to_jsonb`). Untuk database yang sudah terlanjur
> memakai versi lama: jalankan `supabase/FIX_hotfix_error_42703.sql`, lalu jalankan ulang `003`.

### Verifikasi hasil

```sql
select count(*) from public.ai_employees;      -- 15
select count(*) from public.departments;       -- 7
select count(*) from public.app_settings;      -- 7
select count(*) from public.task_routines;     -- 15 (Company Autopilot)
select count(*) from public.sales_orders;      -- 1 (pesanan demo Business Pipeline)
select count(*) from public.order_stages;      -- 9 (tahap pesanan demo)
select employee_code, full_name, provider, model, status from public.ai_employees order by employee_code;
```

## 3. Konfigurasi Authentication

Dashboard → **Authentication → Providers → Email**:

- **Enable provider**: aktif.
- **Confirm email**:
  - *Development*: matikan (daftar langsung terkonfirmasi).
  - *Produksi*: aktifkan, dan sesuaikan **Site URL** di *Authentication → URL Configuration* ke domain Vercel Anda.
- **Minimum password length**: 6.

### Menonaktifkan pendaftaran terbuka (opsional, produksi ketat)

Bila hanya CEO yang boleh punya akun: matikan **Enable sign-ups**, lalu buat akun via
*Authentication → Users → Add user*. Trigger profil tetap berjalan; akun pertama menjadi owner.

### Cara kerja "user pertama = Owner"

Trigger `on_auth_user_created` (migration 001, fungsi `fn_handle_new_user`) memeriksa tabel `profiles`:
bila masih kosong → role `owner`, selain itu → `viewer`. Role berikutnya hanya dapat diubah oleh
Owner/Admin dari **System Settings → Pengguna** atau SQL (RLS menegakkan ini).

## 4. Storage

Migration 002 membuat bucket privat **`genora-assets`** (2 MB, gambar) beserta policy:
- `select` → semua user terautentikasi
- `insert/update/delete` → Owner/Admin/Operations Manager

Tidak ada konfigurasi tambahan yang wajib.

## 5. Edge Functions

Deploy semua fungsi (dari root proyek):

```bash
supabase login
supabase link --project-ref <PROJECT_REF>     # lihat Settings → General
supabase functions deploy ai-orchestrator
supabase functions deploy ai-execute
supabase functions deploy ai-chat
supabase functions deploy ai-collab-run
supabase functions deploy process-queue
supabase functions deploy health
```

**Secrets** (Dashboard → Edge Functions → Secrets, atau CLI):

```bash
supabase secrets set GEMINI_API_KEY=xxx OPENAI_API_KEY=xxx
```

Runtime otomatis menyuntikkan `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` — kedua nilai ini
tidak perlu (dan tidak boleh) Anda set manual. Secret `service_role` tidak pernah keluar dari backend.

Verifikasi: `curl https://<PROJECT_REF>.supabase.co/functions/v1/health` →
`{"ok":true,"data":{"providers":{"gemini":true,"openai":true},...}}`

## 6. Retry Otomatis Queue (pg_cron — opsional namun disarankan)

Migration 004 adalah template. Aktifkan dengan:

1. Ganti `<PROJECT_REF>` dan `<ANON_KEY>` di dalam file.
2. Hilangkan komentar blok SQL, jalankan.
3. Verifikasi: `select * from cron.job;` dan `select * from cron.job_run_details order by start_time desc limit 5;`

Hasilnya: setiap menit Supabase memanggil `process-queue` sehingga task yang gagal provider
diretry otomatis (backoff 1 → 2 → 4 menit) tanpa intervensi.

## 7. Model Keamanan RLS (ringkas)

| Peran | Akses |
| --- | --- |
| `owner` / `admin` | Semua tabel; satu-satunya yang bisa memutuskan approval & mengubah role |
| `ops_manager` | Kelola AI, task, instruksi; lihat usage; tidak memutuskan approval |
| `dept_manager` | Kelola AI & task **departemennya** (`fn_manages_ai`), instruksi; chat & kolaborasi |
| `viewer` | Baca dashboard, organisasi, AI, task; tanpa tulis |

Fungsi helper `fn_my_role() / fn_is_exec() / fn_is_ops() / fn_is_manager() / fn_manages_ai()`
adalah *security definer* agar policy tidak rekursif. View `v_ai_performance` memakai
`security_invoker = true` sehingga tetap menghormati RLS.

Tabel khusus backend (tulis saja oleh service role, tanpa policy untuk user biasa):
`ai_task_logs` (tulis), `task_queue`, `ai_usage_logs`, `activity_logs`, `notifications` (tulis),
`ai_collaboration_messages` / `participants` (tulis).

### Uji cepat RLS

Login sebagai viewer lalu di Console browser:

```js
const { sb } = window // tidak terekspos? gunakan halaman: buka Activity Logs -> akan 403
```

Lebih objektif: SQL Editor → *Run as authenticated* (atau tes via UI): viewer yang membuka
**AI Usage Monitoring / Activity Logs** akan melihat pesan akses terbatas, dan seluruh
`update` pada `ai_tasks` untuk viewer ditolak oleh RLS (cek di Network tab: error 403/row-level security).

## 8. Backup & Operasional

- **Backups**: tersedia di plan berbayar; untuk free tier export manual:
  `supabase db dump --file backup.sql` (CLI).
- **Logs Edge Functions**: Dashboard → Edge Functions → Logs (berguna saat debugging provider).
- **Database LSP / Advisors**: aktifkan *Security Advisor* untuk audit policy berkala.
