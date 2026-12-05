-- ============================================================================
-- GENORA DIGITAL — Migration 008: Approval Revision ("Minta Revisi")
-- ----------------------------------------------------------------------------
-- Sebelumnya keputusan CEO bersifat biner: Setujui / Tolak (tolak = pesanan
-- dibatalkan). Migration ini menambah pilihan ketiga: MINTA REVISI —
-- pekerjaan dikembalikan ke pegawai AI bersama catatan perbaikan CEO,
-- tanpa membatalkan pesanan.
--
--   [Gerbang approval dibuka] -> CEO klik "Minta Revisi" + catatan
--     -> approval berstatus 'revision_requested' (riwayat)
--     -> task revisi dibuat otomatis (rute ke pegawai AI sesuai catatan)
--     -> task selesai -> audit mutu selesai -> GERBANG BARU dibuka otomatis
--     -> CEO memutuskan lagi (payload gerbang baru memuat riwayat revisi)
--
-- Komponen:
--   1. Nilai enum baru: approval_status 'revision_requested'
--   2. rpc_request_revision(p_approval_id, p_note)  -> fungsi utama revisi
--        - Jalur A (gerbang pipeline): reset gerbang, buka tahap QA,
--          buat task revisi (rute AI dari kata kunci catatan CEO)
--        - Jalur B (task perintah CEO): task kembali ke antrian dengan
--          instruksi revisi; approval baru muncul otomatis setelah eksekusi
--   3. rpc_pipeline_tick() diperbarui: gerbang approval baru memuat
--      riwayat revisi (revisi ke-N + catatan terakhir CEO)
-- Idempoten: aman dijalankan ulang.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ENUM: approval_status + 'revision_requested'
-- ----------------------------------------------------------------------------
do $$ begin
  alter type public.approval_status add value if not exists 'revision_requested';
exception when others then null; end $$;

