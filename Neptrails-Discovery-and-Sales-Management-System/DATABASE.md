# DATABASE.md

## Task 1 workflow schema (2026-11-01)

The current workflow is defined in [STATUS_WORKFLOW.md](STATUS_WORKFLOW.md).
`Discovery.status` remains authoritative; three new enum values join `DISCOVERED`.
Legacy enum values remain for unchanged histories and pending/excluded records.
`REJECTED` is a fifth current status. The workflow trigger accepts it on new
status writes while preserving all historical rows. It is outside active phase counts.
`ContactLog.behaviourStatus` remains nullable only to preserve historical data;
new Contact Logs and edits do not write it. The existing `outcome` column is unchanged.
`DiscoveryWorkflowMigration` keeps the original classification and review state.
`DiscoveryWorkflowMigrationDecision` keeps immutable automatic/manual decisions,
versions, previous/new states, reviewer identity snapshot, full reason and time.
Its version uniqueness and Discovery lifecycle lock serialize corrections.
No source identifiers, geography, Contact Logs or old history are rewritten.
The SQL guard rejects new legacy statuses; read-only historical values are retained.
The schema and data migrations are separate so enum additions commit before use.


# Neptrails Discovery and Sales Management System

## Database

Standalone PostgreSQL database with PostGIS.

No connection to the main NepTrails database.

## Main Domains

### Authentication / RBAC

- User
- Session
- Role
- Permission
- UserRole
- RolePermission

### Discovery / Sales

- Discovery
- DiscoveryType
- DiscoveryArea
- DiscoverySource
- ContactLog
- DiscoveryTask
- DiscoveryStatusHistory
- DiscoveryStageGuide
- DiscoveryVerification
- DiscoveryClaim
- DiscoveryNote

### Audit / Recovery

- AuditLog
- DeletionGroup
- DeletionRecord

### Custom Data

- CustomTable
- CustomField
- CustomRecord
- CustomRelation
- CustomRelationValue

## Shared Stage Guide Storage

`DiscoveryStageGuide` stores one row per existing `DiscoveryStatus`, containing a
JSON question list, a version and an updated timestamp. Stable question IDs and
deletion metadata preserve ordering and recoverability. This is shared workflow
metadata, not a hotel answer store or a dynamic Custom Table. Reads use authored
defaults until the first edit. Removed questions remain stored after their recovery
window; no physical purge is implemented for this metadata. The additive migration
`20261014150000_discovery_stage_guides` changes no existing records or GIS indexes.

## User

Required security fields include:

- passwordHash
- isActive
- mustChangePassword
- failedLoginAttempts
- lockedUntil
- passwordChangedAt
- lastLoginAt

Email is normalized before lookup/storage.

## Session

The browser holds a high-entropy raw session token.

The database stores only `tokenHash`.

Important fields:

- userId
- tokenHash
- createdAt
- expiresAt
- lastSeenAt
- revokedAt
- ipAddress
- userAgent

## Discovery

Preserve:

- finalpoint_fid
- sourceDiscoveryId
- name
- propertyName
- phone
- address
- details
- locationCoordinate
- photos
- discoveryListingImages
- informationImages

Relations:

- type
- area
- sources
- contactLogs
- tasks
- statusHistory
- verifications
- claims
- notes

Manual owner fields:

- ownerName
- ownerPhone

`finalpointFid` is nullable String and not unique until real source data is inspected.

`sourceDiscoveryId` is a nullable, non-unique UUID copied from the reviewed
Discovery ID column in the cleaned field CSV. It is read-only source metadata.
It never replaces the internal UUID `Discovery.id`, system `fid`, or
`finalpointFid`; repeated values intentionally relate multiple source rows.

`fid` is the required unique, positive system identifier. A PostgreSQL sequence
allocates it for every new Discovery, including imports with a supplied source
FID. The October 12, 2026 migration preserved usable original numeric FIDs and
allocated numbers above their maximum for remaining rows. Deleted rows retain
their FID. Sequence gaps are expected after rolled-back inserts; numbers are
never intentionally reused. `finalpointFid` remains original source metadata.

`onboardingLikelihood` is nullable integer 1–5 (Very low, Low, Medium, High,
Very high), enforced by API/service validation and a database CHECK constraint.
Null means not assessed. This manual assessment is independent of workflow status
and is not a calculated conversion percentage.

`phoneContacts` is nullable JSONB with ownerPrimary/ownerSecondary,
hotelPrimary/hotelSecondary and the stable legacy primary/secondary/third/fourth
keys, now displayed as Other/unassigned 1–4. Each has number and info strings,
nullable whatsapp/viber booleans (null = unconfirmed), and an otherApps string.
Reads add missing new slots/app attributes without writing or assigning roles.
NULL uses source phone in Other 1; a saved empty directory stays empty. Unsupported
stored shapes block saving rather than silently erase data. Existing review
receipts keep their legacy keys and restore the exact previous JSON on Undo.

Migration 20261014180000_owner_contact_name adds nullable `ownerContactName` TEXT.
It is a normal contact-identity field, separate from protected ownerName/ownerPhone
and their ownership workflow. There is no data backfill, role inference or status
change. The main table displays this field as Owner name.

