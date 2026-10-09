# UI.md

# Neptrails Discovery and Sales Management System

## Role Administration

`/app/admin/roles` is visible only to Users with `ROLE_MANAGE`. It lists
database Roles and safe assignment counts, supports custom Role create/edit/
activation, and groups the existing Permission catalog into checkbox sets.
Seeded Role metadata is system-managed. The canonical `SUPER_ADMIN`
Permission assignment is read-only. The page provides save confirmation and
summarizes added and removed Permissions; all controls have server-side guards.

## Main Navigation

Permission-aware application navigation:

- Dashboard
- Discovery
- Sales
- Data Management
- Analytics
- Admin

## Authentication

### Login

Fields:

- Email
- Password

States:

- loading
- generic invalid credentials
- temporary lock
- disabled account
- forced password change

### Change Password

Used for:

- initial temporary password
- normal authenticated password change

## Dashboard

Show factual operational summaries only.

Possible initial cards:

- Total Discoveries
- Ever Contacted / clearly named contact metric
- Follow-Ups Due
- Interested
- Ownership Taken
- Listed
- Bookable

Avoid ambiguous metric labels.

## Discovery List

Features:

- search
- pagination
- Type filter
- Area filter
- Status filter
- sort
- permission-aware actions

## Discovery Detail

Sections/tabs may include:

- Overview
- Location
- Images
- Sources
- Contact Logs
- Tasks
- Verification
- Ownership
- Status History
- Internal Notes
- Audit reference where appropriate

## Discovery Forms

Preserve current source fields.

Status is not edited through the generic form.

## Status Change Dialog

Show:

- current status
- allowed next statuses
- reason field when required/recommended
- confirmation

## Sales

Sales workspace should emphasize:

- Contacts
- Follow-Ups
- Interested
- Ownership Claims
- Onboarding
- Listed
- Bookable

Do not imply external main-platform synchronization.

## Tasks

Show:

- title
- assignee
- dueAt
- status
- overdue indicator computed from dueAt/status

## Ownership

Manual Claim UI.

No OTP UI.

## Areas

Support hierarchical browsing and editing.

Optional map/geographic views may be added once map provider/style is approved.

## Types

List/create/edit/activate/deactivate.

## Deleted Items

Show:

- entity
- deleted date
- deleted by
- purge/recovery deadline
- restore action
- group information where applicable

A delete action should show Undo for about 10 seconds.

## User Management

Admin UI for:

- Users
- active/inactive state
- Role assignments
- password reset
- last login

Never display password hashes or raw session tokens.

## Roles

Only users with ROLE_MANAGE can manage role/permission structure.

## Audit

Permission-controlled audit browser.

## Data Management

Custom Tables → Fields → Records → Relations.

Do not present it as a physical SQL table builder.

## Import / Export

Import must include preview and validation before commit.

## Analytics

Make definitions clear.

Current pipeline and historical funnel must not be mixed.

Staff performance analytics is permission-sensitive.

## Responsive / Accessibility

- keyboard accessible forms/dialogs
- clear labels
- proper focus management
- responsive tables/cards
- accessible error messaging
- no critical information conveyed only by color
