-- ============================================================================
-- GENORA DIGITAL — FIX: "Could not embed because more than one relationship
-- was found for 'ai_employees' and 'departments'" / "... 'approvals' and
-- 'ai_tasks'" (PGRST201)
-- ============================================================================
-- PENYEBAB:
--   Antara dua tabel tersebut ada DUA foreign key berlawanan arah (desain
--   normal untuk fitur head-of-department & approval-task):
--     1. ai_employees.department_id  -> departments.id   (relasi many-to-one)
--     2. departments.head_ai_id      -> ai_employees.id  (relasi one-to-many)
--     3. approvals.task_id           -> ai_tasks.id
--     4. ai_tasks.approval_id        -> approvals.id
--   PostgREST tidak bisa menebak relasi mana yang dipakai untuk embed.
--
--   Aplikasi (versi terbaru) sudah memakai hint NAMA CONSTRAINT di query
--   select-nya sehingga masalah ini hilang TANPA perlu mengubah database.
--
--   File ini hanya untuk pemeriksaan jika masih ada kendala:
--     - memastikan nama constraint di database Anda, dan
--     - memaksa PostgREST memuat ulang cache skema (bisa juga membantu jika
--       sebelumnya sempat ada FK yang dibuat/hapus manual).
--
-- CARA PAKAI: jalankan seluruh isi file ini di Supabase Dashboard → SQL Editor.
-- Aman dijalankan berulang (tidak mengubah struktur apa pun).
-- ============================================================================

-- 1. Lihat semua foreign key pada tabel yang terkait --------------------------
select conname                                   as constraint_name,
       conrelid::regclass::text                  as table_name,
       pg_get_constraintdef(oid)                 as definition
from pg_constraint
where contype = 'f'
  and conrelid::regclass::text in
      ('ai_employees','departments','approvals','ai_tasks')
order by conrelid::regclass::text, conname;

-- Nama yang DIBUTUHKAN oleh query aplikasi (hasil standar migration 001):
--   ai_employees_department_id_fkey   (FK ai_employees.department_id)
--   fk_approvals_task                 (FK approvals.task_id)

-- 2. Muat ulang cache skema PostgREST (bila error masih muncul padahal
--    nama constraint sudah benar) ----------------------------------------------
notify pgrst, 'reload schema';

-- 3. OPSIONAL — hanya jika hasil query di atas menunjukkan nama BERBEDA
--    (misal akibat FK dibuat manual atau migration lama), rename ke nama
--    kanonik yang dipakai aplikasi. Hapus tanda komentar sebelum menjalankan.
-- alter table public.ai_employees rename constraint <nama_lama>
--   to ai_employees_department_id_fkey;
-- alter table public.approvals rename constraint <nama_lama>
--   to fk_approvals_task;
