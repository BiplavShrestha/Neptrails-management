# Managed Trail Routes — October 14, 2026

## Delivered

Discovery → Trail Routes (`/app/discoveries/trail-routes`) now provides a shared
catalogue alongside Areas. Create/edit name, slug and description; search, sort,
paginate, filter active state, deactivate and reactivate. Deactivation preserves
existing connections; there is no hard delete. Light/dark styling follows Areas.

Hotels can select up to 20 existing routes through a searchable checkbox list.
The property list/detail shows current catalogue names; the list has a real route
filter. View properties on a catalogue row opens that filter. An unchanged editor
omits the assignment field, avoiding overwriting newer route assignments.
Marketing coverage and Area × Route reporting use these same stable connections.
Route renames propagate to all linked property displays and Marketing immediately
on the next fetch. Inactive routes remain in historical/current linked reporting.

## Policy and assumptions

“Like Areas” is implemented as shared geographic metadata with the existing
AREA_VIEW/CREATE/EDIT/DISABLE permission policy. Property assignments retain
DISCOVERY_CREATE/EDIT permissions; safe options follow the existing Discovery
assignment-options policy. No new roles or permissions and no seed execution.
Every metadata mutation uses same-origin checks, a Serializable transaction,
current actor permission checks and atomic audit. Names are normalized and unique
case-insensitively; slugs are unique. Input JSON is bounded to 64 KiB. Audit actions:
DISCOVERY_TRAIL_ROUTE_CREATED, UPDATED, ENABLED and DISABLED. Assignment changes
use the existing DISCOVERY_CREATED/UPDATED audit, including IDs and display names.

Routes connect to hotels/Discoveries; Areas remain their independent direct
reference. No route geometry, Area hierarchy inference, official external registry,
alias inference or external NepTrails integration is added.

## Database and preservation

- `20261014210000_managed_trail_routes` adds DiscoveryTrailRoute and the explicit
  DiscoveryTrailRouteAssignment join table. It backfills actual legacy labels only,
  including deleted-parent connections; the original array stays untouched.
- `20261014220000_trail_route_uuid_compatibility` fixes nonstandard UUID-shaped
  legacy hashes. Already-valid IDs are preserved, and foreign-key ON UPDATE CASCADE
  retains links. This was a no-op in the live database, whose catalogue was empty.
  The applied first migration was not rewritten. The isolated regression verifies
  both migrations together with real legacy labels, valid API IDs and intact links.
- Current writes use `trailRouteIds`; retired raw-name `trailRoutes` writes are
  rejected. Current list/detail `trailRoutes` names are derived from the catalogue,
  with safe `assignedTrailRoutes` objects available for forms. The database array
  is retained only as original source data.
- Private, Git-ignored mode-0600 backup:
  `storage/backups/pre-managed-trail-routes-20261014-192439.dump`.
- Dedicated database verified: neptrails_discovery on loopback port 55432.
- All **264 Discovery rows** have identical before/after full-row checksums.
  User count 2, Role count 8, Permission count 68, Discovery Type count 9 remained.
  No User/Role/Permission/Type mutations were performed.
- Catalogue and assignment counts remain zero; no fake routes or permanent test
  records were inserted. No reset, purge, seed or main NepTrails access.
- The three original PostGIS GIST indexes remain. Read-only Prisma diff reported
  only those known indexes; generated DROP statements were not executed.

## Files created

- prisma/migrations/20261014210000_managed_trail_routes/migration.sql
- prisma/migrations/20261014220000_trail_route_uuid_compatibility/migration.sql
- src/server/discovery-trail-routes/discovery-trail-route-management.ts
- src/server/discovery-trail-routes/discovery-trail-route-management.test.ts
- src/components/discovery/discovery-trail-route-management.tsx
- src/app/app/discoveries/trail-routes/page.tsx
- src/app/api/discovery-trail-routes/request.ts
- src/app/api/discovery-trail-routes/route.ts
- src/app/api/discovery-trail-routes/[id]/route.ts
- src/app/api/discovery-trail-routes/[id]/enable/route.ts
- src/app/api/discovery-trail-routes/[id]/disable/route.ts
- reference/managed-trail-routes-20261014.md

