# Property phone contacts — October 13, 2026

## Delivered

- Removed the Photo column from the Discovery list. Detail image galleries and
  private source images remain available.
- Added a Contacts column linking each property to
  `/app/discoveries/:id/phone-contacts`, with its populated-slot count (0–4).
- Added four columns: Primary, Secondary, Third and Fourth. Each has Number and
  Info fields for manually entered descriptions such as owner or reception.
- The original phone value prefills Primary until this directory is first saved.
  It remains separately visible as Source phone. Clearing all slots stays cleared.
- The list displays Primary phone. Explicit Phone search includes all four
  directory numbers and the preserved source phone; numeric default search still
  matches only the exact system FID.
- Viewing requires DISCOVERY_VIEW; editing requires DISCOVERY_EDIT. Permission is
  rechecked inside a Serializable transaction using the existing lifecycle lock.
- Saving requires the previously loaded contact snapshot; stale edits return 409
  rather than overwriting a newer save. Contact updates and their audit commit
  together. Audit stores changed slot names and filled-slot counts, not phone text.
- Strict validation permits exactly four slots, with numbers up to 100 characters
  and Info up to 500. Info requires a number; request bodies are bounded at 32 KiB.
- Directory entries do not create ContactLogs, change workflow/owner fields, or
  contribute to Ever Contacted. No phone labels or new numbers were invented.

## Files created

- `prisma/migrations/20261013090000_discovery_phone_contacts/migration.sql`
- `src/lib/discovery-phone-contacts.ts`
- `src/lib/discovery-phone-contacts.test.ts`
- `src/app/api/discoveries/phone-contacts-request.ts`
- `src/app/api/discoveries/[id]/phone-contacts/route.ts`
- `src/app/app/discoveries/[id]/phone-contacts/page.tsx`
- `src/components/discovery/discovery-phone-contacts.tsx`
- `src/components/discovery/discovery-phone-contacts.test.tsx`
- `reference/discovery-phone-contacts-20261013.md` (this report)

## Files modified for this follow-up

- `API.md`, `BUSINESS_RULES.md`, `DATABASE.md`, `IMPLEMENTATION.md`, `PRODUCT.md`,
  `README.md`, `TASKS.md`, `UI.md`
- `package.json`, `prisma/schema.prisma`
- `src/components/discovery/discovery-management.tsx`
- `src/components/discovery/discovery-detail.tsx`
- `src/components/discovery/discovery-form.tsx`
- `src/server/auth/errors.ts`
- `src/server/discoveries/discovery-management.ts`
- `src/server/discoveries/discovery-management.test.ts`
- `src/server/discoveries/discovery-search.ts`
- `src/server/discoveries/discovery-search.test.ts`

Earlier uncommitted image/FID/likelihood work was preserved. No dependency added.

## Database and Prisma

- Verified both Prisma connection targets: dedicated `neptrails_discovery` on
  loopback port 55432. No main NepTrails access.
- Created private backup `storage/backups/pre-phone-contacts-20261013.dump`.
- Formatted and validated Prisma, generated the client, inspected the SQL, and
  applied only `20261013090000_discovery_phone_contacts`.
- Migration only adds nullable `Discovery.phoneContacts` JSONB. No new table,
  data backfill, source-phone rewrite, reset, or seed execution.
- Before/after hashes of all existing Discovery columns match. Counts remain
  262 Discoveries, 8 Roles, 68 Permissions, 9 Types and 1 active Super Admin.
- All 262 contact-directory fields remain NULL after migration; existing source
  phones are displayed through the read fallback. No real contact directories
  were filled or changed by automated tests.
- All three intentional PostGIS GIST indexes remain present. Read-only schema
  comparison reports only those known indexes; its DROP statements were not run.
- Migration status is current. No permanent automated test records were created.

## Commands and checks

Passed:

- `npx prisma format`
- `npx prisma validate`
- `npx prisma generate`
- `npx prisma migrate deploy`
- `npx prisma migrate status` (current after migration; initial check correctly
  reported the single pending contact migration)
- `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script` (inspection only)
- `npx tsc --noEmit`
- `npm run lint`
- `npm run build` (Webpack)
- `npm test`: 572 passing test runs, zero failures; 12 new contact tests.
- Focused contacts/Discovery/search tests using `node --import tsx --test`:
  33 passing tests, including existing subtests.
- `git diff --check`

New tests cover four-slot validation and text limits, source fallback, deliberate
clearing, safe audit summaries, atomic rollback, stale saves, current permissions,
deleted records, source/workflow preservation, request size, unauthenticated and
invalid-origin requests, accessible labels and escaped read-only rendering.

Read-only checks against real PostgreSQL confirmed exact FID lookup, contact
directory reads and JSON phone-search queries. The local Discovery server was
restarted on `[::1]:3000`. Running HTTP checks returned login 200, signed-out
contact-page redirect to login, API GET 401 and cross-origin PUT 403.

## Assumptions and remaining verification

- “Four columns” means Primary, Secondary, Third, Fourth, each containing Number
  and Info. The table scrolls horizontally on smaller screens.
- These are property phone details under Discovery permissions, distinct from
  the separate historical Contact Logs workflow.
- Automated component rendering, services, production build and HTTP checks
  completed. Authenticated visual/manual save acceptance remains for the owner;
  no real Super Admin credentials or login attempts were used.

## Next recommended small step

Refresh Discoveries, open a hotel's Contacts link, enter a known contact number
and description, save, then reopen it to confirm the information. Review the
original source phone before separating any combined numbers; do not infer them.
