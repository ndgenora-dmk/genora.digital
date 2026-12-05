-- ============================================================================
-- GENORA DIGITAL — Migration 005: Company Autopilot (Otomasi Perusahaan)
-- ----------------------------------------------------------------------------
-- Membuat perusahaan AI ini "hidup" secara otomatis:
--   1. task_routines    : kewajiban rutin resmi tiap AI Employee (15 seed,
--                         satu per pegawai, sesuai peran masing-masing)
--   2. company_reports  : Briefing Harian CEO & rekap (dihasilkan AI001)
--   3. automation_runs  : detak jantung sistem (heartbeat) — jejak audit
--                         setiap siklus autopilot
--   4. rpc_autopilot_tick()  : satu "detak" perusahaan — spawn tugas rutin
--                         yang jatuh tempo, eskalasi persetujuan >24 jam,
--                         buka kunci antrian macet, catat run
--   5. rpc_automation_status(): status otomasi untuk Dashboard
-- Idempoten: aman dijalankan ulang.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Kolom tambahan ai_tasks.source (asal pekerjaan)
-- ----------------------------------------------------------------------------
alter table public.ai_tasks
  add column if not exists source text not null default 'command';

comment on column public.ai_tasks.source is
  'Asal pekerjaan: command (perintah CEO/manual), routine (autopilot rutinitas), collaboration, escalation';

