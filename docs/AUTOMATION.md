# GENORA DIGITAL — Company Autopilot (Otomasi Perusahaan)

> Fitur ini membuat GENORA DIGITAL benar-benar berperilaku seperti perusahaan
> sungguhan: **15 karyawan AI memiliki kewajiban rutin resmi**, pekerjaan
> berjalan otomatis tanpa perintah manual, persetujuan tertunda dieskalasi
> sendiri, dan CEO menerima **Briefing Harian** yang disusun AI001 dari data
> aktual database.

---

## 1. Apa yang berjalan otomatis?

| Otomasi | Penanggung jawab | Frekuensi | Mekanisme |
| --- | --- | --- | --- |
| Spawn kewajiban rutin 15 pegawai AI | Company Autopilot | Setiap detak (rutinitas 24–72 jam per AI) | `rpc_autopilot_tick()` → tabel `task_routines` |
| Eksekusi task di antrian (termasuk hasil AI, approval, notifikasi) | Task Queue Worker | Setiap detak (maks 3 task) | Edge Function `autopilot` → `executeTask()` |
| Retry task gagal (exponential backoff 1/2/4 menit) | Task Queue | Otomatis | kolom `next_attempt_at` |
| Bukka kunci antrian macet (>10 menit `processing`) | Company Autopilot | Setiap detak | self-healing SQL |
| Eskalasi persetujuan tertunda >24 jam ke CEO (maks 3x) | Company Autopilot | Setiap detak | update payload + notifikasi owner |
| Briefing Harian CEO (Markdown, data aktual) | AI001 Nara Ayudya | 1x per hari (idempoten) | Edge Function `autopilot` → `company_reports` |
| Audit trail semua perubahan | Database trigger | Setiap perubahan | `fn_audit_log()` |
| Pemantauan realtime UI | Frontend loop | 60 detik (selama aplikasi terbuka) | `js/core/automation.js` |

## 2. Komponen

### a. Migration `005_company_autopilot.sql`
- **`task_routines`** — kewajiban rutin resmi tiap AI Employee. Seed berisi
  15 rutinitas (AI001–AI015), masing-masing sesuai perannya, contoh:
  - AI001 *Detak Harian: Rangkum Agenda & Prioritas CEO* (24 jam)
  - AI009 *Audit Mutu Output AI Harian* (24 jam)
  - AI015 *Rekap Keuangan & Biaya Operasional AI* (72 jam)
- **`company_reports`** — Briefing Harian CEO + rekap (unik per tanggal).
- **`automation_runs`** — heartbeat/detak jantung otomasi (audit).
- **`ai_tasks.source`** — penanda asal pekerjaan: `command` (perintah CEO) atau
  `routine` (autopilot) — tampil sebagai badge "Rutin" di modul Task.
- **RPC `rpc_autopilot_tick(p_triggered_by)`** — satu detak perusahaan:
  spawn (maks 5 per detak, `FOR UPDATE SKIP LOCKED`), eskalasi, self-healing,
  catat run. Dilindungi **advisory lock** (siklus ganda otomatis di-skip) dan
  ditolak untuk role `viewer`.
- **RPC `rpc_automation_status()`** — status untuk Dashboard.
- RLS penuh: rutinitas terbaca semua pengguna (tulis hanya Owner/Admin),
  briefing terbaca semua, heartbeat hanya Owner/Admin.

### b. Edge Function `supabase/functions/autopilot/`
Satu endpoint yang menjalankan seluruh siklus:
1. `rpc_autopilot_tick` (SQL)
2. Proses antrian eksekusi task (maks 3, memanggil provider AI di backend)
3. Briefing Harian CEO via AI001 — hanya jika belum ada hari ini; statistik
   diambil 100% dari database (task, approval, token, biaya, pegawai teraktif)
4. Finalisasi `automation_runs`

Autentikasi: **anon key** (pemanggil cron) **atau JWT** pengguna dengan role
`owner/admin/ops_manager/dept_manager`. Viewer → 401.

### c. Frontend `js/core/automation.js`
- Loop 60 detik adalah **detak CADANGAN**: bila cron server-side aktif
  (`automation_runs` terakhir berasal dari `cron` dalam 6 menit terakhir), loop
  browser menahan diri — tidak pernah ada eksekusi ganda. Tanpa cron server,
  loop ini tetap memicu `autopilot` selama aplikasi terbuka (pause saat tab
  tidak aktif). Toggle disimpan di `localStorage` (default **AKTIF**).
