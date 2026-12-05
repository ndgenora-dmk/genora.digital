-- ============================================================================
-- GENORA DIGITAL — Migration 002
-- Row Level Security, Helper Keamanan, Audit Trail, Views, RPC Dashboard
-- Idempoten: aman dijalankan ulang (drop-if-exists sebelum setiap create)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. HELPER FUNCTIONS KEAMANAN (security definer: aman dari rekursi RLS)
-- ----------------------------------------------------------------------------
create or replace function public.fn_my_role() returns public.user_role
language sql stable security definer set search_path = public as
$$ select role from public.profiles where id = auth.uid() $$;

-- catatan: coalesce(...,false) = deny-by-default ketika aktor tidak teridentifikasi
-- (tanpa JWT / service_role), sehingga guard trigger tidak bisa dilewati.
create or replace function public.fn_is_exec() returns boolean   -- Owner + Admin
language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_my_role() in ('owner','admin'), false) $$;

create or replace function public.fn_is_ops() returns boolean    -- + Operations Manager
language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_my_role() in ('owner','admin','ops_manager'), false) $$;

create or replace function public.fn_is_manager() returns boolean -- + Department Manager
language sql stable security definer set search_path = public as
$$ select coalesce(public.fn_my_role() in ('owner','admin','ops_manager','dept_manager'), false) $$;

create or replace function public.fn_my_department() returns uuid
language sql stable security definer set search_path = public as
$$ select department_id from public.profiles where id = auth.uid() $$;

-- Apakah user (dept_manager) mengelola AI tertentu?
create or replace function public.fn_manages_ai(p_ai uuid) returns boolean
language sql stable security definer set search_path = public as
$$
  select exists (
    select 1 from public.ai_employees ae
    where ae.id = p_ai
      and ae.department_id = public.fn_my_department()
      and public.fn_my_role() = 'dept_manager'
  ) or public.fn_is_ops()
$$;

revoke all on function public.fn_my_role() from anon;
revoke all on function public.fn_is_exec() from anon;
revoke all on function public.fn_is_ops() from anon;
revoke all on function public.fn_is_manager() from anon;
revoke all on function public.fn_my_department() from anon;
revoke all on function public.fn_manages_ai(uuid) from anon;

-- ----------------------------------------------------------------------------
-- 2. AUDIT TRIGGER (activity_logs otomatis utk tabel sensitif)
--    PENTING: fungsi ini tax-attached ke banyak tabel dengan kolom berbeda.
--    Karena itu JANGAN merujuk NEW.<kolom> secara langsung — gunakan to_jsonb()
--    lalu baca field dengan '->>'. Key yang tidak ada menghasilkan NULL, bukan
--    error 42703 ("record new has no field").
-- ----------------------------------------------------------------------------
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

  -- snapshot baris sebagai jsonb (aman utk SEMUA tabel, apapun kolomnya)
  v_rec := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_entity_id := nullif(v_rec->>'id', '')::uuid;

  if tg_op = 'DELETE' then
    v_desc := tg_table_name || ' dihapus';
    v_meta := jsonb_build_object('op', tg_op, 'old', v_rec);
  else
    -- nullif(...,'') menjaga fallback tetap berjalan ketika nilai kosong
    v_desc := coalesce(
      nullif(v_rec->>'job_title',      ''),
      nullif(v_rec->>'title',          ''),
      nullif(v_rec->>'name',           ''),
      nullif(v_rec->>'full_name',      ''),
      nullif(v_rec->>'employee_code',  ''),
      nullif(v_rec->>'product_title',  ''),
      nullif(v_rec->>'order_number',   ''),
      nullif(v_rec->>'product_code',   ''),
      nullif(v_rec->>'key',            ''),
      nullif(split_part(coalesce(v_rec->>'email', ''), '@', 1), ''),
      tg_table_name
    );
    -- buang kolom berat agar metadata ramping ('-' pada key yang tak ada = no-op)
    v_meta := jsonb_build_object('op', tg_op,
      'old', case when tg_op = 'UPDATE' then (to_jsonb(old) - 'result' - 'content') else null end,
      'new', v_rec - 'result' - 'content');
  end if;

  insert into public.activity_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, description, metadata)
  values (v_actor_type, v_actor_id, v_actor_name, v_action, tg_table_name, v_entity_id, coalesce(v_desc, ''), v_meta);

  return coalesce(new, old);
