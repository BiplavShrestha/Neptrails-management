# Call info page — October 13, 2026

Renamed the Discovery list column to **Call info**. Its Open link leads to
`/app/discoveries/:id/call-info`. The page is titled Call info and contains a
**Contact numbers** section with the existing Primary, Secondary, Third and
Fourth numbers and Info fields. Additional page content can be added later.

Discovery detail links and the form guidance use the same name. Existing
phone-contacts page URLs redirect to Call info after the usual permission checks.

## Files created / renamed

- `src/app/app/discoveries/[id]/call-info/page.tsx`
- `src/components/discovery/discovery-call-info.tsx` (renamed from
  `discovery-phone-contacts.tsx`)
- `reference/discovery-call-info-20261013.md` (this report)

## Files modified

- `src/app/app/discoveries/[id]/phone-contacts/page.tsx`
- `src/components/discovery/discovery-management.tsx`
- `src/components/discovery/discovery-detail.tsx`
- `src/components/discovery/discovery-form.tsx`
- `src/components/discovery/discovery-phone-contacts.test.tsx`
- `UI.md`, `README.md`, `PRODUCT.md`, `IMPLEMENTATION.md`, `TASKS.md`

## Checks / commands

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `node --import tsx --test src/components/discovery/discovery-phone-contacts.test.tsx`:
  both existing contact UI tests passed.
- `npm run build`: passed using the approved Webpack build.
- `git diff --check`: passed.
- HTTP checks: both page routes redirect signed-out visitors to login.

No database/schema changes, migration, seed, or Prisma commands were required for
this naming and routing change. Contact saving, permissions, and existing data
remain unchanged. No main NepTrails access. No new dependency.

Assumption: additional Call info content will be specified later; this update
keeps the existing contacts as its first section. Authenticated visual acceptance
was not repeated. No implementation blockers remain.

Next small step: refresh Discoveries and open Call info for a hotel.
