// GENORA DIGITAL — Edge Function: ai-chat
// Percakapan langsung CEO <-> AI Employee di backend (riwayat + usage dicatat).
import { handleOptions, jsonError, jsonOk } from '../_shared/cors.ts';
import { getAdmin, requireUser, checkRateLimit, validateString, AuthError } from '../_shared/supabase.ts';
import { loadSettings, numSetting, callAI, estimateCost } from '../_shared/providers.ts';
import { buildSystemPrompt, getAIWithInstructions, logActivity } from '../_shared/ai-core.ts';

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
    const message = validateString(body.message, 'message', 1, 4000);
    const aiEmployeeId = typeof body.ai_employee_id === 'string' && body.ai_employee_id.length === 36
      ? body.ai_employee_id : null;
    let conversationId = typeof body.conversation_id === 'string' && body.conversation_id.length === 36
      ? body.conversation_id : null;

    // 1. Siapkan percakapan
    if (!conversationId) {
      const { data: conv, error } = await admin.from('conversations').insert({
        user_id: ctx.userId,
        title: message.slice(0, 60),
        ai_employee_id: aiEmployeeId,
        mode: 'chat',
      }).select().single();
      if (error) throw new Error(`Gagal membuat percakapan: ${error.message}`);
      conversationId = conv.id;
    }

    // 2. Pilih AI (default: AI001 Executive Assistant)
    let aiId = aiEmployeeId;
    if (!aiId) {
      const { data: def } = await admin.from('ai_employees')
        .select('id').eq('employee_code', 'AI001').single();
      aiId = def?.id ?? null;
    }
    if (!aiId) throw new Error('Karyawan AI default tidak ditemukan.');
    const { ai, instructions } = await getAIWithInstructions(admin, aiId);
    if (ai.status !== 'active') throw new Error(`AI ${ai.employee_code} sedang tidak aktif.`);

    // 3. Riwayat percakapan (12 pesan terakhir)
    const { data: historyRows } = await admin.from('messages')
      .select('sender_type, content')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(12);
    const history = (historyRows ?? [])
      .filter((m: any) => m.sender_type === 'user' || m.sender_type === 'ai')
      .reverse()
      .map((m: any) => ({ role: m.sender_type === 'user' ? 'user' as const : 'assistant' as const, content: m.content }));

    // 4. Simpan pesan user, panggil provider, simpan balasan
    await admin.from('messages').insert({ conversation_id: conversationId, sender_type: 'user', content: message });

    const res = await callAI({
      provider: ai.provider, model: ai.model,
      systemPrompt: buildSystemPrompt(ai, instructions),
      userPrompt: message,
      history,
      temperature: Number(ai.temperature ?? 0.7),
      maxOutputTokens: ai.max_output_tokens ?? 4096,
      operation: 'chat',
    });
    const cost = estimateCost(res.modelUsed, res.promptTokens, res.completionTokens, settings?.model_pricing ?? null);

    await admin.from('messages').insert({
      conversation_id: conversationId, sender_type: 'ai', ai_employee_id: ai.id, content: res.text,
    });
    await admin.from('ai_usage_logs').insert({
      ai_employee_id: ai.id, conversation_id: conversationId,
      provider: ai.provider, model: res.modelUsed, operation: 'chat',
      prompt_tokens: res.promptTokens, completion_tokens: res.completionTokens,
      cost_usd: cost, duration_ms: res.durationMs, status: 'success',
    });
    await admin.from('conversations').update({ updated_at: new Date().toISOString() }).eq('id', conversationId);
    await logActivity(admin, {
      actorType: 'human', actorId: ctx.userId, actorName: ctx.fullName, action: 'CHAT_SENT',
      entityType: 'conversations', entityId: conversationId,
      description: `Chat dengan ${ai.employee_code} ${ai.full_name}`,
    });

    return jsonOk({
      conversation_id: conversationId,
      reply: { content: res.text, ai_code: ai.employee_code, ai_name: ai.full_name, ai_id: ai.id },
      usage: { tokens: res.promptTokens + res.completionTokens, cost_usd: cost, duration_ms: res.durationMs },
    });
  } catch (err: any) {
    if (err instanceof AuthError) return jsonError(err.message, err.status);
    return jsonError(String(err?.message ?? err), 500);
  }
});