end;
$$;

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

-- ----------------------------------------------------------------------------
-- 3. AKTIFKAN RLS PADA SEMUA TABEL
-- ----------------------------------------------------------------------------
alter table public.departments   enable row level security;
alter table public.positions     enable row level security;
alter table public.profiles      enable row level security;
alter table public.ai_employees  enable row level security;
alter table public.ai_instructions enable row level security;
alter table public.ai_tasks      enable row level security;
alter table public.ai_task_logs  enable row level security;
alter table public.task_queue    enable row level security;
alter table public.ai_collaborations enable row level security;
alter table public.ai_collaboration_participants enable row level security;
alter table public.ai_collaboration_messages enable row level security;
alter table public.approvals     enable row level security;
alter table public.ai_usage_logs enable row level security;
alter table public.activity_logs enable row level security;
alter table public.conversations enable row level security;
alter table public.messages      enable row level security;
alter table public.notifications enable row level security;
alter table public.app_settings  enable row level security;

-- ----------------------------------------------------------------------------
-- 4. POLICIES (idempoten: drop if exists dulu)
-- ----------------------------------------------------------------------------

-- 4.1 PROFILES ---------------------------------------------------------------
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles for select to authenticated
  using (id = auth.uid() or public.fn_is_manager());
drop policy if exists "profiles_insert" on public.profiles;
create policy "profiles_insert" on public.profiles for insert to authenticated
  with check (false); -- hanya via trigger handle_new_user / service_role
drop policy if exists "profiles_update" on public.profiles;
create policy "profiles_update" on public.profiles for update to authenticated
  using (id = auth.uid() or public.fn_is_exec())
  with check (id = auth.uid() or public.fn_is_exec());
drop policy if exists "profiles_delete" on public.profiles;
create policy "profiles_delete" on public.profiles for delete to authenticated
  using (public.fn_is_exec() and role <> 'owner');

-- 4.2 DEPARTMENTS & POSITIONS --------------------------------------------------
drop policy if exists "dept_select" on public.departments;
create policy "dept_select" on public.departments for select to authenticated using (true);
drop policy if exists "dept_insert" on public.departments;
create policy "dept_insert" on public.departments for insert to authenticated with check (public.fn_is_exec());
drop policy if exists "dept_update" on public.departments;
create policy "dept_update" on public.departments for update to authenticated using (public.fn_is_ops()) with check (public.fn_is_ops());
drop policy if exists "dept_delete" on public.departments;
create policy "dept_delete" on public.departments for delete to authenticated using (public.fn_is_exec());

drop policy if exists "pos_select" on public.positions;
create policy "pos_select" on public.positions for select to authenticated using (true);
drop policy if exists "pos_insert" on public.positions;
create policy "pos_insert" on public.positions for insert to authenticated with check (public.fn_is_ops());
drop policy if exists "pos_update" on public.positions;
create policy "pos_update" on public.positions for update to authenticated using (public.fn_is_ops()) with check (public.fn_is_ops());
drop policy if exists "pos_delete" on public.positions;
create policy "pos_delete" on public.positions for delete to authenticated using (public.fn_is_exec());

-- 4.3 AI EMPLOYEES ---------------------------------------------------------------
drop policy if exists "ai_select" on public.ai_employees;
create policy "ai_select" on public.ai_employees for select to authenticated using (true);
drop policy if exists "ai_insert" on public.ai_employees;
create policy "ai_insert" on public.ai_employees for insert to authenticated with check (public.fn_is_ops());
drop policy if exists "ai_update" on public.ai_employees;
create policy "ai_update" on public.ai_employees for update to authenticated
  using (public.fn_is_ops() or public.fn_manages_ai(id)) with check (public.fn_is_ops() or public.fn_manages_ai(id));
drop policy if exists "ai_delete" on public.ai_employees;
create policy "ai_delete" on public.ai_employees for delete to authenticated using (public.fn_is_exec());

