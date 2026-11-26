# Neptrails Discovery and Sales Management System

Recording rows now offer confirmed **Delete recording**, 10-second Undo and
30-day recovery through Deleted Items. Audio/history remain stored for recovery;
existing contact data is not reverted. See
[recording deletion](reference/call-recording-deletion-20261014.md) for checks and limits.

Call info now includes private recordings, full transcript revisions, manual
AI-result import, confirmed field updates and conflict-aware Undo. Optional
[Groq Free Plan transcription](reference/groq-free-transcription-20261013.md)
creates a draft for human confirmation; extraction remains manual. See
[call review implementation](reference/contact-call-review-20261013.md) for usage,
permissions, tests, storage and the exact supported scope.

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
test -f .env || cp .env.example .env
# If you just created .env, replace CHANGE_ME with one unique local password.
# Keep POSTGRES_PASSWORD, DATABASE_URL, and DIRECT_URL in sync.
docker compose up -d database
npm install
npx prisma generate
npx prisma migrate deploy
npx prisma db seed
npm run bootstrap-admin
npm run dev
```

Keep `.env` private; it is ignored by Git. The app-root `.env.example` is a
credential-free template for new local installs. Vercel Production does not read
your local `.env`: set its values in the Vercel project's Environment Variables
settings. Production `DATABASE_URL` and `DIRECT_URL` must point to the Supabase
project, not local PostgreSQL. Do not copy `NODE_ENV=development` into Vercel.
`npm run build` generates Prisma Client before the Next.js build, including on
Vercel when its default Build Command is used.

The bootstrap prompts for the first administrator; no default credentials are
provided. Do not run migrations or the seed against a production database as a
local setup step. Run checks with `npm test`, `npm run lint`, and
`npm run build`. The safe recovery inspection command is
`npm run purge-deleted -- --dry-run`; actual purge is not available.

## Hosting Preparation

The selected hosting target is Vercel for the app, Supabase Postgres/PostGIS for
the database, and private Cloudflare R2 buckets for photos and call recordings.
Local storage remains available for development. The user has created Vercel and
Supabase projects; the database and existing private media have not yet been
migrated. See the [deployment guide](reference/vercel-supabase-deployment-20261115.md)
for R2 setup, reviewed data restore, media copy, and launch checks. Keep R2 access
keys server-side as individual Vercel environment variables, never in Git or a
hosted `.env` file. Supabase Storage buckets are not needed for this design.
Area detection has a protected cron route, but no Vercel Cron schedule is
configured for the current Hobby Preview. Queued automatic area suggestions and
retries will wait until a supported scheduler is configured; manual area
assignment remains available. The local polling worker remains available for
development. A production schedule needs a plan that supports its cadence and
commercial use.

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

## Discovery sheet sources

Discovery accepts both GIS sheets and website listing sheets. Keep the origin on each profile under Sources. The earlier GIS handover uses its original source labels and Source FID. For a website sheet, record the source type as `WEBSITE` and map the sheet’s Listing ID to the profile’s Discovery ID (`sourceDiscoveryId`). PostgreSQL generates the internal profile UUID and system FID.

The November 20 website export used private gallery copies of the linked images. Each gallery entry retains the source URL alongside its private image reference. When a website listing and an earlier GIS profile share a name or phone, review the identity before merging. For this batch, the exclusions and follow-up wording came from the import request.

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

The 583 images have been copied without modification into private, Git-ignored
`storage/sales/Photos`. The existing three image JSON fields still contain their
original `Photos/...` references. Authenticated Discovery detail pages show matching
image galleries; previews require `DISCOVERY_VIEW` and are unavailable
when the Discovery is deleted. Originals are never placed in `public/`.

To provision the same private images on another local checkout:

```bash
node --import tsx scripts/copy-sales-images.ts --source /absolute/path/to/Sales/Discovery_finalpoint_list.md --dry-run
node --import tsx scripts/copy-sales-images.ts --source /absolute/path/to/Sales/Discovery_finalpoint_list.md --apply
```

The copy verifies checksums and refuses conflicting destination files. The runtime
defaults to `storage/sales`; `DISCOVERY_IMAGE_ROOT` may point to a private directory
containing `Photos/`. Back up this directory separately from PostgreSQL. JPG/PNG
originals up to 64 MB are supported (the handover includes one 48 MB PNG). Sharp,
already used by Next.js and now a direct dependency, generates bounded WebP
previews without EXIF. Unknown legacy JSON remains preserved but is not rendered
as arbitrary remote URLs.

The October 12, 2026 additive migration adds a unique generated system FID and
nullable manual onboarding likelihood (1–5). Existing usable numeric FIDs are
retained; new records always receive a new number even with a supplied Source FID.
Search defaults to exact system FID for numbers; select Phone for phone searches.
Likelihood starts as Not assessed and is editable from the list or Discovery form.
After migrating and generating Prisma Client, restart the local dev server.

`node --import tsx scripts/test-discovery-fid-migration.ts` is an optional Docker
integration check. It creates a randomly named isolated test schema in the
dedicated database, tests the migration and concurrent allocation, then removes
only that test schema. It does not insert records into the application tables.

## Property Call info

The Discovery list has a Call info column for each property and no image column.
Open Call info to maintain Primary, Secondary, Third and Fourth numbers in the
Contact numbers section, each
with Info (for example owner, reception or WhatsApp). The original phone remains
visible as Source phone and prefills Primary until the directory is first saved.
Changes require DISCOVERY_EDIT; viewing requires DISCOVERY_VIEW. Another editor’s
newer save triggers a conflict message instead of being overwritten.

The October 13, 2026 additive migration adds nullable Discovery.phoneContacts.
Run the normal migrate-deploy/generate steps and restart the app. Existing data
is preserved; no seed or contact-history backfill is needed.

## Automatic call-information extraction

After reviewing and saving a transcript, open Extracted information, confirm
permission to send the saved text to Groq, and click **Extract information**.
Uses the existing server-side GROQ_API_KEY and GROQ_FREE_PLAN_CONFIRMED=true;
keep the account on Free Plan. The same flag is an attestation, not billing enforcement.
Review suggestions and explicitly confirm chosen changes. Existing values are never
automatically replaced. Explicit owner contact names can be reviewed for the Owner
name column. Choose where each extracted number belongs: Owner/Hotel primary or
secondary, or Other/unassigned. Review Info, WhatsApp, Viber and other apps before
confirming. Same values are unchanged; missing attributes never clear data. A
different saved number stays protected: choose an empty slot or organize the
directory separately. The original source phone is preserved. Advanced manual
JSON import is still available, including for transcripts above 12,000 UTF-8 bytes.
No paid fallback, silent truncation, automatic retries or background extraction.
Apply migrations, generate Prisma client and restart after this upgrade.

Existing transcripts can use **Extract again with contact mapping**, with fresh
external-processing consent. Previous results and applied changes stay in history.
The old Name heading is now Detail, preserving its contents. Owner name is a
separate contact field, not approval of ownership. See
reference/grouped-contact-extraction-20261014.md.
Details: [extraction report](reference/groq-information-extraction-20261014.md).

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
