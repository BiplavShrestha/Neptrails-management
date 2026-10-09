# API.md

# Neptrails Discovery and Sales Management System

## General

Base path: `/api`

All protected endpoints require:

1. authentication
2. active User
3. forced-password-change rules where applicable
4. server-side permission check
5. Zod validation
6. service-layer business rules

Use ISO 8601 dates in API payloads.

## Authentication

- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `POST /api/auth/change-password`

## Users

- `GET /api/users`
- `POST /api/users`
- `GET /api/users/:id`
- `PATCH /api/users/:id`
- `PUT /api/users/:id/roles`
- `POST /api/users/:id/disable`
- `POST /api/users/:id/enable`
- `POST /api/users/:id/reset-password`
- `GET /api/users/roles` for active assignable Role options

## Roles / Permissions

- `GET /api/roles`
- `POST /api/roles`
- `GET /api/roles/:id`
- `PATCH /api/roles/:id`
- `GET /api/permissions`
- `PUT /api/roles/:id/permissions`

All Role and Permission catalog endpoints require `ROLE_MANAGE`; mutations
also require same-origin validation. Custom Roles can be created, edited, and
activated/deactivated. There is no Role DELETE endpoint. Seeded Role names and
the canonical `SUPER_ADMIN` assignment are protected. Permission assignment
accepts existing Permission IDs only.

ADMIN does not receive ROLE_MANAGE by default.

## Discoveries

- `GET /api/discoveries`
- `POST /api/discoveries`
- `GET /api/discoveries/:id`
- `PATCH /api/discoveries/:id`
- `DELETE /api/discoveries/:id`

Dedicated status endpoint:

- `POST /api/discoveries/:id/status`

Generic PATCH must not mutate:

- status
- deletedAt
- deletedById
- purgeAfter

## Types

- list
- create
- edit
- activate/deactivate

## Areas

- list
- tree
- create
- edit
- activate/deactivate

Cycle validation is server-side.

## Sources

Discovery-scoped source CRUD.

## Contacts

Discovery-scoped Contact Logs.

A contact endpoint may accept an optional approved status transition; if used, contact + status history + audit are transactional.

## Tasks

Discovery-scoped task operations:

- create
- edit
- assign
- complete
- cancel
- supported soft-delete/restore

## Verification

Discovery-scoped verification history.

## Claims

- create claim
- review claim
- approve
- reject
- cancel where permitted

Approval may transactionally update owner fields/status.

## Notes

Internal Notes require dedicated internal-note permissions.

## Deleted Items

- list recoverable items
- restore entity
- restore group where applicable

Cleanup is server-controlled and not a normal user hard-delete endpoint.

## Dashboard / Analytics

Expose only factual metrics.

Staff-specific endpoints require `ANALYTICS_STAFF_VIEW`.

## Custom Data

APIs for:

- CustomTable
- CustomField
- CustomRecord
- CustomRelation
- CustomRelationValue

Server validates CustomRecord against active field metadata.

## Import

Preferred flow:

1. upload/parse
2. column mapping
3. preview
4. validation
5. duplicate review
6. confirmation
7. transactional/batched commit
8. results

## Export

Requires `EXPORT_DATA`.

## Error Shape

Use predictable codes, e.g.:

- VALIDATION_ERROR
- INVALID_CREDENTIALS
- NOT_AUTHENTICATED
- NOT_AUTHORIZED
- EMAIL_ALREADY_EXISTS
- ROLE_NOT_AVAILABLE
- USER_NOT_FOUND
- LAST_ACTIVE_SUPER_ADMIN
- SELF_ADMINISTRATION_NOT_ALLOWED
- NOT_FOUND
- STATUS_TRANSITION_NOT_ALLOWED
- AREA_HIERARCHY_CYCLE
- RESTORE_CONFLICT
- RECOVERY_EXPIRED
- CUSTOM_RECORD_VALIDATION_ERROR
- RELATION_CONFLICT

Do not expose raw Prisma/PostgreSQL errors to users.

## Security

Cookie-authenticated state-changing requests require CSRF/origin protection.

Raw SQL must be parameterized.

Search/filter/sort fields are whitelisted.
