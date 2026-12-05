-- ============================================================================
-- GENORA DIGITAL — Migration 007: SERVER-SIDE CRON (detak perusahaan 24/7)
-- ============================================================================
-- Tujuan:
--   Autopilot & business pipeline berjalan otomatis dari server Supabase
--   sendiri, TANPA harus ada browser/aplikasi yang terbuka.
--
-- Mekanisme:
--   pg_cron (penjadwal) + pg_net (HTTP client) memanggil Edge Function
--   `autopilot` setiap 5 menit menggunakan service_role key yang disimpan
--   AMAN di Supabase Vault. Kunci tidak pernah menyentuh frontend.
--
-- SETUP SEKALI (jalankan di SQL Editor setelah migration ini):
--   1) Isi URL Edge Function autopilot proyek Anda (perhatikan cast ::text):
--        update public.app_settings
--        set value = to_jsonb('https://<PROJECT_REF>.supabase.co/functions/v1/autopilot'::text)
--        where key = 'autopilot_function_url';
--   2) Simpan service_role key (dari Supabase > Settings > API) di Vault:
--        select public.fn_setup_autopilot_secret('<SERVICE_ROLE_KEY>');
--   3) Verifikasi:
--        select * from public.fn_server_cron_status();
--
-- Catatan lingkungan:
--   - Di Supabase: pg_cron & pg_net tersedia -> cron terjadwal otomatis.
--   - Di PostgreSQL lokal (tanpa ekstensi): seluruh bagian ini dilewati
--     dengan notice — migration TETAP sukses dan idempoten.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Konfigurasi di app_settings (URL bukan rahasia; service key ada di Vault)
-- ----------------------------------------------------------------------------
insert into public.app_settings (key, value, description) values
('autopilot_function_url', '""',
 'URL lengkap Edge Function autopilot untuk cron server-side, contoh: https://<PROJECT_REF>.supabase.co/functions/v1/autopilot')
on conflict (key) do nothing;

-- ----------------------------------------------------------------------------
-- 2. Aktifkan pg_net + pg_cron bila tersedia, lalu bangun infrastruktur cron
-- ----------------------------------------------------------------------------
do $m7$
declare
  v_has_net  boolean := false;
  v_has_cron boolean := false;
begin
  -- pg_net (HTTP client async)
  begin
    create extension if not exists pg_net;
    v_has_net := exists (select 1 from pg_extension where extname = 'pg_net');
  exception when others then
    raise notice 'pg_net tidak dapat diaktifkan di lingkungan ini: %', sqlerrm;
  end;

  -- pg_cron (penjadwal)
  begin
    create extension if not exists pg_cron;
    v_has_cron := exists (select 1 from pg_extension where extname = 'pg_cron');
  exception when others then
    raise notice 'pg_cron tidak dapat diaktifkan di lingkungan ini: %', sqlerrm;
  end;

  -- (2a) Fungsi pemicu: satu panggilan HTTP ke Edge Function autopilot.
  --      Aman dipanggil berulang: bila konfigurasi belum lengkap, ia hanya
  --      memberi notice dan mengembalikan NULL (tidak error di cron log).
  if v_has_net then
    execute $fn7$
      create or replace function public.fn_trigger_autopilot_via_net() returns bigint
      language plpgsql security definer
      set search_path = public, net, vault
      as $fn7body$
      declare
        v_url  text;
        v_key  text;
        v_req  bigint;
      begin
        select value #>> '{}' into v_url
          from public.app_settings where key = 'autopilot_function_url';
        if v_url is null or btrim(v_url) = '' or position('YOUR-PROJECT-REF' in v_url) > 0 then
          raise notice 'CRON LEWATI: autopilot_function_url belum diisi (lihat public.fn_server_cron_status()).';
          return null;
        end if;

        begin
          select decrypted_secret into v_key
            from vault.decrypted_secrets
            where name = 'genora_service_key'
            limit 1;
        exception when others then
          raise notice 'CRON LEWATI: Vault tidak tersedia: %', sqlerrm;
          return null;
        end;
        if v_key is null or btrim(v_key) = '' then
          raise notice 'CRON LEWATI: secret "genora_service_key" belum ada di Vault (jalankan fn_setup_autopilot_secret).';
          return null;
        end if;

        select r into v_req from net.http_post(
                 url     := v_url,
                 headers := jsonb_build_object(
                              'Content-Type', 'application/json',
                              'Authorization', 'Bearer ' || v_key),
                 body    := '{"triggered_by":"cron"}'::jsonb
               ) as t(r);
        return v_req;
      end;
      $fn7body$;
    $fn7$;
    raise notice 'fn_trigger_autopilot_via_net() siap.';
  else
    raise notice 'pg_net tidak tersedia — fn_trigger_autopilot_via_net() dilewati.';
  end if;

  -- (2b) Jadwalkan job "genora-autopilot" setiap 5 menit (bila belum ada)
  --      CATATAN: kondisi harus IF bersarang — PL/pgSQL/SQL tidak menjamin
  --      short-circuit antar operand AND, sehingga cron.job tidak boleh
  --      direferensikan bila schema cron belum ada.
  if v_has_cron and v_has_net then
    if to_regclass('cron.job') is not null then
      if not exists (select 1 from cron.job where jobname = 'genora-autopilot') then
        perform cron.schedule(
          'genora-autopilot',
          '*/5 * * * *',
          $cron7$ select public.fn_trigger_autopilot_via_net(); $cron7$
        );
        raise notice 'Cron job "genora-autopilot" dijadwalkan: setiap 5 menit.';
      else
        raise notice 'Cron job "genora-autopilot" sudah terjadwal — tidak diubah.';
      end if;
    else
      raise notice 'Schema cron belum siap — job tidak dibuat.';
    end if;
  else
    raise notice 'Cron server-side dilewati (pg_cron/pg_net tidak tersedia di lingkungan ini).';
  end if;

  -- (2c) Helper upsert secret di Vault (hanya bila ekstensi vault tersedia)
  if exists (select 1 from information_schema.schemata where schema_name = 'vault')
     or exists (select 1 from pg_available_extensions where name = 'supabase_vault') then
    begin
      execute $fn7s$
        create or replace function public.fn_setup_autopilot_secret(p_service_key text)
        returns boolean
        language plpgsql security definer
        set search_path = public, vault
        as $fn7sbody$
        declare
          v_exists boolean;
        begin
          if p_service_key is null or btrim(p_service_key) = '' then
            raise exception 'service_role key tidak boleh kosong.';
          end if;
          select exists(
            select 1 from vault.secrets where name = 'genora_service_key'
          ) into v_exists;
          if v_exists then
            delete from vault.secrets where name = 'genora_service_key';
          end if;
          perform vault.create_secret(
            p_service_key,
            'genora_service_key',
            'service_role key untuk cron server-side autopilot GENORA DIGITAL'
          );
          return true;
        end;
        $fn7sbody$;
      $fn7s$;
      revoke all on function public.fn_setup_autopilot_secret(text) from anon;
      raise notice 'fn_setup_autopilot_secret(p_service_key) siap.';
    exception when others then
      raise notice 'Helper Vault tidak dapat dibuat: %', sqlerrm;
    end;
  end if;
