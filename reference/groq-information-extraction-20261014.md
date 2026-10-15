# Groq information extraction — October 14, 2026

## Result and usage

Call info → Open recording → save/review the transcript → Extracted information.
Confirm permission to send the saved transcript to Groq, then click **Extract
information**. Suggestions appear directly in the existing comparison/review UI.
Keep/skip remains the default. Review selected changes and confirm before applying;
the existing 10-second Undo and guarded 30-day administrator recovery still apply.
Advanced manual JSON import remains available. No Python service is needed.

Uses the existing server-side GROQ_API_KEY and GROQ_FREE_PLAN_CONFIRMED=true.
The account must remain on Free Plan: that flag is an administrator attestation,
not API billing enforcement. No upgrade, paid fallback, alternate provider/model,
automatic retry, external tool or background extraction is implemented.

## Scope and safeguards

- Only the latest human-saved transcript plus fixed instructions/schema is sent.
  Existing Discovery fields, contact-directory values, IDs and audio are not added.
- Same-origin mutations; CONTACT_CREATE + EXPORT_DATA plus DISCOVERY_VIEW and
  CONTACT_VIEW; current permissions checked before disclosure and completion.
- Fixed Groq chat-completions endpoint/model `openai/gpt-oss-20b`, strict structured
  JSON, no redirects/tools, 90-second timeout and 120-second persisted lease.
- First-version caps: 12,000 UTF-8 transcript bytes, 2,048 completion tokens,
  262,144 response bytes, 5 requests/minute and 100/rolling day. No silent splitting
  or truncation; use manual import for longer transcripts. Groq's organization-wide
  token/request limits can be lower and return a stored cooldown/error.
- Strict schema, duplicate-field, exact evidence and real timestamp checks remain
  authoritative on the server. Automatic field values must appear in their quoted
  evidence (case/whitespace/Unicode normalization only); incomplete/refused results
  are rejected. Valid JSON does not establish factual or semantic correctness.
- First automatic proposals: **propertyName, address, details**. ALL personal names
  and phone/contact-slot facts stay findings for staff mapping. The original manual
  import contract still supports the existing approved field allowlist.
- This restriction is deliberate: the first real fictional smoke test assigned a
  caller to Discovery.name and guessed primary/secondary slots despite instructions.
  A narrower generation schema plus a code-level mapping guard now moves such fields
  to findings even if the provider violates that schema. A subsequent live test passed.
- Requests are durable/idempotent; duplicate clicks and successful results for the
  same transcript are reused. Errors need explicit manual retry with a new request ID.
- Correcting the transcript, deleting its recording or deleting the Discovery cancels
  pending extraction. Undo/restore cannot resurrect its late output. A newer manual
  import takes precedence. Provider data already sent cannot be recalled.
- Completion transaction creates only suggestions, request provenance and an audit.
  It never invokes field application, changes status/ownership, or creates ContactLogs
  or tasks. Audit contains IDs/model/prompt version/consent/counts, not raw transcripts,
  proposed values, provider bodies or secrets.

## Database and preservation

Migration `20261014120000_groq_call_extraction` adds only the Prisma business table
ContactCallExtractionRequest, three indexes and three restrictive foreign keys.
No existing data is updated/backfilled; no generic Media model or main NepTrails
connection. All seven migrations are current on the standalone local database.

