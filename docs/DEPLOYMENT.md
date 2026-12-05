# Deployment — GitHub & Vercel

GENORA DIGITAL adalah frontend statis (tanpa build step) + backend Supabase. Vercel hanya
menyajikan file statis; seluruh logika AI ada di Supabase Edge Functions.

## Arsitektur Deployment

```
Browser ──► Vercel (static: index.html, css/, js/)
              │  anon public key saja
              ▼
Browser ──► Supabase (Auth · Postgres+RLS · Storage)
              │  Edge Functions (semua panggilan AI)
              ▼
          Gemini / OpenAI API  (API key hanya di server Supabase)
```

## 1. Deploy Edge Functions (Dua Cara)

Semua logika AI (orchestrator, eksekusi task, chat, kolaborasi, queue) berjalan di
Supabase Edge Functions. Ada dua cara deploy yang benar:

### Cara A — Dashboard dengan versi STANDALONE (tanpa instalasi)

Editor Dashboard hanya mem-bundle satu file per fungsi, sehingga folder asli
`supabase/functions/` (yang memakai `import '../_shared/*.ts'`) **tidak bisa**
di-paste langsung ke Dashboard. Gunakan versi satu-file di `supabase/functions-standalone/`:

1. Dashboard → **Edge Functions** → *Create a new function* → beri nama persis:
   `health`, `process-queue`, `ai-execute`, `ai-orchestrator`, `ai-chat`, `ai-collab-run`.
2. Paste seluruh isi `functions-standalone/<nama>.ts` ke `index.ts` → **Save & Deploy**.
3. Ulangi untuk keenam fungsi. Set secret AI dulu (GEMINI_API_KEY / OPENAI_API_KEY) di
   *Edge Functions → Secrets*.

### Cara B — CLI (multi-file asli, direkomendasikan)

```bash
npm i -g supabase
supabase login
supabase link --project-ref <PROJECT_REF>
for fn in health process-queue ai-execute ai-orchestrator ai-chat ai-collab-run; do
  supabase functions deploy "$fn"
done
```

CLI meng-bundle folder `supabase/functions/` **termasuk `_shared/`** — struktur multi-file
asli tetap dipakai dan bisa di-deploy ulang dari CI/commit mana pun.

### Troubleshooting deploy

| Pesan error | Penyebab | Solusi |
| --- | --- | --- |
| `Failed to bundle the function (Module not found ".../shared/cors.ts")` | `index.ts` di-paste ke Dashboard tanpa modul `_shared/` | Pakai file `supabase/functions-standalone/<nama>.ts`, atau deploy via CLI |
| `Function already exists` / nama salah | Nama fungsi di Dashboard tidak sama dengan konfigurasi frontend | Pastikan nama persis sesuai daftar di atas (frontend memanggil `/functions/v1/<nama>`) |
| Fungsi terdeploy tapi 500 «Konfigurasi server belum lengkap» | Secret belum diatur | Dashboard → Edge Functions → Secrets: `GEMINI_API_KEY` / `OPENAI_API_KEY` |

## 2. Push ke GitHub

```bash
cd genora-digital
git init
git add .
git commit -m "GENORA DIGITAL v1.0 — AI Company Management System"

# buat repo baru di github.com (mis. username/genora-digital) lalu:
git remote add origin https://github.com/<username>/genora-digital.git
git branch -M main
git push -u origin main
```

`.gitignore` sudah menghindarkan `.env`, `node_modules`, dan state lokal Supabase.
**Pastikan `js/config.js` berisi anon key — itu memang dirancang publik. Jangan pernah
menaruh service_role key atau API key AI di file manapun dalam repo.**

## 3. Import ke Vercel

