# Groq Free Plan call transcription — October 13, 2026

User-approved extension of the manual call-review workflow. This remains a
standalone application, with no connection to the main NepTrails system.
Sales/Marketing/Support expansion and automatic information extraction are not
part of this change.

## Setup and first real test

1. Create a Groq Console account and explicitly verify **Free Plan**. Do not
   upgrade or enable paid billing for this integration. Review Groq's Data
   Controls and enable Zero Data Retention if appropriate before client use.
2. Store the key in the project's Git-ignored `.env.local` (or server secret
   manager), never in Git, browser code, logs, or chat:

   ```dotenv
   GROQ_API_KEY=your_key_here
   GROQ_FREE_PLAN_CONFIRMED=true
   ```

3. Restart `npm run dev` after configuring the key. A restart also ensures the
   running server loads the regenerated Prisma client for the new attempt table.
4. Sign in normally. Open Discovery > Call info > an existing recording, or
   upload a short recording whose participants consented to processing.
5. A user with CONTACT_CREATE and EXPORT_DATA chooses Nepali or English
   (updated 2026-10-27: auto-detection removed; Nepali is the default),
   checks external-processing consent, and clicks Confirm and transcribe.
6. Load the returned draft into transcript review. Listen and correct names,
   numbers, omissions and unclear speech. Confirm and save the transcript.
7. Extraction remains the existing manual JSON workflow. No contact field,
   source value, status or ownership changes without its existing confirmation.

**Important billing boundary:** The API has no request flag that forces Free
Plan pricing, and this application cannot independently verify or monitor the
account's billing tier. `GROQ_FREE_PLAN_CONFIRMED` is an administrator attestation,
not proof. Keep that account on Free Plan. Disable this flag immediately if the
plan changes. No billing upgrades or paid fallback are implemented or performed.

## Implemented safeguards

- Fixed Groq endpoint and `whisper-large-v3`; native server fetch, no new SDK.
- No automatic request retries, provider/model fallback, or silent audio splitting.
- Conservative 25,000,000-byte transcription cap. Existing 30 MiB recordings
  remain stored/playable; oversized files can still use manual transcription.
- Only audio and model/language settings leave the server. No CRM snapshot,
  contact metadata, original filename or extraction prompt is attached.
- Existing upload consent plus fresh external-processing confirmation, server
  authorization and same-origin protection. Rechecks before upload and completion.
- Audio checksum/size validation and fixed destination with redirects disabled.
- A durable Prisma attempt is committed before I/O, with an idempotent request
  UUID and a 120-second lease. The provider timeout is 90 seconds. Duplicate
  requests/current successful drafts do not resubmit audio.
- Provider `429` is persisted as RATE_LIMITED; its cooldown blocks new attempts.
  Local database-backed caps enforce 20 requests/minute and 2,000/rolling day.
  Groq, not these request caps, enforces its account-wide audio quotas. Other apps
  using the same organization also consume that quota. No quota circumvention.
- Failed/expired attempts need an explicit manual retry with a new request ID.
  A disconnected browser can reload saved status. There is no background worker.
  The hosting request timeout must support this flow; no server process is kept
  alive artificially after the request ends.
- Output is bounded/validated, rendered as untrusted text and stored as a separate
  draft. Unknown provider errors/bodies/headers are not returned or logged.
- Human review creates an immutable GROQ_WHISPER_REVIEWED transcript revision,
  linked to the original provider output. Stale, wrong-call, already accepted or
  unsuccessful draft references are rejected. Manual entry is still available.
- Draft generation does not create extractions, ContactLogs, tasks, status history
  or business analytics. Existing field comparison/confirmation/Undo is unchanged.
- This integration does not identify speakers or fabricate timestamps. Nepali /
  English accuracy must be tested on representative calls; no accuracy guarantee.

## Database and preservation

Migration `20261013150000_groq_call_transcription` creates only
ContactCallTranscription, two indexes and three restrictive foreign keys. It
contains no UPDATE, DELETE, backfill, seed or destructive schema changes.

