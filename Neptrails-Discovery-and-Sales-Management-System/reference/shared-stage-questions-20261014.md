# Current status and shared stage questions — October 14, 2026

## Result

Discovery detail now displays only the current status and Change Status control,
followed by a numbered question guide for that stage. Historical transitions are
still preserved and written by the existing status service; the history list is
no longer fetched or rendered here.

As requested, guides contain shared questions only, without hotel-specific answers.
Authored starting questions cover every existing stage. They focus on identifying
the decision maker, contact preferences, interest, follow-up, ownership review,
onboarding information and booking readiness as appropriate. Legacy statuses have
short contact-preparation guides so existing records remain usable.

Adding, editing or deleting a question changes the guide for all hotels in the
same stage. Each dialog explains this scope. Other open pages refresh on focus
and every 30 seconds while idle; drafts are preserved and stale saves are rejected.
An intentionally empty guide stays empty. Reads do not write default guide rows.

## Permissions, persistence and recovery

- Read: `DISCOVERY_VIEW`.
- Add/edit/delete: `DISCOVERY_VIEW` + `DISCOVERY_EDIT`, checked again inside the
  transaction against the actor's current active roles. No role-name shortcut.
- Recoverable deletion: stable question ID and deletion metadata remain stored
  in the guide JSON. The deleting editor has 10-second Undo. Later/other-user
  recovery additionally requires `DELETED_ITEMS_RESTORE`, within 30 days.
- Recovery is in the guide's own Deleted questions list, not the central Deleted
  Items page. Expired deleted questions remain stored; physical purge is deferred.
- One `DiscoveryStageGuide` row per status, with JSON questions and optimistic
  version. Parameterized per-stage advisory transaction lock prevents simultaneous
  first edits or later edits from silently overwriting each other.
- Audit actions: `DISCOVERY_STAGE_QUESTION_ADDED`, `_UPDATED`, `_DELETED`, `_RESTORED`.
  Audit and guide changes commit together or roll back together.
- No new permission catalog entries, dependencies, seeds, per-hotel copies, answer
  records, derived counters or runtime-generated custom tables.

## API

`GET /api/discovery-stage-guides/:status` reads a guide.

`POST /api/discovery-stage-guides/:status` accepts an add/edit/delete/restore command
and expected guide version. Same-origin and authenticated-session guards apply.
Stage, operation, IDs and fields are validated; unsupported fields are rejected.
Limits: 16 KiB request body, 1,000 characters per question, 50 active questions.

## Files created

- `prisma/migrations/20261014150000_discovery_stage_guides/migration.sql`
- `src/lib/discovery-stage-guide.ts`
- `src/server/discoveries/discovery-stage-guides.ts`
- `src/server/discoveries/discovery-stage-guides.test.ts`
- `src/app/api/discovery-stage-guides/request.ts`
- `src/app/api/discovery-stage-guides/[status]/route.ts`
- `src/components/discovery/discovery-stage-questions.tsx`
- `src/components/discovery/discovery-stage-questions.test.tsx`
- `reference/shared-stage-questions-20261014.md`

## Files modified for this work

- `prisma/schema.prisma`: new shared guide model only for this feature.
- `src/components/discovery/discovery-status-workflow.tsx`: current status and guide.
- `src/server/auth/errors.ts`: predictable guide conflict/not-found codes.
- `package.json`: include guide tests in Task 10 regression script.
- `API.md`, `DATABASE.md`, `PRODUCT.md`, `ROLES_PERMISSIONS.md`, `STATUS_WORKFLOW.md`,
  `UI.md`, `IMPLEMENTATION.md`, `TASKS.md`: behavior, storage, access and completion.
- Existing fixture/expectation updates to match concurrent contact work:
  `src/components/discovery/discovery-phone-contacts.test.tsx`,
  `src/server/discoveries/discovery-management.test.ts`,
  `src/server/discoveries/discovery-search.test.ts`, and
  `src/components/discovery/contact-calls.test.tsx` (re-extraction must start with
  unchecked consent and a disabled button).

The workspace already contained many other uncommitted changes; they were preserved.

## Database and migration verification

- Verified both configured connection targets are the dedicated loopback database
  `neptrails_discovery` at `127.0.0.1:55432`.
- Saved private backup: `storage/backups/pre-stage-guides-20261014.dump` (mode 0600).
- Reviewed guide SQL: creates only the shared metadata table, without touching
  Discovery data, history, permissions or PostGIS indexes.
- Deployment also applied `20261014180000_owner_contact_name`, which appeared in
  the shared workspace after the preflight migration-status check. Inspection
  confirmed it only adds nullable `Discovery.ownerContactName`. It was not created
  by this feature. Its new column was null on all rows immediately after deployment.
- Immediate post-migration counts matched the preflight snapshot: 263 Discoveries,
  2 Users, 8 Roles, 68 Permissions, 9 Types, 14 status-history entries and 342 audits.
  Full User-row fingerprints also matched. No real admin or role assignment changed.
- A later read observed one additional status-history and audit entry while this
  shared development database was in use. Therefore no blanket claim is made that
  all live records stayed identical throughout the entire work period.
- Guide smoke checks read defaults for Discovered, Contacted, Interested, Onboarding
  and Bookable successfully; zero guide rows were created by those reads.
- `prisma migrate status`: all nine migrations applied.
- Read-only schema diff showed only the three known intentional PostGIS indexes.
  **No generated DROP INDEX statement was executed.** All three were verified present.
- No reset, seed run, fake hotel data, permanent automated test rows, or main
  NepTrails access. No real account login or password testing.

## Commands and checks

Passed:

- `npx prisma format`
- `npx prisma validate`
- `npx prisma generate`
- `npx prisma migrate deploy` (dedicated development database)
- `npx prisma migrate status`
- Read-only `prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script`
- `npx tsc --noEmit`
- `npm run lint`
- `npm run build` (approved Webpack path)
- `npm test`: **619 passed, 0 failed, 0 skipped**; includes **14 new guide tests**.
- `git diff --check`
- Local HTTP smoke check: login 200; anonymous guide API 401.
- Read-only live guide service smoke checks, without creating guide rows.

Tests cover stage defaults, no-write reads, global sharing and stage isolation,
permission checks including in-transaction revocation, absence of role-name bypass,
audit rollback, concurrent stale edits, validation/body limits, empty guides,
soft deletion, Undo ownership, exact 10-second/30-day boundaries, API origin/session
guards, escaped rendering and current-status-only UI. Existing status regression
tests still confirm append-only history and transaction safety.

Initial full checks exposed stale contact fixture/search and re-extraction UI
expectations from other workspace work. These were updated and the full suite
passed. An approval-service usage-limit error interrupted one test launch; a later
retry succeeded. No checks remain blocked by that error.

## Manual acceptance / next small step

The development server is running at `http://[::1]:3000`.

1. Refresh a hotel's Discovery detail page and inspect Current Status and Questions
   to ask. There should be no transition-history list in this section.
2. Open another hotel at the same stage and confirm the same questions appear.
3. Make an intended shared-question edit, confirm its scope, and revisit/focus the
   other hotel. Verify the changed question appears there too.
4. Confirm a hotel at a different stage has its own relevant questions.
5. If deleting a question is intended, confirm deletion and try Undo within 10 seconds.
   Recovery users can also restore it from Deleted questions within 30 days.
6. Continue changing status through the existing workflow; the guide should follow
   the current stage, without editing historical records.

Authenticated browser interaction remains for the owner to verify; no credentials
were requested or invented. No additional implementation task is required for this request.
