-- ============================================================================
-- GENORA DIGITAL — AI COMPANY MANAGEMENT SYSTEM
-- Migration 001: Initial Schema
-- PostgreSQL 15+ (Supabase)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ENUM TYPES
-- ----------------------------------------------------------------------------
create type public.user_role as enum (
  'owner',          -- Owner / CEO (pengambil keputusan tertinggi)
  'admin',          -- Administrator
  'ops_manager',    -- Operations Manager
  'dept_manager',   -- Department Manager
  'viewer'          -- Viewer (read-only)
);

create type public.ai_status as enum ('active', 'inactive', 'on_leave');
create type public.ai_provider as enum ('gemini', 'openai');

create type public.task_status as enum (
  'queued', 'in_progress', 'awaiting_review', 'completed', 'failed', 'cancelled'
);
create type public.task_priority as enum ('low', 'medium', 'high', 'urgent');

create type public.instruction_type as enum ('system', 'behavior', 'task_template', 'constraint');

create type public.approval_type as enum (
  'product_publishing', 'marketing_campaign', 'advertising_budget',
  'product_pricing', 'customer_refund', 'marketplace_publishing'
);
create type public.approval_status as enum ('pending', 'approved', 'rejected', 'expired', 'cancelled');
create type public.risk_level as enum ('low', 'medium', 'high');

create type public.queue_status as enum ('pending', 'processing', 'done', 'failed', 'dead');
create type public.actor_type as enum ('human', 'ai', 'system');
create type public.log_level as enum ('info', 'success', 'warning', 'error');
create type public.sender_type as enum ('user', 'ai', 'system');
create type public.participant_status as enum ('pending', 'running', 'done', 'failed');
create type public.collab_status as enum ('planning', 'in_progress', 'completed', 'failed');
create type public.notification_type as enum ('info', 'success', 'warning', 'error', 'approval');

-- ----------------------------------------------------------------------------
-- 2. TABLES
-- ----------------------------------------------------------------------------

