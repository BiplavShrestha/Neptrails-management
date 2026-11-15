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