- Hanya role operasional yang memicu; Viewer melihat status di Dashboard.
- Tombol **Jalankan Sekarang** di Dashboard memicu siklus manual.

### d. Widget Dashboard
- **Pusat Otomasi** — status aktif/nonaktif, antrian menunggu, rutinitas jatuh
  tempo/aktif, total tugas rutin, detak terakhir, eskalasi, tombol kontrol.
- **Briefing Harian CEO** — isi briefing terakhir (Markdown) + chip statistik.
- **Pipeline Perusahaan** — pesanan aktif, gerbang persetujuan, produk terbit,
  tahap yang sedang berjalan, 6 pesanan terbaru (klik untuk detail).

## 3. Cara mengaktifkan (urutan wajib)

```text
1. SQL Editor Supabase  -> jalankan migrations/005_company_autopilot.sql
                          lalu migrations/006_business_pipeline.sql
                          lalu migrations/007_server_cron.sql
                          (semuanya idempoten — aman jika sudah pernah dijalankan)
2. Deploy Edge Function -> supabase functions deploy autopilot
                          ATAU paste functions-standalone/autopilot.ts
                          ke editor Dashboard (Edge Functions > autopilot)
   Catatan: versi autopilot terbaru juga menerima service_role key agar
   cron server-side (migration 007) bisa memanggilnya secara aman.
3. (Disarankan produksi) -> aktifkan cron server-side 24/7, lihat bagian 5
   Opsi A: isi autopilot_function_url + fn_setup_autopilot_secret.
4. Selesai.             -> buka aplikasi, login sebagai Owner:
                          widget "Pusat Otomasi" langsung menunjukkan
                          AUTOPILOT AKTIF dan mulai memicu siklus tiap 60 detik;
                          pesanan demo langsung diproses dari riset pasar
                          hingga menunggu persetujuan publikasi Anda.
```

Tidak ada langkah konfigurasi tambahan; secret AI (`GEMINI_API_KEY` /
`OPENAI_API_KEY`) dibutuhkan agar eksekusi task & briefing menggunakan
**model bahasa nyata**. Tanpa keduanya, sistem **tetap berjalan penuh**
secara otomatis: setiap pegawai menghasilkan kerangka kerja deterministik
sesuai perannya (jelas ditandai **MODE SIMULASI** di hasil & log), sehingga
seluruh alur perusahaan dapat diuji sejak hari pertama. Begitu API key
diatur, semua eksekusi otomatis menjadi hasil AI nyata tanpa perubahan kode.

## 4. BUSINESS PIPELINE — dari pemesanan hingga pemasaran (migration 006)

Perusahaan kini berjalan seperti bisnis sungguhan, **end-to-end otomatis**:

```text
Pemesanan → Riset Pasar → Blueprint → Produksi Konten → Desain Visual
→ Pemeriksaan Mutu → [Persetujuan CEO] → Publikasi → Pemasaran
→ Serah Terima → Selesai
```

| Tahap | Pegawai AI | Catatan |
| --- | --- | --- |
| 1. Riset Pasar | AI003 Market Researcher | Validasi brief + rekomendasi go/adjust/no-go |
| 2. Blueprint Produk | AI004 Product Manager | Struktur produk siap dieksekusi |
| 3. Produksi Konten | AI006 (e-book) / AI005 (konten/kursus) / AI007 (desain/template) | Menyesuaikan tipe produk |
| 4. Desain Visual | AI007 Graphic Designer | Spesifikasi aset + cover |
| 5. Pemeriksaan Mutu | AI009 Quality Controller | Skor mutu + temuan |
| 6. Persetujuan CEO | — (Approval Center) | Setuju → lanjut; **Minta Revisi** → kembali ke pegawai AI; Tolak → pesanan dibatalkan rapi |
| 7. Publikasi | AI013 Sales Manager | Listing marketplace; produk masuk katalog |
| 8. Pemasaran | AI010 SEO + AI011 Marketer + AI012 Social Media | 3 pekerjaan paralel |
| 9. Serah Terima | AI014 Customer Service | Pesanan selesai end-to-end |

**Cara kerja otomatisnya (semua di database, tanpa klik manual):**
1. Pesanan masuk (Owner/Admin/Ops Manager via modul **Order & Production
   Pipeline**, atau pesanan demo bawaan) → trigger membuat 9 tahap +
   notifikasi CEO.
2. Setiap siklus autopilot, `rpc_pipeline_tick()` menyiapkan tahap berikutnya:
   pekerjaan dibuat untuk pegawai AI yang **tepat perannya**, dengan
   **hasil tahap sebelumnya dilampirkan sebagai konteks** (kerja berantai
   antar pegawai — seperti perusahaan nyata).
