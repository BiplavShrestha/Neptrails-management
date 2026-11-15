# Assignment: Run Area Detection Through Vercel Cron

- **Owner:** discovery
- **Requested by:** Director, as local deployment work for the user's Vercel + Supabase target
- **Objective:** Keep scheduled area detection available when the app runs on Vercel, without requiring its current long-running polling process.
- **Write scope:** `Neptrails-Discovery-and-Sales-Management-System/` only. Add one bounded authenticated route, Vercel cron configuration, environment documentation, and update the deployment guide/README as appropriate.
- **Inputs:** Current Vercel + Supabase deployment guide, `src/server/discovery/area-detection-worker.ts`, `scripts/area-detection-worker.ts`, Nominatim rate-limit/job lease logic, the project `AGENTS.md`, and the previously read Next.js 16 route/runtime guidance.
- **Deliverables:** A production-only Vercel Cron schedule that calls `processNextAreaDetectionJob` at most once per invocation; an authenticated, default-deny route using a server-only cron secret; environment and operational notes that preserve the current rate gate, job lease, and retry logic.
- **Done when:** Unauthenticated requests fail closed; each successful invocation performs a bounded single-job pass; duplicate invocations cannot claim the same active lease; the local polling worker remains usable for development; the Vercel schedule and required plan cadence are documented; build and targeted static checks pass. Do not add or run tests.
- **Dependencies:** Vercel account/project configuration is not available; no live cron, account, or database action is permitted.
- **Constraints:** Preserve existing discovery job/rate-limit semantics. Do not add cleanup/purge schedules. Keep secrets server-side, do not use a user-facing permission, and do not connect accounts, provision services, migrate data, spend, or publish.
- **External actions:** Local code/configuration only.

## Owner's return

- **Status:** ready for review
- **Result:** Added a production-only once-per-minute Vercel Cron schedule at `/api/cron/area-detection`. The route requires a valid server-side `CRON_SECRET`, uses constant-time Bearer-token comparison, and calls `processNextAreaDetectionJob` once per invocation. Existing database rate-gate locking, job lease, and retry/reschedule behavior remain in the worker. The local polling script remains available for development. No purge/cleanup cron was added.
- **Outputs and changes:** `src/app/api/cron/area-detection/route.ts` (bounded Node.js route, 60-second max duration, default-deny secret authorization); `vercel.json` (production cron path, every minute); `neptrails-discovery-source-of-truth/.env.example` (`CRON_SECRET` and area-provider defaults); `reference/vercel-supabase-deployment-20261115.md` (cron behavior, plan cadence, secret setup, cleanup distinction); `reference/task3-area-assignment-operations-20261101.md` (local and production operating guidance); `README.md` (hosting summary).
- **Evidence:** `npm run build` passed with Next.js 16.3.8/webpack, TypeScript, static generation, and route output. Targeted ESLint for the new route passed. No tests, Prisma/database commands, account configuration, or external actions were run.
- **Open issues:** Vercel project and production `CRON_SECRET` are not configured. Nominatim stays disabled until an operator configures provider identity/contact details and reviews the provider policy. The once-per-minute schedule requires Vercel Pro/Enterprise cadence; the business application must use a plan that permits commercial use. Cron Jobs run on Production deployments only. No cron will exist until the app is deployed. Purge cleanup remains unscheduled.
- **Handoff:** After the user selects/configures the eligible Vercel plan, set `CRON_SECRET` in Production and deploy the app; Vercel automatically sends it as `Authorization: Bearer ...`. Confirm the cron appears on the Production Cron Jobs page and returns 2xx. Keep `NOMINATIM_ENABLED=false` until provider/contact review is complete; leave both backfill flags false unless the existing backfill process is separately approved. Keep `scripts/area-detection-worker.ts` for development only.

Director review: accepted for local Vercel Cron preparation; production configuration and activation remain uncompleted.
