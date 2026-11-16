# Task 1 database rehearsal — 2026-11-01

## Result

Rehearsal succeeded. Both Task 1 migrations ran on separate local database copies.
All 607 existing tests passed, and 11 database-backed integration check groups
passed. At the end of rehearsal, the original database remained on its original 14
migrations. The subsequently authorized [local deployment](task1-deployment-20261101.md)
is now complete; the evidence below records the preceding rehearsal.

The original connectivity error was caused by sandbox restrictions on local
Docker/database access. With approved local access, the standalone PostgreSQL
container was already healthy. No database restart or configuration change was
needed.

## Databases and backup

- Dedicated container: `neptrails-discovery-postgis`, localhost port `55432`.
- PostgreSQL 16.9, PostGIS 3.5.2.
- Original database: `neptrails_discovery` (read-only during this task).
- Preservation copy retained: `neptrails_task1_rehearsal_20261101`.
- Successful integration copy retained: `neptrails_task1_matrix_checks_20261101_3`.
  This copy contains synthetic fixtures and test accounts and is not an application
  deployment target.
- Backup: `/private/tmp/neptrails-task1-rehearsal-20261101/source.dump`, 347,617
  bytes, permissions `0600`, parent directory `0700`. This is a database backup;
  uploaded files/audio stored outside PostgreSQL are not included. Temporary storage
  is unsuitable for long-term backup retention.
- Three intermediate copies created for test preparation/retries were removed.
- Main NepTrails application resources were not accessed or changed.

## Preservation evidence

Before migration, row fingerprints were saved in the copy's `rehearsal` schema.
After migration, a multiset comparison verified all original rows across 34 public
tables. Discovery comparisons excluded only the intended `status` and `updatedAt`
changes; Contact Log comparisons excluded only the new `behaviourStatus` column.
Existing Audit Log and status-history fingerprints were checked as preserved
subsets, and their new row counts were checked separately.

| Item | Before | After on preservation copy |
| --- | ---: | ---: |
| Discoveries | 266 | 266 |
| Soft-deleted Discoveries | 7 | 7 |
| Contact Logs | 23 | 23 |
| Existing status-history entries | 76 | All 76 unchanged |
| Total status-history entries | 76 | 92 (16 actual status changes) |
| Audit Log entries | 1,084 | 1,345 (261 automatic decisions) |
| Verification records | 2 | 2 |
| Claim records | 0 | 0 |
| Migration snapshots | 0 | 266 |
| Automatic decisions | 0 | 261 |
| Pending review records | — | 5 |
| Excluded records | — | 0 |

No original row was lost or unexpectedly changed. Source identifiers, geometry,
source details, ownership evidence, deletion metadata, contacts, historical guides,
accounts and other existing rows were preserved by the fingerprint comparison.
Every original status matched its snapshot and expected current-state mapping.
Unchanged statuses retained their original `updatedAt`. All existing behaviour
values remained null; no contact evidence was fabricated.

### Actual original-status mapping

| Original status | Records | Result |
| --- | ---: | --- |
| DISCOVERED | 245 | DISCOVERED |
| CONTACTED | 13 | VERIFICATION_CONTACT |
| OWNERSHIP_REQUESTED | 2 | OWNERSHIP_CLAIM; both remain soft-deleted |
| BOOKABLE | 1 | MAKING_BOOKABLE; remains soft-deleted |
| FOLLOW_UP | 2 | Pending |
| LISTED | 1 | Pending |
| NOT_INTERESTED | 1 | Pending; remains soft-deleted |
| REMOVAL_REQUESTED | 1 | Pending; remains soft-deleted |

Immediately after migration, active work contains **256** records: 243 in Discovery
and 13 in Verification & Contact. Three non-deleted records await review (two
FOLLOW_UP, one LISTED). The other two pending records stay deleted and are absent
from the normal review queue until the existing deletion-recovery process restores
them. Migration review does not undo soft deletion.