-- ----------------------------------------------------------------------------
-- 1. TABEL: TASK ROUTINES (kewajiban rutin pegawai AI)
-- ----------------------------------------------------------------------------
create table if not exists public.task_routines (
  id             uuid primary key default gen_random_uuid(),
  ai_employee_id uuid not null references public.ai_employees(id) on delete cascade,
  title          text not null check (char_length(title) between 3 and 200),
  description    text not null default '',
  priority       public.task_priority not null default 'medium',
  interval_hours integer not null default 24 check (interval_hours between 1 and 720),
  is_active      boolean not null default true,
  last_spawned_at timestamptz,
  next_run_at    timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists idx_routines_due     on public.task_routines(is_active, next_run_at);
create index if not exists idx_routines_ai      on public.task_routines(ai_employee_id);

do $$ begin
  create trigger trg_task_routines_updated before update on public.task_routines
    for each row execute function public.fn_set_updated_at();
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- 2. TABEL: COMPANY REPORTS (briefing harian CEO, rekap mingguan)
-- ----------------------------------------------------------------------------
create table if not exists public.company_reports (
  id                 uuid primary key default gen_random_uuid(),
  report_type        text not null check (report_type in ('daily_briefing','weekly_recap')),
  report_date        date not null,
  title              text not null default 'Briefing Harian',
  summary            text not null default '',
  content            text not null default '',
  stats              jsonb not null default '{}'::jsonb,
  generated_by_ai_id uuid references public.ai_employees(id) on delete set null,
  created_at         timestamptz not null default now(),
  unique (report_type, report_date)
);

create index if not exists idx_reports_type_date on public.company_reports(report_type, report_date desc);

-- ----------------------------------------------------------------------------
-- 3. TABEL: AUTOMATION RUNS (heartbeat / detak jantung otomasi)
-- ----------------------------------------------------------------------------
create table if not exists public.automation_runs (
  id              uuid primary key default gen_random_uuid(),
  run_type        text not null default 'autopilot' check (run_type in ('autopilot','queue')),
  triggered_by    text not null default 'client' check (triggered_by in ('client','cron','manual','test')),
  tasks_spawned   integer not null default 0,
  tasks_processed integer not null default 0,
  tasks_failed    integer not null default 0,
  escalations     integer not null default 0,
  queues_unlocked integer not null default 0,
  briefing_created boolean not null default false,
  details         jsonb not null default '{}'::jsonb,
  duration_ms     integer,
  created_at      timestamptz not null default now()
);

create index if not exists idx_automation_runs_created on public.automation_runs(created_at desc);

-- ----------------------------------------------------------------------------
-- 4. RLS + POLICIES untuk 3 tabel baru
-- ----------------------------------------------------------------------------
alter table public.task_routines   enable row level security;
alter table public.company_reports enable row level security;
alter table public.automation_runs enable row level security;

-- task_routines: semua pengguna terautentikasi boleh melihat;
-- hanya Owner/Admin yang boleh mengubah kewajiban rutin.
drop policy if exists routines_select on public.task_routines;
create policy routines_select on public.task_routines
  for select to authenticated using (true);

drop policy if exists routines_write_exec on public.task_routines;
create policy routines_write_exec on public.task_routines
  for all to authenticated
  using (public.fn_is_exec())
  with check (public.fn_is_exec());

-- company_reports: semua terautentikasi boleh membaca briefing;
-- penulisan HANYA via backend (service_role melewati RLS — tanpa policy insert).
drop policy if exists reports_select on public.company_reports;
create policy reports_select on public.company_reports
  for select to authenticated using (true);

-- automation_runs: jejak otomasi hanya untuk Owner/Admin (konsisten dgn audit log).
drop policy if exists autoruns_select_exec on public.automation_runs;
create policy autoruns_select_exec on public.automation_runs
  for select to authenticated using (public.fn_is_exec());

-- Grants eksplisit (Supabase default privileges umumnya sudah memberikan;
-- ini memastikan konsistensi bila default privileges berbeda):
grant select, insert, update, delete on public.task_routines to authenticated;
grant select on public.company_reports to authenticated;
grant select on public.automation_runs to authenticated;

-- ----------------------------------------------------------------------------
-- 5. AUDIT TRAIL untuk tabel baru (fn_audit_log dari 002, generik via to_jsonb)
-- ----------------------------------------------------------------------------
drop trigger if exists trg_task_routines_audit on public.task_routines;
create trigger trg_task_routines_audit
  after insert or update or delete on public.task_routines
  for each row execute function public.fn_audit_log();

drop trigger if exists trg_company_reports_audit on public.company_reports;
create trigger trg_company_reports_audit
  after insert or update or delete on public.company_reports
  for each row execute function public.fn_audit_log();

drop trigger if exists trg_automation_runs_audit on public.automation_runs;
create trigger trg_automation_runs_audit
  after insert or update or delete on public.automation_runs
  for each row execute function public.fn_audit_log();

-- ----------------------------------------------------------------------------
-- 6. RPC: SATU DETAK PERUSAHAAN — rpc_autopilot_tick()
--    (aman dipanggil berulang; advisory lock mencegah eksekusi ganda)
-- ----------------------------------------------------------------------------
create or replace function public.rpc_autopilot_tick(p_triggered_by text default 'manual')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_run_id    uuid;
  v_spawned   integer := 0;
  v_escalated integer := 0;
  v_unlocked  integer := 0;
  v_started   timestamptz := clock_timestamp();
  v_r         record;
  v_task      record;
  v_escal_n   integer;
begin
  -- Viewer (baca-saja) tidak boleh memicu otomasi.
  -- Konteks tanpa JWT (cron/backend) lolos: fn_my_role() mengembalikan NULL.
  if coalesce(public.fn_my_role()::text, '') = 'viewer' then
    raise exception 'Viewer tidak memiliki izin menjalankan autopilot.';
  end if;

  -- Kunci advisory: hanya satu autopilot yang berjalan pada satu waktu.
  if not pg_try_advisory_lock(hashtext('genora-autopilot')) then
    return jsonb_build_object('skipped', true, 'reason', 'Siklus autopilot lain sedang berjalan.');
  end if;

  begin
    insert into public.automation_runs (run_type, triggered_by)
    values ('autopilot', coalesce(nullif(p_triggered_by, ''), 'manual'))
    returning id into v_run_id;

    -- (1) SELF-HEALING: buka kunci antrian yang macet (>10 menit processing).
    update public.task_queue
       set status = 'pending', locked_at = null, next_attempt_at = now()
     where status = 'processing'
       and locked_at < now() - interval '10 minutes';
    get diagnostics v_unlocked = row_count;

    -- (2) ESKALASI: persetujuan tertunda >24 jam dinaikkan ke perhatian CEO
    --     (maksimal 3x eskalasi per dokumen agar tidak spam).
    for v_r in
      select a.id, a.approval_number, a.title,
             coalesce((a.payload->>'escalation_count')::int, 0) as esc_count
      from public.approvals a
      where a.status = 'pending'
        and a.created_at < now() - interval '24 hours'
        and coalesce((a.payload->>'escalation_count')::int, 0) < 3
        and (a.payload->>'escalated_at' is null
             or (a.payload->>'escalated_at')::timestamptz < now() - interval '24 hours')
    loop
      v_escal_n := v_r.esc_count + 1;
      update public.approvals
         set payload = payload || jsonb_build_object(
               'escalation_count', v_escal_n,
               'escalated_at', to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
       where id = v_r.id;

      insert into public.notifications (target_role, title, message, notification_type, link)
      values ('owner',
              'Eskalasi Persetujuan (' || v_escal_n || 'x)',
              v_r.approval_number || ' — ' || v_r.title ||
              ' telah menunggu lebih dari 24 jam tanpa keputusan. Segera tinjau di Approval Center.',
              'approval', '#/approvals');

      insert into public.activity_logs
        (actor_type, actor_name, action, entity_type, entity_id, description, metadata)
      values ('system', 'Company Autopilot', 'APPROVAL_ESCALATED', 'approvals', v_r.id,
              v_r.approval_number || ' dieskalasi otomatis (ke-' || v_escal_n || ')',
              jsonb_build_object('escalation_count', v_escal_n));
      v_escalated := v_escalated + 1;
    end loop;

    -- (3) SPAWN: kerjakan kewajiban rutin yang jatuh tempo (maks 5 per detak,
    --     SKIP LOCKED agar aman terhadap proses paralel).
    for v_r in
      select r.id, r.ai_employee_id, r.title, r.description, r.priority, r.interval_hours
      from public.task_routines r
      where r.is_active and r.next_run_at <= now()
      order by r.next_run_at asc
      limit 5
      for update skip locked
    loop
      insert into public.ai_tasks
        (title, description, assigned_ai_id, priority, status, progress, source)
      values
        (v_r.title, v_r.description, v_r.ai_employee_id, v_r.priority, 'queued', 0, 'routine')
      returning * into v_task;

      insert into public.task_queue (task_id, status, attempts, next_attempt_at)
      values (v_task.id, 'pending', 0, now());

      insert into public.activity_logs
        (actor_type, actor_name, action, entity_type, entity_id, description, metadata)
      values ('system', 'Company Autopilot', 'ROUTINE_SPAWNED', 'ai_tasks', v_task.id,
              v_task.task_number || ' — ' || v_r.title,
              jsonb_build_object('routine_id', v_r.id, 'interval_hours', v_r.interval_hours));

      update public.task_routines
         set last_spawned_at = now(),
             next_run_at = now() + make_interval(hours => v_r.interval_hours)
       where id = v_r.id;

      v_spawned := v_spawned + 1;
    end loop;

    update public.automation_runs
       set tasks_spawned   = v_spawned,
           escalations     = v_escalated,
           queues_unlocked = v_unlocked,
           duration_ms     = (extract(epoch from (clock_timestamp() - v_started)) * 1000)::int
     where id = v_run_id;

    perform pg_advisory_unlock(hashtext('genora-autopilot'));

    return jsonb_build_object(
      'skipped', false,
      'run_id', v_run_id,
      'tasks_spawned', v_spawned,
      'escalations', v_escalated,
      'queues_unlocked', v_unlocked);
  exception
    when others then
      perform pg_advisory_unlock(hashtext('genora-autopilot'));
      raise;
  end;
end;
$$;

revoke all on function public.rpc_autopilot_tick(text) from public, anon;
grant execute on function public.rpc_autopilot_tick(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. RPC: STATUS OTOMASI — rpc_automation_status()
-- ----------------------------------------------------------------------------
create or replace function public.rpc_automation_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'ai_active',        (select count(*) from public.ai_employees where status = 'active'),
    'active_routines',  (select count(*) from public.task_routines where is_active),
    'due_routines',     (select count(*) from public.task_routines where is_active and next_run_at <= now()),
    'queue_pending',    (select count(*) from public.task_queue where status in ('pending','failed')),
    'queue_processing', (select count(*) from public.task_queue where status = 'processing'),
    'overdue_approvals',(select count(*) from public.approvals
                          where status = 'pending' and created_at < now() - interval '24 hours'),
    'routine_tasks_total', (select count(*) from public.ai_tasks where source = 'routine'),
    'briefing_today',   exists(select 1 from public.company_reports
                                where report_type = 'daily_briefing' and report_date = current_date),
    'latest_briefing',  (select to_jsonb(cr) from public.company_reports cr
                          where cr.report_type = 'daily_briefing'
                          order by cr.report_date desc, cr.created_at desc limit 1),
    'last_run',         (select to_jsonb(ar) from public.automation_runs ar
                          order by ar.created_at desc limit 1)
  )
$$;

revoke all on function public.rpc_automation_status() from public, anon;
grant execute on function public.rpc_automation_status() to authenticated;

-- ----------------------------------------------------------------------------
-- 8. SEED: KEWAJIBAN RUTIN RESMI 15 AI EMPLOYEE
--    Setiap pegawai mempunyai tugas rutin yang mencerminkan perannya —
--    inilah yang membuat perusahaan berjalan tanpa perintah manual.
-- ----------------------------------------------------------------------------
insert into public.task_routines (ai_employee_id, title, description, priority, interval_hours)
select ae.id, v.title, v.description, v.priority::public.task_priority, v.interval_hours
from (values
  ('AI001', 'Detak Harian: Rangkum Agenda & Prioritas CEO',
   'Sebagai Executive Assistant, susun ringkasan operasional pagi hari GENORA DIGITAL: (1) tinjau daftar pekerjaan AI yang sedang berjalan dan menunggu persetujuan, (2) susun agenda prioritas CEO hari ini (Segera / Minggu Ini / Pantau), (3) tandai tindak lanjut lintas departemen yang berpotensi terhambat. Sertakan rekomendasi keputusan yang dibutuhkan dari CEO.',
   'high', 24),
  ('AI002', 'Pemantauan Operasional Harian & Kesehatan Proses',
   'Sebagai Operations Manager, lakukan tinjauan operasional harian: (1) evaluasi volume pekerjaan AI hari ini vs kapasitas, (2) identifikasi hambatan proses atau pekerjaan gagal berulang, (3) perbarui langkah perbaikan proses dan penanggung jawab tiap item, (4) laporkan risiko operasional beserta mitigasinya kepada CEO dalam format standar rencana operasional.',
   'high', 24),
  ('AI003', 'Pemantauan Pasar & Kompetitor (Market Watch)',
   'Sebagai Market Researcher, lakukan market watch berkala pasar digital Indonesia: (1) ringkas perkembangan tren terbaru pada niche produk digital, (2) perbarui observasi 3-5 kompetitor utama (posisi, harga estimasi, gerakan produk), (3) tandai peluang baru yang layak ditindaklanjuti Product Manager, (4) tandai semua angka sebagai estimasi eksplisit.',
   'medium', 72),
  ('AI004', 'Tinjauan Roadmap & Prioritas Produk',
   'Sebagai Product Manager, perbarui prioritas roadmap produk digital: (1) evaluasi blueprint/fitur yang sedang berjalan, (2) susun ulang prioritas MVP dengan kerangka MoSCoW berdasarkan arah pasar terkini, (3) petakan tahapan produksi berikutnya beserta AI internal yang dapat mengeksekusi tiap tahap, (4) ajukan rekomendasi keputusan produk yang membutuhkan persetujuan CEO.',
   'medium', 72),
  ('AI005', 'Perencanaan Konten: Ide & Kalender Artikel',
   'Sebagai kepala Content & Creative, hasilkan daftar ide konten berkala: (1) 5-7 ide artikel/copywriting yang relevan dengan produk digital GENORA, (2) susun kalender produksi konten (judul, tujuan, target pembaca, channel), (3) tetapkan prioritas produksi untuk AI006 dan tim kreatif, (4) jaga konsistensi brand voice perusahaan.',
   'medium', 48),
  ('AI006', 'Progres Produksi E-book',
   'Sebagai E-book Creator, laporkan progres produksi e-book berjalan: (1) posisi kerangka bab dan bagian yang telah selesai, (2) bagian berikutnya yang akan ditulis beserta estimasi porsi, (3) saran judul/subjudul dan prompt desain cover untuk AI007, (4) tandai bagian yang memerlukan tambahan riset dari AI003 dengan penanda [LANJUTAN].',
   'low', 72),
  ('AI007', 'Pembaruan Aset & Spesifikasi Desain',
   'Sebagai Graphic Designer, perbarui kebutuhan desain perusahaan: (1) evaluasi konsistensi identitas visual GENORA (Navy #0A1E3F, Electric Blue #2563EB, Orange #F97316, White #FFFFFF), (2) susun spesifikasi aset desain yang dibutuhkan konten berjalan (template feed, thumbnail, banner), (3) tuliskan prompt image generator yang siap pakai, (4) nyatakan rasio dan ukuran secara eksplisit.',
   'low', 72),
  ('AI008', 'Pemeriksaan Kesehatan Teknis & Otomatisasi',
   'Sebagai kepala Technology & Engineering, lakukan pemeriksaan teknis berkala: (1) ringkas status kesehatan sistem (antrian tugas, kegagalan eksekusi, error berulang), (2) usulkan perbaikan otomatisasi atau integrasi berikutnya dengan langkah implementasi, (3) tuliskan kode/patch bila diperlukan tanpa menyertakan kredensial, (4) laporkan temuan dengan prioritas perbaikan.',
   'medium', 48),
  ('AI009', 'Audit Mutu Output AI Harian',
   'Sebagai Quality Controller, audit mutu pekerjaan AI yang selesai dalam 24 jam terakhir: (1) pilih sampel pekerjaan terbaru, (2) nilai dengan skor mutu 1-10 dan justifikasi, (3) catat temuan kritis/mayor/minor, (4) berikan rekomendasi perbaikan konkret kepada pegawai terkait dan Operations Manager. Objektif, tegas, membangun.',
   'high', 24),
  ('AI010', 'Pemantauan SEO & Rencana Kata Kunci',
   'Sebagai SEO Specialist, perbarui rencana SEO berkala: (1) tinjau keyword primer/sekunder pasar Indonesia yang ditargetkan beserta intent, (2) evaluasi struktur konten yang sudah diproduksi (H1-H3, meta title max 60 char, meta description max 155 char), (3) rekomendasikan internal link dan perbaikan on-page white-hat, (4) susun daftar prioritas optimasi untuk Content Writer.',
   'medium', 72),
  ('AI011', 'Tinjauan Strategi Kampanye & Alokasi Anggaran',
   'Sebagai kepala Marketing & Sales, tinjau strategi kampanye berkala: (1) evaluasi efektivitas channel aktif, (2) susun ulang alokasi anggaran (Rupiah, asumsi eksplisit) untuk periode berjalan, (3) perbarui KPI dan timeline kampanye, (4) tandai setiap usulan kampanye berbayar dengan "PERLU PERSETUJUAN" untuk Approval Center.',
   'high', 48),
  ('AI012', 'Kalender Konten Media Sosial Harian',
   'Sebagai Social Media Manager, siapkan rencana konten sosial harian: (1) susun jadwal posting hari ini (Instagram/TikTok/LinkedIn) dengan hook 3 detik pertama, (2) tuliskan caption siap pakai beserta hashtag relevan untuk audiens Indonesia, (3) usulkan 1-2 ide Reels/Shorts yang mengikuti tren aman, (4) nyatakan CTA per platform.',
   'medium', 24),
  ('AI013', 'Tinjauan Pipeline Penjualan',
   'Sebagai Sales Manager, perbarui pipeline penjualan berkala: (1) ringkas status prospek/penawaran yang berjalan, (2) identifikasi keberatan umum pelanggan dan siapkan skrip penanganannya, (3) evaluasi struktur penawaran dan bundel produk digital, (4) tandai usulan penetapan harga atau publikasi marketplace dengan catatan "PERLU PERSETUJUAN".',
   'medium', 48),
  ('AI014', 'Ringkasan Layanan Pelanggan Harian',
   'Sebagai Customer Service, susun digest layanan pelanggan harian: (1) ringkas pertanyaan/keluhan umum yang masuk dan status penanganannya, (2) susun FAQ yang perlu diperbarui, (3) tandai kasus yang memerlukan usulan refund sebagai usulan untuk Approval Center (bukan keputusan final), (4) berikan rekomendasi perbaikan pengalaman pelanggan kepada Operations Manager.',
   'high', 24),
  ('AI015', 'Rekap Keuangan & Biaya Operasional AI',
   'Sebagai kepala Finance, susun rekap keuangan berkala: (1) evaluasi biaya operasional AI (token & estimasi USD) periode berjalan, (2) proyeksikan biaya periode berikutnya dengan rentang optimis/baseline/pesimis beserta asumsi, (3) nilai efisiensi penggunaan model (flash vs pro/mini), (4) tandai keputusan anggaran yang memerlukan Approval Center dalam tabel angka yang rapi.',
   'high', 72)
) as v(code, title, description, priority, interval_hours)
join public.ai_employees ae on ae.employee_code = v.code
where not exists (select 1 from public.task_routines tr where tr.ai_employee_id = ae.id)
on conflict do nothing;

-- ----------------------------------------------------------------------------
-- 9. VERIFIKASI SEED
-- ----------------------------------------------------------------------------
do $$
declare
  v_routines int;
  v_ais int;
begin
  select count(*) into v_routines from public.task_routines;
  select count(*) into v_ais from public.ai_employees where status = 'active';
  if v_routines < v_ais then
    raise warning 'Seed rutinitas belum lengkap: % rutinitas untuk % AI aktif.', v_routines, v_ais;
  else
    raise notice 'Seed rutinitas OK: % rutinitas untuk % AI aktif.', v_routines, v_ais;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 10. (OPSIONAL) CRON SERVER-SIDE — detak otomatis tanpa browser terbuka
-- ----------------------------------------------------------------------------
-- Aktifkan bila ingin autopilot berjalan 24/7 dari server Supabase sendiri
-- (tanpa bergantung pada aplikasi web yang terbuka):
--
-- create extension if not exists pg_cron;
-- create extension if not exists pg_net;
--
-- select cron.schedule(
--   'genora-autopilot',          -- nama job
--   '*/5 * * * *',               -- setiap 5 menit
--   $$
--   select net.http_post(
--     url     := 'https://<PROJECT_REF>.supabase.co/functions/v1/autopilot',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'Authorization', 'Bearer <ANON_KEY>'
--     ),
--     body    := '{"triggered_by":"cron"}'::jsonb
--   );
--   $$
-- );
--
-- -- Pantau riwayat eksekusi:
-- select jobid, jobname, status, return_message, start_time
-- from cron.job_run_details order by start_time desc limit 10;
--
-- -- Hentikan job:
-- select cron.unschedule('genora-autopilot');
