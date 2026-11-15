# TASKS.md

# Neptrails Discovery and Sales Management System

## Implementation Strategy

Build incrementally. Each task should be small enough to review before continuing.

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

## First Codex Task

Initialize project, dependencies, source-of-truth, schema, then:

```bash
npx prisma format
npx prisma validate
npm run lint
npm run build
```

Do not apply migrations or build feature pages.

Report and stop.

## Stop Conditions

Stop when:

- Prisma validation fails
- schema compatibility requires redesign
- a migration appears destructive
- requirements conflict
- source data contradicts assumptions
- implementation would require main NepTrails integration
