# GENORA DIGITAL — AI Company Management System

**Versi 1.0** — Sistem manajemen perusahaan digital berbasis **Multi-Agent AI** dengan model *Semi-Autonomous AI Business*: 15 karyawan AI menjalankan operasional, AI Orchestrator mengarahkan pekerjaan, dan **CEO manusia tetap menjadi pengambil keputusan tertinggi**.

![Stack](https://img.shields.io/badge/stack-HTML5%20·%20CSS3%20·%20Vanilla%20JS%20ES6%2B-blue)
![Backend](https://img.shields.io/badge/backend-Supabase%20(PostgreSQL%20·%20Auth%20·%20Storage%20·%20Edge%20Functions)-green)
![AI](https://img.shields.io/badge/AI-Gemini%20%2B%20OpenAI-orange)

---

## Fitur Utama

| Modul | Deskripsi |
| --- | --- |
| Executive Dashboard | KPI real-time dari database aktual: task, approval, token, biaya, grafik tren + **Pusat Otomasi & Briefing Harian CEO** |
| Company Autopilot | Otomasi perusahaan: **15 kewajiban rutin pegawai AI**, eksekusi antrian otomatis, eskalasi persetujuan, self-healing queue, briefing harian AI001 |
| Organization Management | Struktur organisasi visual: CEO (manusia) → kepala departemen AI → anggota AI |
| Department / Position Management | CRUD departemen & jabatan lengkap dengan level & tanggung jawab |
| AI Employee Management | 15 karyawan AI (AI001–AI015) dengan identitas, skill, instruksi, provider, model |
| AI Employee Profile | Halaman profil: tab ringkasan, instruksi sistem, pustaka instruksi, kinerja, task |
| AI Instruction Management | Pustaka instruksi standar per AI (versi, prioritas, aktif/nonaktif) |
| AI Task Management | Delegasi, filter, pencarian, detail lengkap: hasil, timeline log, token, biaya, rating |
| Order & Production Pipeline | **Pipeline bisnis end-to-end**: pemesanan → riset → blueprint → produksi → desain → QA → persetujuan CEO → publikasi → pemasaran → serah terima — dijalankan otomatis tim AI |
| AI Workspace | Percakapan profesional: chat langsung dengan AI **atau** delegasi via AI Orchestrator |
| AI Collaboration | Kerja tim multi-agent: orchestrator menyusun tim, kontribusi bergantian, sintesis final |
| Approval Center | Persetujuan wajib untuk publikasi, kampanye, anggaran iklan, harga, refund, marketplace |
| AI Performance Management | Completion/Success Rate, avg processing time, revision rate, quality score — dari data aktual |
| AI Usage Monitoring | Token per hari, biaya per provider, error rate, log panggilan API |
| Activity Logs | Audit trail otomatis (database trigger) + aktivitas aplikasi |
| System Settings | Profil, manajemen pengguna & role, preferensi AI backend, status konfigurasi |

### Keamanan & Arsitektur
- Semua panggilan AI berjalan di **Supabase Edge Functions** — API key Gemini/OpenAI **tidak pernah** ada di browser.
- **RBAC** 5 role (Owner/CEO, Administrator, Operations Manager, Department Manager, Viewer) — di-tegakkan 3 lapis: UI (nav), **RLS PostgreSQL**, dan **verifikasi JWT di Edge Functions**.
- **Task queue + retry** dengan exponential backoff; **Company Autopilot** menjalankan seluruh siklus otomatis (rutinitas pegawai AI, eksekusi, eskalasi, briefing) + **Business Pipeline** pesanan → produksi → persetujuan → publikasi → pemasaran — lihat [docs/AUTOMATION.md](docs/AUTOMATION.md).
- **Audit trigger** mencatat setiap perubahan tabel sensitif ke `activity_logs`.
- Rate limiting per pengguna di backend + validasi input server-side.

---

## Struktur Proyek

```
genora-digital/
├── index.html                  # Shell SPA (auth, sidebar, topbar, router)
├── css/
│   ├── tokens.css              # Design tokens (Navy, Electric Blue, Orange, White)
│   ├── base.css                # Reset, tipografi, animasi
│   ├── layout.css              # Sidebar, topbar, halaman, responsif, chat, org tree
│   └── components.css          # Kartu, tabel, modal, badge, toast, form
├── js/
│   ├── config.js               # Kredensial frontend (anon key saja) + override localStorage
│   ├── config.user.js          # Kredensial opsional pengguna (window.GENORA_CONFIG)
│   ├── genora-bundle.js        # BUILD OTOMATIS: seluruh app 1 file (kompatibel file://)
│   ├── app.js                  # Bootstrap: auth, shell, wiring, form setup
│   ├── lib/                    # utils, icons SVG, ui-kit, charts, markdown
│   ├── core/                   # api, store, rbac, auth, notifications, router, automation
│   └── modules/                # 15 modul aplikasi (satu file per modul)
├── supabase/
│   ├── config.toml
│   ├── migrations/
│   │   ├── 001_initial_schema.sql    # Tabel, FK, index, constraint, trigger
│   │   ├── 002_rls_security.sql      # RLS, helper security, audit, views, RPC dashboard
│   │   ├── 003_seed_data.sql         # 7 departemen, posisi, 15 karyawan AI, settings
│   │   ├── 004_queue_cron_optional.sql # pg_cron retry otomatis (opsional)
│   │   ├── 005_company_autopilot.sql # Company Autopilot: rutinitas 15 AI, briefing, heartbeat, RPC tick
│   │   ├── 006_business_pipeline.sql # Business Pipeline: pesanan -> produksi -> pemasaran otomatis
│   │   └── 007_server_cron.sql       # Cron server-side 24/7 (pg_cron + pg_net + Vault)
│   ├── functions/              # versi multi-file (untuk Supabase CLI)
│   │   ├── _shared/            # cors, supabase (auth+rate limit), providers, ai-core, collab
│   │   ├── ai-orchestrator/    # Perintah CEO -> routing -> task
│   │   ├── ai-execute/         # Eksekusi task di backend (+ retry manual)
│   │   ├── ai-chat/            # Chat langsung dengan AI employee
│   │   ├── ai-collab-run/      # Kolaborasi multi-agent (create/step)
│   │   ├── autopilot/          # Company Autopilot: detak perusahaan lengkap
│   │   ├── process-queue/      # Proses antrian (dipanggil pg_cron)
│   │   └── health/             # Status konfigurasi backend
│   └── functions-standalone/   # versi SATU FILE per fungsi (untuk paste di Dashboard)
│       └── <nama>.ts           # _shared sudah di-inline — lihat docs/INSTALLATION.md langkah 6
├── docs/
│   ├── INSTALLATION.md         # Panduan instalasi lengkap
│   ├── SUPABASE_SETUP.md       # Konfigurasi Supabase (migrasi, auth, storage, secrets)
│   ├── AI_PROVIDERS_SETUP.md   # Konfigurasi Gemini & OpenAI + tabel harga
│   ├── DEPLOYMENT.md           # Deploy GitHub + Vercel
│   └── ARCHITECTURE.md         # Arsitektur, alur data, model keamanan
├── vercel.json                 # Konfigurasi hosting (SPA rewrite + security headers)
├── .env.example                # Contoh variabel (backend secrets)
└── package.json                # type:module (untuk tooling; tanpa runtime deps)
```

---

## Mulai Cepat

1. **Buat proyek Supabase** → jalankan 7 migration pada `supabase/migrations/` via SQL Editor (urut 001→007; 001 hanya untuk instalasi baru).
2. **Masukkan kredensial** — cara termudah: buka aplikasi → isi **form di layar "Selesaikan Konfigurasi"** (tersimpan di browser, tanpa edit file). Alternatif: isi `js/config.user.js`.
3. **Set secrets AI** → `supabase secrets set GEMINI_API_KEY=... OPENAI_API_KEY=...` (atau set di Supabase Dashboard → Edge Functions → Secrets).
4. **Deploy Edge Functions**:
   - **Tanpa CLI**: paste file dari `supabase/functions-standalone/` (satu file per fungsi) ke Dashboard → Edge Functions.
   - **Dengan CLI**: `supabase functions deploy <nama>` dari folder `supabase/functions/`.
   - ⚠️ Jangan paste `functions/<nama>/index.ts` langsung ke Dashboard — akan gagal
     `Module not found .../shared/cors.ts` karena modul `_shared/` tidak ikut ter-bundle.
5. **Buka aplikasi** → daftar akun pertama → otomatis menjadi **Owner/CEO**.
   - Tanpa instalasi apa pun: **klik dua kali `index.html`** (semua JS sudah di-bundle ke `js/genora-bundle.js` — kompatibel `file://`).
   - Atau via server/hosting: `python3 -m http.server 8080` atau deploy ke Vercel.
   - Perubahan kode di `js/` → jalankan ulang `python3 scripts/build_bundle.py`
     (bundler juga memperbarui `?v=` pada tag script di index.html secara
     otomatis — anti-cache untuk browser & CDN).
6. **(Disarankan) Aktifkan cron server-side 24/7** — jalankan 3 langkah di
   [docs/AUTOMATION.md bagian 5 Opsi A](docs/AUTOMATION.md): isi `autopilot_function_url`,
   simpan service key via `fn_setup_autopilot_secret()`, verifikasi
   `fn_server_cron_status()`. Tanpa ini, autopilot tetap berjalan selama aplikasi terbuka.
7. Delegasikan pekerjaan pertama lewat **AI Workspace**:
   > *"AI Market Researcher, lakukan riset produk digital yang potensial untuk pasar Indonesia."*

Panduan lengkap per langkah ada di [docs/INSTALLATION.md](docs/INSTALLATION.md).

---

## Alur Kerja Semi-Autonomous

```
CEO mengetik perintah (AI Workspace)
        │
        ▼
ai-orchestrator (Edge Function) ── analisis tujuan, pilih AI Employee
        │                          deteksi tindakan berisiko → wajib approval
        ▼
Task dibuat + masuk task_queue (status: queued)
        │
        ▼
ai-execute (Edge Function) ── klaim queue → panggil Gemini/OpenAI
        │                      simpan hasil, token, biaya, log timeline
        ▼
┌─ tanpa risiko ─→ status: completed ──────────────→ CEO melihat & memberi rating
└─ berisiko ─────→ status: awaiting_review ────────→ Approval Center
                      │                                   │
                      │              approved → task completed
                      └───────────── rejected → task failed (tercatat di audit)
```

Kegagalan provider → retry otomatis dengan backoff (1 → 2 → 4 menit), maksimal `max_queue_attempts` (default 3), lalu ditandai `failed` + notifikasi ke CEO.

---

## Kriteria Penerimaan (Checklist)

- [x] Owner berhasil login (akun pertama otomatis Owner)
- [x] Dashboard menampilkan data database aktual (RPC `rpc_dashboard_stats`)
- [x] Struktur organisasi dikelola (departemen, posisi, kepala unit)
- [x] 15 karyawan AI tampil + profil dapat diedit
- [x] AI menerima tugas (form task + delegasi workspace)
- [x] AI Orchestrator mengarahkan tugas ke AI yang tepat
- [x] AI menjalankan pekerjaan via API di backend (bukan browser)
- [x] Hasil pekerjaan tersimpan (`ai_tasks.result`, log, usage)
- [x] CEO menyetujui/menolak hasil (Approval Center + dashboard)
- [x] Riwayat aktivitas tercatat (audit trigger + log aplikasi)
- [x] Token & biaya tercatat (`ai_usage_logs` + tabel harga)
- [x] RLS berfungsi pada seluruh tabel
- [x] Aplikasi responsif (desktop, tablet, smartphone)
- [x] Siap deploy ke Vercel (vercel.json + panduan)

---

## Dokumentasi

| Dokumen | Isi |
| --- | --- |
| [docs/INSTALLATION.md](docs/INSTALLATION.md) | Instalasi lokal & prasyarat |
| [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md) | Migrasi SQL, auth, storage, secrets, verifikasi RLS |
| [docs/AI_PROVIDERS_SETUP.md](docs/AI_PROVIDERS_SETUP.md) | API key Gemini & OpenAI, model, tabel harga |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Push GitHub, import Vercel, domain, tips |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Diagram arsitektur, keamanan, alur orchestrator |

---

## Catatan Keamanan

- Frontend hanya memuat **anon public key** (memang dirancang publik; keamanan data dijaga RLS).
- `service_role key` **hanya** ada di runtime Edge Function (`SUPABASE_SERVICE_ROLE_KEY` otomatis).
- Role & user ID dari browser **tidak pernah dipercaya** — server selalu verifikasi JWT lalu baca role dari tabel `profiles`.
- Tidak ada tombol palsu: setiap tombol terhubung ke operasi database/Edge Function nyata.
