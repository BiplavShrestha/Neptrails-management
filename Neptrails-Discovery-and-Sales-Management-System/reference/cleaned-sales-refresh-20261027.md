# Cleaned Sales CSV refresh — 2026-10-27

## Completed import

Applied only to the standalone local `neptrails_discovery` database on loopback
port 55432. No main NepTrails connection or synchronization was used.

- 242 CSV rows matched exactly one existing `finalpointFid` each; no fuzzy matching,
  new Discovery creation, deletion, restoration or system FID reassignment.
- System FIDs **267 and 4567 were completely excluded**. FID 267 appears in the
  CSV; FID 4567 does not. Full before/after row comparison verified both unchanged.
- 241 eligible rows: 229 Discovery records updated, 12 already had current values.
- Added 241 separate CSV provenance records and 241 import audit entries.
  Existing source records remain byte-for-byte equivalent after serialization.
- Verified 571 applicable JPG/PNG files by source/stored SHA-256 and image decoder
  metadata. All were already in private storage; no photo copies or replacements
  were necessary. No original file was deleted or modified.
- Changes by field (overlapping records): Property Name 37, source phone 4,
  Business Details 47, Photos 170, Discovery Listing Images 221, Information Images
  118. Address, classified Type and valid coordinates already matched.
- Final repeat dry run: zero field changes and zero provenance additions.

Source: `/Users/biplavshrestha_office/Documents/cleaned imp.csv`.
Photos: `/Users/biplavshrestha_office/Documents/Sales/Photos/`.
CSV SHA-256: `86911fbd92f8a48d2f19df33f960584bc5d84a1f4bd8929761640de6849e4343`.

## Mapping and preservation

- Property Name, Phone, Address and Details map to their existing Discovery fields.
  Blank source cells retain existing values. Phone identifiers remain strings.
- The existing `name`/Detail column is untouched because the CSV contains no
  corresponding Name column. Owner fields, phone-contact directories, area, trail
  assignments, likelihood and current status are untouched.
- Amenities, Room Types, Room Count and Rates are appended as labelled text to
  Business Details when provided; no schema or new columns were invented.
- Sign Boards map to Discovery Listing Images, Information Images to their own
  collection, and Photos to Photos. Latest explicit classifications take precedence;
  older references absent from the CSV are retained. Physical image files remain
  in private `storage/sales/Photos`, served through existing authenticated routes.
- Survey Date, Time, Source device and original Type are preserved as supplied in
  the new source notes. They do not change creation dates or imply workflow events.
- All related workflow, contact, call, transcript, extraction, trail assignment,
  recovery, area/type and stage-guide table fingerprints were compared unchanged
  inside the transaction. No status-history event was fabricated.

The spreadsheet skill informed exact-identifier matching, preservation of missing
versus populated values and independent source/reconciliation checks. This was an
application import, not an edit to the supplied CSV or creation of a workbook.

## Exceptions requiring review

- FID **1135**: CSV coordinates are `nan, nan`; existing coordinates retained.
- FID **3227**: new Details contain payment-related content; the existing private-data
  safeguard withheld that Details update. Original source text remains in the
  private archive, not copied into ordinary Business Details or logs.
- 21 unrecognized Type labels retained their current classification:
  266, 629, 1127, 1128, 1162, 1166, 1168, 1187, 1213, 1306, 1616, 2074, 2138,
  2183, 2411, 2592, 3181, 3268, 3572, 4171, 4205. No guessed categories were added.
- No Owner/Hotel phone roles or WhatsApp/Viber availability were inferred from the
  generic Phone column. Source phone continues to populate the existing unassigned
  contact fallback where there is no saved directory.

## Recovery and import safeguards

Private, Git-ignored backup directory:
`storage/imports/cleaned-sales-20261027-c5a6d045-bb14-4827-9cfb-116ec791e039/`.

- `before.dump`: complete pre-import PostgreSQL custom-format backup, checked with
  `pg_restore --list`. A restore was not performed.
- `before-and-plan.json`: complete prior Discovery/source snapshots, immutable
  table fingerprints, exact approved changes, and image checksums.
- `source.csv`: exact unchanged copy of the supplied CSV.
- `result.json`: successful commit and verification summary.

Directory mode 0700 and files 0600. Do not commit or expose the backup publicly.
The database backup contains private application data. Recovery should be performed
by an administrator from the saved per-record snapshot after checking for newer
edits, not by blindly restoring the whole database over subsequent work.

The importer is checksum-pinned to this CSV and constrained to this local database
and private image root. Applying requires the dry-run plan digest, then rechecks
the full state under Discovery lifecycle locks. All DB changes run in one Serializable
transaction, with field/invariant/protected-row/idempotence assertions before commit.
The final read-only check also found no remaining changes. It is not a generic UI
import endpoint and does not bypass application authorization for web requests.

## Files created

- `scripts/cleaned-sales-data.ts`: strict CSV mapping, protected FIDs, missing-value
  handling and image reclassification without deleting historical images.
- `scripts/cleaned-sales-data.test.ts`: 7 focused regression tests.
- `scripts/refresh-cleaned-sales.ts`: reviewed one-time dry-run/apply workflow.
- `reference/cleaned-sales-refresh-20261027.md`: this report.
- The four private backup/archive/result files listed above.

## Files modified

- `scripts/sales-handover-data.ts`: exported the existing entity decoding and type
  classification helpers for reuse; original importer behavior unchanged.
- `package.json`: included the new mapper tests in `test:sales-import`.

All pre-existing unrelated changes were preserved. No application UI source or
Prisma schema was changed for this import.

## Commands and checks

- Repository and source inspection with `cat`, `sed`, `rg`, `head`, `ls`, `du`,
  `git status`, `git diff` and `git check-ignore`.
- Read-only Node CSV/database comparisons: 242 distinct source identifiers,
  exact unique matches, both protected system records found, no deleted matches,
  no eligible saved contact directories, all referenced original images present.
- `node --import tsx --test scripts/cleaned-sales-data.test.ts scripts/sales-handover-data.test.ts`
  — final run: 10 passed, 0 failed. Initial blank-row fixture failed because the
  shared CSV parser correctly skips completely empty rows; changed the fixture
  to a nonempty row missing its identifier and reran successfully.
- `npx tsc --noEmit` — passed after narrowing the mapper's patch type.
- `npx eslint scripts/cleaned-sales-data.ts scripts/cleaned-sales-data.test.ts scripts/refresh-cleaned-sales.ts scripts/sales-handover-data.ts`
  — passed.
- `git diff --check` — passed.
- `node --import tsx scripts/refresh-cleaned-sales.ts --dry-run` — initial and
  final preview succeeded; post-import dry run reported no pending changes.
- `node --import tsx scripts/refresh-cleaned-sales.ts --apply --expected-plan 541fed9aa4184b0e40ade680b0e05dc537a08aed55b5fcd05e620b63cf86b02b`
  — committed successfully; all transactional and post-commit assertions passed.
- Importer ran `docker compose exec -T database` with `pg_dump` and
  `pg_restore --list`; credentials and dump contents were not logged.
- Original file decoder metadata and checksums were verified; no new browser
  gallery or pixel-level photo classification check was performed this turn.

## Prisma and next small task

No schema change, format, validation, migration, reset or seed was required/run.
The import used the existing Prisma models and parameterized PostGIS helpers.

Refresh Sales/Discoveries to see the updated fields and image groups. Review FIDs
1135 and 3227 next, then classify the 21 ambiguous Type values if appropriate.