1. [vercel.com](https://vercel.com) → **Add New → Project** → pilih repo GitHub Anda.
2. Pastikan **Root Directory** mengarah ke folder proyek (folder yang berisi
   `index.html`) — bukan folder induk repo.
3. `vercel.json` sudah mengunci konfigurasi statis (`framework: null`, tanpa
   install/build), jadi biarkan semua pengaturan build **default/kosong**.
4. Klik **Deploy**. (Tidak ada environment variable yang wajib di Vercel —
   kredensial frontend ada di `js/config.js`, secrets AI ada di Supabase.)

### Troubleshooting Vercel — "tidak bisa di deploy"

| Gejala / pesan error | Penyebab | Solusi |
| --- | --- | --- |
| `The specified framework does not match...` atau build gagal padahal situs statis | Vercel salah deteksi framework | Sudah dicegah oleh `vercel.json` (`"framework": null`, `installCommand/buildCommand: null`). Pastikan file itu ikut ter-push |
| `No Output Directory named "public" detected` | Root Directory salah — Vercel membaca folder induk yang tak berisi `index.html` | Project → Settings → General → Root Directory → arahkan ke folder yang berisi `index.html`, lalu **Redeploy** |
| `Command failed: npm run build` / error TypeScript di log build | Vercel menjalankan build (deteksi framework salah) | Sama seperti di atas — `vercel.json` harus ikut; jika masih, set Framework Preset = **Other** di Project Settings lalu kosongkan Build Command |
| Deploy sukses tapi halaman hanya layar "Konfigurasi belum lengkap" | Kredensial frontend masih placeholder | Bukan gagal deploy — isi **form di layar itu** (tersimpan di browser, tanpa commit), atau isi `js/config.user.js` / `js/config.js` lalu commit & push |
| Deploy sukses tapi login gagal / email redirect salah | Supabase `URL Configuration` belum menunjuk domain Vercel | Ikuti langkah 4a di bawah |
| `404` saat refresh halaman dalam | Rewrite SPA tidak ikut | Pastikan `vercel.json` ada di Root Directory yang di-deploy |

> Cara membaca penyebab paling cepat: Project → **Deployments** → klik
> deployment gagal → lihat **Building** log. Error pertama di log = penyebab
> sesungguhnya. Kirim teks error tersebut jika butuh bantuan lanjut.

### Alternatif — Vercel CLI

```bash
npm i -g vercel
vercel          # link project
vercel --prod   # deploy produksi
```

## 4. Konfigurasi Pasca-Deploy

### a) URL Configuration di Supabase (penting untuk auth)

Dashboard Supabase → **Authentication → URL Configuration**:

- **Site URL**: `https://<domain-vercel-anda>.vercel.app`
- **Redirect URLs**: tambahkan
  - `https://<domain-vercel-anda>.vercel.app/**`
  - `http://localhost:8080/**` (development)

Tanpa ini, reset password / konfirmasi email mengarah ke URL yang salah.

### b) CORS Edge Functions

`_shared/cors.ts` memakai `Access-Control-Allow-Origin: *`. Ini aman untuk aplikasi ini
karena setiap fungsi tetap **wajib JWT valid + role sesuai**; anon key publik by design.
Bila ingin ketat: ganti `*` dengan domain Vercel Anda lalu deploy ulang functions.

### c) Custom Domain (opsional)

Vercel → Project → **Settings → Domains** → tambah domain → ikuti instruksi DNS.
Lalu perbarui **Site URL** Supabase (langkah a).

## 5. Checklist Produksi

- [ ] Migration 001–007 sudah dijalankan di proyek Supabase produksi (001 hanya instalasi baru)
- [ ] Edge Functions terdeploy + secrets GEMINI/OPENAI tersedia
- [ ] `Authentication → URL Configuration` mengarah ke domain Vercel
- [ ] Akun pertama (Owner/CEO) dibuat, konfirmasi email (bila aktif) selesai
- [ ] Register publik ditutup bila tidak diperlukan (Authentication → Providers)
- [ ] Task queue & retry otomatis aktif (Edge Function `autopilot` terdeploy)
- [ ] Cron server-side 24/7 aktif: `select * from public.fn_server_cron_status();` → semua kolom `true`
- [ ] Uji smoke: login → dashboard → workspace delegate → task selesai → approval → log tercatat
- [ ] Uji pipeline: buat pesanan → task AI muncul otomatis per tahap → briefing harian terbit
- [ ] (Opsional) Backup database awal: `supabase db dump`

## 6. Update Aplikasi

```bash
# frontend
git add . && git commit -m "update" && git push   # Vercel otomatis redeploy

# edge functions
supabase functions deploy ai-orchestrator        # ulangi per fungsi yang berubah

# database
# buat migration baru (008_...sql) dan jalankan di SQL Editor
```

## 7. Monitoring

| Aspek | Cara |
| --- | --- |
| Error Edge Functions | Supabase Dashboard → Edge Functions → Logs |
| Performa DB | Supabase Dashboard → Database → Query performance |
| Penggunaan AI | Aplikasi → AI Usage Monitoring (data aktual) |
| Audit | Aplikasi → Activity Logs |
| Detak cron server-side | `select * from public.fn_server_cron_status();` + tabel `cron.job_run_details` |
| Heartbeat otomasi | Tabel `automation_runs` (atau widget Pusat Otomasi di Dashboard) |
| Vercel | Project → Deployments / Analytics |

## 8. Rollback

- Frontend: Vercel → Deployments → pilih deployment sebelumnya → **Promote to Production**.
- Functions: `supabase functions deploy <nama>` dari commit/branch sebelumnya.
- Database: restore dari dump (`psql "$DATABASE_URL" < backup.sql`) — lakukan hati-hati; migration bersifat idempoten untuk skenario re-run.
