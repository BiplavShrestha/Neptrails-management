# Grouped contacts and extraction mapping — October 14, 2026

## Delivered and how to use

1. Refresh Discoveries. **Detail** is the former Name heading; the stored `name`
   contents have not been replaced. **Owner name** is a new, separate contact name.
2. Open **Call info**. The contact table has Owner Primary/Secondary, Hotel
   Primary/Secondary and four Other/unassigned rows, each with Number, Info,
   WhatsApp, Viber and a named Other-app control. Old numbers and Info remain in
   their old stable slots, labeled Other/unassigned; their roles/apps are not guessed.
   Move in draft transfers the entire contact to an empty row; Save contacts commits it.
3. Open a recording and review/save its transcript. Confirm external processing,
   then **Extract information** (or **Extract again with contact mapping** for an
   earlier successful result). Existing results/receipts remain in history.
4. Review owner/business facts. For each phone candidate, choose a destination
   containing the same number or an empty row. Default is Keep existing / skip.
5. Click **Review selected changes**, inspect the exact before/after fields, then
   **Confirm and apply**. Batch Undo is available for 10 seconds; authorized recovery
   remains available for 30 days when no later Discovery edit conflicts.

Clean contact forms refresh after application/Undo. Unsaved manual edits are kept
and a reload banner is shown instead of discarding them.

## Safety and scope

- `ownerContactName` is ordinary contact identity, separate from approved
  `ownerName`/`ownerPhone`. Generic APIs and extraction still cannot approve
  ownership or change workflow status. Explicit owner identification is required
  for automatic owner-name proposals; ambiguous caller names stay findings.
- Same normalized values do not write. Empty fields require confirmation. Missing
  values and unknown app availability do not clear existing attributes.
- Phone candidates never pick their own slots. A different saved number cannot be
  overwritten through candidate mapping: choose an empty slot, or organize the
  directory separately. Duplicate numbers and overlapping destinations are blocked.
- App flags are nullable booleans: null means unconfirmed. No inference from a
  mobile number or from legacy Info text. Evidence and verbatim contact values are
  validated server-side; human review is still needed for semantic correctness.
- Old four-slot imports and receipts remain compatible. Undo restores the exact
  prior raw contact JSON, including legacy four-slot shape or NULL.
- Directory saves have snapshot concurrency checks, atomic audit and no-op handling.
  Unsupported stored formats fail closed instead of silently clearing data.
- Eight contact slots and eight extracted candidates are the bounded first version.
  Both contact snapshots fit a 96 KiB request cap, including multilingual/escaped text.
- Existing Groq Free Plan attestation, consent, permissions, fixed model/endpoint,
  quota/cooldown and no-paid-fallback rules remain. No Python service/dependency,
  background processing or main NepTrails integration was added.

## Files created

- `prisma/migrations/20261014180000_owner_contact_name/migration.sql`
- `src/components/discovery/extracted-contact-review.tsx`
- `scripts/test-grouped-contacts.ts`
- `reference/grouped-contact-extraction-20261014.md`

## Files modified / integrated

- `prisma/schema.prisma`
- `src/lib/contact-call-contract.ts`, `src/lib/discovery-phone-contacts.ts`,
  `src/lib/discovery-phone-contacts.test.ts`
- `src/app/api/discoveries/request.ts`,
  `src/app/api/discoveries/phone-contacts-request.ts`,
  `src/app/api/discoveries/[id]/phone-contacts/route.ts`
- `src/components/discovery/discovery-record.ts`, `discovery-form.tsx`,
  `discovery-detail.tsx`, `discovery-management.tsx`, `discovery-call-info.tsx`,
  `contact-calls.tsx`, `groq-extraction-panel.tsx`, `contact-calls.test.tsx`
- `src/server/discoveries/discovery-management.ts`, `discovery-search.ts`
- `src/server/calls/contact-calls.ts`, `groq-extraction.ts`, `extract-call.ts`,
  `contact-calls.test.ts`, `groq-extraction.test.ts`
