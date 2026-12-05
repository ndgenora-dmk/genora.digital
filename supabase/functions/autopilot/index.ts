// GENORA DIGITAL — Edge Function: autopilot (Company Autopilot)
// Satu "detak perusahaan": (1) spawn kewajiban rutin pegawai AI yang jatuh
// tempo, (2) eskalasi persetujuan tertunda, (3) proses antrian eksekusi,
// (4) hasilkan Briefing Harian CEO via AI001 berbasis data aktual.
// Autentikasi: service_role key (cron server-side migration 007), anon key
// (cron eksternal), ATAU JWT pengguna non-viewer.
// Body opsional: { triggered_by?: "client" | "cron" | "manual" }
import { handleOptions, jsonError, jsonOk } from '../_shared/cors.ts';
import { getAdmin, AuthError } from '../_shared/supabase.ts';
import { callAI, estimateCost, loadSettings, PricingMap } from '../_shared/providers.ts';
import { executeTask, getAIWithInstructions, buildSystemPrompt, parseAIResult, providerKeyPresent } from '../_shared/ai-core.ts';

const EXEC_ROLES = ['owner', 'admin', 'ops_manager', 'dept_manager'];

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function startOfToday(): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

// ---------------------------------------------------------------------------
// Briefing Harian CEO — dihasilkan AI001 (Nara Ayudya) dari data aktual DB
// ---------------------------------------------------------------------------

// Fallback deterministik bila secret AI belum diatur — briefing tetap terbit
// dari angka aktual database (ditandai MODE SIMULASI).
function simulateBriefing(stats: any): string {
  const busiest = (stats?.busiest_ais ?? []).map((s: string) => `- ${s}`).join('\n') || '- Belum ada aktivitas pegawai tercatat hari ini.';
  const byStatus = Object.entries(stats?.tasks_by_status ?? {}).map(([k, v]) => `- ${k}: ${v}`).join('\n') || '- (kosong)';
  return `SUMMARY: [Mode Simulasi] Operasional ${stats?.date ?? todayStr()}: ${stats?.tasks_created_today ?? 0} task dibuat, ${stats?.tasks_completed_today ?? 0} selesai, ${stats?.pending_approvals ?? 0} persetujuan menunggu keputusan CEO.
---
> **[MODE SIMULASI]** Secret AI belum diatur — ringkasan ini disusun langsung dari angka aktual database, bukan oleh model bahasa.

## 1. Sorotan Utama
- Task dibuat hari ini: **${stats?.tasks_created_today ?? 0}**, selesai: **${stats?.tasks_completed_today ?? 0}**.
- Token hari ini: ${stats?.tokens_today ?? 0} (estimasi biaya $${stats?.estimated_cost_usd_today ?? 0}).
- Pegawai AI aktif: ${stats?.active_ai_employees ?? 0} dari 15.

## 2. Pekerjaan Berjalan
Status task hari ini:
${byStatus}

## 3. Perlu Keputusan CEO
- Persetujuan tertunda: **${stats?.pending_approvals ?? 0}** (melewati 24 jam: ${stats?.overdue_approvals ?? 0}) — termasuk gerbang publikasi produk pada pipeline pesanan.

## 4. Kesehatan Tim AI
${busiest}

## 5. Prioritas Hari Ini
1. (Segera) Putuskan persetujuan tertunda di Approval Center — pipeline pesanan menunggu di gerbang publikasi.
2. (Minggu Ini) Atur secret GEMINI_API_KEY/OPENAI_API_KEY agar seluruh karyawan AI menghasilkan pekerjaan nyata.
3. (Pantau) Progres pesanan end-to-end di modul Order & Production Pipeline.`;
}

