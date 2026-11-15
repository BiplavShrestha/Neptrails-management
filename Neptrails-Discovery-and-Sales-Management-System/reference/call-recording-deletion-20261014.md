# Recoverable recording deletion — October 14, 2026

## Result and usage

Call info's recording rows now contain **Delete recording**, next to Open, for
users with CONTACT_DELETE. The confirmation dialog identifies the call and
explains the effects. Cancel does nothing; Confirm deletion sends a scoped,
same-origin request. No existing recording was deleted during implementation.

Deletion removes the recording from the active list, closes its selected player,
and blocks access to its audio, transcripts, AI drafts, extraction proposals and
review receipts. It preserves the private file and all completed history. It does
not delete the Discovery, Contact Logs or contact-field changes already approved.

The existing global Undo banner provides a 10-second opportunity for the original
deleter to restore their single call, with current CONTACT_DELETE, DISCOVERY_VIEW
and CONTACT_VIEW permissions. Later recovery is available in Admin → Deleted Items
with DELETED_ITEMS_VIEW and DELETED_ITEMS_RESTORE, before the 30-day deadline.
Recovery requires an active parent Discovery. No role assignments were changed.

Deleting a call invalidates PROCESSING transcription attempts in the same
transaction. A late provider response cannot save a draft even if deletion is
immediately undone. An already-sent Groq request cannot be recalled. Restoring a
recording never automatically retries a cancelled request.

## Files created

- `prisma/migrations/20261014090000_contact_call_recoverable_deletion/migration.sql`
- `scripts/test-call-deletion.ts`
- `reference/call-recording-deletion-20261014.md`
- Private generated backup: `storage/backups/pre-call-deletion-20261014.dump`
  (Git-ignored, mode 0600; also retained in the local database container's `/tmp`).

## Files modified in this task

- `prisma/schema.prisma`
- `src/server/deletion/recoverable-deletion.ts`
- `src/server/calls/contact-calls.ts`
- `src/server/calls/transcribe-call.ts`
- `src/app/api/discoveries/[id]/calls/[[...path]]/route.ts`
- `src/components/discovery/contact-calls.tsx`
- `src/components/discovery/contact-calls.test.tsx`
- `src/server/custom-data/recovery.test.ts` (recovery fixture gains deleter identity)
- `scripts/test-contact-calls.ts`
- `API.md`, `BUSINESS_RULES.md`, `DATABASE.md`, `IMPLEMENTATION.md`, `README.md`,
  `REQUIREMENTS.md`, `ROLES_PERMISSIONS.md`, `TASKS.md`, `UI.md`

Unrelated pre-existing working-tree changes were preserved. No dependency change,
new generic Media model, main NepTrails integration, or publication was introduced.

## Commands and checks

- Read-only source/instruction inspection using `rg`, `cat`, `sed`, Git status/diff.
- `npx prisma format`, `npx prisma validate`, `npx prisma generate`: passed.
- Read-only `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma
  --to-schema-datamodel prisma/schema.prisma --script`: inspected. It included three
  known custom PostGIS index differences; those DROP INDEX statements were NOT
  applied. The hand-reviewed migration adds only three nullable ContactCall fields,
  an index and a nullable User foreign key.
- `node --import tsx --test` for call contracts, provider mocks, call UI, central
  deletion and custom recovery: 54 tests passed.
- `npm test`: full configured suite passed.
- `npm run test:calls:integration`: passed after fixing a cross-Discovery scope
  check detected by its initial failing run. All fixtures were in a generated
  isolated schema and temporary audio directory, cleaned up by the harness.
  All Groq requests were mocked; no real recording was sent externally.
- Integration coverage includes authentication, permissions/current revocation,
  required confirmation, CSRF, cross-record denial, transactional audit rollback,
  repeat deletion, hidden detail/playback/download/write endpoints, exact Undo and
  recovery deadlines, parent conflicts, central restore endpoint, preserved audio
  and transcript/extraction history, and deletion plus Undo during a mocked request.
- UI rendering tests verify permission-gated controls, busy-state disabling,
  confirmation/recovery explanations and escaping untrusted contact text.
- `npx tsc --noEmit`: passed after updating an existing recovery test fixture.
- `npm run build`: production build and its TypeScript check passed.
- Docker `pg_dump -Fc`, `docker cp`, `chmod 600`: private backup saved before deploy.
- `npx prisma migrate deploy`, `npx prisma migrate status`: applied the new migration;
  all six migrations are current in local `127.0.0.1:55432/neptrails_discovery`.
- Read-only Prisma preservation queries: 262 Discovery records, two recordings and
  two saved transcripts retained. Discovery checksum before/after:
  `c581ee42c141745c062fe988aacaf45c`. Recording old-field checksum before/after:
  `d6256f270ec03aefbffa31718380f9b3` (new nullable deletion fields excluded).
- `git diff --check`: passed.
- Restarted the verified local development process using SIGTERM and
  `npm run dev -- --hostname localhost --port 3000` to load the regenerated client.
  Read-only HTTP check: `/login` returned 200. The replacement development server
  remains available for the user's existing workflow.
- Native browser inspection returned no usable page content/screenshot, so final
  signed-in visual acceptance and a real-user Delete/Undo click were not performed.
  No user recording was used as a destructive UI test. Lint was not run this task.

## Assumptions and limitations

- “Delete voice data” means removing the recording and its associated conversation
  from active use, with the required recovery safeguards, not immediate disk erasure.
- CONTACT_DELETE remains restricted; ordinary default staff roles do not gain it.
- Audio remains stored during recovery. No automatic permanent purge is implemented;
  passing 30 days expires recovery but does not promise physical erasure at that time.
- Existing exported/downloaded audio or data already sent to Groq cannot be recalled.
- Automatic AI extraction was discussed but is not implemented in this deletion slice.
- The Sites skill influenced local-only verification: existing checkout and local
  server were reused, with no hosting registration or deployment.

## Next recommended small task

Confirm the button/dialog in Call info without deleting a wanted recording. Then
implement the approved Extract information step, feeding validated suggestions into
the existing comparison, confirmation and field-change Undo workflow.
