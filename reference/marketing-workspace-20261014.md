# Marketing workspace — October 14, 2026

## Delivered

Workspace → Marketing (`/app/marketing`) is an implemented, read-only partner
marketing foundation using the standalone application's real sales records.

- Overview: current property/interest/contact/task metrics; transparent risk and
  action rules with evidence and measurement guidance; current pipeline separated
  from unique dated stage entries; bounded Sales handoff shortlist.
- Audience: Type and directly assigned Area charts, recorded contact modes,
  attempt states and outcomes, source-record distribution, manual assessment
  coverage, and missing-field/data-freshness checks.
- Planning: activity line chart with accessible exact-data table, equal-duration
  preceding-period comparison, editable 7/30/90-day scenario estimates, and an
  explicitly unsaved experiment/review brief.
- Teams: Sales/Marketing responsibilities, human Controller review guidance,
  planned Support feedback loop, and data requirements for future capabilities.
- Existing Analytics/Discovery/Contact/Task/Source permissions control server
  reads and derived insights. No role grants or new permissions were added.
- No changes to existing contacts, extraction, status, source data, tasks, main
  NepTrails, Groq configuration, or external services.

## Files created

- `src/app/app/marketing/page.tsx`
- `src/app/api/marketing/overview/route.ts`
- `src/components/marketing/marketing-workspace.tsx`
- `src/components/marketing/marketing-planner.tsx`
- `src/components/marketing/marketing.test.tsx`
- `src/lib/marketing.ts`
- `src/server/marketing/marketing-overview.ts`
- `scripts/test-marketing.ts`
- `reference/marketing-workspace-20261014.md`

## Files modified in this task

- `src/components/app-shell/navigation.ts`
- `src/components/app-shell/app-shell.tsx`
- `src/components/app-shell/navigation.test.ts`
- `src/server/auth/page-access.ts`
- `src/server/auth/page-access.test.ts`
- `package.json` — Marketing test scripts and inclusion in the full test suite.
- `PRODUCT.md`, `REQUIREMENTS.md`, `ANALYTICS.md`, `UI.md`,
  `ROLES_PERMISSIONS.md`, `API.md`, `TASKS.md` — scope and metric contracts.

Pre-existing changes across the worktree were preserved. Next build may regenerate
the already-modified `next-env.d.ts`; it is not a business-schema change.

## Commands and results

- Read-only repository inspection: `git status --short`, `git diff --stat`,
  `rg`, `sed`, and `cat` for source-of-truth, existing implementation, installed
  Next.js guides, and the local Sites workflow/preview instructions.
- `node --import tsx --test src/components/marketing/marketing.test.tsx
  src/components/app-shell/navigation.test.ts src/server/auth/page-access.test.ts
  src/server/analytics/operational-analytics.test.ts
  src/server/analytics/date-range.test.ts` — **74 tests passed** after fixing a
  missing closing brace in the new test fixture.
- `npm run test:marketing:integration` — **passed** against an isolated generated
  schema in the local PostgreSQL development database. Covered NULL/source-phone
  fallback, explicitly cleared directories, grouped and preserved legacy numbers,
  deleted parents/tasks, distinct stage entries, imported advanced statuses,
  date boundaries, shortlist exclusions, domain permissions, unchanged Discovery
  records, 401/403/400 responses, no-store responses and runtime permission revocation.
- `npm test` — **full regression suite passed**, including the new Marketing tests.
- `npx tsc --noEmit` — **passed**.
- `npm run build` — **passed**; Marketing page and API included in production routes.
- `git diff --check` — **passed** before the final report; final check repeated.
- Lint was not run (not requested; local Sites guidance).

## Prisma / data safety

No Prisma schema edits or new migrations for this feature. Prisma format/validate
were not rerun for the unchanged schema in this task. Existing migrations were
replayed only in the disposable integration-test schema. That generated schema
and synthetic fixtures were removed after testing; no application records were
deleted or changed by the Marketing implementation. Source data was not reset.
Marketing's additional SQL is parameterized and returns aggregates, not phone values.

## Signed-in browser verification

Used the user's signed-in local Chrome session, without reading credentials or
altering any application record. Verified:

- Marketing navigation under Workspace and a successful live-data page render.
- All four Marketing views and charts populated or displayed honest empty states.
- Scenario inputs at +50% hypothetical volume and 10%/20% assumed responses
  recalculated as expected; low-data warning remained visible.
- Last-7-days refresh applied through the API and updated the displayed period.
- Restored the default Last-30-days selection and returned to Overview.

Desktop layout was visually inspected. Mobile viewport, every browser and every
permission combination were not manually exercised; permissions have automated
unit and database/API coverage.

## Assumptions and limitations

- Initial marketing audience is property/hotel partners, using available sales
  data. Traveler demand and support interactions are not yet modeled.
- Forecasts are explicitly hypothetical arithmetic, not trained or validated
  predictions. Missing assumptions remain unknown; no uplift, revenue, ROI,
  conversion probability, seasonality or bookings are invented.
- Contact outcomes and modes are displayed as recorded free text; malformed or
  inconsistent existing labels are not silently normalized or classified.
- The current dataset has limited Contact Log history and unassigned Areas;
  those gaps are surfaced. A short-list rating never implies marketing consent.
- The experiment worksheet is unsaved and resets on leaving its tab/reloading.
  It is not a durable campaign, Task, approval, or export.
- Separate Sales/Marketing AI agents, automated Controller orchestration, durable
  campaign approvals, consent/opt-out management, attribution, and Support are
  **not implemented** in this first release. Their requirements are visible in
  the Teams & data roadmap view. No new provider calls or paid services were added.

## Next recommended small task

Add durable campaign drafts with an owner, audience definition, success measure,
review date and explicit Controller approval history. Define consent/opt-out and
campaign attribution before enabling any campaign execution or AI agent tools.
