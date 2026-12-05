// GENORA DIGITAL — Edge Function: ai-collab-run
// Kolaborasi multi-agent: action=create (susun tim) | step (jalankan 1 langkah).
import { handleOptions, jsonError, jsonOk } from '../_shared/cors.ts';
import { getAdmin, requireUser, checkRateLimit, validateString, AuthError } from '../_shared/supabase.ts';
import { loadSettings, numSetting } from '../_shared/providers.ts';
import { createCollaboration, runCollabStep } from '../_shared/collab.ts';

Deno.serve(async (req: Request) => {
  const opt = handleOptions(req);
  if (opt) return opt;
  try {
    const admin = getAdmin();
    const ctx = await requireUser(admin, req, ['owner', 'admin', 'ops_manager', 'dept_manager']);

    const settings = await loadSettings(admin);
    if (!checkRateLimit(ctx.userId, numSetting(settings, 'rate_limit_per_minute', 20))) {
      return jsonError('Rate limit tercapai. Coba lagi beberapa saat lagi.', 429);
    }

    const body = await req.json().catch(() => ({}));
    const action = body.action;

    if (action === 'create') {
      const objective = validateString(body.objective, 'objective', 10, 4000);
      const collab = await createCollaboration(admin, settings, objective, ctx.userId);
      return jsonOk(collab, 201);
    }

    if (action === 'step') {
      const collaborationId = body.collaboration_id;
      if (typeof collaborationId !== 'string' || collaborationId.length !== 36) {
        return jsonError('Parameter collaboration_id tidak valid.', 422);
      }
      const result = await runCollabStep(admin, settings, collaborationId);
      return jsonOk(result);
    }

    return jsonError('Parameter action harus "create" atau "step".', 422);
  } catch (err: any) {
    if (err instanceof AuthError) return jsonError(err.message, err.status);
    return jsonError(String(err?.message ?? err), 500);
  }
});
