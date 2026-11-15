# Call recordings, transcript review, field confirmation and Undo

First implementation slice of the Sales/Marketing/Support discussion, delivered
October 13, 2026. It extends the existing Discovery Call info page. The broader
Sales Command Center and Marketing/Support modules remain separate future work.

## Delivered workflow

1. Upload one recording with call time, direction, optional contact name and
   confirmation of recording/AI-processing consent. Nepal time is used by the UI.
2. Listen through the authenticated audio player. Authorized exporters can
   download the recording for manual transcription outside this website.
3. Paste and confirm the full conversation, with speaker labels, real timestamps
   and unclear passages as supplied. Corrections create immutable revisions.
4. Copy the extraction instructions (with the transcript for authorized
   exporters), obtain an AI result manually, and paste its JSON into the website.
5. The server validates the strict versioned shape, field allowlist, exact
   evidence quotes and any supplied transcript timestamps. Import does not
   change Discovery data.
6. Review each proposed field. Keep/skip is the default. Same values do not
   update Discovery or its updatedAt. Empty fields and conflicts require an
   explicit choice and final confirmation. Missing information never clears data.
7. Apply the chosen changes and an immutable review receipt in one transaction.
   The same request can be retried without applying the changes twice.
8. The reviewer has 10 seconds to Undo. Users with recovery permission can
   revert for 30 days. Both paths reject newer Discovery edits and preserve
   the call, transcript, extraction and review history.

## Scope and field policy

Editable fields in this slice: propertyName, name, address, business details,
and number/info in the four existing phone-contact slots. Phone alternatives
must use an empty slot and do not replace the original source phone. Normalized
equivalent values are treated as unchanged; country-code normalization is
conservative and never guesses ambiguous combined numbers or extensions.

Status, ownership, likelihood, task proposals, objections, requirements,
Type/Area/GIS and unmapped information stay as call findings. Staff use the
existing Discovery workflows to act on these. No status bypass or automatic
Ownership Claim approval is introduced. The system/source FIDs are excluded.

Uploading or reviewing a call does not automatically create a ContactLog, task,
claim, note or analytics event. The existing ContactLog remains append-oriented.
This slice delivers confirmed column changes and their Undo; approving workflow
suggestions directly from this screen is a later task with separate semantics.

## Manual AI boundary

Update: the later user-approved Groq Free Plan transcription extension is
documented in [Groq setup](groq-free-transcription-20261013.md). It supersedes the
original transcription-only restriction below; extraction remains manual.

No transcription or extraction API, telephony integration, external upload,
background AI worker, or automatic connection to Codex is included. The website
cannot invoke this chat. Actual recordings have not been transcribed as part of
this implementation. The supplied transcript is saved as MANUAL_AI and remains
attributed to the staff member who submitted it. AI confidence labels are review
hints, not calibrated business probabilities.

## Storage and permissions

- Audio stays outside public/ in storage/calls, or CONTACT_CALL_AUDIO_ROOT.
- Server-generated UUID filenames, exclusive 0600 file creation, bounded bodies,
  audio-header checks, checksums, no symlink reads, authenticated playback with
  byte ranges, and private/no-store responses.
- WAV, MP3, M4A/M4B-branded audio, Ogg and Opus WebM headers are recognized;
  the upload UI offers WAV/MP3/M4A/Ogg/WebM. Maximum 30 MiB per recording.
- Header validation is not full codec decoding or antivirus scanning. Playback
  support depends on the browser. Persistent private disk and backups are needed;
  ephemeral/serverless storage is not supported by this implementation.
- Viewing requires DISCOVERY_VIEW + CONTACT_VIEW. Uploading, transcript entry
  and extraction import additionally require CONTACT_CREATE. Applying/reverting
  field changes additionally requires DISCOVERY_EDIT. Audio download and the
  combined transcript export button require EXPORT_DATA. As with other readable
  content, browser playback/read access is not a DRM boundary.
- After immediate Undo, recovery requires DELETED_ITEMS_RESTORE. Permissions are
  re-resolved in the mutation transaction; mutations are same-origin protected.
- Soft-deleting Discovery hides its calls, audio and transcripts; restoring it
  makes them available again. No independent recording deletion/purge is added.
