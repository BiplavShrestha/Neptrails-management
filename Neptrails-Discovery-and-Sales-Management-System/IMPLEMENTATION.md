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

Discovery numeric search matches the unique system FID exactly; Phone and Source
FID modes are explicit. PostgreSQL allocates new FIDs via a sequence and enforces
uniqueness. Source FIDs remain preserved separately. Manual onboarding likelihood
uses the existing Discovery edit transaction, permission check, and audit record.

## Private Discovery images

Keep the three existing image JSON fields. Resolve local references through a
Discovery-scoped authenticated image route, never by a client-supplied path.
Private originals live in `storage/sales` (or `DISCOVERY_IMAGE_ROOT`); the copy
script validates file checksums. JPG/PNG inputs have a 64 MB limit and output
dimensions are fixed at 320 or 1600 pixels. Sharp strips metadata for previews.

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

## Discovery phone directory — October 13, 2026

The list image column was removed; private detail galleries remain. Call info opens
a page whose Contact numbers section is a grouped eight-slot editor backed by
Discovery.phoneContacts JSONB. Old phone-contacts page links redirect to call-info;
the existing contact API stays unchanged. Source phone is preserved. The dedicated endpoint uses strict bounded validation, same-origin
protection, existing Discovery permissions, the lifecycle advisory lock, a
Serializable transaction and an expected-contact snapshot to prevent stale writes.
Audit and directory updates commit together. Phone searches include all slots.
No ContactLog, status, owner or analytics event is created by saving the directory.

The October 14 grouped-contact follow-up retains the four old keys as unassigned
contacts and adds Owner/Hotel primary/secondary slots with Info and explicit app
flags. ownerContactName is a separate nullable Prisma column, never protected
ownerName. Shared call contracts support optional contact candidates and explicit
contact:index review decisions; all generated field changes use the existing
atomic apply/Undo receipts. Old imports and raw JSON rollback stay compatible.
See reference/grouped-contact-extraction-20261014.md for verification and limits.

## Call recording review

Call info now includes private audio upload/playback, transcript revisions,
manual AI-result import, field comparison, transactional confirmation and Undo.
Use src/lib/contact-call-contract.ts for the shared strict contract and
src/server/calls for business rules, bounded input and private storage. The
Discovery lifecycle lock and Serializable transactions protect mutations. Core
call records are Prisma tables, with typed validation around JSON extraction
payloads. Optional user-initiated Groq Free Plan transcription uses native server
fetch and a durable Prisma attempt; no SDK dependency or background worker.
The shared transcription language contract permits only ne/en, always sent to
the provider; response language metadata must match if present. Legacy auto
attempts remain readable, but do not suppress a new explicit-language request.
No data migration or rewriting of old transcripts is needed for this restriction.
The provider call runs outside DB transactions; admission/completion use the
existing lifecycle lock and current authorization. Draft acceptance is atomic
with the transcript and audit. Global DB-backed 20/minute and 2,000/rolling-day
request caps supplement (not replace) Groq's account-wide audio quotas. The
key must remain on Free Plan; local configuration is an attestation, not proof.
See reference/groq-free-transcription-20261013.md for setup and limitations.
See reference/contact-call-review-20261013.md for permissions, supported fields,
rollbacks, storage requirements and verification results.

The browser recorder is a client-only MediaRecorder layer over the same private
upload endpoint and consent metadata. It accepts only server-supported Opus
WebM/Ogg output, never starts automatically, stops microphone tracks after use,
warns before abandoning unsaved audio, and leaves the file-upload fallback in
place. No external telephony or main NepTrails integration is added.

## Global Discovery search and outreach outcomes — November 1, 2026

The application header reuses the protected, whitelisted Discovery list query for
permission-gated global search. ContactLog now optionally records the exact number
used for an attempt and a server-derived normalized key. Dashboard No Answer and
Wrong Number cards classify each active Discovery by its latest Contact Log;
distinct known number keys are calculated from those latest matching logs.

Call recording deletion reuses the central recovery service and global Undo
banner. ContactCall shares its Discovery lifecycle lock with transcript/review
mutations. All read/write paths require an active call. Deletion cancels PROCESSING
transcription attempts transactionally; a late result cannot save even after an
immediate restore. Already-sent external audio cannot be recalled. Audio bytes and
completed history are retained, and applied Discovery changes are not reverted.
There is no hard-delete or automatic file-purge implementation.

Groq text extraction uses src/server/calls/groq-extraction.ts (fixed provider,
strict JSON, evidence/verbatim-value checks, safe field mapping) and extract-call.ts
(durable admission, current permissions, transcript version, quota and completion).
Provider I/O is outside transactions; completion atomically creates suggestions,
links the request and audits, without calling the apply service. Corrected transcripts
and recording/Discovery deletion invalidate pending extraction. New manual imports
take precedence over late AI output. ContactCallExtractionRequest is an additive
Prisma table, not a generic Media record. No Python service or SDK dependency.
See reference/groq-information-extraction-20261014.md for limits and verification.

## Code Quality

### Shared stage question guides — October 14, 2026

Discovery status UI now shows current status and the shared stage call guide.
History writes and the history API are preserved. `DiscoveryStageGuide` is global
workflow metadata with JSON questions, optimistic version checks, parameterized
per-stage transaction locking, current permission checks and atomic audits. Reads
do not write default questions; the first edit persists that stage. No answers or
hotel-specific question copies are stored. Recovery is in the guide's Deleted
questions list (10-second Undo / 30 days); physical guide-question purge is deferred.
No new dependencies, permission keys, seeds or runtime-generated tables.

### Current-stage guide defaults — October 15, 2026

Active guide defaults cover the 15 current statuses with five prompts each.
Legacy VERIFIED/PUBLISHED values remain valid for existing Discovery records but
have no active guide: reads return an empty non-editable result and writes are
rejected. Previously persisted legacy guide rows, if any, are left untouched.

The question header also provides a read-only browser across current stages,
using the existing guide endpoint and saved guide content. Change Status loads a
previousTransition from the latest matching history row. Explicit returns carry
previousHistoryId, require a reason, and revalidate the row and target inside the
existing lifecycle lock before the atomic status/history/audit write. No schema
change; the regular transition map and linked Contact Log/claim paths are retained.

### Guidelines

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

## Managed Trail Routes follow-up — completed October 14, 2026

Shared catalogue, audited CRUD/activation, Area-based RBAC, stable many-to-many
Discovery assignments, list filter/drill-down and Marketing integration delivered.
Additive migration preserves legacy labels and all existing Discovery columns.
Backfill/renames/inactive connections/permissions covered by isolated PostgreSQL
integration; catalogue tests run via `npm run test:trail-routes` and `npm test`.