async function generateDailyBriefing(admin: any): Promise<{ created: boolean; error: string | null; title: string | null }> {
  try {
    // Idempoten: satu briefing per hari (unique report_type+report_date)
    const { data: existing } = await admin.from('company_reports')
      .select('id, title').eq('report_type', 'daily_briefing').eq('report_date', todayStr()).maybeSingle();
    if (existing) return { created: false, error: null, title: existing.title };

    // Muat AI001 Executive Assistant + instruksinya
    const { data: nara } = await admin.from('ai_employees')
      .select('id').eq('employee_code', 'AI001').maybeSingle();
    if (!nara) return { created: false, error: 'AI001 tidak ditemukan.', title: null };
    const { ai, instructions } = await getAIWithInstructions(admin, nara.id);
    if (ai.status !== 'active') return { created: false, error: 'AI001 tidak aktif.', title: null };

    // Kumpulkan statistik operasional hari ini (data 100% aktual)
    const todayStart = startOfToday();
    const { data: todayTasks } = await admin.from('ai_tasks')
      .select('status, priority, assigned_ai_id, created_at, completed_at, cost_usd, tokens_prompt, tokens_completion')
      .gte('created_at', todayStart);
    const tasks = todayTasks ?? [];
    const byStatus: Record<string, number> = {};
    let completedToday = 0;
    let tokensToday = 0;
    let costToday = 0;
    const perAi: Record<string, { done: number; created: number }> = {};
    for (const t of tasks) {
      byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
      tokensToday += (t.tokens_prompt ?? 0) + (t.tokens_completion ?? 0);
      costToday += Number(t.cost_usd ?? 0);
      const key = t.assigned_ai_id as string;
      if (!perAi[key]) perAi[key] = { done: 0, created: 0 };
      perAi[key].created += 1;
      if (t.status === 'completed') { completedToday += 1; perAi[key].done += 1; }
    }
    const { count: pendingApprovals } = await admin.from('approvals')
      .select('id', { count: 'exact', head: true }).eq('status', 'pending');
    const { count: overdueApprovals } = await admin.from('approvals')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending').lt('created_at', new Date(Date.now() - 24 * 3600_000).toISOString());
    const { count: activeAi } = await admin.from('ai_employees')
      .select('id', { count: 'exact', head: true }).eq('status', 'active');
    const { data: aiList } = await admin.from('ai_employees')
      .select('id, employee_code, full_name, job_title');
    const codeOf = (id: string) => {
      const a = (aiList ?? []).find((x: any) => x.id === id);
      return a ? `${a.employee_code} ${a.full_name} (${a.job_title})` : 'tidak diketahui';
    };
    const topAi = Object.entries(perAi)
      .sort((x, y) => (y[1].created - x[1].created)).slice(0, 5)
      .map(([id, v]) => `${codeOf(id)}: ${v.done} selesai / ${v.created} dibuat`);

    const stats = {
      date: todayStr(),
      tasks_created_today: tasks.length,
      tasks_by_status: byStatus,
      tasks_completed_today: completedToday,
      pending_approvals: pendingApprovals ?? 0,
      overdue_approvals: overdueApprovals ?? 0,
      active_ai_employees: activeAi ?? 0,
      tokens_today: tokensToday,
      estimated_cost_usd_today: Math.round(costToday * 1_000_000) / 1_000_000,
      busiest_ais: topAi,
    };

    const userPrompt = `Susun BRIEFING HARIAN CEO untuk GENORA DIGITAL berdasarkan data operasional aktual berikut (JSON):

${JSON.stringify(stats, null, 2)}

ATURAN BRIEFING (WAJIB):
Baris pertama: \`SUMMARY: <ringkasan eksekutif 2-3 kalimat>\`
Baris kedua: \`---\`
Isi briefing dalam Markdown dengan struktur:
1. **Sorotan Utama** — kondisi operasional hari ini berdasarkan angka di atas.
2. **Pekerjaan Berjalan** — status antrian, yang selesai, yang bermasalah.
3. **Perlu Keputusan CEO** — persetujuan tertunda/mundur (sebutkan risikonya bila ada).
4. **Kesehatan Tim AI** — pegawai paling aktif & beban kerja.
5. **Prioritas Hari Ini** — 3-5 rekomendasi bertanda (Segera / Minggu Ini / Pantau).
Gunakan HANYA angka dari data di atas; jangan mengarang angka baru.`;

    const settings = await loadSettings(admin);
    const pricing: PricingMap | null = settings?.model_pricing ?? null;

    let res;
    let simulated = false;
    if (!providerKeyPresent(ai.provider)) {
      simulated = true;
      res = { text: simulateBriefing(stats), promptTokens: 0, completionTokens: 0, modelUsed: 'simulasi-template', durationMs: 0 };
    } else {
      res = await callAI({
        provider: ai.provider,
        model: ai.model,
        systemPrompt: buildSystemPrompt(ai, instructions),
        userPrompt,
        temperature: Number(ai.temperature ?? 0.4),
        maxOutputTokens: ai.max_output_tokens ?? 4096,
        operation: 'task',
      });
    }

    const parsed = parseAIResult(res.text);
    const cost = estimateCost(res.modelUsed, res.promptTokens, res.completionTokens, pricing);

    const { error: insErr } = await admin.from('company_reports').upsert({
      report_type: 'daily_briefing',
      report_date: todayStr(),
      title: `Briefing Harian CEO — ${todayStr()}`,
      summary: parsed.summary,
      content: parsed.content,
      stats,
      generated_by_ai_id: ai.id,
    }, { onConflict: 'report_type,report_date', ignoreDuplicates: true });
    if (insErr) throw new Error(`Gagal menyimpan briefing: ${insErr.message}`);

    await admin.from('ai_usage_logs').insert({
      ai_employee_id: ai.id, provider: simulated ? 'simulated' : ai.provider, model: res.modelUsed, operation: 'task',
      prompt_tokens: res.promptTokens, completion_tokens: res.completionTokens,
      cost_usd: cost, duration_ms: res.durationMs, status: 'success',
    });
    await admin.from('activity_logs').insert({
      actor_type: 'ai', actor_id: ai.id, actor_name: `AI001 ${ai.full_name}`,
      action: 'DAILY_BRIEFING_CREATED', entity_type: 'company_reports',
      description: `Briefing harian CEO dibuat otomatis untuk ${todayStr()}.`,
      metadata: { tokens: res.promptTokens + res.completionTokens, costUsd: cost },
    });
    await admin.from('notifications').insert({
      target_role: 'owner',
      title: 'Briefing Harian Siap',
      message: `AI001 Nara Ayudya menyelesaikan Briefing Harian CEO untuk ${todayStr()}.`,
      notification_type: 'info', link: '#/',
    });

    return { created: true, error: null, title: `Briefing Harian CEO — ${todayStr()}` };
  } catch (err: any) {
    return { created: false, error: String(err?.message ?? err).slice(0, 400), title: null };
  }
}