## Runtime checks

The new opt-in script, [test-workflow-migration.ts](/Users/biplavshrestha_office/Documents/Github/Neptrails-Discovery-and-Sales-Management-System/scripts/test-workflow-migration.ts), requires a local database name starting
`neptrails_task1_matrix_` and overrides both database URLs before importing
application services. It is a one-shot check intended for a newly restored copy.

Its 11 check groups passed:

1. All 17 legacy statuses, each with active and soft-deleted fixtures: all 34
   mappings, snapshots, decision/history counts, source fields and deletion dates.
2. Employee denial even with all permissions; inactive and password-change-required
   users rejected; revoked admin role rechecked inside the transaction.
3. Admin and Super Admin queue access, search, original-status filters and distinct
   pages of 20 records.
4. Pending records cannot bypass review through ordinary status or Contact APIs;
   assignment and correction retain full reasons, actors, earlier decisions,
   history and audit. Same-state correction is a no-op.
5. Automatic assignments remain correctable; original automatic evidence is
   preserved. Excluded restoration requires the explicit action and does not
   reactivate soft-deleted records.
6. Concurrent review produces one commit and one conflict. Stale versions,
   current statuses and record timestamps are rejected.
7. An injected audit failure rolls back the actual database transaction, including
   current status, version, decision, history and Contact Log writes.
8. All 16 combinations of four current states, optional reasons, same-state no-op,
   and the database guard against new legacy status inserts/changes.
9. Behaviour trimming, null/blank fallback, contact-date/creation-time/ID ordering,
   edit audit, length limit and CONTACT_VIEW privacy.
10. Active-list totals, four dashboard cards and drilldowns, operational analytics
    and marketing totals agree with actual database counts.
11. Real-session route checks: unauthenticated 401, employee 403, admin 200, strict
    query validation, cross-origin rejection, successful decision and stale 409.

Synthetic fixtures and generated sessions were confined to the matrix copies.
Successful test sessions were revoked. No credentials or raw session tokens were
printed.

## Checks and commands

| Command/check | Result |
| --- | --- |
| Read-only Docker inventory and PostgreSQL aggregate/migration queries | Healthy standalone database; 14 applied, two Task 1 migrations pending |
| `npx prisma format` | Passed |
| `npx prisma validate` | Passed |
| Inspection of both Task 1 `migration.sql` files | Completed before deployment |
| `docker exec … pg_dump --format=custom --no-owner --no-acl` | Private backup created |
| `docker exec … createdb -T template0 …` and `pg_restore --no-owner --no-acl --exit-on-error` | Separate copies restored successfully |
| Prisma `migrate deploy` with child-process DATABASE_URL/DIRECT_URL explicitly pointing to each copy | Both migrations applied successfully |
| SQL fingerprint comparison and mapping/count assertions | Passed across 34 original tables |
| Second `migrate deploy` on preservation copy | No pending migrations; no-op |
| Prisma `migrate status` on preservation copy | Up to date, 16 migrations |
| Prisma `migrate diff --from-url <copy> --to-schema-datamodel prisma/schema.prisma --script --exit-code` | Exit 2: three pre-existing custom GIS indexes; no other differences |
| Same diff of original DB against pre-Task-1 schema snapshot | Identical three GIS index differences |
| `NEXT_PUBLIC_APP_URL=http://localhost:3000 node --import tsx --test <all 58 *.test.ts/tsx files under src and scripts>` | **607 passed, 0 failed, 0 skipped** |
| `node --env-file=.env --import tsx scripts/test-workflow-migration.ts seed <fresh matrix DB>` | 34 fixtures created in copy |
| `node --env-file=.env --import tsx scripts/test-workflow-migration.ts verify neptrails_task1_matrix_checks_20261101_3` | All 11 integration groups passed |
| `npx prisma generate` | Passed, Prisma Client 6.12.0 |
| `npx tsc --noEmit --incremental false` | Passed |
| ESLint for new script and seven changed test files | Passed |
| `git diff --check` | Passed |
| Final read-only original DB check | 266 Discoveries, 7 deleted, 23 contacts, 76 history entries, original statuses, 14 migrations; Task 1 absent |

