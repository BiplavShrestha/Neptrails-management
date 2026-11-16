# Six-row contact table and phone extraction review — October 14, 2026

## Delivered

- Removed empty Other 3 / previously Third and Other 4 / previously Fourth from
  the main Call info table. It now has Owner Primary/Secondary, Hotel
  Primary/Secondary, and Other 1/2.
- Removed retired empty rows from move and extracted-number destination menus.
  Server review planning rejects new candidate/alternative mappings into them.
- Preserved the underlying legacy keys, historical results and exact Undo data.
  If old third/fourth contacts contain saved numbers, they appear in a collapsed
  Previously saved additional contacts section, with the existing move-in-draft
  and Save contacts workflow. Existing same-number reviews remain compatible.
- Added direct instructions from the contact table to recordings, a clearer
  saved-transcript/no-extraction message, and numbered-contact review guidance.
- Updated the automatic prompt to retain explicitly stated short phone numbers
  and unknown-role contacts, without inventing digits or inferring ownership/apps.
- When provider output guesses an old phone field, the server preserves its
  grounded number as an UNKNOWN-role candidate and discards the guessed destination.
  Duplicates are suppressed; ungrounded values fail validation. Staff still selects
  every destination and confirms all changes. No extraction auto-applies data.

## Diagnostic evidence

A read-only local query found one active recording on Discovery FID 4584. Its
latest saved transcript was version 1, with two digit runs (seven and six digits),
but zero saved extraction results and zero extraction requests. Its stored contact
directory was empty. Thus that recording had not reached extraction/application;
there was no evidence of a failed field write. Only metadata and digit counts were
printed, not the transcript, actual phone numbers or credentials.

This task did not run extraction on that real recording, send it to Groq, or edit
its contacts. Previously saved results are not rewritten; explicit re-extraction
with fresh consent is needed to use the revised automatic prompt.

## User steps

1. Refresh Call info and Open the existing recording.
2. In Extracted information, confirm external-text processing and click Extract
   information. If already extracted, use Extract again with contact mapping.
3. For each number, choose the correct Owner, Hotel or Other destination. Unknown
   speaker identity is not proof of ownership. Keep/skip remains the default.
4. Click Review selected changes, inspect before/after values, then Confirm and apply.
5. Clean contact tables refresh automatically; unsaved manual edits show a reload
   notice instead. Same values remain unchanged; missing values never clear data.
   Confirmed extraction batches retain 10-second Undo and guarded 30-day recovery.

## Files created

- `reference/contact-number-review-fix-20261014.md` (this report)

## Files modified

- `src/lib/discovery-phone-contacts.ts`
- `src/lib/contact-call-contract.ts`
- `src/components/discovery/discovery-call-info.tsx`
- `src/components/discovery/extracted-contact-review.tsx`
- `src/components/discovery/contact-calls.tsx`
- `src/components/discovery/discovery-phone-contacts.test.tsx`
- `src/components/discovery/contact-calls.test.tsx`
- `src/server/calls/groq-extraction.ts`
- `src/server/calls/groq-extraction.test.ts`
- `src/server/calls/contact-calls.test.ts`
- `scripts/test-grouped-contacts.ts`
- `UI.md`
- `BUSINESS_RULES.md`
- `API.md`

Unrelated dirty files and other completed workflow changes were preserved.

## Commands and checks

- Read instructions, relevant source-of-truth documents, installed Next.js
  `use-client` guide, source and tests with `rg`, `cat` and `sed`.
- `git status --short`; `git diff --check`: final whitespace check passed.
- Read-only Prisma diagnostic via `node --env-file=.env --input-type=module -e`:
  sandbox could not reach loopback PostgreSQL; permitted read-only retry succeeded.
- Focused `node --import tsx --test` over phone-table UI, contact-call UI, call
  contracts, provider extraction and phone contracts: **43 passed, zero failures**.
- `npm test`: full configured repository suite passed, including the final
  41-test calls group.
- `npm run test:calls:integration`: passed against an isolated, generated
  `call_test_<uuid>` schema with synthetic data and mocked provider responses.
  Added a provider-output → safe candidate → explicit mapping → confirmation →
  Call info directory read → exact Undo regression, retaining a populated legacy
  third contact. Generated test schema and temporary synthetic audio were removed
  by the existing guarded harness; no real records were removed.
- `npx tsc --noEmit`: initially found a missing historical receipt-label import;
  corrected it and reran successfully.
- `npm run build`: passed, including Next.js TypeScript checking.
- Local `/login` readiness via `curl`: HTTP 200. Reused the existing local server.

## Prisma, assumptions and warnings

- No production schema changes, data migration, seed, reset or hard deletion.
  Prisma format/validate/generate were not needed or run. Existing migration SQL
  was exercised only in the integration harness's isolated test schema.
- “Remove” was interpreted as removing the two empty UI rows while preserving
  any existing values and historical Undo compatibility, not erasing contacts.
- Groq remains Free Plan only with the existing administrator attestation and
  per-request consent. No live provider request was made; prompt behavior was
  tested using synthetic responses, not guaranteed against a live model.
- Signed-in browser visual/click QA was not completed. Rendered-component tests,
  API/service integration, type checking, build and HTTP readiness passed.
- The Sites skill kept this work local-only; no hosting registration/publication.

## Next recommended small task

After signing in, run one consented extraction on the existing saved transcript,
review the proposed number destinations, and verify the six-row Call info table
after confirmation. Do not confirm a phone identity or role that the call does
not establish.
