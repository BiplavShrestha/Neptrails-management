# DATABASE.md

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
- attemptState
- outcome
- purpose
- details
- optional statusHistory link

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
