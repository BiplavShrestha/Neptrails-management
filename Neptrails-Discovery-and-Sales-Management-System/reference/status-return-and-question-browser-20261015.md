# Previous status and question browsing — October 15, 2026

## Delivered

Change Status loads the latest status options when opened. If the latest matching
history entry has a previous active status, the selector offers Return to that
status. The return requires a reason and records a new history entry and audit.
Existing history is retained. A matching history ID is checked under the existing
Discovery lock so stale, concurrent or incorrectly targeted returns fail safely.
Verified and Published remain excluded as return targets.

View other stages sits beside Add question and opens a read-only browser of all
15 active guides. It shows the hotel's current status separately, loads saved
shared questions for the selected stage, and supports loading, empty and retry
states. Browsing does not change status or edit questions. Current guide polling
pauses while the browser is open to preserve focus.

## Files

Created: this completion report.

Modified in this task:

- `src/app/api/discoveries/[id]/status/route.ts`
- `src/app/api/discoveries/workflow-request.ts`
- `src/components/discovery/discovery-record.ts`
- `src/components/discovery/discovery-status-workflow.tsx`
- `src/components/discovery/discovery-stage-questions.tsx`
- `src/lib/discovery-stage-guide.ts`
- `src/server/auth/errors.ts`
- `src/server/discoveries/discovery-status-workflow.ts`
- `src/server/discoveries/discovery-status-workflow.test.ts`
- `API.md`, `IMPLEMENTATION.md`, `PRODUCT.md`, `STATUS_WORKFLOW.md`, `TASKS.md`, `UI.md`

Pre-existing changes, including the separate Discovery search-help edit and the
earlier five-question/default-guide work, were preserved.

## Commands and verification

- Source and environment inspection: `rg`, `cat`, `sed`, `git status --short`,
  `git diff`, `lsof`, and narrowly scoped `ps` reads of the local server process.
- `npx tsc --noEmit`: passed.
- `git diff --check`: passed.
- `npm run test:task10`: the tsx CLI could not create its IPC socket in the
  sandbox. The same five test files were run successfully with
  `node --import tsx --test`: 46 tests passed.
- `node --import tsx --test src/server/discoveries/contact-logs.test.ts src/server/discoveries/discovery-claims.test.ts`:
  35 tests passed, covering the other callers of the status service.
- After the final UI adjustments,
  `node --import tsx --test src/components/discovery/discovery-stage-questions.test.tsx`:
  all 3 tests passed again.
- Signed-in browser inspection: the new button and Contacted guide loaded from a
  Discovered record; closing it kept the current status at Discovered. Change
  Status showed the no-previous-status message for that record. No status change
  was submitted against live hotel data. Native browser automation did not verify
  switching the preview selector to a second stage or the layout visually.

New status tests cover required reasons, permissions, historical target matching,
stale history after a status cycle, absent/inconsistent history, retired targets,
atomic audit rollback and concurrent return requests.

## Prisma, assumptions and remaining checks

No Prisma schema changes, migration, seed or data rewrite was required. Prisma
format/validate/migrate commands were therefore not run. Business-operation tests
use the existing fake transactional database; no new PostgreSQL integration run
was performed.

Previous status means the immediately preceding status in the latest recorded
transition, not any earlier point in the sales path. Imported records with no
matching history have no invented return option. The other-stage browser is
read-only, as requested; existing current-stage editing remains available.

Recommended next small task: exercise a forward change and return on a dedicated
test hotel, then browse several stage guides at desktop and narrow widths.
