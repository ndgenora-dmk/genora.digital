# Arsitektur — GENORA DIGITAL

## 1. Gambaran Umum

GENORA DIGITAL adalah sistem manajemen perusahaan **Semi-Autonomous AI Business**:
karyawan AI menjalankan operasional harian, AI Orchestrator mengarahkan pekerjaan berdasarkan
perintah CEO, dan setiap tindakan berisiko **wajib** mendapat persetujuan CEO manusia.

```
┌────────────────────────────────────────────────────────────────────┐
│  BROWSER (index.html + CSS3 + Vanilla JS ES6+)                     │
│  • SPA hash router + 15 modul     • Chart.js (CDN)                 │
│  • RBAC UI (visibilitas)          • anon public key saja           │
└───────────────┬────────────────────────────────────────────────────┘
                │ HTTPS (REST via supabase-js, functions.invoke)
                ▼
┌────────────────────────────────────────────────────────────────────┐
│  SUPABASE                                                          │
│  ┌──────────────┐  ┌─────────────────────────────────────────────┐ │
│  │ Auth (JWT)   │  │ PostgreSQL + RLS + audit trigger + views/RPC│ │
│  │ 5 role       │  │ 18 tabel · task_queue · usage logs          │ │
│  └──────────────┘  └─────────────────────────────────────────────┘ │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │ EDGE FUNCTIONS (Deno)  — semua panggilan AI                  │  │
│  │  ai-orchestrator · ai-execute · ai-chat · ai-collab-run       │  │
│  │  process-queue (cron) · health                                │  │
│  │  • verifikasi JWT + role dari DB (tidak percaya body)         │  │
│  │  • rate limiting per user • validasi input                    │  │
│  └──────────────────────────────────────────────────────────────┘  │
│  Storage: genora-assets (privat, RLS)                              │
└───────────────┬────────────────────────────────────────────────────┘
                │ API key (secret env only)
                ▼
        Gemini API · OpenAI API
```

## 2. Model Data (18 tabel)

**Organisasi**: `departments`, `positions`, `profiles` (1:1 `auth.users`, role enum)
**AI Workforce**: `ai_employees` (identitas+konfigurasi provider), `ai_instructions` (pustaka)
**Operasional**: `ai_tasks` (pekerjaan+hasil+token+biaya), `ai_task_logs` (timeline),
`task_queue` (antrian+backoff), `conversations`, `messages` (workspace)
**Kolaborasi**: `ai_collaborations`, `ai_collaboration_participants`, `ai_collaboration_messages`
**Tata kelola**: `approvals`, `ai_usage_logs` (token/biaya aktual), `activity_logs` (audit),
`notifications`, `app_settings` (konfigurasi runtime)

Relasi kunci:
- `ai_tasks.assigned_ai_id → ai_employees` (RESTRICT)
- `ai_tasks.approval_id → approvals`, `approvals.task_id → ai_tasks`
- `ai_employees.reporting_manager_id → ai_employees` (self-FK, hierarki AI)
- `departments.head_ai_id → ai_employees` (dipasang setelah seed AI)
- Nomor dokumen (`TSK-`, `APR-`) dibuat trigger `before insert`.

## 3. AI Orchestrator — Alur Detail

```
CEO: "AI Market Researcher, lakukan riset produk digital untuk pasar Indonesia."
  │
  ▼ [ai-orchestrator]
 1. Verifikasi JWT + role (owner/admin/ops/dept_manager) + rate limit
 2. Muat 15 AI aktif → katalog (code, title, skills)
 3. LLM routing (orchestrator_model, temp 0.1) → JSON:
      {ai_code, task_title, task_description, priority,
       requires_approval, approval_type, reason}
 4. Fallback deterministik: keyword → AI code (bila LLM gagal)
 5. Double-check approval: keyword risiko (publikasi/kampanye/budget/harga/refund/marketplace)
 6. INSERT ai_tasks (queued) + task_queue (pending) + log + audit
  │
  ▼ [ai-execute]  (di-trigger frontend atau process-queue)
 7. Klaim atomik queue (optimistic lock status pending/failed)
 8. Task in_progress → susun prompt:
      system = system_instructions + instruksi pustaka aktif
      user   = judul/deskripsi/priority/deadline + format "SUMMARY: ... / --- / isi"
 9. callAI(provider sesuai profil AI) — fetchWithRetry utk 429/5xx
10. Sukses → parse summary/content, hitung cost (model_pricing),
      simpan: result, tokens, cost, duration, usage log, audit, notifikasi,
      queue done; bila requires_approval → buat approval (pending) + status
      task awaiting_review
11. Gagal → task tetap queued; queue failed; next_attempt_at = now+2^(n-1) mnt;
      mencapai max_attempts → task failed permanen + notifikasi CEO
```