Managed Trail Routes use `DiscoveryTrailRoute` (UUID, normalized unique nameKey,
name, unique slug, description, active state and timestamps) and
`DiscoveryTrailRouteAssignment` (composite primary key: discoveryId + trailRouteId).
Both foreign keys use Restrict. A property has up to 20 route connections, separate
from its direct Area. Routes have no geometry, inferred Area or external IDs.

Migration `20261014210000_managed_trail_routes` adds these tables and backfills only
actual saved labels, including soft-deleted parents, deduplicated by normalized
case-insensitive name. The old `Discovery.trailRoutes` TEXT[] remains unchanged as
legacy source data; it is no longer writable through the application. Current
list/detail names are projected from linked catalogue rows, so renames take effect
without rewriting properties. No source data, FID, status or PostGIS index changes.
Migration `20261014220000_trail_route_uuid_compatibility` converts only nonstandard
legacy backfill UUIDs to valid UUIDs; foreign-key update cascade preserves links.
It is a no-op when the catalogue is empty or IDs already pass standard validation.

Catalogue deactivation preserves all links. A new assignment must refer to an
active existing route; an inactive route already linked may be retained or removed.
Catalogue names use Unicode NFC, trimmed/collapsed whitespace, max 120 characters;
nameKey enforces case-insensitive uniqueness. Slugs are unique, max 200 characters.

## Geography

- Discovery.locationCoordinate: geography(Point,4326)
- DiscoveryArea.location: geography(Point,4326)
- DiscoveryArea.boundary: geometry(MultiPolygon,4326)

PostGIS extension and GIST indexes are migration SQL responsibilities.

Because Prisma may expose these as `Unsupported(...)`, GIS read/write operations may require safe parameterized raw SQL.

## ContactLog

Historical/append-oriented.

Keep:

- contactedAt
- contactMode
- contactNumber (the exact number used for this attempt, optional)
- contactNumberKey (server-generated comparison key; not client-editable)
- attemptState
- outcome
- purpose
- details
- optional statusHistory link

Migration `20261101090000_contact_attempt_phone_tracking` adds the two nullable
number fields and comparison indexes without guessing or backfilling historical
logs. Existing append-oriented records remain unchanged.

## Tasks

Statuses:

- PENDING
- COMPLETED
- CANCELLED

Overdue is derived, not stored.

## Status History

Append-only business history.

`previousStatus` may be null for imported baseline.

## Claims

Manual/internal claim review.

No OTP or external Owner model.

## Soft Deletion

Supported models use:

- deletedAt
- deletedById
- purgeAfter

Actual row remains in its original table during recovery.

`DeletionRecord` is a recovery index/metadata record, not a full copy.

Multiple delete/restore cycles may produce multiple DeletionRecord rows.

## Custom Data

CustomRecord.data is JSONB.

CustomField metadata determines validation.

No runtime arbitrary schema DDL.

Dynamic uniqueness is service-enforced.

Relations are stored in CustomRelation/CustomRelationValue.

## Transactions

Required for:

- status + status history
- contact + optional status
- claim approval
- grouped deletion
- grouped restore
- important import batches
- Super Admin safety operations

## Migration Rules

Before migration:

```bash
npx prisma format
npx prisma validate
```

Create migration for inspection before applying.

Initial SQL must include:

```sql
CREATE EXTENSION IF NOT EXISTS postgis;
```

Add GIST indexes for:

- Discovery.locationCoordinate
- DiscoveryArea.location
- DiscoveryArea.boundary

Never reset production data to fix schema problems.

## Seed

Seed only:

- Permissions
- Roles
- RolePermission defaults
- Discovery Types

Do not seed:

- default admin
- default password
- fake Discoveries
- fake Areas
- main NepTrails data

First Super Admin is created separately through CLI bootstrap.

## Private call review — October 13, 2026

ContactCall stores private audio metadata, consent confirmation and Discovery/User
relations. ContactCallTranscript stores immutable manually supplied revisions.
ContactCallExtraction stores server-validated extraction JSON linked to a specific
transcript. ContactCallChangeSet stores a unique review per extraction, decisions,
old/new values, phone-directory snapshot, reviewer, Undo/recovery deadlines and
revert attribution. These are Prisma business tables; no generic Media table.
Additive migration: 20261013120000_contact_call_review. Details and preservation
checks: reference/contact-call-review-20261013.md.

ContactCallTranscription adds durable Groq request IDs, model/language, base
transcript version, PROCESSING/SUCCEEDED/FAILED state, lease, sanitized failure,
retry deadline and the original draft. A unique optional acceptedTranscriptId
records the human-reviewed revision. Migration 20261013150000_groq_call_transcription
only creates that table, two indexes and restrictive foreign keys; no backfill
or modification of existing business records.

Migration 20261014090000_contact_call_recoverable_deletion adds nullable deletedAt,
deletedById and purgeAfter to ContactCall, with a deletion index and nullable User
foreign key. Central DeletionRecord stores its recovery/audit lifecycle. No audio,
transcript, extraction or change-set rows are removed. Child history is hidden
through the deleted parent call; restoring the call exposes the same identities.

Migration 20261014120000_groq_call_extraction adds ContactCallExtractionRequest,
linking a durable request UUID to its saved transcript, creator, fixed model,
status/lease/cooldown and optional uniquely linked validated extraction. Three
indexes and three restrictive foreign keys; no updates/backfills or deletions of
existing records. Prompt version and consent attestation are recorded in metadata-only
audit events; transcripts and proposed values are not copied into audit logs.
