# Consistent Discovery field titles — October 14, 2026

## Result and assumption

Interpreted the screenshot/request as: use the table's field titles everywhere
the same Discovery fields are presented, without renaming stored keys or values.

- `propertyName` displays as **Property Name**.
- `name` displays as **Detail**.
- `ownerContactName` displays as **Owner Name**.
- The separate long `details` field displays as **Business Details** so it is not
  confused with Detail. No data is merged.
- Protected `ownerName` remains **Approved Owner Name**. Contact-only ownership
  explanations remain in help text rather than changing the Owner Name title.

Shared labels now drive table headings, create/edit forms, record detail, Call
info, search/sort copy, extraction comparisons, confirmation/history, manual
extraction prompt field-title guidance, and service validation messages.
Unrelated user/Type/Area names and Contact Log details retain their own labels.

## Files created

- `src/components/discovery/discovery-labels.test.tsx`
- `reference/discovery-field-titles-20261014.md` (this report)

## Files modified

- `src/lib/discovery-fields.ts`
- `src/lib/contact-call-contract.ts`
- `src/components/discovery/discovery-management.tsx`
- `src/components/discovery/discovery-form.tsx`
- `src/components/discovery/discovery-detail.tsx`
- `src/components/discovery/discovery-call-info.tsx`
- `src/components/discovery/groq-extraction-panel.tsx`
- `src/server/discoveries/discovery-management.ts`
- `src/server/discoveries/discovery-management.test.ts`
- `package.json` (includes the new label regressions in test:task9)
- `UI.md`

Existing unrelated working-tree changes were preserved. No dependencies were added.

## Commands and verification

- `git status --short`, `rg`, `cat`, `sed`: inspected instructions, UI/business
  source-of-truth, the installed Next.js use-client guide, components and usages.
- Focused `node --import tsx --test` run: **74 passed, 0 failed**, covering:
  - `src/components/discovery/discovery-labels.test.tsx`
  - `src/components/discovery/discovery-phone-contacts.test.tsx`
  - `src/components/discovery/contact-calls.test.tsx`
  - `src/components/discovery/discovery-record.test.ts`
  - `src/server/discoveries/discovery-management.test.ts`
  - `src/server/calls/contact-calls.test.ts`
  - `src/server/calls/groq-extraction.test.ts`
- `npx tsc --noEmit`: passed.
- `npm run build`: passed, including Next.js TypeScript checking.
- `git diff --check`: passed.
- Targeted `rg` check: obsolete Discovery labels absent from the relevant views
  (exit 1 means no matches, not a failed implementation check).
- `curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/login`: HTTP 200.
- Requested the existing local Discoveries preview in the Codex panel.

New tests verify exact display titles, independent form/value bindings, unchanged
field targets in change planning, separate protected ownership, matching receipt
labels, and validation messages without any writes.

## Prisma, data and warnings

- No database writes, schema changes, migrations or resets. Prisma commands were
  not needed or run. API keys, JSON field keys and historical receipts stay stable.
- No real customer data or transcript was sent externally. Provider tests are mocked.
- Full repository/integration suites were not rerun for this display-label-only
  task; the focused suite, type check and production build passed.
- Signed-in browser visual QA remains unverified. Component rendering tests and
  local HTTP readiness are verified, not a claim of signed-in interaction testing.
- Sites skill used in local-only mode; no registration, hosting or publication.

## Next recommended small task

Refresh the app and open Edit Discovery or an extraction review to confirm the
three titles match the list. No record edit is necessary to check the labels.
