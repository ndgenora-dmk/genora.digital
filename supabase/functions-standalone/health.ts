// ============================================================================
// GENORA DIGITAL — Edge Function: health (STANDALONE — SATU FILE)
// ============================================================================
// Versi single-file untuk deploy via Supabase Dashboard editor:
//   Edge Functions -> pilih/buat 'health' -> paste SELURUH isi file ini
//   ke index.ts -> Save & Deploy.
// Sumber asli: supabase/functions/health/index.ts + _shared/*.ts
// (modul _shared sudah digabung ke sini — tidak ada import relatif).
// ============================================================================



// ============================================================================
// MODUL INLINED: _shared/cors.ts (kode identik dengan file asli)
// ============================================================================

// GENORA DIGITAL — Shared CORS helper untuk semua Edge Functions
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

function handleOptions(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  return null;
}

function jsonOk(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ ok: true, data }), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function jsonError(message: string, status = 400, extra: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({ ok: false, error: message, ...extra }), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}


// GENORA DIGITAL — Edge Function: health
// Status konfigurasi backend untuk halaman System Settings.
// HANYA mengembalikan boolean keberadaan secret — tidak pernah mengekspos nilainya.

Deno.serve(async (req: Request) => {
  const opt = handleOptions(req);
  if (opt) return opt;
  return jsonOk({
    version: '1.0.0',
    providers: {
      gemini: !!Deno.env.get('GEMINI_API_KEY'),
      openai: !!Deno.env.get('OPENAI_API_KEY'),
    },
    server_time: new Date().toISOString(),
  });
});