3. Task selesai dieksekusi → trigger menandai tahap done → status pesanan
   maju otomatis (`received → in_production → in_qa → awaiting_approval →
   in_launch → in_marketing → fulfillment → completed`).
4. Gerbang persetujuan: usulan publikasi dibuat otomatis di Approval Center.
   **Setuju** → produk lahir ke katalog (`products`, status `in_launch` →
   `published` setelah tahap publikasi). **Tolak** → pesanan dibatalkan
   rapi (tahap dilewati, pekerjaan terbuka dibatalkan) + notifikasi.
5. Self-healing: tahap yang gagal dipulihkan otomatis (maks 2x per tahap),
   pekerjaan gagal permanen dijadwalkan ulang.

### 4.1 MINTA REVISI — pilihan ketiga di gerbang persetujuan (migration 008)

Selain Setujui/Tolak, CEO dapat menekan **Minta Revisi** dan menuliskan
catatan perbaikan. Pekerjaan kembali ke pegawai AI — **pesanan tidak
dibatalkan** — dan gerbang persetujuan terbuka kembali otomatis setelah
revisi selesai:

```text
[Persetujuan CEO] --Minta Revisi + catatan--> task revisi (rute otomatis
menurut kata kunci catatan) --> audit mutu ulang --> [Persetujuan BARU]
```

- **Gerbang pipeline** (tahap 6): gerbang lama ditutup (`revision_requested`),
  tahap Pemeriksaan Mutu (tahap 5) dibuka kembali, dan task revisi dibuat
  di tahap tersebut — pipeline menunggu pekerjaan revisi selesai. Rute
  pegawai dipilih otomatis dari isi catatan: desain/cover → AI007, SEO →
  AI010, medsos → AI012, kampanye → AI011, harga/listing → AI013,
  keuangan → AI015, konten/bab → AI006/AI005 (mengikuti tipe produk).
- **Usulan task perintah CEO**: task dikembalikan ke antrian ke pegawai
  yang sama dengan instruksi revisi ditambahkan pada deskripsi; approval
  baru dibuat otomatis setelah eksekusi ulang.
- Gerbang baru menyebutkan **revisi ke-N + catatan terakhir CEO** pada
  deskripsi dan payload — sehingga CEO tinggal memverifikasi catatannya
  sudah dipenuhi. Riwayat revisi juga tercatat di catatan pesanan dan
  audit trail (`APPROVAL_REVISION_REQUESTED`).
- Status approval baru: `revision_requested` ("Revisi Diminta") pada tab
  Riwayat Keputusan.

**Cara aktifkan:** jalankan `supabase/migrations/008_approval_revision.sql`
di Supabase SQL Editor (idempoten, aman diulang). Tanpa migrasi ini tombol
Minta Revisi akan menampilkan pesan error RPC.

**Komponen baru migration 006:**
- `sales_orders` — pesanan pelanggan (nomor `ORD-YYMMDD-XXXXXX` otomatis).
- `order_stages` — 9 tahap per pesanan (status per tahap + jejak retry).
- `products` — katalog produk digital (nomor `PRD-YYMMDD-XXXXXX`).
- `ai_tasks.order_id / stage_id` — pekerjaan AI terhubung ke pesanan.
- RPC: `rpc_pipeline_tick`, `rpc_pipeline_status`, `rpc_order_cancel`.
- RLS penuh + audit trail semua tabel baru.

**UI:** modul **Order & Production Pipeline** (daftar pesanan + detail
9 tahap + katalog produk) dan kartu **Pipeline Perusahaan** di Dashboard.

## 5. Otomasi 24/7 tanpa browser (opsional, disarankan produksi)

Loop frontend kini hanya **cadangan**. Agar perusahaan tetap "hidup" 24/7
(sumber kebenaran otomasi), aktifkan salah satu opsi di bawah — loop browser
otomatis mundur peran begitu cron server terdeteksi berdetak.

### Opsi A — Migration 007 (paling sederhana & aman) — REKOMENDASI
`007_server_cron.sql` mengaktifkan `pg_cron` + `pg_net` otomatis, menyimpan
service_role key **aman di Supabase Vault** (bukan anon key), dan membuat job
`genora-autopilot` (setiap 5 menit). Cukup 3 langkah setelah migration dijalankan:

