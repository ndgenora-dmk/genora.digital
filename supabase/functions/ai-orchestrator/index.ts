// GENORA DIGITAL — Edge Function: ai-orchestrator
// Menerima perintah CEO -> routing ke AI Employee -> buat task + queue.
import { handleOptions, jsonError, jsonOk } from '../_shared/cors.ts';
import { getAdmin, requireUser, checkRateLimit, validateString, AuthError } from '../_shared/supabase.ts';
import { loadSettings, numSetting } from '../_shared/providers.ts';
import { analyzeAndRoute, createTaskFromRouting } from '../_shared/ai-core.ts';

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
    const command = validateString(body.command, 'command', 10, 4000);
    const conversationId = typeof body.conversation_id === 'string' && body.conversation_id.length === 36
      ? body.conversation_id : null;
    const deadline = typeof body.deadline === 'string' && body.deadline.length >= 8 ? body.deadline : null;
    const requiresApproval = typeof body.requires_approval === 'boolean' ? body.requires_approval : undefined;

    const decision = await analyzeAndRoute(admin, settings, command);
    const task = await createTaskFromRouting(admin, decision, {
      userId: ctx.userId, conversationId, deadline, requiresApproval,
    });

    return jsonOk({
      task,
      routing: {
        ai_code: decision.aiCode, ai_name: decision.aiName, reason: decision.reason,
        routed_by: decision.routedBy, requires_approval: task.requires_approval,
      },
    }, 201);
  } catch (err: any) {
    if (err instanceof AuthError) return jsonError(err.message, err.status);
    return jsonError(String(err?.message ?? err), 500);
  }
});
