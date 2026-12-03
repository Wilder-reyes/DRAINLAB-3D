# DRAINLAB v0.62 — engineering preventive agent

## Scope
Single native DUO React workspace: select point (map or coordinates) / district, forecast or historical replay, automated data, hydraulic scenario, conditional CNN-GRU, comparative interventions, technical evidence, contextual Q&A. Original files and prior production deployments preserved. No new neural training.

## Reproducibility
Backend release uses Dockerfile and overlay-v062 on preview-v050. Render deployment dep-dc8nmv6k1f9s73fedfug at commit fdc7d91aeb4e06541ec970f092a8f9dd3c13bff0 LIVE. Frontend assembled from hash-verified DRAINLAB_DUO_FRONTEND_v051.zip and agent-overlay.zip (v0.61) then job-client.ts and patch-ui.cjs. npm ci, TypeScript, Vite. QA code qa-browser-local.mjs; browser preview dpl_GfLcVMgg3e9QcWxPDidLeLn9VSkf. No fixtures in successful historical test. Production build dpl_6qwvYaTtww8sYKuZ8Mk9hm2d4wwD with post-QA mobile presentation corrections and without QA artifacts.

## Observed evidence
- HTTP loopback against Uvicorn, actual archived IMERG Apr 3 2023, job submission/GET polling/result/chat; ACK 0.020 s, full sequence 6.851 s in build. Gate and invalid inputs approved.
- Chromium executed production-compiled workspace served over loopback and public Vercel API proxy (not protected preview). Historical Apr 3 2023, 3x3 km, 24 h, real archived data; HTTP 202, actual status and result, switching alternatives, contextual chat 200, WebGL draw, screenshot reviewed. Total 141.394 s; zero uncaught JS errors; 390px no document horizontal overflow; overlapping legend identified and patched in final frontend. Some tile requests aborted while map moved; satellite and buildings visible in screenshot.
- Final scenario 1.1791123677757758 m maximum, 0.7326 km² area >=5cm, 0.1008 km² >=30cm, 144160.66308891663 m³. Not measured depths. Existing CNN-GRU closed/dry shadow only, not validated flood prediction. No river coupling or engineering design approval.
- Prior direct browser test redirected to Vercel SSO. It was not an app error; deployment protection left intact. Browser QA report: https://drainlab-3d-preview-ihjj8pma4-wilderreyeshnasa-8398.vercel.app/qa-report.json (protected preview).
- Public jobs use one in-memory compute gate, max 3 retained results, 30min TTL, no-store, not persistent, loss on restart. Cancel on UI only stops waiting, not server computation. No duplicate POST retry. Free-tier 24h job may take minutes.

## LLM
Adapter for Gemini GenerateContent, constrained intent selection, local deterministic answers from server-held evidence. Live status exposes if configured; mock contract approved, no external LLM call done. Configure directly in Render Environment with DRAINLAB_GEMINI_API_KEY, DRAINLAB_GEMINI_MODEL=gemini-3.5-flash-lite, DRAINLAB_LLM_ENABLED=1 only after owner obtains/authorizes free-tier credentials and confirms billing/data conditions. No keys in source/client. User must not send confidential data. No silent replacement of LLM with unlabelled rules. Existing rules work when LLM is unavailable; no automatic paid fallback.

## Limitations
Numerical model remains preliminary pluvial screening. Historical reconstruction not observation. Regional comparisons currently need a point for intervention study. Forecast route uses external weather sources; live future end-to-end separate from historical evidence. Not a public safety alert. Preserve professional decision and independent checks.