- `scripts/test-contact-calls.ts`
- `API.md`, `BUSINESS_RULES.md`, `DATABASE.md`, `IMPLEMENTATION.md`, `README.md`,
  `REQUIREMENTS.md`, `TASKS.md`, `UI.md`
- Concurrent workflow work updated discovery-management/search/phone-table test
  expectations to the new contact shape; these compatible changes were preserved.
  Next's generated `next-env.d.ts` may switch between dev/build type paths normally.

The pre-existing dirty tree and the other chat's completed stage-guide/workflow
changes were preserved. No commits, resets, seeds or hosting deployment were made.

## Prisma and data preservation

The migration only adds nullable `Discovery.ownerContactName` TEXT. No row backfill,
phone rewrite, column rename/drop, new coordinates or ownership change is included.
Prisma format, validate and generate passed. A concurrent local workflow deployment
had already applied this migration along with stage guides when status was checked;
this chat did not reapply or reset migrations. The existing local pre-stage-guides
backup was visible; no new pre-migration backup was created by this chat.

Nine migrations are current. Read-only schema diff contained only the three known
custom PostGIS GIST index DROP suggestions; none were applied.

Final local read-only checks: 263 Discoveries, zero stored contact directories,
zero filled owner contact names, and zero unreadable directory formats. Three calls
and three transcripts remained; their row-set checksums matched the initial check.
No real transcript was sent to Groq and no real extraction/contact field was applied.

The all-column Discovery checksum changed during the concurrent workflow work.
A read-only audit check found `DISCOVERY_STATUS_CHANGED` at 14:33:44 Nepal time;
that legitimate concurrent change was left intact. Therefore this report does not
claim an unchanged whole-Discovery checksum across the entire work interval.

## Commands and verification

- Read-only inspection with `rg`, `sed`/`cat`, Git status/diff, local process/CWD
  checks and Prisma aggregate/audit queries (no secrets or contact values printed).
- Read installed Next route-handler documentation before implementation.
- `npx prisma format`, `npx prisma validate`, `npx prisma generate`: passed.
- `npx prisma migrate status`: current; read-only `prisma migrate diff`: reviewed.
- `npm test`: full configured suite passed, including contact/provider/UI tests.
- Final focused `node --import tsx --test` across contact contracts, provider,
  rendering, directory/service/search tests: **63 passing, zero failures**.
- `npm run test:calls:integration`: passed with real PostgreSQL and mocked Groq.
  The initial expanded run exposed a test-schema PostGIS search-path issue; a
  test-only transaction-scoped search path fixed it. Production SQL was unchanged.
  The passing run covered owner/contact apply, confirmation, exact legacy JSON
  Undo, source/protected-owner preservation, grouped phone/name search, stale saves,
  explicit regeneration and exact retry idempotence, plus the existing call suite.
  The generated schemas and temporary synthetic audio were cleaned up.
- `npx tsc --noEmit`, `npm run build` (Webpack) and `git diff --check`: passed.
  The final small UTF-8 request-bound adjustment was retested with focused tests
  and TypeScript after the full-suite/build run.
- Local `/login`: HTTP 200. Port 3000 was verified to belong to this checkout and
  had already been restarted after Prisma generation by the other local work.
- Browser automation encountered an actively changing user Chrome window and was
  stopped without editing customer data. Signed-in visual/click acceptance is
  **not verified**. The local Discoveries preview was queued in the Codex panel.

## Assumptions, warnings and next small task

Owner/Hotel each have two slots; Other has four. The old ambiguous Primary slot is
not automatically reclassified. AI phone conflicts use empty-slot preservation,
not destructive replacement of a contact and its associated Info/apps. Manual
directory edits retain their existing save workflow; batch Undo described above
applies to confirmed extraction changes.

No new live-provider smoke test was run for this prompt; automated provider tests
use synthetic responses. Groq account billing cannot be enforced by the local
Free Plan flag. Representative Nepali/English calls still need staff review.

Next small task: refresh, open one consented recording, extract with contact
mapping, select the correct Owner/Hotel rows, confirm and check Undo once.

The Sites skill kept work in this existing local checkout and its local preview;
no Sites registration, synchronization, external hosting or publication was used.