// ---------------------------------------------------------------------------
// Handler utama
// ---------------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  const opt = handleOptions(req);
  if (opt) return opt;
  const started = Date.now();
  try {
    const admin = getAdmin();

    // --- Autentikasi: service key (cron 007) / anon key (cron eksternal) / JWT non-viewer ---
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '').trim();
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    let allowed = !!token && (token === anonKey || (!!serviceKey && token === serviceKey));
    let triggeredBy = 'cron';
    if (!allowed && token) {
      const { data: userData } = await admin.auth.getUser(token);
      if (userData?.user) {
        const { data: profile } = await admin.from('profiles')
          .select('role, is_active').eq('id', userData.user.id).maybeSingle();
        if (profile?.is_active && EXEC_ROLES.includes(profile.role)) {
          allowed = true;
          triggeredBy = 'client';
        }
      }
    }
    if (!allowed) return jsonError('Tidak terautentikasi untuk menjalankan autopilot.', 401);

    const body = await req.json().catch(() => ({}));
    if (['client', 'cron', 'manual'].includes(body?.triggered_by)) triggeredBy = body.triggered_by;

    // --- (1) Detak SQL: spawn rutinitas + eskalasi + buka kunci macet ---
    const { data: tick, error: tickErr } = await admin.rpc('rpc_autopilot_tick', { p_triggered_by: triggeredBy });
    if (tickErr) throw new Error(`Autopilot tick gagal: ${tickErr.message}`);
    if (tick?.skipped) return jsonOk({ ...tick, message: 'Siklus lain sedang berjalan — dilewati.' });

    // --- (1.5) PIPELINE BISNIS: majukan pesanan aktif satu langkah ---
    //     (order -> produksi -> QA -> persetujuan -> publikasi -> pemasaran)
    let pipeline: any = null;
    let pipelineErr: string | null = null;
    try {
      const { data, error } = await admin.rpc('rpc_pipeline_tick', { p_triggered_by: triggeredBy });
      if (error) pipelineErr = error.message;
      else pipeline = data;
    } catch (e: any) {
      pipelineErr = String(e?.message ?? e).slice(0, 300);
    }

    // --- (2) Proses antrian eksekusi task (maks 3 per detak) ---
    const nowIso = new Date().toISOString();
    const { data: queues } = await admin.from('task_queue')
      .select('task_id')
      .in('status', ['pending', 'failed'])
      .lte('next_attempt_at', nowIso)
      .order('next_attempt_at')
      .limit(3);
    const queueResults: { task_id: string; status: string; message: string }[] = [];
    for (const q of queues ?? []) {
      try {
        const r = await executeTask(admin, q.task_id);
        queueResults.push({ task_id: q.task_id, ...r });
      } catch (err: any) {
        queueResults.push({ task_id: q.task_id, status: 'error', message: String(err?.message ?? err) });
      }
    }
    const processedOk = queueResults.filter((r) => ['completed', 'awaiting_review'].includes(r.status)).length;
    const processedFailed = queueResults.filter((r) => ['failed', 'error'].includes(r.status)).length;

    // --- (3) Briefing Harian CEO (sekali per hari; aman bila secret AI kosong) ---
    const briefing = await generateDailyBriefing(admin);

    // --- (4) Finalisasi catatan heartbeat ---
    const details = {
      tick: { tasks_spawned: tick?.tasks_spawned ?? 0, escalations: tick?.escalations ?? 0, queues_unlocked: tick?.queues_unlocked ?? 0 },
      pipeline: pipelineErr ? { error: pipelineErr } : (pipeline ?? { error: 'tidak tersedia (migrasi 006 belum dijalankan)' }),
      queue: queueResults.map((r) => ({ status: r.status, message: String(r.message ?? '').slice(0, 200) })),
      briefing: briefing.error ? { created: false, error: briefing.error } : { created: briefing.created },
    };
    await admin.from('automation_runs').update({
      tasks_processed: processedOk,
      tasks_failed: processedFailed,
      briefing_created: briefing.created,
      details,
      duration_ms: Date.now() - started,
    }).eq('id', tick.run_id);

    return jsonOk({
      run_id: tick.run_id,
      tasks_spawned: tick.tasks_spawned ?? 0,
      escalations: tick.escalations ?? 0,
      queues_unlocked: tick.queues_unlocked ?? 0,
      pipeline: pipeline ?? null,
      pipeline_error: pipelineErr,
      tasks_processed: processedOk,
      tasks_failed: processedFailed,
      briefing_created: briefing.created,
      briefing_error: briefing.error,
      duration_ms: Date.now() - started,
    });
  } catch (err: any) {
    if (err instanceof AuthError) return jsonError(err.message, err.status);
    return jsonError(String(err?.message ?? err), 500);
  }
});
