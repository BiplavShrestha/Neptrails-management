# Assignment: Supabase current secret key readiness

- **Owner:** discovery
- **Requested by:** user through Director, November 15, 2026
- **Objective:** Make the private Storage adapter ready for a new Supabase project's current `sb_secret_*` key while preserving existing legacy `service_role` support.
- **Write scope:** Discovery app `src/server/storage/private-storage.ts` and directly relevant tests; app-root `.env` (private, never display values), `.env.example`, `neptrails-discovery-source-of-truth/.env.example`, `reference/vercel-supabase-deployment-20261115.md`, `README.md`, and this brief Owner's return section.
- **Inputs:** Current adapter uses `SUPABASE_SERVICE_ROLE_KEY` in both `apikey` and `Authorization: Bearer`. Official Supabase key guidance: https://supabase.com/docs/guides/getting-started/api-keys and https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys ; new `sb_secret_*` keys should be sent in `apikey` and legacy `service_role` JWTs can retain Bearer behavior. Prior local `.env` task is complete; no live Supabase project exists.
- **Deliverables:** Server-only `SUPABASE_SECRET_KEY` preferred for new projects, legacy variable compatibility, accurate templates and hosting guide, safe local `.env` placeholder added without exposing its contents.
- **Done when:** A focused test verifies correct header shape for new and legacy modes and fails closed for bad/missing keys; relevant type/lint checks pass; no secrets are logged, printed, or committed. Report exact checks and limitations.
- **Dependencies:** New Supabase project and live Storage credentials for an eventual integration check.
- **Constraints:** Follow app AGENTS and relevant Next docs before code edits. Preserve private files and user changes. Do not make cloud changes or migrations. No browser exposure of server secret. You are not alone in the codebase; do not revert others' edits, and accommodate concurrent changes.
- **External actions:** Local code and documentation only.

## Owner's return

- **Status:** ready for Director review
- **Result:** The private Storage adapter prefers the current `SUPABASE_SECRET_KEY` (`sb_secret_*`) and sends it only in `apikey`. A legacy `SUPABASE_SERVICE_ROLE_KEY` JWT still uses the existing `apikey` plus Bearer header. Missing or malformed keys fail before requests are made.
- **Outputs and changes:** Updated `src/server/storage/private-storage.ts`; added `src/server/storage/private-storage.test.ts`; added the empty `SUPABASE_SECRET_KEY` field to private app-root `.env` (mode 600, Git-ignored), app-root `.env.example`, and source-of-truth `.env.example`; revised `README.md` and `reference/vercel-supabase-deployment-20261115.md`.
- **Evidence:** Three focused tests passed with `NODE_PATH="$PWD/node_modules/next/dist/compiled" NODE_OPTIONS="--conditions=react-server" node --import tsx --test src/server/storage/private-storage.test.ts`. `npx tsc --noEmit --incremental false` and focused ESLint passed. Structural checks confirmed one `SUPABASE_SECRET_KEY` field per environment file, no duplicate keys, an empty local value, private file mode, and Git ignore status. No Prisma, database, build, migration, or cloud command ran.
- **Open issues:** No Supabase project/key is connected, so Storage behavior has not been integration tested against the live service. The private app `.env` remains a local database configuration and is not a production environment.
- **Handoff:** Director can tell the user to create a current Supabase secret key in Settings → API Keys and place it in Vercel's server-only `SUPABASE_SECRET_KEY` variable when the project is ready. Verify Storage with that project before production launch.

Director review: accepted. The adapter keeps new secret keys in `apikey` only, preserves legacy JWT behavior, and the focused checks and non-secret configuration review match the assignment. A live Supabase Storage check remains necessary after project setup.