### Status Task

```
queued ──► in_progress ──► completed            (normal)
   │            └──► awaiting_review ──► completed   (approval disetujui)
   │                        └──► failed         (approval ditolak)
   └──(retry)──► in_progress ...                (backoff via task_queue)
   ──► cancelled                                (CEO/Admin membatalkan)
```

## 4. Keamanan (Defence in Depth)

| Lapis | Mekanisme |
| --- | --- |
| UI | Menu/route dibatasi sesuai role (`js/core/rbac.js`) |
| API Gateway | Supabase: anon key hanya bisa operasi yang diizinkan RLS |
| Database | RLS di 18 tabel; helper `fn_my_role/fn_is_exec/fn_manages_ai` (security definer) |
| Backend | Edge `requireUser`: verifikasi JWT → baca role dari `profiles` → whitelist role per fungsi |
| Rahasia | service_role & API key AI hanya sebagai secrets di runtime; tidak di repo/browser |
| Rate limit | per-user per-menit di Edge Functions (`app_settings.rate_limit_per_minute`) |
| Integritas | audit trigger → `activity_logs` (actor, entity, before/after) untuk 9 tabel |
| Guard trigger | role/is_active/department hanya boleh diubah exec; task final tidak bisa diputar balik |

**Frontend tidak pernah memutuskan hak akses** — ia hanya menyembunyikan tombol. Penyerang yang
memanggil API langsung tetap dibatasi RLS + verifikasi role di Edge Functions.

## 5. KPI dari Data Aktual

View `v_ai_performance` (security_invoker) menghitung per AI:
- **Completion Rate** = completed / total
- **Success Rate** = completed / (completed + failed)
- **Avg Processing Time** = avg(`completed_at - started_at`)
- **Revision Rate** = Σ revision_count / total (revisi tercatat ketika hasil ditolak & dikerjakan ulang)
- **API Usage / Cost** = Σ `ai_usage_logs` (prompt+completion, cost dari `model_pricing`)
- **Quality Score** = avg `quality_rating` (1–5) yang diberikan CEO pada hasil

Dashboard memakai RPC `rpc_dashboard_stats()` — satu panggilan, seluruh agregat harian 14 hari.

## 6. Frontend — Struktur & Pola

- **SPA tanpa framework**: `index.html` (shell) + `js/app.js` (bootstrap) + hash router.
- **Modul**: 1 file per halaman di `js/modules/`, ekspor `render(root, params)` — router memanggil.
- **UI kit** (`js/lib/ui.js`): toast, modal, confirm, drawer, `dataTable` (search/filter/pagination),
  skeleton, progress. Semua tabel & form memakai komponen yang sama.
- **Charts**: wrapper Chart.js (`js/lib/charts.js`) dengan registry agar tidak memory-leak saat re-render.
- **Markdown**: `js/lib/markdown.js` — escape HTML dulu, format belakangan (anti-XSS untuk output AI).
- **State**: `js/core/store.js` (profil, settings, unread) + event bus kecil (`on/emit`).
- **Responsif**: sidebar drawer < 860px, grid auto-fit, tabel scroll horizontal, target sentuh ≥ 40px.

## 7. Kolaborasi Multi-Agent

`ai-collab-run (create)`: LLM menyusun tim 2–4 AI (lead/contributor/reviewer) + fokus per anggota.
`ai-collab-run (step)`: satu panggilan = satu kontribusi (backend), konteks = tujuan + riwayat terpotong;
setelah semua selesai → step berikutnya menjalankan **sintesis final** oleh lead → `final_output`.
Frontend men-loop step ("Jalankan Sampai Selesai") hingga status `completed`.

## 8. Batasan & Catatan Desain

- Rate limit in-memory per isolate Edge Function: efektif untuk anti-spam per-instance; untuk
  pembatasan global lintas-instance, tambahkan tabel counter + RPC atomik (pola disediakan di docs).
- `process-queue` menangani maksimal 5 task per invokasi — aman terhadap timeout cron.
- Output AI disimpan apa adanya (markdown) — dirender aman via escape + format.
- Estimasi biaya bergantung tabel harga; perbarui saat provider mengubah harga.
