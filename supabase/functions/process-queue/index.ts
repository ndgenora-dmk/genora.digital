// GENORA DIGITAL — Edge Function: process-queue
// Dipanggil oleh pg_cron (atau manual): memproses task yang tertunda/gagal (retry backoff).
// Autentikasi: valid JWT pengguna ATAU anon key (pemanggil cron).
import { handleOptions, jsonError, jsonOk } from '../_shared/cors.ts';
import { getAdmin } from '../_shared/supabase.ts';
import { executeTask } from '../_shared/ai-core.ts';

Deno.serve(async (req: Request) => {
  const opt = handleOptions(req);
  if (opt) return opt;
  try {
    const admin = getAdmin();
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '').trim();
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    let authorized = token && token === anonKey;
    if (!authorized && token) {
      const { data } = await admin.auth.getUser(token);
      authorized = !!data?.user;
    }
    if (!authorized) return jsonError('Tidak terautentikasi.', 401);

    const { data: queues, error } = await admin
      .from('task_queue')
      .select('task_id')
      .in('status', ['pending', 'failed'])
      .lte('next_attempt_at', new Date().toISOString())
      .order('next_attempt_at')
      .limit(5);
    if (error) throw new Error(`Gagal membaca antrian: ${error.message}`);

    const results = [];
    for (const q of queues ?? []) {
      const r = await executeTask(admin, q.task_id);
      results.push({ task_id: q.task_id, ...r });
    }

    return jsonOk({ processed: results.length, results });
  } catch (err: any) {
    return jsonError(String(err?.message ?? err), 500);
  }
});