-- 4.4 AI INSTRUCTIONS --------------------------------------------------------------
drop policy if exists "ins_select" on public.ai_instructions;
create policy "ins_select" on public.ai_instructions for select to authenticated using (true);
drop policy if exists "ins_insert" on public.ai_instructions;
create policy "ins_insert" on public.ai_instructions for insert to authenticated
  with check (public.fn_is_manager() and created_by = auth.uid());
drop policy if exists "ins_update" on public.ai_instructions;
create policy "ins_update" on public.ai_instructions for update to authenticated
  using (public.fn_is_manager()) with check (public.fn_is_manager());
drop policy if exists "ins_delete" on public.ai_instructions;
create policy "ins_delete" on public.ai_instructions for delete to authenticated
  using (public.fn_is_manager());

-- 4.5 AI TASKS -----------------------------------------------------------------------
drop policy if exists "task_select" on public.ai_tasks;
create policy "task_select" on public.ai_tasks for select to authenticated using (true);
drop policy if exists "task_insert" on public.ai_tasks;
create policy "task_insert" on public.ai_tasks for insert to authenticated
  with check (public.fn_is_manager() and (created_by = auth.uid() or created_by is null));
drop policy if exists "task_update" on public.ai_tasks;
create policy "task_update" on public.ai_tasks for update to authenticated
  using (public.fn_manages_ai(assigned_ai_id)) with check (public.fn_manages_ai(assigned_ai_id));
drop policy if exists "task_delete" on public.ai_tasks;
create policy "task_delete" on public.ai_tasks for delete to authenticated using (public.fn_is_exec());

-- 4.6 TASK LOGS & QUEUE (tulis hanya oleh service_role/backend) -----------------------
drop policy if exists "tlog_select" on public.ai_task_logs;
create policy "tlog_select" on public.ai_task_logs for select to authenticated using (true);

drop policy if exists "queue_select" on public.task_queue;
create policy "queue_select" on public.task_queue for select to authenticated using (public.fn_is_manager());
-- insert/update/delete task_queue: hanya service_role (bypass RLS)

-- 4.7 COLLABORATIONS -------------------------------------------------------------------
drop policy if exists "col_select" on public.ai_collaborations;
create policy "col_select" on public.ai_collaborations for select to authenticated using (true);
drop policy if exists "col_insert" on public.ai_collaborations;
create policy "col_insert" on public.ai_collaborations for insert to authenticated
  with check (public.fn_is_manager() and created_by = auth.uid());
drop policy if exists "col_update" on public.ai_collaborations;
create policy "col_update" on public.ai_collaborations for update to authenticated
  using (public.fn_is_manager()) with check (public.fn_is_manager());
drop policy if exists "col_delete" on public.ai_collaborations;
create policy "col_delete" on public.ai_collaborations for delete to authenticated using (public.fn_is_exec());

drop policy if exists "colp_select" on public.ai_collaboration_participants;
create policy "colp_select" on public.ai_collaboration_participants for select to authenticated using (true);
drop policy if exists "colm_select" on public.ai_collaboration_messages;
create policy "colm_select" on public.ai_collaboration_messages for select to authenticated using (true);
-- insert/update/delete participants & messages: hanya service_role (dikelola edge function)

-- 4.8 APPROVALS --------------------------------------------------------------------------
drop policy if exists "appr_select" on public.approvals;
create policy "appr_select" on public.approvals for select to authenticated using (true);
drop policy if exists "appr_insert" on public.approvals;
create policy "appr_insert" on public.approvals for insert to authenticated
  with check (public.fn_is_manager());
drop policy if exists "appr_update" on public.approvals;
create policy "appr_update" on public.approvals for update to authenticated
  using (public.fn_is_exec()) with check (public.fn_is_exec()); -- hanya Owner/Admin memutuskan
drop policy if exists "appr_delete" on public.approvals;
create policy "appr_delete" on public.approvals for delete to authenticated using (public.fn_is_exec());

-- 4.9 USAGE LOGS (menyimpan biaya: terbatas) ----------------------------------------------
drop policy if exists "usage_select" on public.ai_usage_logs;
create policy "usage_select" on public.ai_usage_logs for select to authenticated
  using (public.fn_is_ops());
-- insert/update/delete: hanya service_role