- Call list is paginated (20 rows). Detail shows the latest 10 transcript
  revisions and 20 extractions; earlier records remain in PostgreSQL.
- Audit events contain IDs, changed-field names and counts, not raw audio,
  transcript text or phone values. Private review receipts hold the old values.

## Database and source preservation

Added Prisma models ContactCall, ContactCallTranscript, ContactCallExtraction,
ContactCallChangeSet, with relations to Discovery/User. These are business
records, not a generic Media model. Extraction JSON is strictly validated on the
server; revisions and review decisions retain evidence and provenance.

Migration 20261013120000_contact_call_review is additive: four new tables,
indexes and restrictive foreign keys. It does not alter existing table columns,
backfill data, seed roles, reset the database or access main NepTrails.

Prisma format, validate and generate completed before migration. The generated
SQL was inspected, exercised in an isolated schema, then deployed only to
neptrails_discovery on 127.0.0.1:55432. Migration status is current. Read-only
schema diff reports only the three known PostGIS indexes Prisma does not model;
that diff was not applied.

Private pre-migration backup:
storage/backups/pre-contact-call-review-20261013.dump.
Before/after Discovery row checksum matched. Counts remained 262 Discoveries,
8 Roles, 68 Permissions, 2 Users, 9 Types and 3 PostGIS spatial indexes. No real
recordings or transcript fixtures were created in the public schema.

## Files created

- prisma/migrations/20261013120000_contact_call_review/migration.sql
- src/lib/contact-call-contract.ts
- src/server/calls/contact-calls.ts
- src/server/calls/audio-storage.ts
- src/server/calls/request.ts
- src/server/calls/contact-calls.test.ts
- src/app/api/discoveries/[id]/calls/[[...path]]/route.ts
- src/components/discovery/contact-calls.tsx
- src/components/discovery/contact-calls.test.tsx
- scripts/test-contact-calls.ts
- reference/contact-call-review-20261013.md
- Private generated database backup listed above (Git-ignored)

## Files modified in this task

- prisma/schema.prisma
- src/server/auth/errors.ts
- src/components/discovery/discovery-call-info.tsx
- src/app/app/discoveries/[id]/call-info/page.tsx
- package.json, .env.example
- PRODUCT.md, BUSINESS_RULES.md, DATABASE.md, API.md, UI.md, IMPLEMENTATION.md,
  REQUIREMENTS.md, ROLES_PERMISSIONS.md, TASKS.md, README.md

All earlier uncommitted work was preserved. No dependency was installed.

## Checks and commands

- Read-only source inspection: git status, rg, sed/cat.
- npx prisma format / validate / generate: passed.
- npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma
  --script: used to generate the additive table SQL for inspection.
- npx prisma migrate deploy / status: passed; current.
- npx prisma migrate diff --from-schema-datasource prisma/schema.prisma
  --to-schema-datamodel prisma/schema.prisma --script: inspection only; known GIS
  indexes only.
- Docker pg_dump and checksum/count queries: passed; source rows unchanged.
- npm run test:calls: 12 tests passed.
- npm run test:calls:integration: real isolated PostgreSQL/API checks passed.
- npx tsc --noEmit, npm run lint, npm test and npm run build: passed.
  The final full suite includes the new call tests: 584 passing test runs,
  zero failures. git diff --check also passed.
- Integration fixtures and their private temporary audio were removed after
  tests. Only the generated test schema/files were deleted; user data was not.
- Browser navigation to the running site reached login. Authenticated browser
  visual acceptance was not completed; no real credentials were used. API upload
  and playback were tested with a synthetic session in the isolated schema.

## Assumptions and next small task

This starts with the most recently agreed call-review workflow. Persistent local
storage and existing contact permissions are reused. Audio processing is manual.
Undo conservatively stops after any subsequent Discovery edit, even if it was
to an unrelated field; an administrator can inspect the saved before/after
values for a manual correction.

Next: try one consented recording in Call info, review a real transcript and
extraction, and exercise confirmation/Undo. Then add approval of task/contact
suggestions using their existing business services, before the wider Sales
Command Center and Marketing reporting work.
