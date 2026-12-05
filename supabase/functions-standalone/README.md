# functions-standalone — Versi Single-File untuk Dashboard Editor

Supabase Dashboard editor hanya mem-bundle **satu file** (`index.ts`) per fungsi,
sehingga `import ... from '../_shared/cors.ts'` gagal dengan error
`Module not found ".../shared/cors.ts"`.

Setiap file di folder ini adalah versi **mandiri** (modul `_shared` sudah di-inline).
Cukup paste **satu file per fungsi** ke editor Dashboard lalu Save & Deploy.

| File | Fungsi |
| --- | --- |
| `health.ts` | `health` |
| `process-queue.ts` | `process-queue` |
| `ai-execute.ts` | `ai-execute` |
| `ai-orchestrator.ts` | `ai-orchestrator` |
| `ai-chat.ts` | `ai-chat` |
| `ai-collab-run.ts` | `ai-collab-run` |
| `autopilot.ts` | `autopilot` (Company Autopilot) |

Untuk pengembangan berkelanjutan, gunakan Supabase CLI dengan folder
`supabase/functions/` (multi-file, lihat docs/DEPLOYMENT.md bagian *Deploy Edge Functions*).