```sql
-- 1) Isi URL Edge Function autopilot proyek Anda:
update public.app_settings
set value = to_jsonb('https://<PROJECT_REF>.supabase.co/functions/v1/autopilot'::text)
where key = 'autopilot_function_url';

-- 2) Simpan service_role key (Supabase > Settings > API) di Vault:
select public.fn_setup_autopilot_secret('<SERVICE_ROLE_KEY>');

-- 3) Verifikasi status (function_url_set & vault_secret_set harus true):
select * from public.fn_server_cron_status();
```

Keunggulan dibanding template manual: kunci ada di Vault (bukan anon key yang
disimpan di SQL), konfigurasi tervalidasi otomatis, dan `fn_server_cron_status()`
memberi instruksi perbaikan bila ada yang kurang.

Pantau riwayat detak:

```sql
select j.jobname, r.status, r.start_time, r.return_message
from cron.job_run_details r join cron.job j on j.jobid = r.jobid
where j.jobname = 'genora-autopilot' order by r.start_time desc limit 10;
```

Hentikan: `select cron.unschedule('genora-autopilot');`

### Opsi B — Template pg_cron manual (tanpa migration 007)
Bagian bawah `005_company_autopilot.sql` memuat template siap pakai dengan
anon key. Aktifkan ekstensi, ganti `<PROJECT_REF>` dan `<ANON_KEY>`, lalu uncomment:

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'genora-autopilot',
  '*/5 * * * *',   -- setiap 5 menit
  $$ select net.http_post(
       url     := 'https://<PROJECT_REF>.supabase.co/functions/v1/autopilot',
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer <ANON_KEY>'),
       body    := '{"triggered_by":"cron"}'::jsonb ); $$
);
```

### Opsi C — GitHub Actions (tanpa pg_cron/pg_net)
Repo ini menyertakan workflow `.github/workflows/autopilot-cron.yml` (detak
tiap 5 menit + tombol run manual). Setup sekali: GitHub repo → **Settings →
Secrets and variables → Actions** → tambahkan secret `SUPABASE_FUNCTION_URL`
(URL lengkap Edge Function autopilot) dan `SUPABASE_SERVICE_KEY`
(service_role key). Alternatif ini juga yang direkomendasikan oleh
`fn_server_cron_status()` bila pg_cron/pg_net tidak tersedia di database Anda.

## 6. Keamanan

- Semua pemanggilan provider AI tetap di **backend**; API key tidak pernah
  menyentuh browser.
- `rpc_autopilot_tick` dan `rpc_pipeline_tick` ditolak untuk `viewer` dan
  `anon`; eksekusi tunggal dijamin advisory lock terpisah.
- Pembuatan pesanan hanya Owner/Admin/Ops Manager (RLS); pembatalan via
  `rpc_order_cancel` dengan pemeriksaan role di server.
- Semua tabel baru dilindungi RLS dan teraudit otomatis ke `activity_logs`.
- Briefing hanya menyimpan data agregat (tanpa isi percakapan pengguna).
- Eskalasi dibatasi 3x per dokumen agar tidak spam notifikasi.

## 7. Pemecahan masalah

| Gejala | Sebab | Solusi |
| --- | --- | --- |
| Widget otomasi: "Migrasi 005 belum dijalankan" | RPC belum ada | Jalankan `005_company_autopilot.sql` |
| Modul Order: "Migrasi 006 belum dijalankan" | RPC pipeline belum ada | Jalankan `006_business_pipeline.sql` |
| Pesanan tidak maju dari tahap approval | Menunggu keputusan CEO | Putuskan di Approval Center (setuju / minta revisi / tolak) |
| Tahap bermasalah berulang | Lihat log task & activity `PIPELINE_RETRY` | Periksa penyebab kegagalan eksekusi (mis. secret AI/provider) |
| Task rutin menempel di status `queued` lama | Secret AI belum diatur | Set `GEMINI_API_KEY`/`OPENAI_API_KEY` (lihat AI_PROVIDERS_SETUP.md), task akan diproses pada siklus berikutnya |
| Briefing tidak muncul | Secret AI kosong / gagal panggil | Cek `automation_runs.details->briefing.error` |
| Siklus di-skip (`skipped: true`) | Siklus lain sedang berjalan | Normal — tunggu detak berikutnya |
| Autopilot tidak berjalan saat browser ditutup | Loop frontend ikut berhenti | Aktifkan cron server-side (bagian 5, Opsi A/B/C) |
| Cron tidak memicu apa pun (`fn_server_cron_status` menunjukkan konfigurasi kurang) | URL / secret belum diisi | Ikuti kolom `instruction` dari `fn_server_cron_status()` |
