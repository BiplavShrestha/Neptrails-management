# Call info workflow layout — October 14, 2026

## Result

Moved the interactive Current Status section (including its shared stage questions),
Contact Logs, and Follow-Up Tasks from Discovery detail to Call info, in that order
below Recordings & conversations. Sources and Internal Notes remain on Discovery
detail. Its read-only status/approved-ownership summary, images and property fields
also remain. No database records are moved, reset or deleted.

Reused existing components, exact permissions, confirmations and dedicated APIs.
Both status controls refresh after a status transition. Contact-directory refreshes
do not remount the workflow section or discard its open drafts. Extraction finding
links now distinguish the Call info workflow from Discovery notes/sources.

## Files created

- `src/components/discovery/discovery-call-workflow.tsx`
- `reference/call-info-workflow-layout-20261014.md` (this report)

## Files modified in this task

- `src/components/discovery/discovery-detail.tsx`
- `src/components/discovery/discovery-call-info.tsx`
- `src/components/discovery/contact-logs.tsx`
- `src/components/discovery/contact-calls.tsx`
- `src/components/discovery/discovery-phone-contacts.test.tsx`
- `src/lib/discovery-phone-contacts.ts`
- `src/server/discoveries/discovery-management.ts`
- `src/server/discoveries/discovery-management.test.ts`
- `UI.md`
- `API.md`
- `STATUS_WORKFLOW.md`

Existing unrelated changes were preserved. The phone-directory response now includes
the record's read-only `status`; the strict directory PUT still rejects status writes.

## Commands and checks

- Inspected instructions, installed Next.js Server/Client Components guide, relevant
  source-of-truth documents and components with `rg`, `sed`, `cat`, and `wc`.
- `git status --short` / scoped `git diff`: inspected existing changes.
- `node --import tsx --test` with the following test files: **101 passed, 0 failed**.
  - `src/components/discovery/discovery-phone-contacts.test.tsx`
  - `src/components/discovery/discovery-workflow-ui.test.ts`
  - `src/components/discovery/discovery-engagement-ui.test.ts`
  - `src/components/discovery/discovery-stage-questions.test.tsx`
  - `src/components/discovery/contact-calls.test.tsx`
  - `src/server/discoveries/discovery-management.test.ts`
  - `src/server/discoveries/discovery-status-workflow.test.ts`
  - `src/server/discoveries/contact-logs.test.ts`
  - `src/server/discoveries/discovery-tasks.test.ts`
- `npx tsc --noEmit`: passed.
- `npm run build`: passed, including Next.js TypeScript checking and production routes.
- `git diff --check`: passed.
- `lsof` / scoped `ps`: confirmed port 3000 belongs to this checkout's existing
  `next dev --hostname ::1` process. No server restart was needed.
- `curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/login`:
  the sandbox attempt could not connect; the permitted local-network retry returned 200.
- Requested the existing local app in the Codex browser panel; opening was queued.

New regressions cover section order, permission-gated rendering, notes/sources staying
on details, draft-preserving composition, and real current-status metadata without
database writes. Existing tests cover protected status writes and transactional history.

## Prisma and data

No schema changes or migrations for this task. Prisma format/validate/migrate commands
were not run because no Prisma files were changed by this task. Service tests use fake
databases; no actual hotel/contact/call data was edited and no provider request was made.

## Assumptions and warnings

- “Shift there” means relocate the three named sections to Call info, not reset data.
- The read-only status summary remains part of the Discovery overview; the interactive
  section and shared questions are on Call info only.
- The Sites skill was used in local-only mode; no hosting registration or publication.
- Signed-in browser visual/interaction QA was not completed. HTTP readiness and rendered
  component regression tests passed; these do not substitute for a signed-in UI check.
- The full repository test suite was not run for this scoped layout change; the 101-test
  focused set, type check and production build were run.

## Next recommended small task

Refresh an existing hotel's Call info page and verify the three sections appear below
Recordings & conversations. Check Discovery details still contains Sources and Internal
Notes. No real status or contact change is required for this visual check.
