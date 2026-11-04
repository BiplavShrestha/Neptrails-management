# TASKS.md

# Neptrails Discovery and Sales Management System

## Implementation Strategy

Build incrementally. Each task should be small enough to review before continuing.

## Final Implementation Status

Tasks 1–17 are implemented: standalone foundation and PostGIS database,
authentication and Super Admin bootstrap, User and Role administration,
permission-aware application shell, Discovery and sales workflows, audit and
recoverable deletion, analytics, and metadata-backed Custom Data with CSV
import/export. Task 17 completes Role Administration and the final security
review.

### Completed follow-up — October 14, 2026: shared stage questions

Current-status-only display with shared, stage-specific question guides. Add,
edit and recoverable delete affect all hotels at the selected stage. No per-hotel
answers. Includes permission checks, same-origin protection, optimistic locking,
audit and isolated regression tests. See reference/shared-stage-questions-20261014.md.

### Completed follow-up — October 15, 2026: current-stage question guides

The editable shared guides now have five authored prompts for each of the 15
current workflow stages. Legacy VERIFIED/PUBLISHED records remain readable and
transitionable but no longer display or accept guide edits. Any previously stored
legacy guide rows are preserved and not modified.

### Completed follow-up — October 15, 2026: previous status and question browsing

Change Status can return to the previous recorded active state, with a required
reason and latest-history conflict protection. View other stages lets users read
shared guides for all active stages without changing a hotel's status.
See reference/status-return-and-question-browser-20261015.md for files and checks.

### Completed follow-up — October 12, 2026

- Private Sales image copies, authenticated previews, list thumbnails and galleries.
- Unique generated system FID, with original Source FID preserved separately.
- Exact FID search and explicit phone/source-ID search modes.
- Manual five-level onboarding likelihood with list/form editing, filters and audit.
- Additive migration tested in an isolated schema, including concurrent allocation.

### Completed follow-up — October 13, 2026

- Removed the Discovery list photo column; detail galleries remain.
- Added a Call info column/page with a Contact numbers section containing four
  phone slots with Number and Info. Old Contacts page URLs redirect to Call info.
- Source phone preserved; directory editing uses Discovery permissions and audit.
- Conflict detection prevents stale edits from overwriting newer contact details.
- Added nullable JSONB column through an additive migration, without backfill.

### Completed follow-up — October 13, 2026: call review

Private call uploads and playback, full transcript revisions, manually supplied
AI-result JSON, evidence-backed comparison, explicit batch confirmation,
10-second Undo and 30-day conflict-aware recovery are implemented in Call info.
Scope, tests and remaining workflow suggestions are documented in
reference/contact-call-review-20261013.md. User-initiated Groq Free Plan
transcription is implemented (see reference/groq-free-transcription-20261013.md);
the first real call test awaits local key setup. Automatic extraction,
direct task/contact suggestion approval, the Sales Command Center and separate
Marketing/Support workspaces remain later tasks.

### Completed follow-up — October 14, 2026: recording deletion

Call info now offers permission-gated Delete recording with confirmation, central
10-second Undo, and 30-day administrator recovery. Audio and history are retained
but inaccessible while deleted; approved Discovery changes remain unchanged.
Deletion invalidates pending transcription results even after immediate restore.
The additive migration was applied locally after backup; tests and production
build passed. See reference/call-recording-deletion-20261014.md.
Automatic extraction remains the next separate slice, not part of this change.

### Completed follow-up — October 14, 2026: Groq information extraction

The Extract information button now replaces the manual chat/JSON copy-paste step
for short saved transcripts. Uses Groq Free Plan attestation and fresh consent,
durable requests, strict schema/evidence checks and current authorization. Only
validated suggestions are stored; existing comparison/confirmation/Undo applies.
A live fictional test exposed guessed person-name/phone-slot mappings, so code now
keeps these as findings for manual mapping. Business name/address/details are the
first automatic field proposals. The manual import contract remains available.
Migration applied after backup; source-data checksums unchanged. See
reference/groq-information-extraction-20261014.md. Next: an explicit contact-slot
mapping UI for extracted phone findings, then longer-call chunking with review.

### Completed follow-up — October 14, 2026: grouped contact extraction

Detail replaces only the Name heading, and Owner name uses separate contact identity.
Call info groups Owner/Hotel primary/secondary and Other contacts, preserving old
numbers/Info and offering WhatsApp, Viber and named Other apps. Extracted contact
candidates require explicit destinations, comparisons and confirmation; existing
batch Undo remains. Re-extraction with fresh consent supports earlier transcripts.
See reference/grouped-contact-extraction-20261014.md. Next: staff acceptance on a
consented representative call; Marketing/Support remain separate later work.

### Completed follow-up — October 14, 2026: Marketing foundation

The first Marketing workspace is now under Workspace. It includes real sales
metrics, audience/channel charts, data quality and rule-based actions, actual
stage-history counts, an activity trend, a scenario calculator and unsaved
experiment briefs. All reads respect current permissions; no source data changes,
provider calls or new schema. See reference/marketing-workspace-20261014.md.
The earlier Marketing deferral is superseded by this first slice. Separate AI
agents, durable campaign/Controller approvals and Support are still later work.

### Completed follow-up — October 14, 2026: Areas and multiple Trail Routes

Marketing now highlights Area/Trail Route assignment coverage and has a dedicated
geographic view with Area and route charts plus Area × Route counts. Discovery's
main property/sales table, detail and create/edit form support multiple manual
route names. The additive migration preserves existing source data and starts
with no route assignments. See reference/marketing-geography-20261014.md for
validation, migration, checks and current limits. Next: confirm a small real
Area/route dataset with Sales and enter it through the existing property editor.

