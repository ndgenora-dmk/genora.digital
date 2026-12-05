// GENORA DIGITAL — Edge Function: health
// Status konfigurasi backend untuk halaman System Settings.
// HANYA mengembalikan boolean keberadaan secret — tidak pernah mengekspos nilainya.
import { handleOptions, jsonOk } from '../_shared/cors.ts';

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
