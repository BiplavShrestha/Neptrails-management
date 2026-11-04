# Automatic Area assignment — 2026-11-02

Saving coordinates now queues automatic Area assignment using the place names
returned in Nominatim's address. A road or building result can supply a usable
neighbourhood, village, town, municipality, or wider administrative Area.
Automatically assigned Areas update after coordinate changes without approval.
Explicitly manual overrides remain protected.

The normal Discovery form no longer asks the user to choose an Area. Optional
override controls are collapsed in the Area panel. The panel refreshes the main
Discovery when the worker finishes. The separate address autofill feature from
the earlier misunderstanding has been removed; source address text is preserved.

## Files

Created:
- `scripts/retry-area-addresses.ts`
- `src/server/discovery/area-detection-worker.test.ts`
- This report; runtime receipt, log, and PID under `outputs/area-address-*`.

Modified:
- `src/server/discovery/nominatim.ts` and `nominatim.test.ts`
- `src/server/discovery/area-detection-worker.ts`
- `src/server/discoveries/discovery-management.ts`
- `src/components/discovery/discovery-form.tsx`
- `src/components/discovery/discovery-record.ts`
- `src/components/discovery/discovery-area-assignment.tsx`
- `package.json`, `REQUIREMENTS.md`
- `reference/task3-area-assignment-operations-20261101.md`
- Ignored local `.env`: enabled the provider with the previously approved contact.

Removed the two address-preview files created in the earlier turn:
- `src/app/api/discoveries/address-preview/route.ts`
- `src/server/discovery/nominatim-address-preview.ts`

## Verification and commands

- `npx tsc --noEmit`: passed.
- Targeted `npx eslint` on changed TypeScript/TSX files: passed.
- `git diff --check`: passed.
- `node --import tsx --test` with Nominatim, rate limit, worker, queue,
  Discovery management, record, and label tests: 56 passed, 0 failed.
- Recovery dry run: 185 affected records, batches of 30.
- Started the recovery with `--apply --expected-count=185`, the existing
  authorized administrator, `--public-one-time`, and `--keep-running`.
- Live verification at 28 completed assignments: 28 successful requests, zero
  request failures, minimum request spacing 2,435 ms, at most 4 requests in any
  rolling minute. These counts are a snapshot; consult the runtime log for
  current progress.
- Opened the local app in the browser; it required sign-in, so the authenticated
  UI was not exercised in that browser session. Real worker/database behavior
  was verified directly.

## Database and safeguards

No Prisma schema change or migration was required. Existing nullable OSM identity
fields and JSON context support address-derived Areas. Prisma format/validate
were not rerun because there is no migration. Database reads and audited worker
writes succeeded.

The cache now distinguishes corrected address-based lookups from old negative
results; useful old positive results remain usable. New results retain a 30-day
TTL. A road/building ID is never attached to its parent Area. Names and geographic
context identify address-derived Areas, and catalogue creation uses a transaction
lock. Permissions, audit history, stale-coordinate checks, attribution, and the
shared request gate remain active.

## Operation and limits

One local worker is processing the bounded repair in batches of 30 and will
continue handling subsequent coordinate saves. The 185-record repair takes
roughly 45–50 minutes at the conservative public-service limit. It is still
running; this report does not claim that every record has finished.

The assumption is the existing Nepal-coordinate workflow. Coordinates and a real
geocoder result are required to assign an Area. A genuine missing result or
provider failure remains visible rather than inventing a location. This worker
continues after the chat turn, but it is not installed as an operating-system
service that restarts after a machine reboot.

Next recommended small task: configure the same single worker as a managed
service for deployment, with restart handling and visibility into failed jobs.