-- ----------------------------------------------------------------------------
-- 2. FUNGSI UTAMA: rpc_request_revision(p_approval_id uuid, p_note text)
--    Dipanggil tombol "Minta Revisi" di Approval Center / Dashboard / Task.
-- ----------------------------------------------------------------------------
create or replace function public.rpc_request_revision(p_approval_id uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_appr    public.approvals%rowtype;
  v_role    text;
  v_note    text := btrim(coalesce(p_note, ''));
  v_lower   text;
  v_stage   record;
  v_qa      record;
  v_order   record;
  v_task    record;
  v_type    text;
  v_ai_code text;
  v_ai_id   uuid;
  v_ai_name text;
  v_qa_res  text;
  v_tid     uuid;
  v_tno     text;
  v_mode    text;
  v_rev_no  integer;
begin
  -- 1. Wewenang: hanya Owner/Administrator
  v_role := coalesce(public.fn_my_role()::text, '');
  if v_role not in ('owner', 'admin') then
    raise exception 'Hanya Owner/Administrator yang dapat meminta revisi.';
  end if;
  if char_length(v_note) < 5 then
    raise exception 'Catatan revisi wajib diisi (minimal 5 karakter) agar pegawai AI paham perbaikan yang dimaksud.';
  end if;

  -- 2. Kunci baris usulan & validasi status
  select * into v_appr from public.approvals where id = p_approval_id for update;
  if v_appr.id is null then
    raise exception 'Usulan persetujuan tidak ditemukan.';
  end if;
  if v_appr.status <> 'pending' then
    raise exception 'Usulan % sudah diputuskan (%). Hanya usulan berstatus Menunggu yang dapat diminta revisi.',
      v_appr.approval_number, v_appr.status;
  end if;

  -- 3. Catat keputusan revisi pada dokumen approval (riwayat permanen)
  v_rev_no := coalesce((v_appr.payload->>'revision_count')::int, 0) + 1;
  update public.approvals set
    status       = 'revision_requested',
    decision_note = 'REVISI: ' || left(v_note, 1800),
    decided_by   = auth.uid(),
    decided_at   = now(),
    payload      = coalesce(payload, '{}'::jsonb) || jsonb_build_object(
                     'revision_count', v_rev_no,
                     'revision_note', v_note)
  where id = p_approval_id;

  -- 4. Cari konteks: gerbang pipeline pesanan ATAU task perintah CEO
  select s.*, o.order_number, o.product_title, o.product_type::text as ptype,
         o.brief, o.customer_name, o.agreed_price, o.currency
    into v_stage
  from public.order_stages s
  join public.sales_orders o on o.id = s.order_id
  where s.approval_id = p_approval_id
  limit 1;

  if v_stage.id is not null then
    -- ========================================================================
    -- JALUR A — GERBANG APPROVAL PIPELINE PESANAN
    -- ========================================================================
    v_mode := 'pipeline';

    -- 4a. Tutup gerbang lama (tahap 6 kembali 'pending' tanpa approval):
    --     pipeline akan membuka GERBANG BARU setelah revisi selesai.
    update public.order_stages
       set status = 'pending', approval_id = null,
           started_at = null, completed_at = null
     where id = v_stage.id and status = 'in_progress';

    -- 4b. Buka kembali tahap QA (tahap 5) untuk menampung pekerjaan revisi.
    select * into v_qa from public.order_stages
     where order_id = v_stage.order_id and stage = 'qa' limit 1;
    if v_qa.id is null then
      raise exception 'Tahap QA pesanan % tidak ditemukan — revisi tidak dapat dilanjutkan.', v_stage.order_number;
    end if;
    update public.order_stages
       set status = 'in_progress',
           started_at = coalesce(started_at, now()),
           completed_at = null
     where id = v_qa.id;

    -- 4c. Rute pegawai AI penanggung revisi dari kata kunci catatan CEO
    --     (fallback: pegawai produksi sesuai tipe produk).
    v_type  := v_stage.ptype;
    v_lower := lower(v_note);
    v_ai_code :=
      case
        when v_lower ~ '(desain|cover|logo|visual|warna|tipografi|banner|thumbnail|layout|tampilan|ilustrasi)'
          then 'AI007'
        when v_lower ~ '(seo|keyword|kata kunci|peringkat|google|meta title|meta description)'
          then 'AI010'
        when v_lower ~ '(caption|instagram|tiktok|medsos|sosial|reels|feed|postingan)'
          then 'AI012'
        when v_lower ~ '(kampanye|iklan|promosi|marketing|anggaran)'
          then 'AI011'
        when v_lower ~ '(harga|listing|marketplace|deskripsi produk|nama produk)'
          then 'AI013'
        when v_lower ~ '(biaya|margin|profit|laba|keuangan|finansial)'
          then 'AI015'
        else case
               when v_type = 'ebook' then 'AI006'
               when v_type in ('design_pack','template_pack') then 'AI007'
               else 'AI005'
             end
      end;

    select id, full_name into v_ai_id, v_ai_name
      from public.ai_employees
     where employee_code = v_ai_code and status = 'active'
     limit 1;
    if v_ai_id is null then
      -- Fallback 1: pegawai produksi sesuai tipe produk
      v_ai_code := case
        when v_type = 'ebook' then 'AI006'
        when v_type in ('design_pack','template_pack') then 'AI007'
        else 'AI005' end;
      select id, full_name into v_ai_id, v_ai_name
        from public.ai_employees
       where employee_code = v_ai_code and status = 'active' limit 1;
    end if;
    if v_ai_id is null then
      -- Fallback 2: pengusul usulan (biasanya AI009 Pemeriksaan Mutu)
      v_ai_id := v_appr.requested_by_ai_id;
      select employee_code, full_name into v_ai_code, v_ai_name
        from public.ai_employees where id = v_ai_id;
    end if;
    if v_ai_id is null then
      raise exception 'Tidak ada pegawai AI aktif untuk menangani revisi.';
    end if;

    -- 4d. Hasil audit mutu terakhir sebagai konteks pekerjaan revisi
    select left(coalesce(t.result_summary, ''), 400) into v_qa_res
    from public.ai_tasks t
    join public.order_stages ps on ps.id = t.stage_id
    where ps.order_id = v_stage.order_id and ps.stage = 'qa'
      and t.status = 'completed'
    order by t.completed_at desc nulls last
    limit 1;

    -- 4e. Buat task revisi — menempel pada tahap QA, sehingga pipeline
    --     menunggu PEKERJAAN REVISI selesai sebelum membuka gerbang baru.
    insert into public.ai_tasks
      (title, description, assigned_ai_id, priority, deadline, status, progress,
       source, order_id, stage_id)
    values (
      'REVISI: ' || left(v_stage.product_title, 60) || ' — permintaan CEO',
      'PERMINTAAN REVISI CEO — pesanan ' || v_stage.order_number || ' GENORA DIGITAL.

PRODUK: ' || v_stage.product_title || ' (tipe: ' || v_stage.ptype || ')
KLIEN: ' || v_stage.customer_name || '
BRIEF PESANAN: ' || v_stage.brief || '

CATATAN REVISI DARI CEO (WAJIB DIPENUHI):
"' || v_note || '"

HASIL AUDIT MUTU TERAKHIR (AI009): ' || coalesce(nullif(v_qa_res, ''), '(tidak tersedia)') || '

TUGAS ANDA:
1. Perbaiki hasil pekerjaan sesuai catatan revisi di atas, mengacu pada blueprint dan hasil tahap sebelumnya pada pesanan ini.
2. Jelaskan perubahan yang Anda lakukan dan bagaimana hal itu menjawab catatan CEO.
3. Tutup dengan ringkasan siap-audit agar AI009 dapat memeriksa mutu ulang.

Setelah pekerjaan ini selesai, audit mutu dijalankan ulang dan gerbang persetujuan CEO dibuka kembali secara otomatis.',
      v_ai_id, 'high', now() + interval '48 hours', 'queued', 0,
      'pipeline', v_stage.order_id, v_qa.id)
    returning id, task_number into v_tid, v_tno;

    insert into public.task_queue (task_id, status, attempts, next_attempt_at)
    values (v_tid, 'pending', 0, now());

    insert into public.ai_task_logs (task_id, log_level, message)
    values (v_tid, 'warning',
      'CEO meminta revisi pada gerbang persetujuan (approval ' || v_appr.approval_number ||
      '). Gerbang ditutup sementara; tahap QA dibuka untuk pekerjaan revisi. Catatan CEO: ' || left(v_note, 500));

    insert into public.activity_logs
      (actor_type, actor_id, actor_name, action, entity_type, entity_id, description, metadata)
    values ('human', auth.uid(),
            coalesce((select full_name from public.profiles where id = auth.uid()), 'CEO'),
            'APPROVAL_REVISION_REQUESTED', 'approvals', p_approval_id,
            'Revisi diminta pada ' || v_appr.approval_number || ' (pesanan ' || v_stage.order_number ||
            '). Task revisi ' || v_tno || ' dibuat untuk ' || v_ai_code || ' ' || coalesce(v_ai_name, '') ||
            '; gerbang persetujuan dibuka ulang otomatis setelah revisi selesai.',
            jsonb_build_object('approval_number', v_appr.approval_number,
                               'order_id', v_stage.order_id,
                               'revision_task', v_tno,
                               'ai_code', v_ai_code,
                               'revision_count', v_rev_no,
                               'note', left(v_note, 1000)));

    -- Riwayat revisi juga tercatat pada catatan pesanan
    update public.sales_orders
       set notes = coalesce(nullif(notes, '') || E'\n', '') ||
                   '[REVISI ' || to_char(now(), 'DD/MM HH24:MI') || '] ' || left(v_note, 300)
     where id = v_stage.order_id;

    return jsonb_build_object(
      'ok', true, 'mode', v_mode,
      'approval_number', v_appr.approval_number,
      'order_number', v_stage.order_number,
      'revision_count', v_rev_no,
      'task_number', v_tno,
      'ai_code', v_ai_code,
      'ai_name', coalesce(v_ai_name, ''));

  elsif v_appr.task_id is not null then
    -- ========================================================================
    -- JALUR B — TASK PERINTAH CEO (hasil pekerjaan menunggu persetujuan)
    -- ========================================================================
    v_mode := 'task';

    select * into v_task from public.ai_tasks where id = v_appr.task_id;
    if v_task.id is null then
      raise exception 'Task terkait usulan % tidak ditemukan.', v_appr.approval_number;
    end if;

    -- Kembalikan task ke pegawai yang sama dengan instruksi revisi;
    -- approval baru dibuat otomatis oleh backend setelah eksekusi ulang.
    update public.ai_tasks set
      description      = left(description, 3500) || E'\n\nINSTRUKSI REVISI DARI CEO (persetujuan ' ||
                         v_appr.approval_number || E'):\n' || left(v_note, 1200),
      status           = 'queued',
      progress         = 0,
      requires_approval = true,
      approval_id      = null,
      error_message    = null,
      completed_at     = null,
      started_at       = null
    where id = v_task.id
    returning task_number into v_tno;

    insert into public.task_queue
      (task_id, status, attempts, max_attempts, next_attempt_at, last_error, locked_at)
    values (v_task.id, 'pending', 0,
            coalesce((select max_attempts from public.task_queue where task_id = v_task.id), 3),
            now(), null, null)
    on conflict (task_id) do update
      set status = 'pending', attempts = 0, next_attempt_at = now(),
          last_error = null, locked_at = null;

    insert into public.ai_task_logs (task_id, log_level, message)
    values (v_task.id, 'warning',
      'CEO meminta revisi (approval ' || v_appr.approval_number ||
      '). Task dikembalikan ke antrian dengan instruksi revisi. Catatan CEO: ' || left(v_note, 500));

    insert into public.activity_logs
      (actor_type, actor_id, actor_name, action, entity_type, entity_id, description, metadata)
    values ('human', auth.uid(),
            coalesce((select full_name from public.profiles where id = auth.uid()), 'CEO'),
            'APPROVAL_REVISION_REQUESTED', 'approvals', p_approval_id,
            'Revisi diminta pada ' || v_appr.approval_number || ' — task ' || v_tno ||
            ' dikembalikan ke antrian dengan instruksi revisi; approval baru muncul otomatis setelah eksekusi ulang.',
            jsonb_build_object('approval_number', v_appr.approval_number,
                               'task_number', v_tno,
                               'revision_count', v_rev_no,
                               'note', left(v_note, 1000)));

    return jsonb_build_object(
      'ok', true, 'mode', v_mode,
      'approval_number', v_appr.approval_number,
      'revision_count', v_rev_no,
      'task_number', v_tno,
      'ai_code', (select ae.employee_code from public.ai_employees ae where ae.id = v_task.assigned_ai_id),
      'ai_name', (select ae.full_name from public.ai_employees ae where ae.id = v_task.assigned_ai_id));

  else
    raise exception 'Usulan % tidak memiliki konteks revisi (bukan gerbang pipeline maupun task). Gunakan Setujui/Tolak.', v_appr.approval_number;
  end if;
end;
$$;

revoke all on function public.rpc_request_revision(uuid, text) from public, anon;
grant execute on function public.rpc_request_revision(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. rpc_pipeline_tick() — versi revisi-aware
--    Identik dengan migrasi 006, dengan tambahan: saat membuka gerbang
--    approval pesanan, hitung riwayat revisi (dari approval berstatus
--    revision_requested yang menyimpan order_id pada payload) sehingga
--    gerbang baru menyebutkan "revisi ke-N" + catatan terakhir CEO.
-- ----------------------------------------------------------------------------
create or replace function public.rpc_pipeline_tick(p_triggered_by text default 'manual')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_orders    integer := 0;
  v_spawned   integer := 0;
  v_retries   integer := 0;
  v_approvals integer := 0;
  v_n         integer;
  v_appr      uuid;
  v_o         record;
  v_stage     record;
  v_rev_count integer := 0;
  v_rev_note  text := null;
begin
  if coalesce(public.fn_my_role()::text, '') = 'viewer' then
    raise exception 'Viewer tidak memiliki izin menjalankan pipeline.';
  end if;

  if not pg_try_advisory_lock(hashtext('genora-pipeline')) then
    return jsonb_build_object('skipped', true, 'reason', 'Siklus pipeline lain sedang berjalan.');
  end if;

  begin
    for v_o in
      select o.* from public.sales_orders o
      where o.status not in ('completed', 'cancelled')
      order by o.created_at
      limit 4
      for update skip locked
    loop
      v_orders := v_orders + 1;

      select * into v_stage
      from public.order_stages s
      where s.order_id = v_o.id and s.status not in ('done', 'skipped')
      order by s.sequence limit 1;

      if v_stage is null then
        continue; -- sync_order menangani penyelesaian
      end if;

      if v_stage.stage = 'approval' then
        -- Buka usulan persetujuan publikasi (sekali; menunggu keputusan CEO)
        if v_stage.approval_id is null then
          -- Riwayat revisi pesanan ini (bila CEO pernah meminta revisi)
          select count(*),
                 (select a2.payload->>'revision_note'
                    from public.approvals a2
                   where a2.status = 'revision_requested'
                     and a2.payload->>'order_id' = v_o.id::text
                   order by a2.created_at desc limit 1)
            into v_rev_count, v_rev_note
            from public.approvals a
           where a.status = 'revision_requested'
             and a.payload->>'order_id' = v_o.id::text;

          insert into public.approvals
            (approval_type, title, description, payload, risk_level,
             requested_by_ai_id, assigned_role, status)
          values ('product_publishing',
                  'Persetujuan Publikasi: ' || left(v_o.product_title, 120),
                  'Pipeline pesanan ' || v_o.order_number ||
                  ' sampai pada gerbang persetujuan. Ringkasan hasil QA tersedia pada payload. ' ||
                  'Setujui untuk melanjutkan ke publikasi & pemasaran, tolak untuk membatalkan pesanan.' ||
                  case when v_rev_count > 0 then
                    ' Pesanan ini telah melalui ' || v_rev_count ||
                    ' permintaan revisi CEO' ||
                    case when coalesce(v_rev_note, '') <> '' then
                      ' — catatan terakhir: "' || left(v_rev_note, 200) || '".' else '.' end ||
                    ' Verifikasi bahwa catatan revisi telah dipenuhi pada hasil pekerjaan terbaru sebelum memutuskan.'
                  else '' end,
                  jsonb_build_object('order_number', v_o.order_number,
                                     'product_title', v_o.product_title,
                                     'product_type', v_o.product_type,
                                     'agreed_price', v_o.agreed_price,
                                     'currency', v_o.currency,
                                     'customer', v_o.customer_name,
                                     'stage', 'approval')
                  || case when v_rev_count > 0 then
                    jsonb_build_object('revision_count', v_rev_count,
                                       'last_revision_note', coalesce(v_rev_note, '-'))
                    else '{}'::jsonb end,
                  'medium',
                  (select id from public.ai_employees where employee_code = 'AI009'),
                  'owner', 'pending')
          returning id into v_appr;

          update public.order_stages
             set approval_id = v_appr, status = 'in_progress',
                 started_at = coalesce(started_at, now())
           where id = v_stage.id;

          insert into public.notifications (target_role, title, message, notification_type, link)
          values ('owner', 'Persetujuan Publikasi Diperlukan',
                  v_o.order_number || ' — hasil produksi ' || v_o.product_title ||
                  ' telah lolos QA dan menunggu keputusan Anda di Approval Center.',
                  'approval', '#/approvals');

          insert into public.activity_logs
            (actor_type, actor_name, action, entity_type, entity_id, description, metadata)
          values ('system', 'Business Pipeline', 'PIPELINE_APPROVAL_REQUESTED', 'approvals', v_appr,
                  'Gerbang persetujuan dibuka untuk pesanan ' || v_o.order_number ||
                  case when v_rev_count > 0 then ' (setelah ' || v_rev_count || ' revisi CEO).' else '.' end,
                  jsonb_build_object('order_id', v_o.id, 'approval_id', v_appr,
                                     'revision_count', v_rev_count));
          v_approvals := v_approvals + 1;
        end if;
        continue; -- menunggu keputusan (trigger approval yang melanjutkan)
      end if;

      if v_stage.status = 'pending' then
        v_n := public.fn_pipeline_spawn_stage(v_stage.id);
        if v_n > 0 then
          update public.order_stages
             set status = 'in_progress', started_at = coalesce(started_at, now())
           where id = v_stage.id;
          insert into public.activity_logs
            (actor_type, actor_name, action, entity_type, entity_id, description, metadata)
          values ('system', 'Business Pipeline', 'PIPELINE_STAGE_STARTED', 'order_stages', v_stage.id,
                  'Tahap ' || v_stage.sequence || '/9 "' || public.fn_stage_label(v_stage.stage) ||
                  '" dimulai: ' || v_n || ' pekerjaan didelegasikan otomatis sesuai peran pegawai AI.',
                  jsonb_build_object('stage', v_stage.stage, 'tasks', v_n));
          v_spawned := v_spawned + v_n;
        end if;

      elsif v_stage.status = 'failed' and v_stage.retry_count < 2 then
        -- Tahap gagal disiapkan -> coba lagi dari awal tahap (maks 2x)
        update public.order_stages
           set status = 'pending', retry_count = retry_count + 1
         where id = v_stage.id;
        insert into public.activity_logs
          (actor_type, actor_name, action, entity_type, entity_id, description, metadata)
        values ('system', 'Business Pipeline', 'PIPELINE_RETRY', 'order_stages', v_stage.id,
                'Pemulihan tahap gagal "' || public.fn_stage_label(v_stage.stage) ||
                '" pesanan ' || v_o.order_number || ' (percobaan ke-' || (v_stage.retry_count + 1) || ').',
                jsonb_build_object('stage', v_stage.stage));
        v_retries := v_retries + 1;

      elsif v_stage.status = 'in_progress' then
        -- Self-healing: pekerjaan gagal permanen diulang maks 2x per tahap
        if exists (select 1 from public.ai_tasks
                   where stage_id = v_stage.id and status = 'failed')
           and v_stage.retry_count < 2 then
          update public.ai_tasks set status = 'queued', error_message = null
           where stage_id = v_stage.id and status = 'failed';
          update public.task_queue q
             set status = 'pending', next_attempt_at = now(), last_error = null, locked_at = null
          from public.ai_tasks t
           where q.task_id = t.id and t.stage_id = v_stage.id
             and q.status in ('dead', 'failed');
          update public.order_stages set retry_count = retry_count + 1 where id = v_stage.id;
          insert into public.activity_logs
            (actor_type, actor_name, action, entity_type, entity_id, description, metadata)
          values ('system', 'Business Pipeline', 'PIPELINE_RETRY', 'order_stages', v_stage.id,
                  'Pemulihan otomatis tahap "' || public.fn_stage_label(v_stage.stage) ||
                  '" pesanan ' || v_o.order_number || ' (percobaan ke-' || (v_stage.retry_count + 1) || ').',
                  jsonb_build_object('stage', v_stage.stage));
          v_retries := v_retries + 1;
        end if;
      end if;
    end loop;

    perform pg_advisory_unlock(hashtext('genora-pipeline'));
    return jsonb_build_object('skipped', false, 'orders_scanned', v_orders,
      'tasks_spawned', v_spawned, 'retries', v_retries, 'approvals_opened', v_approvals);
  exception
    when others then
      perform pg_advisory_unlock(hashtext('genora-pipeline'));
      raise;
  end;
end;
$$;

revoke all on function public.rpc_pipeline_tick(text) from public, anon;
grant execute on function public.rpc_pipeline_tick(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Dokumentasi
-- ----------------------------------------------------------------------------
comment on function public.rpc_request_revision(uuid, text) is
  'Minta Revisi: kembalikan pekerjaan ke pegawai AI dengan catatan CEO. Jalur A = gerbang pipeline (reset gerbang, buka tahap QA, task revisi berantai). Jalur B = task perintah CEO (re-queue dengan instruksi revisi).';
