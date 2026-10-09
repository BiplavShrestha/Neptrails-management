# Neptrails Discovery and Sales Management System

## Overview

Neptrails Discovery and Sales Management System is a standalone internal application for managing tourism-property discovery, verification, sales follow-up, manual ownership conversion, onboarding, and internal listing/bookable workflow.

It is **not part of the main NepTrails application** and currently has **no integration** with the main NepTrails platform.

## Core Stack

- Next.js App Router
- TypeScript
- Tailwind CSS
- PostgreSQL
- PostGIS
- Prisma ORM
- Zod
- React Hook Form
- Argon2id
- Server-side database sessions
- Role Based Access Control

## Standalone Rule

This application owns its own:

- codebase
- authentication
- users
- roles and permissions
- PostgreSQL/PostGIS database
- Prisma schema
- API
- Discovery data
- Sales data
- workflow data
- analytics

Do not add:

- `NEPTRAILS_API_URL`
- `NEPTRAILS_API_KEY`
- main NepTrails database access
- Owner/Listing/Booking dependencies from the main platform
- synchronization jobs

Any future integration requires a separately approved design.

## Discovery Data

Preserve these current Discovery fields:

- `finalpoint_fid`
- Name
- Property Name
- Type
- Phone
- Address
- Details
- Location Coordinate
- Photos
- Discovery Listing Images
- Information Images

Additional structured data includes:

- DiscoveryType
- DiscoveryArea
- one current `Discovery.status`
- ownerName
- ownerPhone
- Sources
- Contact Logs
- Tasks
- Status History
- Verification
- Ownership Claims
- Internal Notes
- Audit data
- deletion/recovery metadata

## Statuses

There is exactly one current Discovery status:

- DISCOVERED
- VERIFIED
- PUBLISHED
- CONTACTED
- FOLLOW_UP
- INTERESTED
- OWNERSHIP_REQUESTED
- OWNERSHIP_TAKEN
- ONBOARDING
- LISTED
- BOOKABLE
- NOT_INTERESTED
- UNREACHABLE
- REMOVAL_REQUESTED
- REMOVED
- INVALID
- DUPLICATE

`LISTED` and `BOOKABLE` are manual internal workflow states.

## Authentication

Internal staff authentication uses:

- Email + Password
- Argon2id
- server-side `Session`
- HttpOnly cookie
- no public registration

The first Super Admin is created through a secure CLI bootstrap.

## Roles

Initial roles:

- SUPER_ADMIN
- ADMIN
- DISCOVERY_MANAGER
- DISCOVERY_STAFF
- SALES_MANAGER
- SALES_STAFF
- DATA_MANAGER
- VIEWER

Permissions are enforced server-side with default deny.
Role administration is available at `/app/admin/roles` to Users with
`ROLE_MANAGE`. It can create and deactivate custom Roles, edit custom Role
metadata, and assign existing catalog Permissions. System Role names are
reserved; seeded Role metadata is system-managed. The canonical `SUPER_ADMIN`
Permission assignment is immutable in the application. Role changes are
re-read from the database on subsequent requests. The seed adds missing default
RolePermission rows without deleting runtime assignments; a later seed run can
restore a removed seeded default.

## Local Setup

Prerequisites: Node.js 24, npm, and Docker Compose.

```bash
cp .env.example .env
# Set a unique local POSTGRES_PASSWORD and matching DATABASE_URL/DIRECT_URL.
docker compose up -d database
npm install
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
npm run bootstrap-admin
npm run dev
```

The bootstrap prompts for the first administrator; no default credentials are
provided. Do not run migrations or the seed against a production database as a
local setup step. Run checks with `npm test`, `npm run lint`, and
`npm run build`. The safe recovery inspection command is
`npm run purge-deleted -- --dry-run`; actual purge is not available.

## Custom Data

Core models remain real Prisma/PostgreSQL tables.

Admin-created custom datasets use:

- CustomTable
- CustomField
- CustomRecord
- CustomRelation
- CustomRelationValue

Custom row data uses JSONB.

No runtime arbitrary `CREATE TABLE`, `ALTER TABLE`, or `DROP TABLE`.

The Data Management screen creates `CustomTable` metadata, stable `CustomField` keys,
JSONB-backed `CustomRecord` rows, and logical `CustomRelationValue` links. Changing
a Field label or future entry rules does not rewrite existing JSON. A deleted Field
key remains reserved until its recovery lifecycle ends. Records and links use the
central Deleted Items, 10-second Undo, and 30-day restore workflow. Parent deletion
requires its active children and links to be removed first; restore preflights
parent and relation conflicts. Record search uses approved searchable text Fields;
exact-value filtering uses only Fields marked filterable and validates the value
against the Field's type before querying.

CSV import accepts at most 2 MB, 1,000 rows, 50 columns, and 10,000 characters per
cell. Staff map CSV headers to active Field keys, preview validation without writes,
then explicitly confirm within 15 minutes. Confirmation rechecks the file, mapping,
permissions, Fields, and unique values inside one serializable transaction; either
all rows and a bounded audit summary commit or none do. Export streams active
Records using visible, non-deleted Field keys as headers and escapes spreadsheet
formula prefixes. It excludes deleted Fields, deleted Records, and hidden data.

## Sales handover (development data)

The reviewed 261-row Sales handover was imported once into the dedicated local
`neptrails_discovery` development database. `scripts/import-sales-handover.ts`
supports `--dry-run` and `--apply` with `--source /absolute/path/to/Sales/Discovery_finalpoint_list.md`.
It accepts only the reviewed file checksum and local development database target;
running it again against the imported rows stops on existing source references.
The import creates Discoveries, source provenance, and audit entries in one
transaction. It does not seed Types, create Areas, infer contact/status events, or
change the schema. It maps unambiguous source Type values to existing Types and
leaves ambiguous values unassigned. The 19 iPhone Notes Details and one payment
related Details cell were withheld from general Discovery Details. The source
document remains the reference for those original cells.

The three Discovery image JSON fields contain `Photos/...` paths relative to the
Sales folder; image files were not copied into the application or made publicly
accessible. The current Discovery UI displays these references as JSON. Keeping
the source `Sales` folder available is necessary to resolve the files later.

## Deletion & Recovery

Supported deletions use soft deletion.

- immediate server-side soft delete
- approximately 10-second UI Undo
- 30-day administrative recovery window
- Deleted Items UI
- grouped deletion/restoration where needed
- controlled permanent cleanup after expiry
- no early hard-delete action

`REMOVED` is a business status and is not the same as database deletion.

## Source-of-Truth Files

- AGENTS.md
- PRODUCT.md
- REQUIREMENTS.md
- USER_FLOWS.md
- DATABASE.md
- API.md
- UI.md
- ROLES_PERMISSIONS.md
- BUSINESS_RULES.md
- STATUS_WORKFLOW.md
- ANALYTICS.md
- TASKS.md
- AUTH.md
- IMPLEMENTATION.md
- .env.example
- prisma/schema.prisma
- prisma/seed.ts
- reference/discovery-sales-original.md
