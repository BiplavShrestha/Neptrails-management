# Light/dark appearance and NepTrails branding — October 14, 2026

Light, Dark and System options are available in the app header (including mobile),
login page and password page. System follows the device appearance. The selection
is saved locally, applied before first paint and synchronized across tabs. Invalid
or unavailable storage falls back safely; the control still works without storage.

Both themes cover navigation, dashboards, Discovery/Call info, forms and dialogs,
Contacts, Tasks, Notes, data management, Marketing, Analytics, User/Role administration,
Audit and Deleted Items. Existing behavior, permissions and data queries are unchanged.
This uses Tailwind dark variants and the existing React runtime; no new dependency.
The sidebar also changes appearance, and chart axes/series remain legible in dark mode.

## Logo provenance

Copied unchanged from:
`../NepTrails-Camping/ghumante-ko-sahara-fe/public/images/neptrails-site-logo.svg`
and `neptrails-site-logo-white.svg` in the same folder.

SHA-256 comparisons confirmed both copies match the source files exactly. The SVGs
contain no scripts, foreignObject or external image references. The original project
was read only. All branding is served locally from this standalone app. No API,
credentials, database connection or authentication integration was copied.

## Files created

- `public/brand/neptrails-logo.svg`
- `public/brand/neptrails-logo-white.svg`
- `src/lib/theme.ts`
- `src/components/theme/theme-switcher.tsx`
- `src/components/brand/neptrails-logo.tsx`
- `reference/theme-and-branding-20261014.md`

## Files modified

Most changes below add explicit dark variants to existing UI color classes. Earlier
uncommitted features and changes in the shared workspace were preserved.

- `UI.md`
- `src/app/change-password/page.tsx`
- `src/app/globals.css`
- `src/app/layout.tsx`
- `src/app/login/page.tsx`
- `src/components/analytics/analytics-dashboard.tsx`
- `src/components/analytics/analytics-visuals.tsx`
- `src/components/analytics/operational-dashboard.tsx`
- `src/components/app-shell/app-shell.tsx`
- `src/components/app-shell/page-primitives.tsx`
- `src/components/audit/audit-viewer.tsx`
- `src/components/auth/change-password-form.tsx`
- `src/components/auth/login-form.tsx`
- `src/components/auth/logout-button.tsx`
- `src/components/custom-data/data-management.tsx`
- `src/components/deletion/deleted-items.tsx`
- `src/components/deletion/deletion-undo.tsx`
- `src/components/discovery/contact-calls.tsx`
- `src/components/discovery/contact-logs.tsx`
- `src/components/discovery/discovery-area-management.tsx`
- `src/components/discovery/discovery-call-info.tsx`
- `src/components/discovery/discovery-claims.tsx`
- `src/components/discovery/discovery-detail.tsx`
- `src/components/discovery/discovery-form.tsx`
- `src/components/discovery/discovery-images.tsx`
- `src/components/discovery/discovery-management.tsx`
- `src/components/discovery/discovery-notes.tsx`
- `src/components/discovery/discovery-sources.tsx`
- `src/components/discovery/discovery-stage-questions.tsx`
- `src/components/discovery/discovery-status-workflow.tsx`
- `src/components/discovery/discovery-tasks.tsx`
- `src/components/discovery/discovery-type-management.tsx`
- `src/components/discovery/discovery-verifications.tsx`
- `src/components/discovery/extracted-contact-review.tsx`
- `src/components/discovery/groq-extraction-panel.tsx`
- `src/components/discovery/groq-transcription-panel.tsx`
- `src/components/discovery/management-shared.tsx`
- `src/components/marketing/marketing-planner.tsx`
- `src/components/marketing/marketing-workspace.tsx`
- `src/components/roles/role-management.tsx`
- `src/components/users/user-management.tsx`

## Validation

- `npx tsc --noEmit`: passed.
- `npm run lint`: passed.
- `npm run build` (Webpack): passed.
- Existing component regression suite, `node --import tsx --test` across 15 UI test
  files: 90 passed, zero failures/skips.
- Six ad-hoc theme bootstrap checks: explicit light/dark overrides, system preference,
  absent/invalid saved values and blocked storage passed.
- Browser: verified Light and Dark rendering, corresponding logos, switching and
  persistence after reload. System picked up the device's dark appearance.
- Narrow-screen browser check at 390 × 844: logo, controls and login form fit without
  horizontal overflow. Temporary viewport override was reset.
- Browser console at localhost: no error/warning messages during final checks.
- `git diff --check`: passed.

Use http://localhost:3000 for this local development server. Initial testing through
an explicit IPv6 URL hit Next development-origin restrictions; testing through the
normal localhost origin worked without weakening configuration or security headers.

No Prisma/schema/migration/seed changes or database writes were needed. No test
accounts, passwords, real-admin login attempts or permanent test data were created.
Authenticated pages were covered by source changes and existing component tests;
manual authenticated visual review is the remaining acceptance check.

## Preview and next small step

Refresh the app and select Light, Dark or System in the top-right control. Check
one populated Discovery table and one dialog in your signed-in session.

Browser screenshots:
- `/tmp/neptrails-theme-preview/light.png`
- `/tmp/neptrails-theme-preview/dark.png`
