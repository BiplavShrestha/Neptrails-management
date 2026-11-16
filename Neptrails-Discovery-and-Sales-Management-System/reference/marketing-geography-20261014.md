# Areas and multiple Trail Routes — October 14, 2026

## Delivered

- Workspace → Marketing has a dedicated **Areas & Trail Routes** view and an
  Overview readiness section linking to it.
- Separate Area and route assignment coverage, Area/route charts, an Area × Route
  table, clear empty states, and practical data-collection guidance.
- The main Discovery/property sales table has **Trail Route** after Area.
  Property detail and create/edit forms use the same label. The editor accepts
  multiple route names, one per line.
- The existing Area hierarchy and permissions are unchanged. No addresses,
  routes, seasonality, demand, safety conditions or forecasts are invented.

## Data and safety

`Discovery.trailRoutes` is a PostgreSQL TEXT[] defaulting to an empty array.
Create/PATCH validates up to 20 names and 120 normalized characters per name.
Whitespace and Unicode NFC are normalized; case-insensitive duplicates are
removed while preserving the first spelling. Empty labels, null/non-array values,
oversized values and control characters are rejected. Route aliases are not inferred.

An omitted PATCH field preserves saved assignments; `[]` explicitly clears them.
An unchanged route editor omits the field. Changes use the existing authorized,
transactional Discovery service and audit. This is a normal manual property edit,
not a new AI extraction or automatic approval flow.

Marketing reads only non-soft-deleted properties and requires ANALYTICS_VIEW plus
DISCOVERY_VIEW. Route aggregation counts DISTINCT properties per normalized route,
including defensive handling of stored duplicate/case variants. A property can
appear in multiple route groups, so their sum is not a unique audience total.
Area × Route retains unassigned/inactive Areas and does not roll children into parents.
All geographic metrics are current snapshots, independent of activity-period filters.

## Files created

- `src/lib/trail-routes.ts`
- `src/lib/trail-routes.test.ts`
- `prisma/migrations/20261014200000_discovery_trail_routes/migration.sql`
- `reference/marketing-geography-20261014.md`

## Files modified in this follow-up

- `prisma/schema.prisma`
- `src/app/api/discoveries/request.ts`
- `src/server/discoveries/discovery-management.ts`
- `src/server/discoveries/discovery-management.test.ts`
- `src/components/discovery/discovery-record.ts`
- `src/components/discovery/discovery-form.tsx`
- `src/components/discovery/discovery-management.tsx`
- `src/components/discovery/discovery-detail.tsx`
- `src/components/discovery/discovery-labels.test.tsx`
- `src/lib/marketing.ts`
- `src/server/marketing/marketing-overview.ts`
- `src/components/marketing/marketing-workspace.tsx`
- `src/components/marketing/marketing.test.tsx`
- `scripts/test-marketing.ts`
- `package.json`
- `DATABASE.md`, `REQUIREMENTS.md`, `ANALYTICS.md`, `UI.md`, `API.md`,
  `PRODUCT.md`, `TASKS.md`

Existing unrelated changes in the already-dirty worktree were preserved.

## Commands and checks

- Read relevant AGENTS, source-of-truth, Sites local-only workflow and installed
  Next.js client-component documentation; inspected source with `rg`, `cat`, `sed`.
- `npx prisma format`, `npx prisma validate`, `npx prisma generate`: passed before
  applying the migration. Inspected the SQL: one additive column, no data rewrites.
- Focused `node --import tsx --test` for route validation, Discovery labels/service,
  and Marketing: **48 tests passed**.
- `npm test`: all configured suites passed, including the added route tests.
- `npm run test:marketing:integration`: passed in a randomly named disposable
  PostgreSQL schema. Tests migration preservation, default empty routes, multi-route
  normalization/persistence, omitted updates, list/detail responses, API validation,
  unauthenticated/revoked edit access, distinct route/Area counts, inactive/unassigned
  Areas, deleted-parent exclusion, permission-gated/read-only Marketing and no-store.
- The first integration attempts exposed test-harness omissions: the isolated
  schema needed public PostGIS on its transaction-local search path, and mutation
  requests needed the normal Origin header. Fixed the test setup and reran to success;
  application authentication, PostGIS setup and security settings were not weakened.
- `npx tsc --noEmit`: passed. `npm run build`: passed. `git diff --check`: passed.
- Docker `pg_dump -Fc`, `docker compose cp`, `chmod 600`: private backup saved at
  `storage/backups/pre-trail-routes-20261014-a7c2.dump` (Git-ignored).
- `npx prisma migrate deploy`: applied only the new trail-route migration.
  `npx prisma migrate status`: all 10 migrations current.
- Read-only before/after fingerprints excluding only the new column verified all
  **264 existing Discovery records unchanged**. Checksum:
  `e3162f03cece73ece021d3e485cdc58f`. All existing route arrays were empty afterward.
- Inspected the exact local server PID/cwd/parent using `lsof` and `ps`; restarted
  only this project's `next dev --hostname ::1` after Prisma generation. The stale
  generic authentication error cleared. Local pages/APIs returned HTTP 200.
- Signed-in Chrome: verified the Trail Route table column and unassigned values,
  detail display, multiline editor and cancel-without-saving. No real record was
  edited for QA. Marketing returned HTTP 200, but the final native browser view
  stalled/changed during navigation; the new Marketing tab's final interactive
  visual check could not be completed. Static rendering, service/API tests and
  production build passed; do not treat that as full browser QA.
- Disposable integration schemas and their synthetic fixtures were removed.
  No real property, contact, recording, transcript or source record was deleted.
- No lint (not requested), external AI/provider calls, deployment or paid services.

## Assumptions and limits

- “Sales table” means the existing main Discovery/property table used for sales.
  The separate Sales workspace is not redesigned in this follow-up.
- Multiple manually entered route labels are the first slice, not a managed
  route registry. A shared catalogue and route aliases need a separate agreed task.
- Area remains one direct hierarchical reference; a property may have many routes.
- Empty means unknown/unassigned, not off-trail, low demand or no opportunity.
- No route names were seeded or extracted from addresses/transcripts.
- Standard manual edits use the existing audit flow; this change does not add a
  separate undo system for ordinary Discovery field edits.
- Existing development server was restored for continued use; no other project or
  the main NepTrails app was connected to or changed.

## Next small task

Confirm a small real Area/route dataset with Sales. Assign Areas and enter route
names on a few properties through Edit Discovery, then review the resulting
Marketing coverage and agree on consistent route naming before bulk entry.
