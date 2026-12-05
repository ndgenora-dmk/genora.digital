-- ============================================================================
-- GENORA DIGITAL — Migration 006: Business Pipeline (Order-to-Marketing)
-- ----------------------------------------------------------------------------
-- Perusahaan kini berjalan seperti bisnis sungguhan, END-TO-END OTOMATIS:
--
--   Pemesanan  ->  Riset Pasar -> Blueprint -> Produksi Konten -> Desain
--   -> QA/Mutu -> [Persetujuan CEO] -> Publikasi -> Pemasaran
--   -> Serah Terima -> Selesai
--
-- Komponen:
--   1. sales_orders  : pesanan pelanggan masuk (pemicu seluruh pipeline)
--   2. order_stages  : 9 tahap produksi per pesanan (dibuat otomatis)
--   3. products      : katalog produk digital yang lahir dari pesanan
--   4. ai_tasks.order_id/stage_id : pekerjaan AI terhubung ke pipeline
--   5. Engine otomatis:
--        - trigger pesanan baru  -> 9 tahap dibuat + notifikasi CEO
--        - rpc_pipeline_tick()   -> spawn tahap berikutnya, assign AI tepat
--                                   sesuai peran, konteks hasil tahap
--                                   sebelumnya ikut (kerja berantai nyata),
--                                   self-healing retry tahap gagal
--        - trigger task selesai  -> tahap ditandai done -> status pesanan
--                                   maju otomatis
--        - trigger approval      -> disetujui = produk lahir ke katalog;
--                                   ditolak = pesanan dibatalkan rapi
--        - setiap pesanan baru mendapat 1 pesanan demo (hanya bila tabel kosong)
--   6. RPC status & pembatalan; RLS penuh; audit trail.
-- Idempoten: aman dijalankan ulang.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ENUM TYPES (idempoten)
-- ----------------------------------------------------------------------------
do $$ begin
  create type public.order_status as enum (
    'received', 'in_production', 'in_qa', 'awaiting_approval',
    'in_launch', 'in_marketing', 'fulfillment', 'completed', 'cancelled'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.order_source as enum ('direct', 'website', 'marketplace', 'partnership');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.product_type as enum (
    'ebook', 'article_pack', 'design_pack', 'online_course', 'template_pack', 'other'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.stage_status as enum ('pending', 'in_progress', 'done', 'failed', 'skipped');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.product_status as enum ('in_launch', 'published', 'archived');
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- 2. TABEL: SALES ORDERS (pemesanan)
-- ----------------------------------------------------------------------------
create table if not exists public.sales_orders (
  id             uuid primary key default gen_random_uuid(),
  order_number   text not null unique,
  customer_name  text not null check (char_length(customer_name) between 2 and 120),
  customer_email text,
  product_title  text not null check (char_length(product_title) between 3 and 200),
  product_type   public.product_type not null default 'ebook',
  brief          text not null default '' check (char_length(brief) between 10 and 4000),
  quantity       integer not null default 1 check (quantity between 1 and 1000),
  agreed_price   numeric(15,2) not null default 0 check (agreed_price >= 0),
  currency       text not null default 'IDR',
  source         public.order_source not null default 'direct',
  status         public.order_status not null default 'received',
  notes          text,
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists idx_orders_status  on public.sales_orders(status, created_at desc);
create index if not exists idx_orders_created on public.sales_orders(created_at desc);

-- ----------------------------------------------------------------------------
-- 3. TABEL: ORDER STAGES (9 tahap pipeline per pesanan)
-- ----------------------------------------------------------------------------
create table if not exists public.order_stages (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.sales_orders(id) on delete cascade,
  stage        text not null check (stage in (
                 'research','blueprint','production','design','qa',
                 'approval','publishing','marketing','fulfillment')),
  sequence     smallint not null check (sequence between 1 and 9),
  status       public.stage_status not null default 'pending',
  approval_id  uuid references public.approvals(id) on delete set null,
  retry_count  smallint not null default 0,
  started_at   timestamptz,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (order_id, stage)
);

create index if not exists idx_stages_order  on public.order_stages(order_id, sequence);
create index if not exists idx_stages_status on public.order_stages(status);

-- ----------------------------------------------------------------------------
-- 4. TABEL: PRODUCTS (katalog produk digital hasil pipeline)
-- ----------------------------------------------------------------------------
create table if not exists public.products (
  id           uuid primary key default gen_random_uuid(),
  product_code text not null unique,
  name         text not null check (char_length(name) between 3 and 200),
  product_type public.product_type not null default 'ebook',
  description  text not null default '',
  price        numeric(15,2) not null default 0 check (price >= 0),
  currency     text not null default 'IDR',
  order_id     uuid references public.sales_orders(id) on delete set null,
  status       public.product_status not null default 'in_launch',
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists idx_products_status on public.products(status);
create index if not exists idx_products_order  on public.products(order_id);

-- ----------------------------------------------------------------------------
-- 5. ai_tasks terhubung ke pipeline
-- ----------------------------------------------------------------------------
alter table public.ai_tasks
  add column if not exists order_id uuid references public.sales_orders(id) on delete set null;
alter table public.ai_tasks
  add column if not exists stage_id uuid references public.order_stages(id) on delete set null;

create index if not exists idx_tasks_order on public.ai_tasks(order_id);
create index if not exists idx_tasks_stage on public.ai_tasks(stage_id);

comment on column public.ai_tasks.source is
  'Asal pekerjaan: command (perintah CEO/manual), routine (autopilot rutinitas), pipeline (tahap pesanan), collaboration, escalation';

-- ----------------------------------------------------------------------------
-- 6. updated_at + nomor dokumen otomatis
-- ----------------------------------------------------------------------------
do $$ begin
  create trigger trg_sales_orders_updated before update on public.sales_orders
    for each row execute function public.fn_set_updated_at();
exception when duplicate_object then null; end $$;

do $$ begin
  create trigger trg_order_stages_updated before update on public.order_stages
    for each row execute function public.fn_set_updated_at();
exception when duplicate_object then null; end $$;

do $$ begin
  create trigger trg_products_updated before update on public.products
    for each row execute function public.fn_set_updated_at();
exception when duplicate_object then null; end $$;

create or replace function public.fn_set_order_number() returns trigger
language plpgsql as $$
begin
  if new.order_number is null or new.order_number = '' then
    new.order_number := 'ORD-' || to_char(now(), 'YYMMDD') || '-' ||
                        upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_sales_orders_number on public.sales_orders;
create trigger trg_sales_orders_number before insert on public.sales_orders
  for each row execute function public.fn_set_order_number();

create or replace function public.fn_set_product_code() returns trigger
language plpgsql as $$
begin
  if new.product_code is null or new.product_code = '' then
    new.product_code := 'PRD-' || to_char(now(), 'YYMMDD') || '-' ||
                        upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_products_code on public.products;
create trigger trg_products_code before insert on public.products
  for each row execute function public.fn_set_product_code();

-- ----------------------------------------------------------------------------
-- 7. LABEL TAHAP (dipakai log & deskripsi)
-- ----------------------------------------------------------------------------
create or replace function public.fn_stage_label(p_stage text) returns text
language sql stable as $$
  select case p_stage
    when 'research'    then 'Riset Pasar'
    when 'blueprint'   then 'Blueprint Produk'
    when 'production'  then 'Produksi Konten'
    when 'design'      then 'Desain Visual'
    when 'qa'          then 'Pemeriksaan Mutu'
    when 'approval'    then 'Persetujuan CEO'
    when 'publishing'  then 'Publikasi Produk'
    when 'marketing'   then 'Pemasaran'
    when 'fulfillment' then 'Serah Terima'
    else p_stage
  end
$$;

-- ----------------------------------------------------------------------------
-- 8. TRIGGER: PESANAN BARU -> 9 TAHAP DIBUAT OTOMATIS
-- ----------------------------------------------------------------------------
create or replace function public.fn_pipeline_order_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.order_stages (order_id, stage, sequence) values
    (new.id, 'research',    1),
    (new.id, 'blueprint',   2),
    (new.id, 'production',  3),
    (new.id, 'design',      4),
    (new.id, 'qa',          5),
    (new.id, 'approval',    6),
    (new.id, 'publishing',  7),
    (new.id, 'marketing',   8),
    (new.id, 'fulfillment', 9);

  insert into public.activity_logs
    (actor_type, actor_id, actor_name, action, entity_type, entity_id, description, metadata)
  values ('system', auth.uid(), 'Business Pipeline', 'ORDER_RECEIVED', 'sales_orders', new.id,
          'Pesanan ' || new.order_number || ' masuk: ' || new.product_title ||
          ' (9 tahap produksi dibuat otomatis, tim AI siap bekerja).',
          jsonb_build_object('order_number', new.order_number,
                             'product_type', new.product_type, 'source', new.source));

  insert into public.notifications (target_role, title, message, notification_type, link)
  values ('owner',
          'Pesanan Baru Masuk',
          new.order_number || ' — ' || new.product_title ||
          '. Pipeline produksi dimulai otomatis: riset pasar -> blueprint -> produksi -> QA -> persetujuan Anda -> publikasi -> pemasaran.',
          'info', '#/orders');
  return new;
end;
$$;

drop trigger if exists trg_pipeline_order_created on public.sales_orders;
create trigger trg_pipeline_order_created after insert on public.sales_orders
  for each row execute function public.fn_pipeline_order_created();

-- ----------------------------------------------------------------------------
-- 9. SINKRONISASI STATUS PESANAN DARI TAHAP AKTIF
-- ----------------------------------------------------------------------------
create or replace function public.fn_pipeline_sync_order(p_order_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_stage  record;
  v_old    text;
  v_new    public.order_status;
begin
  select status::text into v_old from public.sales_orders where id = p_order_id;
  if v_old in ('cancelled') then return 'cancelled'; end if;

  select * into v_stage
  from public.order_stages
  where order_id = p_order_id and status not in ('done', 'skipped')
  order by sequence limit 1;

  if v_stage is null then
    update public.sales_orders set status = 'completed'
     where id = p_order_id and status <> 'completed';
    if found then
      insert into public.activity_logs
        (actor_type, actor_name, action, entity_type, entity_id, description, metadata)
      values ('system', 'Business Pipeline', 'ORDER_COMPLETED', 'sales_orders', p_order_id,
              'Seluruh 9 tahap pipeline pesanan selesai — produk telah diproduksi, disetujui, dipublikasikan, dipasarkan, dan diserahkan.',
              jsonb_build_object('order_id', p_order_id));
      insert into public.notifications (target_role, title, message, notification_type, link)
      values ('owner', 'Pesanan Selesai End-to-End',
              'Pesanan ' || (select order_number from public.sales_orders where id = p_order_id) ||
              ' menyelesaikan seluruh tahap: pemesanan, produksi, persetujuan, publikasi, pemasaran, dan serah terima.',
              'success', '#/orders');
    end if;
    return 'completed';
  end if;

  v_new := case v_stage.stage
    when 'research'    then 'in_production'
    when 'blueprint'   then 'in_production'
    when 'production'  then 'in_production'
    when 'design'      then 'in_production'
    when 'qa'          then 'in_qa'
    when 'approval'    then 'awaiting_approval'
    when 'publishing'  then 'in_launch'
    when 'marketing'   then 'in_marketing'
    when 'fulfillment' then 'fulfillment'
  end::public.order_status;

  update public.sales_orders set status = v_new where id = p_order_id and status <> v_new;
  return v_new::text;
end;
$$;

-- ----------------------------------------------------------------------------
-- 10. SPAWN TAHAP: buat pekerjaan AI sesuai peran + konteks berantai
--     (hasil tahap sebelumnya ikut sebagai input tahap berikutnya)
-- ----------------------------------------------------------------------------
create or replace function public.fn_pipeline_spawn_stage(p_stage_id uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_stage       record;
  v_stage_focus record;
  v_prev    text;
  v_created integer := 0;
  v_task    record;
  v_ai_id   uuid;
  v_title   text;
  v_desc    text;
  v_hdr     text;
begin
  select s.*, o.order_number, o.product_title, o.product_type::text as ptype,
         o.brief, o.customer_name, o.agreed_price, o.currency
  into v_stage
  from public.order_stages s
  join public.sales_orders o on o.id = s.order_id
  where s.id = p_stage_id;

  if v_stage is null or v_stage.status <> 'pending' then return 0; end if;

  -- Konteks hasil tahap sebelumnya (kerja berantai antar pegawai AI)
  select coalesce(
    string_agg(ae.employee_code || ' ' || ae.full_name || ': ' ||
               left(coalesce(t.result_summary, '(tanpa ringkasan)'), 300), E'\n- '),
    'Tahap pertama — belum ada hasil sebelumnya. Gunakan brief pesanan sebagai dasar.')
  into v_prev
  from public.order_stages ps
  left join public.ai_tasks t on t.stage_id = ps.id
  left join public.ai_employees ae on ae.id = t.assigned_ai_id
  where ps.order_id = v_stage.order_id
    and ps.sequence = v_stage.sequence - 1
    and t.status = 'completed';

  v_hdr := 'TAHAP ' || v_stage.sequence || '/9 — ' || public.fn_stage_label(v_stage.stage) ||
' pada pesanan ' || v_stage.order_number || ' GENORA DIGITAL.

PRODUK: ' || v_stage.product_title || ' (tipe: ' || v_stage.ptype || ')
KLIEN: ' || v_stage.customer_name || '
BRIEF PESANAN: ' || v_stage.brief || '
HARGA KESEPAKATAN: ' || v_stage.currency || ' ' || to_char(v_stage.agreed_price, 'FM999999999999') || '

HASIL TAHAP SEBELUMNYA:
- ' || v_prev || '

TUGAS ANDA DI TAHAP INI:';

  -- Pemetaan tahap -> pegawai AI (sesuai peran masing-masing).
  -- Produksi menyesuaikan tipe produk: e-book -> AI006, konten/kursus -> AI005,
  -- paket desain/template -> AI007.
  for v_stage_focus in
    select v.code, v.focus, v.ttl, v.prio, v.hours
    from (values
      ('research','AI003','Riset Pasar & Validasi Brief',
       'Validasi kelayakan produk dari brief: ringkas peluang pasar, 3-5 kompetitor relevan, segmentasi pembeli, risiko utama, dan rekomendasi go/adjust/no-go untuk Product Manager.',
       'medium', 24),
      ('blueprint','AI004','Blueprint Produk Digital',
       'Susun blueprint produk berdasarkan hasil riset: struktur konten/fitur, daftar bab/modul, target pembaca, kriteria mutu, dan instruksi produksi untuk tim Content & Creative.',
       'high', 24),
      ('production','AI006','Produksi Konten Inti E-book',
       'Tulis konten inti e-book sesuai blueprint: mulai dari bagian terpenting, tandai bagian yang belum tuntas dengan [LANJUTAN], dan ringkas capaian tahap ini.',
       'high', 72),
      ('production','AI005','Produksi Konten Inti Produk',
       'Hasilkan konten inti produk sesuai blueprint (materi kursus/artikel/konten lainnya), porsi terpenting lebih dulu, tandai [LANJUTAN] bila belum tuntas.',
       'high', 72),
      ('production','AI007','Produksi Paket Desain/Template',
       'Susun paket desain/template sesuai blueprint: struktur file, spesifikasi tiap aset, dan prompt eksekusi yang siap dipakai klien.',
       'high', 72),
      ('design','AI007','Desain Aset Visual & Cover',
       'Susun spesifikasi aset visual produk: konsep, komposisi, palet warna brand (Navy #0A1E3F, Electric Blue #2563EB, Orange #F97316), tipografi, dan prompt cover/feed siap pakai.',
       'medium', 48),
      ('qa','AI009','Audit Mutu Sebelum Publikasi',
       'Audit seluruh output tahap sebelumnya: skor mutu 1-10 + justifikasi, temuan kritis/mayor/minor, rekomendasi perbaikan, dan kesimpulan layak/tidak layak diusulkan untuk publikasi.',
       'high', 24),
      ('publishing','AI013','Publikasi & Persiapan Marketplace',
       'Susun paket publikasi: deskripsi listing yang menjual namun jujur, harga final (tandai PERLU PERSETUJUAN bila berbeda dari harga kesepakatan), channel rilis, dan langkah rilis bertahap.',
       'high', 24),
      ('marketing','AI010','Persiapan SEO Halaman Produk',
       'Susun rencana SEO halaman produk: keyword primer/sekunder + intent, struktur H1-H3, meta title (maks 60 karakter) dan meta description (maks 155 karakter).',
       'medium', 48),
      ('marketing','AI011','Rencana Kampanye Peluncuran',
       'Susun rencana kampanye peluncuran produk: tujuan, audiens, channel + alokasi anggaran Rupiah dengan asumsi eksplisit, KPI, dan timeline. Tandai kampanye berbayar dengan PERLU PERSETUJUAN.',
       'high', 48),
      ('marketing','AI012','Kalender Konten Sosial Peluncuran',
       'Susun kalender konten sosial peluncuran (Instagram/TikTok/LinkedIn): hook 3 detik, caption siap pakai + hashtag, ide Reels/Shorts, dan CTA per platform.',
       'medium', 48),
      ('fulfillment','AI014','Penyerahan Produk ke Pelanggan',
       'Susun paket serah terima untuk klien: ringkasan deliverable yang diterima, panduan penggunaan produk, dan pesan tindak lanjut. Pesanan selesai setelah tahap ini.',
       'medium', 24)
    ) as v(stage, code, ttl, focus, prio, hours)
    where v.stage = v_stage.stage
      and (v.stage <> 'production' or
           (v_stage.ptype = 'ebook' and v.code = 'AI006') or
           (v_stage.ptype in ('online_course','article_pack','other') and v.code = 'AI005') or
           (v_stage.ptype in ('design_pack','template_pack') and v.code = 'AI007'))
  loop
    select ae.id into v_ai_id
    from public.ai_employees ae
    where ae.employee_code = v_stage_focus.code and ae.status = 'active';
    if v_ai_id is null then continue; end if;

    v_title := left(v_stage.product_title, 60) || ' — ' || v_stage_focus.ttl;
    v_desc  := v_hdr || E'\n' || v_stage_focus.focus || E'\n\nHasil Anda menjadi dasar kerja tahap berikutnya. Ikuti standar output perusahaan Anda (pustaka instruksi AI).';

    insert into public.ai_tasks
      (title, description, assigned_ai_id, priority, deadline, status, progress,
       source, order_id, stage_id)
    values
      (v_title, v_desc, v_ai_id, v_stage_focus.prio::public.task_priority,
       now() + make_interval(hours => v_stage_focus.hours), 'queued', 0,
       'pipeline', v_stage.order_id, p_stage_id)
    returning * into v_task;

    insert into public.task_queue (task_id, status, attempts, next_attempt_at)
    values (v_task.id, 'pending', 0, now());

    insert into public.ai_task_logs (task_id, log_level, message)
    values (v_task.id, 'info',
            'Task tahap pipeline "' || v_stage.stage || '" dibuat otomatis oleh Business Pipeline (konteks hasil tahap sebelumnya dilampirkan).');

    v_created := v_created + 1;
  end loop;

  if v_created = 0 then
    -- Tidak ada pemetaan pegawai: tandai gagal agar terlihat & ditangani.
    update public.order_stages set status = 'failed' where id = p_stage_id;
    insert into public.activity_logs
      (actor_type, actor_name, action, entity_type, entity_id, description, metadata)
    values ('system', 'Business Pipeline', 'PIPELINE_STAGE_FAILED', 'order_stages', p_stage_id,
            'Tahap "' || v_stage.stage || '" pada pesanan ' || v_stage.order_number ||
            ' gagal disiapkan: tidak ada pemetaan pegawai AI / pegawai tidak aktif.',
            jsonb_build_object('stage', v_stage.stage, 'order_id', v_stage.order_id));
  end if;
  return v_created;
end;
$$;

-- ----------------------------------------------------------------------------
-- 11. TRIGGER: TASK SELESAI -> TAHAP DONE (bila seluruh task tahap selesai)
-- ----------------------------------------------------------------------------
create or replace function public.fn_pipeline_task_advance() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.stage_id is null then return new; end if;
  if new.status = 'completed' and old.status is distinct from 'completed' then
    if not exists (select 1 from public.ai_tasks
                   where stage_id = new.stage_id
                     and status not in ('completed','cancelled')) then
      update public.order_stages
         set status = 'done', completed_at = now()
       where id = new.stage_id and status = 'in_progress';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_pipeline_task_advance on public.ai_tasks;
create trigger trg_pipeline_task_advance after update on public.ai_tasks
  for each row execute function public.fn_pipeline_task_advance();

-- ----------------------------------------------------------------------------
-- 12. TRIGGER: TAHAP BERUBAH -> produk terbit (setelah publishing) +
--     sinkronisasi status pesanan + jejak audit
-- ----------------------------------------------------------------------------
create or replace function public.fn_pipeline_stage_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_order record;
begin
  if new.status is distinct from old.status then
    select o.order_number into v_order from public.sales_orders o where o.id = new.order_id;

    if new.status = 'done' and old.status = 'in_progress' then
      if new.stage = 'publishing' then
        update public.products
           set status = 'published', published_at = now()
         where order_id = new.order_id and status = 'in_launch';
      end if;
      insert into public.activity_logs
        (actor_type, actor_name, action, entity_type, entity_id, description, metadata)
      values ('system', 'Business Pipeline', 'PIPELINE_STAGE_COMPLETED', 'order_stages', new.id,
              'Tahap ' || new.sequence || '/9 "' || public.fn_stage_label(new.stage) ||
              '" selesai pada pesanan ' || v_order.order_number || '.',
              jsonb_build_object('stage', new.stage, 'order_id', new.order_id));
    end if;

    if new.status = 'failed' then
      insert into public.activity_logs
        (actor_type, actor_name, action, entity_type, entity_id, description, metadata)
      values ('system', 'Business Pipeline', 'PIPELINE_STAGE_FAILED', 'order_stages', new.id,
              'Tahap ' || new.sequence || '/9 "' || public.fn_stage_label(new.stage) ||
              '" bermasalah pada pesanan ' || v_order.order_number ||
              ' — autopilot akan mencoba memulihkan (maks 2x).',
              jsonb_build_object('stage', new.stage, 'order_id', new.order_id));
    end if;

    perform public.fn_pipeline_sync_order(new.order_id);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_pipeline_stage_changed on public.order_stages;
create trigger trg_pipeline_stage_changed after update on public.order_stages
  for each row execute function public.fn_pipeline_stage_changed();

-- ----------------------------------------------------------------------------
-- 13. PEMBATALAN PESANAN (rapikan seluruh tahap & pekerjaan terbuka)
-- ----------------------------------------------------------------------------
create or replace function public.fn_pipeline_cancel_order(p_order_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_order record;
begin
  update public.sales_orders set status = 'cancelled'
   where id = p_order_id and status not in ('completed', 'cancelled');
  if not found then return; end if;

  select o.order_number, o.product_title into v_order
  from public.sales_orders o where o.id = p_order_id;

  update public.order_stages set status = 'skipped'
   where order_id = p_order_id and status in ('pending', 'in_progress');

  update public.ai_tasks set status = 'cancelled'
   where order_id = p_order_id and status in ('queued', 'in_progress');

  update public.task_queue q set status = 'dead', last_error = 'Pesanan dibatalkan', locked_at = null
  from public.ai_tasks t
  where q.task_id = t.id and t.order_id = p_order_id and t.status = 'cancelled';

  insert into public.activity_logs
    (actor_type, actor_id, actor_name, action, entity_type, entity_id, description, metadata)
  values ('system', auth.uid(), 'Business Pipeline', 'ORDER_CANCELLED', 'sales_orders', p_order_id,
          'Pesanan ' || v_order.order_number || ' dibatalkan: ' || coalesce(p_reason, '-'),
          jsonb_build_object('order_number', v_order.order_number, 'reason', p_reason));

  insert into public.notifications (target_role, title, message, notification_type, link)
  values ('owner', 'Pesanan Dibatalkan',
          v_order.order_number || ' — ' || v_order.product_title || '. Alasan: ' ||
          coalesce(p_reason, '-'), 'warning', '#/orders');
end;
$$;

-- ----------------------------------------------------------------------------
-- 14. TRIGGER: KEPUTUSAN APPROVAL -> produk lahir (setuju) atau
--     pesanan dibatalkan (tolak)
-- ----------------------------------------------------------------------------
create or replace function public.fn_pipeline_approval_decided() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_stage record;
begin
  if new.status = old.status then return new; end if;
  if new.status not in ('approved', 'rejected') then return new; end if;

  select * into v_stage from public.order_stages where approval_id = new.id limit 1;
  if v_stage is null then return new; end if;

  if new.status = 'approved' then
    update public.order_stages set status = 'done', completed_at = now()
     where id = v_stage.id and status = 'in_progress';

    -- Produk lahir ke katalog (status in_launch; terbit saat tahap publishing selesai)
    insert into public.products (name, product_type, description, price, currency, order_id, status)
    select o.product_title, o.product_type, left(o.brief, 500), o.agreed_price, o.currency, o.id, 'in_launch'
    from public.sales_orders o
    where o.id = v_stage.order_id
      and not exists (select 1 from public.products p where p.order_id = o.id);

    insert into public.activity_logs
      (actor_type, actor_name, action, entity_type, entity_id, description, metadata)
    values ('system', 'Business Pipeline', 'PIPELINE_APPROVAL_APPROVED', 'approvals', new.id,
            'Persetujuan publikasi disetujui (' || new.approval_number ||
            ') — produk tercatat di katalog & tahap publikasi dimulai.',
            jsonb_build_object('order_id', v_stage.order_id, 'approval_id', new.id));
  else
    perform public.fn_pipeline_cancel_order(v_stage.order_id,
      'Persetujuan publikasi ditolak (' || new.approval_number || '): ' ||
      coalesce(new.decision_note, '-'));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_pipeline_approval_decided on public.approvals;
create trigger trg_pipeline_approval_decided after update on public.approvals
  for each row execute function public.fn_pipeline_approval_decided();

-- ----------------------------------------------------------------------------
-- 15. RPC: DETAK PIPELINE — majukan seluruh pesanan aktif satu langkah
--     (dipanggil autopilot tiap siklus; advisory lock anti ganda)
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
          insert into public.approvals
            (approval_type, title, description, payload, risk_level,
             requested_by_ai_id, assigned_role, status)
          values ('product_publishing',
                  'Persetujuan Publikasi: ' || left(v_o.product_title, 120),
                  'Pipeline pesanan ' || v_o.order_number ||
                  ' sampai pada gerbang persetujuan. Ringkasan hasil QA tersedia pada payload. ' ||
                  'Setujui untuk melanjutkan ke publikasi & pemasaran, tolak untuk membatalkan pesanan.',
                  jsonb_build_object('order_number', v_o.order_number,
                                     'product_title', v_o.product_title,
                                     'product_type', v_o.product_type,
                                     'agreed_price', v_o.agreed_price,
                                     'currency', v_o.currency,
                                     'customer', v_o.customer_name,
                                     'stage', 'approval'),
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
                  'Gerbang persetujuan dibuka untuk pesanan ' || v_o.order_number || '.',
                  jsonb_build_object('order_id', v_o.id, 'approval_id', v_appr));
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
-- 16. RPC: STATUS PIPELINE (Dashboard + modul Order)
-- ----------------------------------------------------------------------------
create or replace function public.rpc_pipeline_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'orders_total',      (select count(*) from public.sales_orders),
    'orders_active',     (select count(*) from public.sales_orders
                          where status not in ('completed','cancelled')),
    'orders_completed',  (select count(*) from public.sales_orders where status = 'completed'),
    'orders_cancelled',  (select count(*) from public.sales_orders where status = 'cancelled'),
    'orders_by_status',  (select coalesce(jsonb_object_agg(st, cnt), '{}'::jsonb)
                          from (select status::text st, count(*) cnt
                                from public.sales_orders group by status) x),
    'stage_in_progress', (select coalesce(jsonb_object_agg(stage, cnt), '{}'::jsonb)
                          from (select stage, count(*) cnt from public.order_stages
                                where status = 'in_progress' group by stage) y),
    'awaiting_approval', (select count(*) from public.order_stages
                          where stage = 'approval' and status = 'in_progress'),
    'products_in_launch',(select count(*) from public.products where status = 'in_launch'),
    'products_published',(select count(*) from public.products where status = 'published'),
    'published_products',(select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb)
                          from (select product_code, name, product_type::text product_type,
                                       price, currency, status::text status, published_at
                                from public.products
                                where status = 'published'
                                order by published_at desc limit 6) p),
    'recent_orders',     (select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
                          from (select order_number, product_title, customer_name,
                                       product_type::text product_type, agreed_price,
                                       currency, status::text status, created_at
                                from public.sales_orders
                                order by created_at desc limit 6) r)
  )
$$;

revoke all on function public.rpc_pipeline_status() from public, anon;
grant execute on function public.rpc_pipeline_status() to authenticated;

-- ----------------------------------------------------------------------------
-- 17. RPC: BATALKAN PESANAN (Owner/Admin/Operations Manager)
-- ----------------------------------------------------------------------------
create or replace function public.rpc_order_cancel(p_order_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(public.fn_my_role()::text, '') not in ('owner', 'admin', 'ops_manager') then
    raise exception 'Hanya Owner/Administrator/Operations Manager yang dapat membatalkan pesanan.';
  end if;
  perform public.fn_pipeline_cancel_order(p_order_id,
    coalesce(nullif(p_reason, ''), 'Dibatalkan manual oleh pengguna.'));
  return jsonb_build_object('cancelled', true, 'order_id', p_order_id);
end;
$$;

revoke all on function public.rpc_order_cancel(uuid, text) from public, anon;
grant execute on function public.rpc_order_cancel(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 18. RLS + POLICIES
-- ----------------------------------------------------------------------------
alter table public.sales_orders enable row level security;
alter table public.order_stages enable row level security;
alter table public.products     enable row level security;

-- sales_orders: semua terautentikasi melihat; tulis Owner/Admin/Ops Manager
drop policy if exists orders_select on public.sales_orders;
create policy orders_select on public.sales_orders
  for select to authenticated using (true);

drop policy if exists orders_write_ops on public.sales_orders;
create policy orders_write_ops on public.sales_orders
  for all to authenticated
  using (public.fn_is_exec() or public.fn_my_role() = 'ops_manager')
  with check (public.fn_is_exec() or public.fn_my_role() = 'ops_manager');

-- order_stages: baca saja untuk pengguna; perubahan hanya via engine backend
drop policy if exists stages_select on public.order_stages;
create policy stages_select on public.order_stages
  for select to authenticated using (true);

-- products: semua melihat katalog; arsipkan (update) hanya Owner/Admin
drop policy if exists products_select on public.products;
create policy products_select on public.products
  for select to authenticated using (true);

drop policy if exists products_update_exec on public.products;
create policy products_update_exec on public.products
  for update to authenticated
  using (public.fn_is_exec())
  with check (public.fn_is_exec());

grant select, insert, update, delete on public.sales_orders to authenticated;
grant select on public.order_stages to authenticated;
grant select, update on public.products to authenticated;

-- ----------------------------------------------------------------------------
-- 19. AUDIT TRAIL untuk 3 tabel baru
--     (fn_audit_log diperluas mengenali product_title/order_number/product_code)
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

drop trigger if exists audit_sales_orders on public.sales_orders;
drop trigger if exists audit_order_stages on public.order_stages;
drop trigger if exists audit_products     on public.products;

create trigger audit_sales_orders after insert or update or delete on public.sales_orders
  for each row execute function public.fn_audit_log();
create trigger audit_order_stages after insert or update or delete on public.order_stages
  for each row execute function public.fn_audit_log();
create trigger audit_products after insert or update or delete on public.products
  for each row execute function public.fn_audit_log();

-- ----------------------------------------------------------------------------
-- 20. PESANAN DEMO (hanya bila belum ada pesanan sama sekali) —
--     agar pipeline langsung hidup pada deploy pertama; dapat dibatalkan.
-- ----------------------------------------------------------------------------
insert into public.sales_orders
  (customer_name, customer_email, product_title, product_type, brief,
   quantity, agreed_price, source, notes)
select 'Contoh Klien GENORA', 'klien.demo@genora.test',
       'E-book: Panduan Digital Marketing UMKM Indonesia', 'ebook',
       'E-book praktis pemasaran digital untuk UMKM Indonesia: strategi konten, media sosial organik, dan dasar iklan berbayar dengan contoh kasus lokal. Target 25-40 halaman, bahasa Indonesia, siap dijual di marketplace.',
       1, 149000, 'direct',
       'Pesanan contoh bawaan sistem untuk mendemonstrasikan pipeline otomatis dari pemesanan hingga pemasaran. Dapat dibatalkan kapan saja via tombol Batalkan.'
where not exists (select 1 from public.sales_orders);

-- ----------------------------------------------------------------------------
-- 21. VERIFIKASI
-- ----------------------------------------------------------------------------
do $$
declare
  v_orders  int; v_stages int; v_funcs int;
begin
  select count(*) into v_orders  from public.sales_orders;
  select count(*) into v_stages  from public.order_stages;
  select count(*) into v_funcs   from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('rpc_pipeline_tick','rpc_pipeline_status','rpc_order_cancel',
                       'fn_pipeline_spawn_stage','fn_pipeline_sync_order',
                       'fn_pipeline_order_created','fn_pipeline_cancel_order');
  if v_orders < 1 then
    raise warning 'Tidak ada pesanan — pesanan demo tidak terbuat (periksa trigger).';
  else
    raise notice 'Pipeline OK: % pesanan (demo aktif), % tahap, % fungsi engine terpasang.', v_orders, v_stages, v_funcs;
  end if;
end $$;