-- 2.1 DEPARTMENTS ------------------------------------------------------------
create table public.departments (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (char_length(code) between 2 and 10),
  name        text not null check (char_length(name) between 2 and 100),
  description text,
  head_ai_id  uuid, -- diisi setelah ai_employees dibuat (FK ditambahkan di bawah)
  budget      numeric(15,2) default 0 check (budget >= 0),
  status      text not null default 'active' check (status in ('active','inactive')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- 2.2 POSITIONS ---------------------------------------------------------------
create table public.positions (
  id             uuid primary key default gen_random_uuid(),
  title          text not null check (char_length(title) between 2 and 100),
  level          text not null default 'staff' check (level in ('c_level','managerial','senior','mid','junior')),
  department_id  uuid references public.departments(id) on delete set null,
  description    text,
  responsibilities jsonb not null default '[]'::jsonb,
  status         text not null default 'active' check (status in ('active','inactive')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- 2.3 PROFILES (1:1 dengan auth.users) ----------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  email         text not null unique,
  full_name     text not null default 'Pengguna Baru',
  role          public.user_role not null default 'viewer',
  department_id uuid references public.departments(id) on delete set null,
  phone         text,
  avatar_url    text,
  is_active     boolean not null default true,
  last_login_at timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- 2.4 AI EMPLOYEES ------------------------------------------------------------
create table public.ai_employees (
  id                   uuid primary key default gen_random_uuid(),
  employee_code        text not null unique check (employee_code ~ '^AI[0-9]{3}$'),
  full_name            text not null check (char_length(full_name) between 2 and 100),
  job_title            text not null,
  department_id        uuid not null references public.departments(id) on delete restrict,
  position_id          uuid references public.positions(id) on delete set null,
  reporting_manager_id uuid references public.ai_employees(id) on delete set null,
  job_description      text not null default '',
  skills               jsonb not null default '[]'::jsonb,
  system_instructions  text not null default '',
  provider             public.ai_provider not null default 'gemini',
  model                text not null default 'gemini-2.5-flash',
  temperature          numeric(3,2) not null default 0.70 check (temperature between 0 and 2),
  max_output_tokens    integer not null default 4096 check (max_output_tokens between 256 and 65536),
  status               public.ai_status not null default 'active',
  avatar_color         text not null default '#2563EB',
  created_by           uuid references public.profiles(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

alter table public.departments
  add constraint fk_departments_head_ai foreign key (head_ai_id)
  references public.ai_employees(id) on delete set null;

-- 2.5 AI INSTRUCTION LIBRARY --------------------------------------------------
create table public.ai_instructions (
  id             uuid primary key default gen_random_uuid(),
  ai_employee_id uuid not null references public.ai_employees(id) on delete cascade,
  title          text not null check (char_length(title) between 3 and 150),
  content        text not null check (char_length(content) between 3 and 8000),
  instruction_type public.instruction_type not null default 'behavior',
  priority       integer not null default 0,
  is_active      boolean not null default true,
  version        integer not null default 1,
  created_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- 2.6 AI TASKS ----------------------------------------------------------------
create table public.ai_tasks (
  id                uuid primary key default gen_random_uuid(),
  task_number       text not null unique,
  title             text not null check (char_length(title) between 3 and 200),
  description       text not null default '',
  assigned_ai_id    uuid not null references public.ai_employees(id) on delete restrict,
  created_by        uuid references auth.users(id) on delete set null,
  conversation_id   uuid, -- FK ditambahkan setelah tabel conversations
  collaboration_id  uuid, -- FK ditambahkan setelah tabel ai_collaborations
  priority          public.task_priority not null default 'medium',
  deadline          timestamptz,
  status            public.task_status not null default 'queued',
  progress          smallint not null default 0 check (progress between 0 and 100),
  result            jsonb, -- { summary, content, format }
  result_summary    text,
  provider_used     text,
  model_used        text,
  tokens_prompt     integer,
  tokens_completion integer,
  tokens_total      integer generated always as (coalesce(tokens_prompt,0) + coalesce(tokens_completion,0)) stored,
  cost_usd          numeric(12,6),
  duration_ms       integer,
  error_message     text,
  retry_count       integer not null default 0,
  requires_approval boolean not null default false,
  approval_type     public.approval_type,
  approval_id       uuid, -- FK ditambahkan setelah tabel approvals
  quality_rating    smallint check (quality_rating between 1 and 5),
  revision_count    integer not null default 0,
  created_at        timestamptz not null default now(),
  started_at        timestamptz,
  completed_at      timestamptz,
  updated_at        timestamptz not null default now()
);

-- 2.7 AI TASK LOGS (timeline eksekusi) ----------------------------------------
create table public.ai_task_logs (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.ai_tasks(id) on delete cascade,
  log_level  public.log_level not null default 'info',
  message    text not null,
  payload    jsonb,
  created_at timestamptz not null default now()
);

-- 2.8 TASK QUEUE (antrian + retry backoff) ------------------------------------
create table public.task_queue (
  id              uuid primary key default gen_random_uuid(),
  task_id         uuid not null unique references public.ai_tasks(id) on delete cascade,
  status          public.queue_status not null default 'pending',
  attempts        integer not null default 0,
  max_attempts    integer not null default 3 check (max_attempts between 1 and 10),
  next_attempt_at timestamptz not null default now(),
  last_error      text,
  locked_at       timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- 2.9 AI COLLABORATIONS -------------------------------------------------------
create table public.ai_collaborations (
  id              uuid primary key default gen_random_uuid(),
  title           text not null default 'Kolaborasi AI',
  objective       text not null check (char_length(objective) between 10 and 4000),
  status          public.collab_status not null default 'planning',
  team_lead_ai_id uuid references public.ai_employees(id) on delete set null,
  final_output    text,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table public.ai_collaboration_participants (
  id               uuid primary key default gen_random_uuid(),
  collaboration_id uuid not null references public.ai_collaborations(id) on delete cascade,
  ai_employee_id   uuid not null references public.ai_employees(id) on delete cascade,
  role_in_team     text not null default 'contributor' check (role_in_team in ('lead','contributor','reviewer')),
  focus            text not null default '',
  sequence         integer not null default 1,
  status           public.participant_status not null default 'pending',
  completed_at     timestamptz,
  unique (collaboration_id, ai_employee_id)
);

create table public.ai_collaboration_messages (
  id               uuid primary key default gen_random_uuid(),
  collaboration_id uuid not null references public.ai_collaborations(id) on delete cascade,
  sender_type      public.sender_type not null default 'ai',
  ai_employee_id   uuid references public.ai_employees(id) on delete set null,
  content          text not null,
  created_at       timestamptz not null default now()
);

-- 2.10 APPROVALS ---------------------------------------------------------------
create table public.approvals (
  id                   uuid primary key default gen_random_uuid(),
  approval_number      text not null unique,
  approval_type        public.approval_type not null,
  title                text not null check (char_length(title) between 3 and 200),
  description          text not null default '',
  payload              jsonb not null default '{}'::jsonb,
  risk_level           public.risk_level not null default 'medium',
  requested_by_ai_id   uuid references public.ai_employees(id) on delete set null,
  requested_by_user_id uuid references auth.users(id) on delete set null,
  task_id              uuid, -- FK ditambahkan setelah ai_tasks
  assigned_role        public.user_role not null default 'owner',
  status               public.approval_status not null default 'pending',
  decided_by           uuid references auth.users(id) on delete set null,
  decision_note        text,
  decided_at           timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- 2.11 AI USAGE LOGS (token & biaya aktual) ------------------------------------
create table public.ai_usage_logs (
  id                uuid primary key default gen_random_uuid(),
  ai_employee_id    uuid references public.ai_employees(id) on delete set null,
  task_id           uuid references public.ai_tasks(id) on delete set null,
  conversation_id   uuid, -- FK setelah conversations
  provider          text not null,
  model             text not null,
  operation         text not null default 'task' check (operation in ('task','chat','collaboration','orchestration')),
  prompt_tokens     integer not null default 0 check (prompt_tokens >= 0),
  completion_tokens integer not null default 0 check (completion_tokens >= 0),
  total_tokens      integer generated always as (prompt_tokens + completion_tokens) stored,
  cost_usd          numeric(12,6) not null default 0 check (cost_usd >= 0),
  duration_ms       integer,
  status            text not null default 'success' check (status in ('success','error')),
  error_message     text,
  created_at        timestamptz not null default now()
);

-- 2.12 ACTIVITY LOGS (audit trail) ----------------------------------------------
create table public.activity_logs (
  id          uuid primary key default gen_random_uuid(),
  actor_type  public.actor_type not null default 'system',
  actor_id    uuid,
  actor_name  text not null default 'SYSTEM',
  action      text not null,
  entity_type text not null,
  entity_id   uuid,
  description text not null default '',
  metadata    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

-- 2.13 CONVERSATIONS & MESSAGES (AI Workspace) ---------------------------------
create table public.conversations (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  title          text not null default 'Percakapan Baru',
  ai_employee_id uuid references public.ai_employees(id) on delete set null,
  mode           text not null default 'chat' check (mode in ('chat','task')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_type     public.sender_type not null,
  ai_employee_id  uuid references public.ai_employees(id) on delete set null,
  content         text not null default '',
  task_id         uuid, -- FK setelah ai_tasks (circular-safe: ditambahkan di bawah)
  created_at      timestamptz not null default now()
);

-- 2.14 NOTIFICATIONS -------------------------------------------------------------
create table public.notifications (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid references auth.users(id) on delete cascade,
  target_role       public.user_role,
  title             text not null,
  message           text not null default '',
  notification_type public.notification_type not null default 'info',
  link              text,
  is_read           boolean not null default false,
  read_at           timestamptz,
  created_at        timestamptz not null default now()
);

-- 2.15 APP SETTINGS (key-value) ---------------------------------------------------
create table public.app_settings (
  key         text primary key,
  value       jsonb not null,
  description text,
  updated_by  uuid references auth.users(id) on delete set null,
  updated_at  timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 3. FOREIGN KEYS (deferred untuk menghindari circular dependency)
-- ----------------------------------------------------------------------------
alter table public.ai_tasks
  add constraint fk_tasks_conversation   foreign key (conversation_id)  references public.conversations(id) on delete set null,
  add constraint fk_tasks_collaboration  foreign key (collaboration_id) references public.ai_collaborations(id) on delete set null,
  add constraint fk_tasks_approval       foreign key (approval_id)      references public.approvals(id)     on delete set null;

alter table public.approvals
  add constraint fk_approvals_task foreign key (task_id) references public.ai_tasks(id) on delete set null;

alter table public.ai_usage_logs
  add constraint fk_usage_conversation foreign key (conversation_id) references public.conversations(id) on delete set null;

alter table public.messages
  add constraint fk_messages_task foreign key (task_id) references public.ai_tasks(id) on delete set null;

-- ----------------------------------------------------------------------------
-- 4. INDEXES
-- ----------------------------------------------------------------------------
create index idx_profiles_role          on public.profiles(role);
create index idx_profiles_department    on public.profiles(department_id);
create index idx_ai_emp_department      on public.ai_employees(department_id);
create index idx_ai_emp_status          on public.ai_employees(status);
create index idx_ai_emp_reporting       on public.ai_employees(reporting_manager_id);
create index idx_instructions_ai        on public.ai_instructions(ai_employee_id);
create index idx_instructions_active    on public.ai_instructions(ai_employee_id, is_active);
create index idx_tasks_status           on public.ai_tasks(status);
create index idx_tasks_ai               on public.ai_tasks(assigned_ai_id);
create index idx_tasks_created_by       on public.ai_tasks(created_by);
create index idx_tasks_created_at       on public.ai_tasks(created_at desc);
create index idx_tasks_approval_type    on public.ai_tasks(approval_type) where requires_approval = true;
create index idx_task_logs_task         on public.ai_task_logs(task_id, created_at);
create index idx_queue_status_next      on public.task_queue(status, next_attempt_at);
create index idx_collab_status          on public.ai_collaborations(status);
create index idx_collab_participants    on public.ai_collaboration_participants(collaboration_id, sequence);
create index idx_collab_messages        on public.ai_collaboration_messages(collaboration_id, created_at);
create index idx_approvals_status       on public.approvals(status, created_at desc);
create index idx_approvals_type         on public.approvals(approval_type);
create index idx_usage_ai               on public.ai_usage_logs(ai_employee_id, created_at desc);
create index idx_usage_created          on public.ai_usage_logs(created_at desc);
create index idx_usage_provider         on public.ai_usage_logs(provider, created_at desc);
create index idx_usage_task             on public.ai_usage_logs(task_id);
create index idx_activity_created       on public.activity_logs(created_at desc);
create index idx_activity_entity        on public.activity_logs(entity_type, entity_id);
create index idx_conversations_user     on public.conversations(user_id, updated_at desc);
create index idx_messages_conversation  on public.messages(conversation_id, created_at);
create index idx_notifications_user     on public.notifications(user_id, is_read, created_at desc);
create index idx_notifications_role     on public.notifications(target_role, is_read, created_at desc);

-- ----------------------------------------------------------------------------
-- 5. TRIGGERS
-- ----------------------------------------------------------------------------

-- 5.1 updated_at otomatis
create or replace function public.fn_set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_departments_updated    before update on public.departments   for each row execute function public.fn_set_updated_at();
create trigger trg_positions_updated      before update on public.positions     for each row execute function public.fn_set_updated_at();
create trigger trg_profiles_updated       before update on public.profiles      for each row execute function public.fn_set_updated_at();
create trigger trg_ai_employees_updated   before update on public.ai_employees  for each row execute function public.fn_set_updated_at();
create trigger trg_ai_instructions_upd    before update on public.ai_instructions for each row execute function public.fn_set_updated_at();
create trigger trg_ai_tasks_updated       before update on public.ai_tasks      for each row execute function public.fn_set_updated_at();
create trigger trg_task_queue_updated     before update on public.task_queue    for each row execute function public.fn_set_updated_at();
create trigger trg_collab_updated         before update on public.ai_collaborations for each row execute function public.fn_set_updated_at();
create trigger trg_approvals_updated      before update on public.approvals     for each row execute function public.fn_set_updated_at();
create trigger trg_conversations_updated  before update on public.conversations for each row execute function public.fn_set_updated_at();

-- 5.2 Nomor dokumen otomatis (task & approval)
create or replace function public.fn_set_document_number() returns trigger
language plpgsql as $$
begin
  if new.task_number is null or new.task_number = '' then
    new.task_number := 'TSK-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  end if;
  return new;
end;
$$;

create trigger trg_ai_tasks_number before insert on public.ai_tasks
  for each row execute function public.fn_set_document_number();

create or replace function public.fn_set_approval_number() returns trigger
language plpgsql as $$
begin
  if new.approval_number is null or new.approval_number = '' then
    new.approval_number := 'APR-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  end if;
  return new;
end;
$$;

create trigger trg_approvals_number before insert on public.approvals
  for each row execute function public.fn_set_approval_number();

-- 5.3 Guard: user biasa tidak boleh mengubah role/status/penempatan sendiri
create or replace function public.fn_guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role
     or new.is_active is distinct from old.is_active
     or new.department_id is distinct from old.department_id then
    if not public.fn_is_exec() then
      raise exception 'Hanya Owner/Admin yang dapat mengubah role, status aktif, atau penempatan departemen pengguna.';
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_profiles_guard before update on public.profiles
  for each row execute function public.fn_guard_profile_update();

-- 5.4 Guard: tugas yang sudah final tidak boleh diubah statusnya sembarangan
create or replace function public.fn_guard_task_status() returns trigger
language plpgsql as $$
begin
  if old.status in ('completed','cancelled') and new.status <> old.status then
    if new.status = 'failed' and new.retry_count > old.retry_count then
      null; -- retry yang sah oleh sistem
    else
      raise exception 'Task dengan status % bersifat final dan tidak dapat diubah.', old.status;
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_ai_tasks_guard before update on public.ai_tasks
  for each row execute function public.fn_guard_task_status();

-- 5.5 Auto-create profile saat user baru mendaftar (user pertama = Owner/CEO)
create or replace function public.fn_handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_is_first boolean;
  v_role     public.user_role;
  v_name     text;
begin
  select not exists (select 1 from public.profiles) into v_is_first;
  v_role := case when v_is_first then 'owner'::public.user_role else 'viewer'::public.user_role end;
  v_name := nullif(new.raw_user_meta_data->>'full_name', '');
  if v_name is null then
    v_name := split_part(new.email, '@', 1);
  end if;

  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email, v_name, v_role);

  insert into public.activity_logs (actor_type, actor_id, actor_name, action, entity_type, entity_id, description)
  values ('human', new.id, v_name, 'AUTH_SIGNUP', 'profiles', new.id,
          case when v_is_first then 'Pengguna pertama mendaftar & ditetapkan sebagai Owner/CEO'
               else 'Pengguna baru mendaftar sebagai Viewer' end);

  insert into public.notifications (user_id, title, message, notification_type)
  values (new.id, 'Selamat Datang di GENORA DIGITAL',
          'Akun Anda berhasil dibuat sebagai ' || v_role::text || '.', 'success');

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.fn_handle_new_user();

-- ----------------------------------------------------------------------------
-- 6. KOMEN (dokumentasi kolom penting)
-- ----------------------------------------------------------------------------
comment on table public.ai_employees   is 'Karyawan AI GENORA (15 unit, seed AI001-AI015)';
comment on table public.ai_tasks       is 'Pekerjaan yang didelegasikan ke AI; hasil disimpan di kolom result (jsonb)';
comment on table public.task_queue     is 'Antrian eksekusi backend dengan mekanisme retry & exponential backoff';
comment on table public.ai_usage_logs  is 'Pencatatan token & estimasi biaya aktual dari setiap panggilan AI';
comment on table public.activity_logs  is 'Audit trail seluruh aktivitas penting (trigger + aplikasi)';