Private pre-migration backup: `storage/backups/pre-groq-extraction-20261014.dump`
(Git-ignored, 0600; also in the local database container's /tmp). Source checksums
before and after migration were identical:

| Table | Rows | MD5 row-set checksum |
| --- | ---: | --- |
| Discovery | 262 | c581ee42c141745c062fe988aacaf45c |
| ContactCall | 2 | 8b66150da0f6b4855c239b0e45ea7cb3 |
| ContactCallTranscript | 2 | 2ff92d41fe0c3abd862c1b4110fe2716 |
| ContactCallExtraction | 0 | d41d8cd98f00b204e9800998ecf8427e |

## Files created

- prisma/migrations/20261014120000_groq_call_extraction/migration.sql
- src/server/calls/groq-extraction.ts
- src/server/calls/extract-call.ts
- src/server/calls/groq-extraction.test.ts
- src/components/discovery/groq-extraction-panel.tsx
- scripts/test-groq-extraction.ts
- reference/groq-information-extraction-20261014.md
- Private generated backup listed above.

## Files modified

- prisma/schema.prisma
- src/lib/contact-call-contract.ts
- src/server/auth/errors.ts
- src/server/calls/contact-calls.ts
- src/server/deletion/recoverable-deletion.ts
- src/server/deletion/recoverable-deletion.test.ts
- src/app/api/discoveries/[id]/calls/[[...path]]/route.ts
- src/components/discovery/contact-calls.tsx
- src/components/discovery/contact-calls.test.tsx
- scripts/test-contact-calls.ts
- package.json, .env.example
- API.md, BUSINESS_RULES.md, DATABASE.md, IMPLEMENTATION.md, README.md,
  REQUIREMENTS.md, ROLES_PERMISSIONS.md, TASKS.md, UI.md

Pre-existing unrelated dirty-worktree changes were preserved. No dependency added.
Next generated its normal production/dev type references during build/restart.

## Commands and verification

- Read-only inspection: rg, cat/sed, git status/diff; installed Next route-handler docs.
- npx prisma format / validate / generate: passed before migration.
- Read-only Prisma migrate diff: reviewed; additive table/index/FK SQL matched.
  The three pre-existing custom PostGIS DROP INDEX suggestions were **not applied**.
- Docker pg_dump/copy/chmod: private backup before deploy. Prisma checksum queries
  verified existing rows unchanged; no real call was extracted, modified or deleted.
- npx prisma migrate deploy / status: passed; seven migrations current.
- npm test: full configured suite passed. Focused extraction/UI tests rerun after
  the mapping guard; no failures. The initial npm test:calls sandbox attempt failed
  because tsx could not open an IPC socket; node --import tsx and approved full-suite
  execution ran successfully. Lint was not run.
- npm run test:calls:integration: passed twice with the additive migration, generated
  isolated schema and synthetic fixtures. Real PostgreSQL, mocked Groq only. The
  harness removed its temporary schema/audio; no user records were test fixtures.
- Integration includes auth/CSRF/consent, scoped calls, current/revoked permissions,
  duplicate pending/successful requests, exact evidence, newer transcript/manual
  import races, quota/cooldown, recording deletion+Undo, audit rollback, size limits,
  expired leases, and confirmed application+Undo after automatic suggestion creation.
- Live Groq checks used only fictional hotel/person/numbers, with no database writes.
  The first semantic assertion failed; a diagnostic request confirmed unsafe mapping.
  After the mapping guard, a final check passed: one business-name proposal, three
  findings, no person-name or phone-slot field suggestions. No actual client audio,
  saved transcript or directory data was transmitted during implementation.
- npx tsc --noEmit and npm run build: passed.
- Final call suite (contracts, transcription/extraction providers and UI): 33 tests
  passed. Final TypeScript and git diff --check passed. Post-deploy schema diff
  contains only the three known PostGIS index differences; no changes applied.
- Local development server restarted to load regenerated Prisma; no hosting deployment.
  HTTP /login returned 200; generated next-env.d.ts returned to its original dev form.
- Browser inspection found the user's Chrome tab on an edit form with incomplete
  accessibility content. It was left untouched to preserve possible unsaved edits.
  Final signed-in visual/click acceptance remains for the user; rendering tests passed.

## Assumptions, warnings and next small task

Short, user-requested extraction is the first version. Human review remains essential;
mixed Nepali/English accuracy needs representative consented calls. Automated field
mapping is intentionally narrower than manual import, following the live-test finding.
Next small task: let staff map each extracted phone/name finding to a chosen contact
slot in the review UI, with explicit comparison/confirmation and the same Undo rules.

The Sites skill kept this work in the existing local checkout/preview workflow;
no registration, source synchronization, publication or external hosting was used.

Provider references checked during implementation:
[Structured outputs](https://console.groq.com/docs/structured-outputs),
[rate limits](https://console.groq.com/docs/rate-limits),
[API reference](https://console.groq.com/docs/api-reference).