The first unit run had 14 failures: 12 stale workflow expectations/query mocks and
two tests assuming the localhost app origin. The stale tests were updated to match
the approved four-state workflow; the rerun explicitly set the test origin.
Application authorization code was unchanged. The first integration attempt also
exposed a test expectation that omitted the documented reason trimming; its
fixture was corrected and all checks rerun on a fresh copy.

The GIS indexes are `discovery_location_coordinate_gix`,
`discovery_area_boundary_gix` and `discovery_area_location_gix`, created by
`prisma/migrations/20261005131313_init/migration.sql`. They index Prisma
`Unsupported(...)` PostGIS fields and remain intact. The diff's proposed DROP
statements were not executed.

## Files created

- [scripts/test-workflow-migration.ts](/Users/biplavshrestha_office/Documents/Github/Neptrails-Discovery-and-Sales-Management-System/scripts/test-workflow-migration.ts)
- [reference/task1-rehearsal-20261101.md](/Users/biplavshrestha_office/Documents/Github/Neptrails-Discovery-and-Sales-Management-System/reference/task1-rehearsal-20261101.md)

## Files modified

- [src/components/discovery/discovery-record.test.ts](/Users/biplavshrestha_office/Documents/Github/Neptrails-Discovery-and-Sales-Management-System/src/components/discovery/discovery-record.test.ts)
- [src/components/discovery/discovery-phone-contacts.test.tsx](/Users/biplavshrestha_office/Documents/Github/Neptrails-Discovery-and-Sales-Management-System/src/components/discovery/discovery-phone-contacts.test.tsx)
- [src/components/discovery/discovery-review-ui.test.ts](/Users/biplavshrestha_office/Documents/Github/Neptrails-Discovery-and-Sales-Management-System/src/components/discovery/discovery-review-ui.test.ts)
- [src/components/marketing/marketing.test.tsx](/Users/biplavshrestha_office/Documents/Github/Neptrails-Discovery-and-Sales-Management-System/src/components/marketing/marketing.test.tsx)
- [src/server/analytics/dashboard-drilldown.test.ts](/Users/biplavshrestha_office/Documents/Github/Neptrails-Discovery-and-Sales-Management-System/src/server/analytics/dashboard-drilldown.test.ts)
- [src/server/analytics/operational-analytics.test.ts](/Users/biplavshrestha_office/Documents/Github/Neptrails-Discovery-and-Sales-Management-System/src/server/analytics/operational-analytics.test.ts)
- [src/server/discoveries/discovery-management.test.ts](/Users/biplavshrestha_office/Documents/Github/Neptrails-Discovery-and-Sales-Management-System/src/server/discoveries/discovery-management.test.ts)
- [reference/task1-workflow-20261101.md](/Users/biplavshrestha_office/Documents/Github/Neptrails-Discovery-and-Sales-Management-System/reference/task1-workflow-20261101.md)

Prisma format did not introduce additional schema changes. This rehearsal required
test-fixture updates, with no changes to application implementation or migration SQL.
The existing unrelated working-tree changes were preserved.

## Assumptions, limitations and next task

- This is a local-copy rehearsal, not deployment to the original database.
- Browser interaction, a production build and production-scale load/locking were
  not tested. Existing component-render tests and actual route-handler tests ran.
- Migration history now includes automatic migration events; historical event
  reports will count them according to the documented semantics.
- Preserve the custom GIS indexes and keep legacy import writers stopped during
  rollout. The matching application code requires both migrations.
- Next recommended small task: prepare a fresh durable backup, stop standalone
  application/import writes, apply the rehearsed migrations to the original local
  database, then check its counts and the Admin review page. Do not replace it with
  the synthetic test database. This deployment step is still pending.