end;
$m7$;

-- ----------------------------------------------------------------------------
-- 3. Fungsi diagnosa: status cron server-side (aman dijalankan di mana saja)
-- ----------------------------------------------------------------------------
create or replace function public.fn_server_cron_status()
returns table(
  pg_net_installed   boolean,
  pg_cron_installed  boolean,
  cron_scheduled     boolean,
  function_url_set   boolean,
  vault_secret_set   boolean,
  last_cron_run      text,
  instruction        text
)
language plpgsql security definer
set search_path = public
as $fn7stat$
declare
  v_url    text;
  v_secret boolean := false;
begin
  pg_net_installed  := exists (select 1 from pg_extension where extname = 'pg_net');
  pg_cron_installed := exists (select 1 from pg_extension where extname = 'pg_cron');

  cron_scheduled := false;
  last_cron_run  := null;
  if pg_cron_installed and to_regclass('cron.job') is not null then
    select exists(select 1 from cron.job where jobname = 'genora-autopilot')
      into cron_scheduled;
    if cron_scheduled then
      select coalesce(
               max(j.status || ' @ ' || to_char(j.start_time, 'YYYY-MM-DD HH24:MI')),
               'belum ada riwayat eksekusi')
        into last_cron_run
        from cron.job_run_details j
        join cron.job c on c.jobid = j.jobid
        where c.jobname = 'genora-autopilot';
    end if;
  end if;

  select value #>> '{}' into v_url
    from public.app_settings where key = 'autopilot_function_url';
  function_url_set := v_url is not null
                      and btrim(v_url) <> ''
                      and position('YOUR-PROJECT-REF' in v_url) = 0;

  begin
    select exists(
      select 1 from vault.decrypted_secrets
      where name = 'genora_service_key'
        and coalesce(btrim(decrypted_secret), '') <> ''
    ) into v_secret;
  exception when others then
    v_secret := false;
  end;
  vault_secret_set := v_secret;

  if not pg_cron_installed or not pg_net_installed then
    instruction := 'pg_cron/pg_net tidak tersedia di database ini. Gunakan alternatif GitHub Actions workflow autopilot-cron.yml (lihat docs/AUTOMATION.md, bagian Cron Server-Side).';
  elsif not function_url_set or not vault_secret_set then
    instruction := 'Konfigurasi belum lengkap. (1) update public.app_settings set value = to_jsonb(''https://<PROJECT_REF>.supabase.co/functions/v1/autopilot''::text) where key = ''autopilot_function_url'';  (2) select public.fn_setup_autopilot_secret(''<SERVICE_ROLE_KEY>'');';
  elsif not cron_scheduled then
    instruction := 'Cron belum terjadwal — jalankan ulang migration 007_server_cron.sql.';
  else
    instruction := 'OK — perusahaan berdetak otomatis setiap 5 menit dari server Supabase, tanpa browser.';
  end if;
  return next;
end;
$fn7stat$;

revoke all on function public.fn_server_cron_status() from anon;

-- ----------------------------------------------------------------------------
-- 4. Verifikasi
-- ----------------------------------------------------------------------------
do $m7v$
declare
  v_count int;
begin
  select count(*) into v_count from public.app_settings where key = 'autopilot_function_url';
  if v_count = 0 then
    raise exception 'Verifikasi 007 GAGAL: app_settings.autopilot_function_url tidak ada.';
  end if;
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'fn_server_cron_status'
  ) then
    raise exception 'Verifikasi 007 GAGAL: fn_server_cron_status tidak ada.';
  end if;
  raise notice 'Verifikasi 007 OK: app_settings + fn_server_cron_status siap (cron mengikuti ketersediaan pg_cron/pg_net).';
end;
$m7v$;
