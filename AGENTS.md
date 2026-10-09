# AGENTS.md

## Project

**Neptrails Discovery and Sales Management System**

## Mandatory Rules

1. This is a completely standalone application.
2. Do not connect to or modify the main NepTrails application.
3. Do not add NepTrails API URLs, API keys, Owner IDs, Listing IDs, Booking synchronization, or shared authentication.
4. Read the relevant source-of-truth files before implementation.
5. Preserve current Discovery source data.
6. `finalpointFid` remains `String?` and is not unique until real data is inspected.
7. `Discovery.typeId` points to `DiscoveryType`.
8. `Discovery.areaId` points to hierarchical `DiscoveryArea`.
9. Prevent Area self-parenting and cycles.
10. PostgreSQL + PostGIS is required.
11. Use parameterized SQL for GIS where Prisma `Unsupported(...)` fields require it.
12. Do not silently add duplicate lat/lng columns.
13. There is one current `Discovery.status`.
14. Generic Discovery update endpoints must not change status.
15. Status changes must create `DiscoveryStatusHistory`.
16. Ownership is manual; no OTP.
17. `LISTED` and `BOOKABLE` are manual internal workflow states.
18. Contact logs are append-oriented and should normally be preserved.
19. Task overdue state is computed, not stored as an enum.
20. Verification uses `DiscoveryVerification`.
21. Do not create a separate Media model.
22. Authentication is email/password + Argon2id + server-side sessions.
23. No public signup, social login, magic link, or main NepTrails auth in MVP.
24. Server authorization is default-deny.
25. Always preserve at least one active SUPER_ADMIN.
26. Core tables are Prisma tables; custom datasets use metadata + JSONB.
27. Dynamic record validation is server-authoritative.
28. CustomField `key` is stable; `label` can change.
29. Actual custom links live in CustomRelation/CustomRelationValue.
30. Supported deletion uses soft-delete + 10-second Undo + 30-day recovery.
31. No early hard delete.
32. Group restore should preflight conflicts and be transactional where practical.
33. Never log passwords, password hashes, raw session tokens, or temporary passwords.
34. Run `npx prisma format` and `npx prisma validate` before migrations.
35. Inspect migration SQL before applying.
36. Do not reset production data.
37. Use transactions for multi-write business operations.
38. Search/filter/sort inputs must be whitelisted.
39. Analytics must use real data only.
40. Stop and report when approved requirements conflict or a change would require architectural redesign.

## Completion Report

After each task report:

- files created
- files modified
- commands run
- checks/tests
- Prisma results where relevant
- assumptions
- warnings
- next recommended small task

Do not claim a check passed unless it actually ran.
