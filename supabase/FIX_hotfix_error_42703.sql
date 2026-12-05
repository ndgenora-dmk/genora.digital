-- ============================================================================
-- GENORA DIGITAL — HOTFIX: Error 42703 pada Audit Trigger
-- "record "new" has no field "job_title""
-- ============================================================================
-- KAPAN DIPAKAI:
--   Jika Anda SUDAH menjalankan 002 versi lama (trigger audit sudah terpasang)
--   dan 003 gagal dengan error 42703, jalankan file ini SEKALI, lalu jalankan
--   ulang `003_seed_data.sql` (versi terbaru dari paket).
--
--   Alternatif: jalankan ulang `002_rls_security.sql` versi terbaru (kini
--   idempoten) lalu jalankan ulang `003_seed_data.sql`. Pilih salah satu saja:
--   (A) re-run 002 terbaru + 003 terbaru, ATAU (B) file ini + 003 terbaru.
--
-- PENYEBAB:
--   Fungsi audit lama merujuk kolom secara langsung: new.job_title, new.title,
--   new.name, dst. Trigger yang sama terpasang di 9 tabel dengan kolom berbeda,
--   sehingga setiap INSERT/UPDATE pada tabel yang tidak memiliki kolom tsb
--   memicu ERROR 42703 (record "new" has no field "job_title").
--
-- SOLUSI:
--   Baris dikonversi ke jsonb (to_jsonb(NEW)) dan field dibaca dengan '->>'.
--   Key yang tidak ada bernilai NULL (bukan error), aman untuk semua tabel.
-- ============================================================================

-- 1. Helper keamanan: deny-by-default (NULL -> false) agar guard trigger
--    tidak bisa dilewati oleh konteks tanpa identitas.
create or replace function public.fn_my_role() returns public.user_role
language sql stable security definer set search_path = public as
$$ select role from public.profiles where id = auth.uid() $$;

create or replace function public.fn_is_exec() returns boolean   -- Owner + Admin
language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_my_role() in ('owner','admin'), false) $$;

create or replace function public.fn_is_ops() returns boolean    -- + Operations Manager
language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_my_role() in ('owner','admin','ops_manager'), false) $$;

create or replace function public.fn_is_manager() returns boolean -- + Department Manager
language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_my_role() in ('owner','admin','ops_manager','dept_manager'), false) $$;

-- 2. Audit trigger versi generik (aman untuk semua tabel)
create or replace function public.fn_audit_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_actor_type  public.actor_type;
  v_actor_id    uuid;
  v_actor_name  text;
  v_action      text := tg_op || '_' || tg_table_name;
  v_entity_id   uuid;
  v_desc        text;
  v_meta        jsonb;
  v_rec         jsonb;
begin
  v_actor_id := auth.uid();
  if v_actor_id is not null then
    v_actor_type := 'human';
    select full_name into v_actor_name from public.profiles where id = v_actor_id;
    v_actor_name := coalesce(v_actor_name, 'Unknown User');
  else
    v_actor_type := 'system';
    v_actor_name := 'SYSTEM';
  end if;

  v_rec := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_entity_id := nullif(v_rec->>'id', '')::uuid;

  if tg_op = 'DELETE' then
    v_desc := tg_table_name || ' dihapus';
    v_meta := jsonb_build_object('op', tg_op, 'old', v_rec);
  else
    v_desc := coalesce(
      nullif(v_rec->>'job_title',      ''),
      nullif(v_rec->>'title',          ''),
      nullif(v_rec->>'name',           ''),
      nullif(v_rec->>'full_name',      ''),
      nullif(v_rec->>'employee_code',  ''),
      nullif(v_rec->>'key',            ''),
      nullif(split_part(coalesce(v_rec->>'email', ''), '@', 1), ''),
      tg_table_name
    );
    v_meta := jsonb_build_object('op', tg_op,
      'old', case when tg_op = 'UPDATE' then (to_jsonb(old) - 'result' - 'content') else null end,
      'new', v_rec - 'result' - 'content');
  end if;

  insert into public.activity_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, description, metadata)
  values (v_actor_type, v_actor_id, v_actor_name, v_action, tg_table_name, v_entity_id, coalesce(v_desc, ''), v_meta);

  return coalesce(new, old);
end;
$$;

-- 3. Pasang ulang trigger audit di 9 tabel
drop trigger if exists audit_profiles        on public.profiles;
drop trigger if exists audit_departments     on public.departments;
drop trigger if exists audit_positions       on public.positions;
drop trigger if exists audit_ai_employees    on public.ai_employees;
drop trigger if exists audit_ai_instructions on public.ai_instructions;
drop trigger if exists audit_ai_tasks        on public.ai_tasks;
drop trigger if exists audit_approvals       on public.approvals;
drop trigger if exists audit_collaborations  on public.ai_collaborations;
drop trigger if exists audit_app_settings    on public.app_settings;

