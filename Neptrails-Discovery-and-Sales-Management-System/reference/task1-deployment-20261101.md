# Task 1 local deployment — 2026-11-01

## Result

Task 1 is deployed to the original standalone local database,
`neptrails_discovery`, at `127.0.0.1:55432`. All 16 migrations are applied.
The existing development app was restarted on its original port, **3001**.

[Open Admin migration review](http://localhost:3001/app/admin/migration-review).

The user's approval followed the successful
[rehearsal](task1-rehearsal-20261101.md). No manual migration-review decisions were
made during deployment; administrators still choose the appropriate state for
ambiguous records.

## Deployment performed

1. Confirmed the running Next.js process belonged to this repository and found no
   matching import/migration writer processes.
2. Ran Prisma format, validate and generate; reread both migration SQL files.
3. Gracefully stopped the standalone development server. Confirmed its port was
   no longer listening and the database had zero other connections.
4. Created a fresh private PostgreSQL custom-format backup in Git-ignored storage.
5. Captured row fingerprints for all 34 original public tables and original
   statuses, timestamps, migration checksums and GIS index definitions.
6. Applied exactly these pending migrations with guarded database URLs:
   - `20261101100000_four_state_workflow_schema`
   - `20261101101000_four_state_workflow_data`
7. Compared the original rows and expected changes, checked migration status,
   restarted the development server and opened the Admin page in the existing
   signed-in Chrome session.
8. Repeated the preservation check after the page requests; it still passed.

## Verified data

| Item | Before | After |
| --- | ---: | ---: |
| Discoveries | 266 | 266 |
| Soft-deleted Discoveries | 7 | 7 |
| Contact Logs | 23 | 23 |
| Existing status-history entries | 76 | All 76 preserved unchanged |
| Total status-history entries | 76 | 92 |
| Added automatic migration audit entries | — | 261 |
| Automatic migration assignments | — | 261 |
| Pending migration reviews | — | 5 |
| Visible pending reviews | — | 3 |
| Excluded migration records | — | 0 |
| Manual review decisions made during deployment | — | 0 |
| Applied migrations | 14 | 16 |

All original rows across 34 tables were preserved. Only the expected current status
and timestamp changes were excluded from Discovery fingerprint comparisons;
all other original fields, including geometry and deletion metadata, matched.
All original Contact Log fields matched, and the new behaviour field remained null.
The expected 16 history rows and 261 audit rows were added. Original migration
checksums and all three custom GIS index definitions were unchanged.

Active work now contains **256** records: **243 Discovery**, **13 Verification &
Contact**, **0 Ownership Claim**, **0 Making Bookable**. The two ownership records
and one formerly BOOKABLE record remain soft-deleted.

The visible pending queue contains two formerly FOLLOW_UP records and one formerly
LISTED record. The other pending records, formerly NOT_INTERESTED and
REMOVAL_REQUESTED, remain soft-deleted and require the existing deletion-recovery
process before they can appear in the review queue.

## Backup and private evidence

Directory:
`/Users/biplavshrestha_office/Documents/Github/Neptrails-Discovery-and-Sales-Management-System/storage/backups/task1-20261101T131821Z/`

Created files in this directory:

- `source-before.dump` — fresh pre-deployment backup, 347,759 bytes.
- `source-before.sha256` — backup checksum.
- `archive-list.txt` — successfully read `pg_restore --list` output.
- `check-preservation.cjs` — guarded local verification helper.
- `before-fingerprints.json` — original row fingerprints and mapping evidence.
- `after-fingerprints.json` — post-deployment fingerprints and mapping evidence.
- `preservation-result.json` — aggregate comparison result.

The backup directory is mode `0700`; private files are mode `0600`. `/storage/`
is already Git-ignored, verified before backup creation. No credentials, password
hashes or raw session tokens were printed. The database dump contains database
records; external image/audio files are outside this backup's scope and were not
changed by deployment. The fresh archive was inspected successfully; its restore
was not repeated because restoration and both migrations had already succeeded in
the preceding rehearsal using a prior backup of this dataset.

## Commands and checks

| Command/check | Result |
| --- | --- |
| `ps`, `lsof`, database connection and migration queries | Identified and paused only this repository's app; no other database connections before deploy |
| `npx prisma format` | Passed; no additional schema changes |
| `npx prisma validate` | Passed |
| `npx prisma generate` | Passed, Prisma Client 6.12.0 |
| Read both Task 1 migration SQL files | Completed before application |
| `kill -TERM 75072` | Original standalone Next.js process stopped gracefully |
| `docker exec neptrails-discovery-postgis … pg_dump --format=custom --no-owner --no-acl` | Fresh backup created |
| Guarded Node launcher → Prisma `migrate deploy` | Both pending migrations applied successfully to `neptrails_discovery` |
| `node --env-file=.env storage/backups/task1-20261101T131821Z/check-preservation.cjs before` / `after` | Passed; final after-check also passed after browser requests |
| `npx prisma migrate status` | Database schema up to date, 16 migrations |
| `npm run dev -- --port 3001` | Ready; left running on the original port |
| Unauthenticated HTTP GET of Admin review page | HTTP 307 to authentication |
| Existing authenticated browser GET `/app/admin/migration-review` | HTTP 200, including repeated refresh |
| Browser GET `/api/discoveries/migration-review?state=PENDING&page=1` | HTTP 200, including repeated refresh |
| `pg_restore --list`, `shasum -a 256` | Archive readable and checksum saved |
| `git diff --check` | Passed |

The first dashboard reload logged a transient Prisma P1001 reachability error.
The subsequent dashboard request returned 200, as did both repeated Admin-page
and queue-API requests. Final direct database verification also passed.

## Files created or modified in the working tree

- Created: this deployment report and the seven private, ignored evidence/backup
  files listed above.
- Modified: `reference/task1-workflow-20261101.md` and
  `reference/task1-rehearsal-20261101.md` to link to the completed deployment.
- Application implementation and migration SQL were unchanged during deployment.
  Existing unrelated working-tree edits were preserved. No commit, push, Jira
  ticket or main NepTrails application change was made.

## Assumptions, limitations and next task

- This deploys the existing local development app, not a remote production service.
- The previous rehearsal's 607 tests and 11 database integration groups passed.
  They were not rerun against the original database; the original received
  preservation and read-only HTTP/database smoke checks.
- The native Chrome capture returned an incomplete accessibility tree and blank
  screenshot despite successful page/API responses. Browser navigation and server
  responses were verified; visual layout and interactive save controls were not
  verified during this deployment. No real review was submitted as a smoke test.
- Next recommended small task: have an Admin review the **3 visible pending
  records**, using their preserved evidence to choose the correct phase.