### Deferred / Out of Scope

- Main NepTrails integration, external owner accounts, OTP, bookings, and payments.
- Production deployment infrastructure and distributed API rate limiting.
- Claim cancellation API/UI; a `CANCELLED` enum value exists, but the runtime workflow supports request, approval, and rejection only.
- Advanced GIS boundary editing and boundary import tooling.
- Physical purge execution; current command reports eligible records only.
- Any feature explicitly excluded from the internal standalone MVP.

The phase checklist below records the completed implementation scope for Tasks
1–17. It is a completion record, not a list of work still to start.

## Phase 0 — Foundation

1. Initialize standalone Next.js project.
2. Add TypeScript/App Router/Tailwind/ESLint.
3. Install Prisma, Zod, React Hook Form, Argon2, lucide-react.
4. Add source-of-truth files.
5. Add `.env.example`.
6. Add final Prisma schema.
7. Run `prisma format` and `prisma validate`.
8. Run lint/build checks.
9. Stop before migration.

## Phase 1 — Database

10. Configure PostgreSQL/PostGIS development DB.
11. Create initial migration with `--create-only`.
12. Add PostGIS extension.
13. Add GIST indexes.
14. Inspect SQL.
15. Apply only to development.
16. Run Prisma generate.
17. Add/run seed.

## Phase 2 — Bootstrap / Auth

18. Implement secure Super Admin bootstrap.
19. Implement Argon2 password helpers.
20. Implement Session token creation/hash/storage.
21. Implement login.
22. Implement `/api/auth/me`.
23. Implement logout.
24. Implement basic login page.
25. Implement failed login lock.
26. Implement forced password change.
27. Implement normal password change.
28. Implement Admin password reset.
29. Implement user disable/session revoke.

## Phase 3 — Authorization / Users

30. Implement effective permission resolution.
31. Implement `requirePermission`.
32. Enforce default deny.
33. Add last-Super-Admin protection.
34. Implement User Management.

## Phase 4 — App Shell

35. Dashboard layout/sidebar/header.
36. Permission-aware navigation.

## Phase 5 — Discovery Setup

37. Discovery Types.
38. Discovery Areas.
39. Area hierarchy validation.
40. GIS repository/helpers.

## Phase 6 — Discovery Core

41. Discovery CRUD.
42. Search/filter/pagination.
43. Discovery detail.
44. Image JSON handling.
45. Sources.

## Phase 7 — Workflow

46. Status transition service.
47. Status history.
48. Status UI.
49. Contact Logs.
50. Contact + status transaction.
51. Tasks.
52. Verification.
53. Ownership Claims.
54. Claim approval transaction.
55. Manual ONBOARDING/LISTED/BOOKABLE.
56. Internal Notes.

## Phase 8 — Audit / Recovery

57. Audit helper.
58. Soft-delete service.
59. 10-second UI Undo.
60. Deleted Items.
61. Restore conflict detection.
62. DeletionGroup.
63. Controlled cleanup.

## Phase 9 — Dashboard / Analytics

64. Initial dashboard.
65. Current pipeline metrics.
66. Historical funnel.
67. Contact/task/claim metrics.
68. Type/Area/Source analytics.
69. Staff analytics permission.

## Phase 10 — Import / Export

70. Inspect actual current data.
71. Build import mapping/preview.
72. Validate duplicates.
73. Coordinate import.
74. Image-value import strategy.
75. Commit import.
76. Export.

## Phase 11 — Custom Data

77. CustomTable.
78. CustomField.
79. CustomRecord.
80. Field validation engine.
81. Dynamic uniqueness.
82. CustomRelation.
83. CustomRelationValue.
84. Cardinality validation.
85. Custom soft deletion/recovery.

## Phase 12 — Hardening

86. Security review.
87. CSRF/origin protection verification.
88. Auth/RBAC tests.
89. Status workflow tests.
90. Deletion/recovery tests.
91. Custom data tests.
92. Performance review.
93. Responsive/accessibility review.
94. End-to-end critical flow tests.

## Initial Custom Field Types

Core implementation can begin with:

- TEXT
- LONG_TEXT
- INTEGER
- DECIMAL
- BOOLEAN
- DATE
- DATETIME
- PHONE
- EMAIL
- URL
- SELECT
- MULTI_SELECT

Add these when required by approved UI/usage:

- GEO_POINT
- RELATION
- JSON

## Historical First Codex Task Prompt

This section records the original Task 1 instruction. It has been completed
and is not a current instruction to defer migrations or feature work.

Initialize project, dependencies, source-of-truth, schema, then:

```bash
npx prisma format
npx prisma validate
npm run lint
npm run build
```

Do not apply migrations or build feature pages.

Report and stop.

## Original Task 1 Stop Conditions (Historical)

Stop when:

- Prisma validation fails
- schema compatibility requires redesign
- a migration appears destructive
- requirements conflict
- source data contradicts assumptions
- implementation would require main NepTrails integration

## Completed follow-up — Managed Trail Routes (October 14, 2026)

- Discovery → Trail Routes catalogue, create/edit/activation with Area permissions.
- Multiple managed route connections in property forms/list/detail; route filtering.
- Stable route names and IDs used by Marketing coverage and Area × Route reporting.
- Additive, data-preserving migration; no fake route seeds or main NepTrails access.

Route geometry/boundary editing, inferred assignments and seasonal datasets remain
outside this follow-up. See reference/managed-trail-routes-20261014.md for validation.