Prisma format/validate/generate ran before migration. SQL was inspected and run
in the isolated integration schema before deploying to the confirmed standalone
`127.0.0.1:55432/neptrails_discovery` development database. Migration status is current.
The read-only post-migration diff shows only the three known PostGIS spatial
indexes Prisma does not model; that DROP INDEX output was **not applied**.

Private Git-ignored backup: `storage/backups/pre-groq-transcription-20261013.dump`
(0600 permissions). Discovery whole-row checksum before and after matched:
`c581ee42c141745c062fe988aacaf45c`. Counts stayed 262 Discoveries, 1 recording,
0 transcripts, 8 roles and 2 users. No real recording was sent to Groq during
automated testing. Isolated test schemas and synthetic WAV files were cleaned up.

## Files created

- prisma/migrations/20261013150000_groq_call_transcription/migration.sql
- src/server/calls/groq-transcription.ts
- src/server/calls/transcribe-call.ts
- src/server/calls/groq-transcription.test.ts
- src/components/discovery/groq-transcription-panel.tsx
- scripts/test-groq-calls.ts
- reference/groq-free-transcription-20261013.md
- Private generated database backup listed above (Git-ignored)

## Files modified in this extension

- prisma/schema.prisma
- src/lib/contact-call-contract.ts
- src/server/calls/contact-calls.ts
- src/server/calls/request.ts
- src/server/auth/errors.ts
- src/app/api/discoveries/[id]/calls/[[...path]]/route.ts
- src/components/discovery/contact-calls.tsx
- src/components/discovery/contact-calls.test.tsx
- scripts/test-contact-calls.ts
- package.json and .env.example
- API.md, BUSINESS_RULES.md, DATABASE.md, IMPLEMENTATION.md, PRODUCT.md, README.md,
  REQUIREMENTS.md, ROLES_PERMISSIONS.md, TASKS.md, UI.md
- reference/contact-call-review-20261013.md (notes the approved extension)

Pre-existing uncommitted changes were preserved. No dependencies, API keys,
account settings or production hosting configuration were changed by this work.
The Sites skill's local-preview guidance was used only for local verification;
no Site was registered or published.

## Verification

- `npx prisma format`, `npx prisma validate`, `npx prisma generate`: passed.
- `npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma
  --script`: generated SQL inspected; only the new table's statements were retained.
- `npx prisma migrate deploy` and `npx prisma migrate status`: passed/current.
- Docker pg_dump, read-only Prisma checksum/count queries and schema diff: passed.
- `node --import tsx --test src/server/calls/contact-calls.test.ts
  src/server/calls/groq-transcription.test.ts src/components/discovery/contact-calls.test.tsx`:
  22 tests passed. This fallback was used when the sandbox blocked tsx's IPC socket.
- `npm test`: full suite passed with permitted local IPC access; includes 22 call tests.
- `npm run test:calls:integration`: passed with Docker access in a generated isolated
  schema. Covers existing call review plus mocked Groq admission, consent/export,
  idempotence, concurrent in-flight requests, draft provenance, stale acceptance,
  quota cooldown, revoked permissions, deleted Discovery, size/checksum, expiry,
  local request cap and source preservation. No real provider requests.
- `npx tsc --noEmit`, `npm run lint`, `npm run build`, `git diff --check`: passed.
  Initial TypeScript and React render-purity errors were corrected and rechecked.
- Local preview reached the login screen. Authenticated browser acceptance and
  real Groq transcription are not yet verified. No credentials were bypassed.

## Next small task / remaining setup

At the last safe configuration check, no GROQ_API_KEY or Free Plan confirmation
was configured in the server environment. The user will configure these locally.
Next: restart the development server and test one short, consented Nepali/English
recording from Call info, then confirm its transcript and inspect the text quality.
Do not enable automatic extraction as part of this first real transcription test.

## Provider references (checked October 13, 2026)

- [Speech to text](https://console.groq.com/docs/speech-to-text)
- [Free Plan limits](https://console.groq.com/docs/rate-limits)
- [Data controls](https://console.groq.com/docs/your-data)
- [Billing FAQ](https://console.groq.com/docs/billing-faqs)