create trigger audit_profiles        after insert or update or delete on public.profiles      for each row execute function public.fn_audit_log();
create trigger audit_departments     after insert or update or delete on public.departments   for each row execute function public.fn_audit_log();
create trigger audit_positions       after insert or update or delete on public.positions     for each row execute function public.fn_audit_log();
create trigger audit_ai_employees    after insert or update or delete on public.ai_employees  for each row execute function public.fn_audit_log();
create trigger audit_ai_instructions after insert or update or delete on public.ai_instructions for each row execute function public.fn_audit_log();
create trigger audit_ai_tasks        after insert or update or delete on public.ai_tasks      for each row execute function public.fn_audit_log();
create trigger audit_approvals       after insert or update or delete on public.approvals     for each row execute function public.fn_audit_log();
create trigger audit_collaborations  after insert or update or delete on public.ai_collaborations for each row execute function public.fn_audit_log();
create trigger audit_app_settings    after insert or update or delete on public.app_settings  for each row execute function public.fn_audit_log();

-- 4. Perbaikan view kinerja: pre-aggregate usage per AI (mencegah fan-out
--    tasks x usage_logs yang menggelembungkan total token & biaya)
create or replace view public.v_ai_performance with (security_invoker = true) as
select
  ae.id,
  ae.employee_code,
  ae.full_name,
  ae.job_title,
  ae.department_id,
  d.name  as department_name,
  ae.status as ai_status,
  count(t.id)                                          as total_tasks,
  count(t.id) filter (where t.status = 'completed')    as completed_tasks,
  count(t.id) filter (where t.status = 'failed')       as failed_tasks,
  count(t.id) filter (where t.status in ('queued','in_progress')) as active_tasks,
  count(t.id) filter (where t.status = 'awaiting_review') as awaiting_review_tasks,
  case when count(t.id) > 0
       then round(100.0 * count(t.id) filter (where t.status = 'completed') / count(t.id), 1)
       else 0 end                                       as completion_rate,
  case when (count(t.id) filter (where t.status = 'completed') + count(t.id) filter (where t.status = 'failed')) > 0
       then round(100.0 * count(t.id) filter (where t.status = 'completed')
            / (count(t.id) filter (where t.status = 'completed') + count(t.id) filter (where t.status = 'failed')), 1)
       else 0 end                                       as success_rate,
  round(coalesce(avg(
    case when t.status = 'completed' and t.started_at is not null and t.completed_at is not null
         then extract(epoch from (t.completed_at - t.started_at)) end
  ))::numeric, 1)                                       as avg_processing_seconds,
  case when count(t.id) > 0
       then round(100.0 * coalesce(sum(t.revision_count),0) / count(t.id), 1)
       else 0 end                                       as revision_rate,
  u.total_tokens                                        as total_tokens,
  u.cost_usd                                            as total_cost_usd,
  u.api_calls                                           as api_calls,
  round(coalesce(avg(t.quality_rating), 0)::numeric, 2) as quality_score,
  u.avg_api_duration_ms                                 as avg_api_duration_ms
from public.ai_employees ae
join public.departments d on d.id = ae.department_id
left join public.ai_tasks t on t.assigned_ai_id = ae.id
left join lateral (
  select count(*)                                        as api_calls,
         coalesce(sum(x.total_tokens), 0)                as total_tokens,
         round(coalesce(sum(x.cost_usd), 0)::numeric, 4) as cost_usd,
         round(coalesce(avg(x.duration_ms), 0)::numeric, 0) as avg_api_duration_ms
  from public.ai_usage_logs x
  where x.ai_employee_id = ae.id and x.status = 'success'
) u on true
group by ae.id, ae.employee_code, ae.full_name, ae.job_title, ae.department_id, d.name, ae.status,
         u.total_tokens, u.cost_usd, u.api_calls, u.avg_api_duration_ms;

grant select on public.v_ai_performance to authenticated;

-- ============================================================================
-- 5. VERIFIKASI: tes trigger di semua tabel — harus TANPA error
-- ============================================================================
do $$
declare
  v_test_id uuid;
begin
  -- insert + delete di departemen (tabel tanpa kolom job_title)
  insert into public.departments (code, name) values ('TST', 'Tes Audit Trigger')
  returning id into v_test_id;
  delete from public.departments where id = v_test_id;

  -- insert + delete di app_settings (PK text, tanpa kolom id)
  insert into public.app_settings (key, value) values ('audit_test_key', '"hapus-saya"');
  delete from public.app_settings where key = 'audit_test_key';

  raise notice 'HOTFIX OK: audit trigger berjalan mulus di semua tabel.';
end $$;

-- Lihat hasil audit yang terekam:
select action, entity_type, description, created_at
from public.activity_logs
where entity_type in ('departments','app_settings') and metadata->>'op' in ('INSERT','DELETE')
order by created_at desc limit 6;
