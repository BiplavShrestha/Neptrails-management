# Discovery images, system FIDs, and onboarding likelihood

Completed October 12, 2026 in the dedicated local development environment.

## Result

- Copied and checksum-verified all 583 Sales images into private, Git-ignored
  `storage/sales/Photos`. Original files and database image classifications remain
  intact. All 583 files successfully rendered as 320-pixel thumbnails.
- Discovery list shows matching photo thumbnails and system FIDs. Detail pages
  show galleries and larger previews, with Information Images in a disclosure.
  Image requests require a current authenticated session and `DISCOVERY_VIEW`;
  deleted Discoveries cannot serve images. Previews strip EXIF and use no-store
  caching. Unsupported references have a readable fallback.
- Added unique PostgreSQL-generated `Discovery.fid`, separate from the preserved
  source `finalpointFid`. Every new row receives a generated number even when a
  source FID is supplied. Clients cannot set or edit the system FID. Deleted
  records retain it; PostgreSQL enforces uniqueness under concurrent creation.
- Numeric search matches the system FID exactly. Phone, text, and original
  Source FID searches have explicit modes. Added FID sorting.
- Added nullable manual onboarding likelihood: 1 Very low, 2 Low, 3 Medium,
  4 High, 5 Very high. Null means Not assessed. It is editable in the list and
  form with `DISCOVERY_EDIT`, filterable, sortable, and included in the existing
  audit transaction. It does not change workflow status or calculate percentages.

## Database verification

- Target: `neptrails_discovery`, loopback port 55432; both Prisma URLs verified.
- Private pre-migration backup: `storage/backups/pre-fid-likelihood-20261012.dump`.
- Applied only the additive `20261012090000_discovery_fid_likelihood` migration.
- 262 Discoveries before and after; 262 distinct system FIDs afterward.
- All 243 existing numeric source FIDs preserved as the corresponding system FID.
- Remaining 19 rows assigned numbers above the previous maximum. At verification,
  maximum FID was 4583 and the next sequence value was 4584.
- Every likelihood remains unassessed; no business ratings were invented.
- 8 Roles, 68 Permissions, 9 Types, and 1 active Super Admin preserved.
- All three intentional PostGIS GIST indexes and the new FID unique index exist.
- No reset, seed, main NepTrails access, or permanent automated test records.
- Read-only schema comparison reports only the three known PostGIS indexes that
  Prisma does not model. The comparison SQL was not applied.

## Checks and commands

Passed:

- `npx prisma format`
- `npx prisma validate`
- `npx prisma generate`
- `npx prisma migrate deploy`
- `npx prisma migrate status`
- `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script` (inspection only)
- `npx tsc --noEmit`
- `npm run lint`
- `npm run build` (approved Webpack path)
- `npm test`: 560 passing test runs, zero failures.
- Focused Discovery service/search/image suite: 24 passing tests including subtests.
- `node --import tsx scripts/test-discovery-fid-migration.ts`: isolated schema,
  source preservation, duplicate/missing/non-numeric source handling, deleted
  records, rating constraint, uniqueness, and 100 concurrent inserts. The schema
  was removed afterward; no test schema remains.
- `node --import tsx scripts/copy-sales-images.ts --source <Sales handover> --dry-run`
  and `--apply`: 583 copied files verified by checksum.
- All 583 originals decoded and rendered as thumbnail previews successfully.
- Read-only service check: FID 1135 returned exactly one matching record; a real
  Discovery's image returned a valid preview.
- Running application checks: login returns 200, unsigned image requests return
  401. The Discovery development server was restarted with the new Prisma client.

Dependency: registered the existing installed Sharp 0.35.5 as a direct dependency
using `npm install --save-exact sharp@0.35.5 --ignore-scripts --no-audit --no-fund`.
No package version upgrades were made.

## Files created

- `prisma/migrations/20261012090000_discovery_fid_likelihood/migration.sql`
- `scripts/copy-sales-images.ts`
- `scripts/test-discovery-fid-migration.ts`
- `src/app/api/discoveries/[id]/images/[collection]/[index]/route.ts`
- `src/components/discovery/discovery-images.tsx`
- `src/lib/discovery-fields.ts`
- `src/server/discoveries/discovery-images.ts`
- `src/server/discoveries/discovery-images.test.ts`
- `src/server/discoveries/discovery-search.ts`
- `src/server/discoveries/discovery-search.test.ts`
- `reference/discovery-updates-20261012.md` (this report)

## Files modified

- `.env.example`, `.gitignore`
- `AGENTS.md`, `API.md`, `BUSINESS_RULES.md`, `DATABASE.md`, `IMPLEMENTATION.md`,
  `PRODUCT.md`, `README.md`, `TASKS.md`, `UI.md`
- `package.json`, `package-lock.json`, `prisma/schema.prisma`
- `src/app/api/discoveries/request.ts`
- `src/components/discovery/discovery-detail.tsx`
- `src/components/discovery/discovery-form.tsx`
- `src/components/discovery/discovery-management.tsx`
- `src/components/discovery/discovery-record.ts`
- `src/server/auth/errors.ts`
- `src/server/discoveries/discovery-management.ts`
- `src/server/discoveries/discovery-management.test.ts`

## Assumptions and limits

- System FID and original Source FID are deliberately separate so original data
  is preserved while every application record has a unique identifier.
- Five likelihood levels are qualitative assessments, not numerical probabilities.
- Photos use local private storage, which must be backed up or copied separately
  when moving the app. This task does not add a new image-upload workflow.
- Authenticated visual browser verification could not complete because the native
  browser automation stalled. The build, service, filesystem, database, and HTTP
  checks above completed successfully.

## Next recommended small step

Refresh the Discovery page after logging in. Search one known FID, open its image
gallery, and set the likelihood for a business whose prospects you have assessed.
The list saves that manual assessment immediately and records the change in Audit.