## Files modified in this follow-up

- prisma/schema.prisma
- package.json
- scripts/test-marketing.ts
- src/lib/trail-routes.ts
- src/server/auth/errors.ts
- src/server/auth/page-access.ts
- src/server/auth/page-access.test.ts
- src/server/discoveries/discovery-management.ts
- src/server/discoveries/discovery-management.test.ts
- src/server/marketing/marketing-overview.ts
- src/components/app-shell/navigation.ts
- src/components/app-shell/navigation.test.ts
- src/components/app-shell/app-shell.tsx
- src/components/discovery/discovery-form.tsx
- src/components/discovery/discovery-management.tsx
- src/components/discovery/discovery-record.ts
- src/components/discovery/discovery-labels.test.tsx
- src/components/marketing/marketing-workspace.tsx
- src/components/marketing/marketing.test.tsx
- src/app/api/discoveries/request.ts
- src/app/app/discoveries/page.tsx
- API.md, DATABASE.md, UI.md, PRODUCT.md, REQUIREMENTS.md, ANALYTICS.md,
  ROLES_PERMISSIONS.md, IMPLEMENTATION.md, TASKS.md

Existing unrelated changes in the shared worktree were preserved.

## Commands and checks

- Read relevant project instructions/docs and installed Next.js route-handler guide.
- `npx prisma format`, `npx prisma validate`, `npx prisma generate`: passed.
- Inspected both migration SQL files before deployment. `npx prisma migrate deploy`
  applied only these new migrations. `npx prisma migrate status`: all 12 current.
- Read-only `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma
  --to-schema-datamodel prisma/schema.prisma --script`: only the three known GIST
  index differences; never applied its SQL.
- `npx tsc --noEmit`: passed, including the final expanded integration test.
- `npm run lint`: passed, rerun after the final test changes.
- `npm run build`: Webpack production build passed, including the new page/APIs.
- Focused suite: **119 tests passed**, including metadata authorization, request
  validation, all mutation origin guards, transaction rollback, inactive links,
  deduplicated assignments, preserved source data, navigation and form rendering.
- `npm test`: all configured suites passed, **739 reported test executions**
  (includes shared navigation/access tests repeated by existing suite commands).
  New catalogue suite: **29 tests**, now included through `test:trail-routes`.
  The sandbox initially blocked the tsx IPC pipe; the same suite passed with local
  IPC permission. The old textarea assertion was updated to check selected route
  checkboxes, including an inactive existing link.
- `npm run test:marketing:integration`: passed after both migrations in a randomly
  named disposable PostgreSQL schema. Covers unchanged legacy source rows,
  backfill deduplication, UUID validation, cascade-preserved links, real route
  CRUD/assignment, filtering, rename propagation, inactive history, duplicate-name
  prevention, transaction permission rechecks, API authentication/origin checks,
  Marketing counts and deleted-parent exclusion. The schema and fixtures were
  removed afterward; no permanent operational data was used for tests.
- `git diff --check`: passed.
- Verified and restarted only this repository's `next dev --hostname ::1` process
  to load the regenerated Prisma Client; localhost:3000 is running again.

## Browser verification and limits

Verified Trail Routes is visible immediately after Areas in the signed-in dark
sidebar. The browser switched away during the subsequent page navigation, so the
full interactive catalogue/form visual check was not completed. No live route or
property was created/edited for browser QA. The production build, static form
checks and isolated real-PostgreSQL API/service checks passed.

## Manual acceptance / next small step

1. Open Discovery → Trail Routes and create a real verified route name/slug.
2. Open an existing hotel's Edit Discovery form and select the relevant routes.
3. Check the list/detail, route filter, catalogue View properties and Marketing.
4. Rename a route and confirm linked displays use its new name after reload.
5. Deactivate it: existing links remain; new properties cannot select it. Reactivate
   when appropriate. Use isolated fixtures for destructive/security experiments.
