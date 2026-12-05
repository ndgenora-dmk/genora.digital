// GENORA DIGITAL — Shared Multi-Agent Collaboration engine
import { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { callAI, estimateCost } from './providers.ts';
import { buildSystemPrompt, getAIWithInstructions, logActivity, logTask } from './ai-core.ts';

interface TeamMember { ai_code: string; role_in_team: string; focus: string; }

function extractJson(text: string): any | null {
  const cleaned = text.replace(/```json|```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { return null; }
}

const FALLBACK_TEAM: TeamMember[] = [
  { ai_code: 'AI004', role_in_team: 'lead', focus: 'Memimpin penyusunan solusi dan struktur kerja' },
  { ai_code: 'AI003', role_in_team: 'contributor', focus: 'Menyediakan dasar riset pasar dan data' },
  { ai_code: 'AI005', role_in_team: 'contributor', focus: 'Menyusun narasi dan materi komunikasi' },
  { ai_code: 'AI002', role_in_team: 'reviewer', focus: 'Meninjau kelayakan operasional' },
];

/** Buat kolaborasi baru: pilih tim via LLM, simpan peserta & pesan sistem. */
export async function createCollaboration(
  admin: SupabaseClient, settings: Record<string, any>, objective: string, userId: string | null,
): Promise<any> {
  const { data: ais, error } = await admin
    .from('ai_employees')
    .select('id, employee_code, full_name, job_title, skills, status')
    .eq('status', 'active')
    .order('employee_code');
  if (error || !ais?.length) throw new Error('Tidak ada karyawan AI aktif.');

  const catalog = ais.map((a: any) => `[${a.employee_code}] ${a.full_name} — ${a.job_title}`).join('\n');
  const orch = settings?.orchestrator_model ?? { provider: 'gemini', model: 'gemini-2.5-flash' };

  let team: TeamMember[] | null = null;
  let title = objective.slice(0, 80);
  try {
    const res = await callAI({
      provider: orch.provider === 'openai' ? 'openai' : 'gemini',
      model: orch.model ?? 'gemini-2.5-flash',
      systemPrompt: 'Anda penyusun tim kolaborasi GENORA DIGITAL. Jawab HANYA dengan JSON valid.',
      userPrompt: `Susun tim 2-4 karyawan AI untuk tujuan berikut. Orang pertama = lead.

TUJUAN: ${objective}

KARYAWAN:
${catalog}

JSON: {"title":"judul singkat kolaborasi","team":[{"ai_code":"AI00X","role_in_team":"lead|contributor|reviewer","focus":"tanggung jawab spesifik anggota ini"}]}`,
      temperature: 0.2,
      maxOutputTokens: 700,
    });
    const parsed = extractJson(res.text);
    if (parsed?.team?.length) {
      team = parsed.team
        .filter((t: any) => ais.some((a: any) => a.employee_code === t.ai_code))
        .slice(0, 4)
        .map((t: any) => ({
          ai_code: t.ai_code,
          role_in_team: ['lead', 'contributor', 'reviewer'].includes(t.role_in_team) ? t.role_in_team : 'contributor',
          focus: String(t.focus ?? '').slice(0, 300),
        }));
      if (parsed.title) title = String(parsed.title).slice(0, 120);
    }
  } catch { /* fallback */ }
  if (!team || team.length < 2) team = FALLBACK_TEAM.filter((t) => ais.some((a: any) => a.employee_code === t.ai_code));
  if (!team.length) team = [FALLBACK_TEAM[0]];

  const aiByCode = new Map<string, any>(ais.map((a: any) => [a.employee_code, a]));
  const lead = aiByCode.get(team[0].ai_code);

  const { data: collab, error: cerr } = await admin.from('ai_collaborations').insert({
    title, objective, status: 'in_progress', team_lead_ai_id: lead?.id ?? null, created_by: userId,
  }).select().single();
  if (cerr) throw new Error(`Gagal membuat kolaborasi: ${cerr.message}`);

  await admin.from('ai_collaboration_participants').insert(
    team.map((t, i) => ({
      collaboration_id: collab.id,
      ai_employee_id: aiByCode.get(t.ai_code).id,
      role_in_team: t.role_in_team,
      focus: t.focus,
      sequence: i + 1,
      status: 'pending',
    })),
  );

  const roster = team.map((t) => `- ${t.ai_code} ${aiByCode.get(t.ai_code).full_name} (${t.role_in_team}): ${t.focus}`).join('\n');
  await admin.from('ai_collaboration_messages').insert({
    collaboration_id: collab.id, sender_type: 'system',
    content: `Kolaborasi dimulai. Tim yang ditugaskan:\n${roster}`,
  });
  await logActivity(admin, {
    actorType: 'system', actorName: 'AI Orchestrator', action: 'COLLAB_CREATED',
    entityType: 'ai_collaborations', entityId: collab.id,
    description: `Kolaborasi "${title}" dibuat dengan ${team.length} anggota AI`,
  });
  return collab;
}

/** Jalankan SATU langkah kolaborasi (kontribusi anggota berikutnya / sintesis final). */
export async function runCollabStep(
  admin: SupabaseClient, settings: Record<string, any>, collaborationId: string,
): Promise<{ status: string; message: string; step?: string }> {
  const { data: collab, error } = await admin.from('ai_collaborations').select('*').eq('id', collaborationId).single();
  if (error || !collab) throw new Error('Kolaborasi tidak ditemukan.');
  if (collab.status === 'completed') return { status: 'completed', message: 'Kolaborasi sudah selesai.' };

  const { data: participants } = await admin
    .from('ai_collaboration_participants')
    .select('*')
    .eq('collaboration_id', collaborationId)
    .order('sequence');
  const pending = (participants ?? []).filter((p: any) => p.status === 'pending');

  const { data: msgs } = await admin
    .from('ai_collaboration_messages')
    .select('sender_type, ai_employee_id, content, created_at')
    .eq('collaboration_id', collaborationId)
    .order('created_at');
  const history = (msgs ?? [])
    .slice(-8)
    .map((m: any) => `[${m.sender_type === 'ai' ? 'AI' : m.sender_type.toUpperCase()}] ${String(m.content).slice(0, 1200)}`)
    .join('\n\n');

  // --- Sintesis final bila semua kontributor selesai ---
  if (!pending.length) {
    const lead = participants?.find((p: any) => p.role_in_team === 'lead') ?? participants?.[0];
    if (!lead) throw new Error('Kolaborasi tanpa peserta.');
    const { ai, instructions } = await getAIWithInstructions(admin, lead.ai_employee_id);
    const res = await callAI({
      provider: ai.provider, model: ai.model,
      systemPrompt: buildSystemPrompt(ai, instructions) +
        '\n\nPERAN SAAT INI: Ketua tim kolaborasi — SINTESIS seluruh kontribusi menjadi satu dokumen final yang koheren dan siap dipakai CEO.',
      userPrompt: `TUJUAN KOLABORASI: ${collab.objective}\n\nRIWAYAT DISKUSI TIM:\n${history}\n\nSintesis menjadi dokumen final (ringkasan, temuan/isi utama, rekomendasi tindakan). Maks 900 kata, Bahasa Indonesia, Markdown.`,
      temperature: 0.4, maxOutputTokens: ai.max_output_tokens ?? 4096,
    });
    const cost = estimateCost(res.modelUsed, res.promptTokens, res.completionTokens, settings?.model_pricing ?? null);
    await admin.from('ai_collaborations').update({ status: 'completed', final_output: res.text }).eq('id', collaborationId);
    await admin.from('ai_usage_logs').insert({
      ai_employee_id: ai.id, provider: ai.provider, model: res.modelUsed, operation: 'collaboration',
      prompt_tokens: res.promptTokens, completion_tokens: res.completionTokens,
      cost_usd: cost, duration_ms: res.durationMs, status: 'success',
    });
    await admin.from('ai_collaboration_messages').insert({
      collaboration_id: collaborationId, sender_type: 'ai', ai_employee_id: ai.id,
      content: `**OUTPUT FINAL KOLOBORASI**\n\n${res.text}`,
    });
    await logActivity(admin, {
      actorType: 'ai', actorId: ai.id, actorName: `${ai.employee_code} ${ai.full_name}`,
      action: 'COLLAB_COMPLETED', entityType: 'ai_collaborations', entityId: collaborationId,
      description: `Kolaborasi "${collab.title}" selesai dengan output final`,
    });
    return { status: 'completed', message: 'Kolaborasi selesai — output final tersimpan.' };
  }

  // --- Jalankan kontributor berikutnya ---
  const p = pending[0];
  const { ai, instructions } = await getAIWithInstructions(admin, p.ai_employee_id);
  await admin.from('ai_collaboration_participants').update({ status: 'running' }).eq('id', p.id);

  try {
    const res = await callAI({
      provider: ai.provider, model: ai.model,
      systemPrompt: buildSystemPrompt(ai, instructions) +
        `\n\nPERAN SAAT INI: anggota tim kolaborasi (${p.role_in_team}). FOKUS ANDA: ${p.focus || 'sesuai keahlian utama'}.
Aturan kontribusi: langsung berupa hasil kerja konkret (bukan basa-basi pembuka), membangun atas kontribusi anggota sebelumnya, maks ~500 kata, Bahasa Indonesia, Markdown.`,
      userPrompt: `TUJUAN KOLABORASI: ${collab.objective}\n\nRIWAYAT DISKUSI:\n${history || '(belum ada kontribusi — Anda yang pertama)'}\n\nBerikan kontribusi Anda sekarang.`,
      temperature: Number(ai.temperature ?? 0.7),
      maxOutputTokens: Math.min(ai.max_output_tokens ?? 4096, 4096),
    });
    const cost = estimateCost(res.modelUsed, res.promptTokens, res.completionTokens, settings?.model_pricing ?? null);

    await admin.from('ai_collaboration_messages').insert({
      collaboration_id: collaborationId, sender_type: 'ai', ai_employee_id: ai.id, content: res.text,
    });
    await admin.from('ai_collaboration_participants')
      .update({ status: 'done', completed_at: new Date().toISOString() }).eq('id', p.id);
    await admin.from('ai_usage_logs').insert({
      ai_employee_id: ai.id, provider: ai.provider, model: res.modelUsed, operation: 'collaboration',
      prompt_tokens: res.promptTokens, completion_tokens: res.completionTokens,
      cost_usd: cost, duration_ms: res.durationMs, status: 'success',
    });
    await logActivity(admin, {
      actorType: 'ai', actorId: ai.id, actorName: `${ai.employee_code} ${ai.full_name}`,
      action: 'COLLAB_STEP_DONE', entityType: 'ai_collaborations', entityId: collaborationId,
      description: `Kontribusi "${ai.full_name}" tersimpan`,
    });
    const remaining = pending.length - 1;
    return {
      status: 'in_progress',
      message: `Kontribusi ${ai.full_name} (${ai.employee_code}) tersimpan.${remaining > 0 ? ` ${remaining} anggota menunggu.` : ' Sintesis final akan berjalan pada langkah berikutnya.'}`,
      step: ai.employee_code,
    };
  } catch (err: any) {
    await admin.from('ai_collaboration_participants').update({ status: 'failed' }).eq('id', p.id);
    await admin.from('ai_collaboration_messages').insert({
      collaboration_id: collaborationId, sender_type: 'system',
      content: `Gagal menjalankan ${p.role_in_team}: ${String(err?.message ?? err).slice(0, 300)}`,
    });
    throw err;
  }
}