-- 4.10 ACTIVITY LOGS (audit: Owner/Admin) ---------------------------------------------------
drop policy if exists "act_select" on public.activity_logs;
create policy "act_select" on public.activity_logs for select to authenticated
  using (public.fn_is_exec());
-- insert: hanya service_role + trigger

-- 4.11 CONVERSATIONS & MESSAGES ---------------------------------------------------------------
drop policy if exists "conv_select" on public.conversations;
create policy "conv_select" on public.conversations for select to authenticated
  using (user_id = auth.uid() or public.fn_is_exec());
drop policy if exists "conv_insert" on public.conversations;
create policy "conv_insert" on public.conversations for insert to authenticated
  with check (user_id = auth.uid() or public.fn_is_manager());
drop policy if exists "conv_update" on public.conversations;
create policy "conv_update" on public.conversations for update to authenticated
  using (user_id = auth.uid());
drop policy if exists "conv_delete" on public.conversations;
create policy "conv_delete" on public.conversations for delete to authenticated
  using (user_id = auth.uid() or public.fn_is_exec());

drop policy if exists "msg_select" on public.messages;
create policy "msg_select" on public.messages for select to authenticated using (true);
drop policy if exists "msg_insert" on public.messages;
create policy "msg_insert" on public.messages for insert to authenticated
  with check (sender_type = 'user' and exists (
    select 1 from public.conversations c
    where c.id = conversation_id and (c.user_id = auth.uid() or public.fn_is_exec())
  ));
-- update/delete messages & insert AI messages: hanya service_role

-- 4.12 NOTIFICATIONS --------------------------------------------------------------------------
drop policy if exists "notif_select" on public.notifications;
create policy "notif_select" on public.notifications for select to authenticated
  using (user_id = auth.uid()
      or (user_id is null and (target_role is null or target_role = public.fn_my_role())));
drop policy if exists "notif_update" on public.notifications;
create policy "notif_update" on public.notifications for update to authenticated
  using (user_id = auth.uid()
      or (user_id is null and (target_role is null or target_role = public.fn_my_role())))
  with check (true); -- hanya untuk menandai is_read
-- insert: hanya service_role

-- 4.13 APP SETTINGS -----------------------------------------------------------------------------
drop policy if exists "set_select" on public.app_settings;
create policy "set_select" on public.app_settings for select to authenticated using (true);
drop policy if exists "set_insert" on public.app_settings;
create policy "set_insert" on public.app_settings for insert to authenticated with check (public.fn_is_exec());
drop policy if exists "set_update" on public.app_settings;
create policy "set_update" on public.app_settings for update to authenticated using (public.fn_is_exec()) with check (public.fn_is_exec());
drop policy if exists "set_delete" on public.app_settings;
create policy "set_delete" on public.app_settings for delete to authenticated using (public.fn_is_exec());

-- ----------------------------------------------------------------------------
-- 5. VIEWS (security_invoker: tetap menghormati RLS)
-- ----------------------------------------------------------------------------

-- 5.1 Kinerja AI — dihitung dari DATA AKTIVITAS AKTUAL (bukan simulasi)
--     Catatan: agregat usage di-pre-aggregate per AI via LATERAL agar tidak
--     terjadi fan-out (tasks x usage logs) yang menggelembungkan jumlah token.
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

-- ----------------------------------------------------------------------------
-- 6. RPC DASHBOARD (satu panggilan untuk seluruh data Executive Dashboard)
-- ----------------------------------------------------------------------------
create or replace function public.rpc_dashboard_stats() returns json
language plpgsql stable security invoker set search_path = public as $$
declare
  v_result json;
