# IMPLEMENTATION.md

# Neptrails Discovery and Sales Management System

## Purpose

Implementation guidance for the approved standalone system.

## Stack

- Next.js App Router
- TypeScript
- Tailwind CSS
- PostgreSQL
- PostGIS
- Prisma
- Zod
- React Hook Form
- Argon2id
- lucide-react

## Suggested Structure

```text
src/
  app/
    (auth)/
    (dashboard)/
    api/
  components/
  lib/
    auth/
    db/
    permissions/
    validation/
    deletion/
    audit/
  server/
    discovery/
    contacts/
    tasks/
    verification/
    ownership/
    users/
    roles/
    deletion/
    analytics/
    imports/
    exports/
    data-management/
  types/
prisma/
reference/
scripts/
```

## Environment

Use `.env.example`.

Do not add main NepTrails integration variables.

## Prisma Workflow

1. add approved schema
2. `npx prisma format`
3. `npx prisma validate`
4. create migration with `--create-only`
5. inspect SQL
6. add PostGIS extension
7. add GIST indexes
8. apply only to development
9. generate client
10. seed stable data

If Prisma version requires datasource syntax changes, adapt only connection/config syntax without changing approved model semantics.

## PostGIS

Use safe parameterized raw SQL/repository helpers where Prisma `Unsupported(...)` fields require it.

Never interpolate untrusted values.

## Authentication Architecture

Centralize:

- password hashing/verifying
- session creation/lookup/revoke
- current user resolution
- lockout constants
- permission resolution

Use secure random opaque session token.

Store only token hash.

## API Layering

Preferred flow:

Route Handler
→ authenticate
→ authorize
→ validate with Zod
→ service
→ repository/Prisma
→ response

Business rules belong in service layer, not React components.

## Status Service

Centralize allowed transition map.

On status change:

- validate current status
- validate target
- require reason when needed
- update Discovery
- create StatusHistory
- create AuditLog
- commit transaction

## Contact + Status

When contact action also changes status, do all writes transactionally.

## Claims

Approval can update claim, owner fields, status history, and audit in one transaction.

Reject stale/incompatible approvals.

## Deletion Service

Centralize:

- softDelete
- restore
- conflict check
- DeletionRecord
- DeletionGroup
- purgeExpired

Deletion is immediate server-side.

The 10-second Undo is a UI opportunity to call restore, not a delay before database deletion.

## Custom Data

Implement after core MVP.

CustomTable/Field are metadata.

CustomRecord stores JSONB.

Dynamic field validation is server-side.

Relations use relation tables only.

## Search

Server-side pagination and whitelisted filters/sorts.

## Import

Never import blindly.

Inspect actual source fields and data shapes first.

Preview/validate before commit.

## Audit

Use centralized audit helper.

Never log secrets.

## Analytics

Use shared metric definitions so dashboard and analytics pages do not calculate the same metric differently.

## Security

- Argon2id
- secure session tokens
- hashed tokens in DB
- HttpOnly cookies
- Secure in production
- SameSite=Lax
- CSRF/origin protection
- login abuse protection
- parameterized raw SQL
- default-deny RBAC
- no secret logging
- security headers: nosniff, strict-origin referrer policy, frame denial, and disabled camera/microphone/geolocation

## Role Administration

Role and Permission mutations use the existing Role, Permission,
RolePermission, and UserRole models. Role management is protected by
`ROLE_MANAGE`, rechecked inside serializable transactions, and audited. The
canonical `SUPER_ADMIN` Permission assignment is system-managed. Effective
permissions are queried through the current database-backed Session on each
request; there is no long-lived permission cache.

## Testing

Prioritize:

- authentication
- lockout
- disabled users
- session expiry/revoke
- forced password change
- permission deny/allow
- last Super Admin
- Discovery CRUD
- status transitions/history
- contact+status transaction
- tasks/overdue
- claim approval rollback
- soft delete/restore/conflicts
- custom record validation
- relation cardinality

## Deployment

- use reviewed migrations
- use `prisma migrate deploy` in deployment
- never reset production
- back up before risky migrations
- use server-side scheduler for expired cleanup
- exact hosting/provider details remain implementation choices unless separately approved

## Code Quality

- strict TypeScript
- avoid unnecessary `any`
- server components by default where practical
- client components only when interactive behavior requires them
- reusable service logic
- no duplication of permission/business rules

## Completion

After each task report:

- files changed
- commands/checks
- tests
- migrations
- assumptions
- issues
- next small task
