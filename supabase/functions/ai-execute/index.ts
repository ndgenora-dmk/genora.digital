// GENORA DIGITAL — Edge Function: ai-execute
// Eksekusi task di backend: klaim queue -> panggil provider AI -> simpan hasil/usage.
// Frontend hanya MEMICU dan MEMANTAU; proses AI tidak berjalan di browser.
// Body: { task_id, retry? } — retry=true menyetel ulang antrian untuk task yang gagal.
import { handleOptions, jsonError, jsonOk } from '../_shared/cors.ts';
import { getAdmin, requireUser, AuthError } from '../_shared/supabase.ts';
import { executeTask } from '../_shared/ai-core.ts';

Deno.serve(async (req: Request) => {
  const opt = handleOptions(req);
  if (opt) return opt;
  try {
    const admin = getAdmin();
    await requireUser(admin, req, ['owner', 'admin', 'ops_manager', 'dept_manager']);

    const body = await req.json().catch(() => ({}));
    const taskId = body.task_id;
    if (typeof taskId !== 'string' || taskId.length !== 36) {
      return jsonError('Parameter task_id tidak valid.', 422);
    }

    // Retry manual: reset antrian task yang gagal permanen
    if (body.retry === true) {
      const { data: task } = await admin.from('ai_tasks').select('status').eq('id', taskId).single();
      if (task && ['failed', 'queued'].includes(task.status)) {
        await admin.from('task_queue').upsert({
          task_id: taskId, status: 'pending', attempts: 0,
          next_attempt_at: new Date().toISOString(), last_error: null, locked_at: null,
        });
        await admin.from('ai_tasks')
          .update({ status: 'queued', error_message: null, progress: 0 })
          .eq('id', taskId);
        await admin.from('ai_task_logs').insert({
          task_id: taskId, log_level: 'info',
          message: 'Retry manual dijalankan oleh pengguna — antrian disetel ulang.',
        });
      }
    }

    const result = await executeTask(admin, taskId);
    return jsonOk(result);
  } catch (err: any) {
    if (err instanceof AuthError) return jsonError(err.message, err.status);
    return jsonError(String(err?.message ?? err), 500);
  }
});
