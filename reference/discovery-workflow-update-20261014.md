# Discovery workflow and detail panels — October 14, 2026

## Changes

- New status workflow goes directly from `DISCOVERED` to `CONTACTED`.
- New transitions cannot enter `VERIFIED` or `PUBLISHED`. Existing records in
  those statuses can move to `CONTACTED`.
- Removed the Verification and Ownership Claims panels from Discovery detail.
  Their existing API operations and stored records remain untouched.
- Current status lists, status history, dashboard activity and analytics label
  any existing `VERIFIED` / `PUBLISHED` values as legacy.
- Removed those two statuses from the Dashboard workflow snapshot.

## Existing data check

Read-only query against the dedicated development database found one current
Discovery in `VERIFIED`, one in `PUBLISHED`, five history events whose new status
is `VERIFIED`, and two whose new status is `PUBLISHED`. No records or history
were modified. These values remain in the database enum so the two current rows
and all history remain readable. No migration or seed was run.

## Files modified

- `src/server/discoveries/discovery-status-workflow.ts`
- `src/server/discoveries/discovery-status-workflow.test.ts` (updated existing
  expected workflow; test suite not run)
- `src/components/discovery/discovery-detail.tsx`
- `src/components/discovery/discovery-record.ts`
- `src/server/analytics/dashboard.ts`
- `src/server/analytics/operational-analytics.ts`
- `STATUS_WORKFLOW.md`, `PRODUCT.md`, `UI.md`, `BUSINESS_RULES.md`, `ANALYTICS.md`
- `neptrails-discovery-source-of-truth/STATUS_WORKFLOW.md`
- `neptrails-discovery-source-of-truth/PRODUCT.md`
- `reference/discovery-workflow-update-20261014.md` (this report)

## Validation and safety

- `git diff --check`: passed.
- No tests, build, or TypeScript checks were run for this update.
- No Prisma schema change, migration, database write, seed, or main NepTrails
  access.

The status dropdown is now based on the direct workflow. Existing legacy values
still appear with a `(legacy)` label when a saved record or history entry uses
them.