begin
  select json_build_object(
    'ai_total',        (select count(*) from public.ai_employees),
    'ai_active',       (select count(*) from public.ai_employees where status = 'active'),
    'dept_total',      (select count(*) from public.departments where status = 'active'),
    'tasks_by_status', (select coalesce(json_object_agg(st, cnt), '{}'::json)
                        from (select status::text as st, count(*) as cnt from public.ai_tasks group by status) s),
    'tasks_by_day', (select coalesce(json_agg(x order by x.day), '[]'::json)
                     from (
                       select to_char(gs::date, 'YYYY-MM-DD') as day,
                              (select count(*) from public.ai_tasks t where t.created_at::date = gs::date) as count,
                              (select count(*) from public.ai_tasks t where t.created_at::date = gs::date and t.status = 'completed') as completed
                       from generate_series(current_date - interval '13 days', current_date, interval '1 day') gs
                     ) x),
    'approvals_pending', (select count(*) from public.approvals where status = 'pending'),
    'approvals_pending_list', (select coalesce(json_agg(y), '[]'::json)
                     from (select a.id, a.approval_number, a.approval_type, a.title, a.risk_level, a.created_at
                           from public.approvals a where a.status = 'pending'
                           order by a.created_at desc limit 5) y),
    'tokens_month', (select coalesce(sum(total_tokens), 0) from public.ai_usage_logs
                     where created_at >= date_trunc('month', now()) and status = 'success'),
    'cost_month',   (select coalesce(round(sum(cost_usd)::numeric, 4), 0) from public.ai_usage_logs
                     where created_at >= date_trunc('month', now()) and status = 'success'),
    'tasks_month',  (select count(*) from public.ai_tasks where created_at >= date_trunc('month', now())),
    'usage_by_provider', (select coalesce(json_object_agg(provider, json_build_object('tokens', tok, 'cost', cst)), '{}')
                     from (select provider, sum(total_tokens) as tok, round(sum(cost_usd)::numeric,4) as cst
                           from public.ai_usage_logs where status = 'success' group by provider) p),
    'usage_by_day', (select coalesce(json_agg(x order by x.day), '[]'::json)
                     from (
                       select to_char(gs::date, 'YYYY-MM-DD') as day,
                              (select coalesce(sum(t.total_tokens),0) from public.ai_usage_logs t where t.created_at::date = gs::date and t.status = 'success') as tokens
                       from generate_series(current_date - interval '13 days', current_date, interval '1 day') gs
                     ) x),
    'top_ai', (select coalesce(json_agg(x), '[]'::json)
                     from (select ae.employee_code, ae.full_name, ae.avatar_color,
                                  count(t.id) filter (where t.status = 'completed') as completed
                           from public.ai_employees ae
                           left join public.ai_tasks t on t.assigned_ai_id = ae.id
                           group by ae.id, ae.employee_code, ae.full_name, ae.avatar_color
                           order by completed desc, ae.employee_code asc limit 6) x),
    'recent_tasks', (select coalesce(json_agg(x), '[]'::json)
                     from (select t.id, t.task_number, t.title, t.status::text as status, t.priority::text as priority,
                                  t.created_at, ae.full_name as ai_name, ae.avatar_color
                           from public.ai_tasks t join public.ai_employees ae on ae.id = t.assigned_ai_id
                           order by t.created_at desc limit 8) x),
    'recent_activity', (select coalesce(json_agg(x), '[]'::json)
                     from (select action, description, actor_name, actor_type::text as actor_type, created_at
                           from public.activity_logs order by created_at desc limit 10) x)
  ) into v_result;
  return v_result;
end;
$$;

grant execute on function public.rpc_dashboard_stats() to authenticated;
revoke execute on function public.rpc_dashboard_stats() from anon;

-- ----------------------------------------------------------------------------
-- 7. GRANTS (Supabase sudah memberi default; ini untuk kejelasan)
-- ----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on all tables in schema public to anon;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;

-- ----------------------------------------------------------------------------
-- 8. STORAGE BUCKET (avatar & aset)
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('genora-assets', 'genora-assets', false, 2097152,
        array['image/png','image/jpeg','image/webp','image/svg+xml'])
on conflict (id) do nothing;

drop policy if exists "assets_read" on storage.objects;
create policy "assets_read" on storage.objects for select to authenticated
  using (bucket_id = 'genora-assets');
drop policy if exists "assets_insert" on storage.objects;
create policy "assets_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'genora-assets' and public.fn_is_ops());
drop policy if exists "assets_update" on storage.objects;
create policy "assets_update" on storage.objects for update to authenticated
  using (bucket_id = 'genora-assets' and public.fn_is_ops());
drop policy if exists "assets_delete" on storage.objects;
create policy "assets_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'genora-assets' and public.fn_is_ops());
