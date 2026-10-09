# BUSINESS_RULES.md

# Neptrails Discovery and Sales Management System

## Standalone

- All operational data is stored in this system.
- No current main NepTrails integration.
- LISTED/BOOKABLE are internal manual statuses.

## Discovery

- Preserve legacy/source fields.
- `finalpointFid` is not assumed unique.
- Type is a relation.
- Area is a hierarchical relation.
- There is one current status.
- Status changes use a dedicated service.

## Ownership

- Ownership is manually recorded.
- No OTP.
- No external Owner lookup.
- ownerName/ownerPhone are internal fields.
- Claim approval can update owner fields/status only when current workflow context allows it.

## Contact

- Contact Log is historical.
- Attempt state and outcome are distinct.
- Contact + status transition is transactional.
- Do not casually delete Contact Logs.

## Tasks

- PENDING / COMPLETED / CANCELLED.
- Overdue is computed.
- Completing a task sets completedAt.

## Verification

- Verification is event/history based.
- Do not replace with booleans on Discovery.

## Sources

- A Discovery may have many Sources.
- Source types are operational data, not hardwired to only social platforms.

## Notes

- Internal Notes are permission-controlled.
- Keep Notes distinct from Discovery.details.

## Images

- Existing three image fields stay on Discovery.
- No separate Media model in current scope.

## Removal

`REMOVAL_REQUESTED` and `REMOVED` are business workflow states.

They do not mean the database row is soft-deleted.

## Authentication

- Email stored normalized.
- Argon2id.
- No public signup.
- 5 failed attempts -> 15-minute lock.
- disabled User loses active sessions.
- reset password revokes sessions and forces change.

## Authorization

- server-side
- default deny
- multiple roles union
- inactive roles ignored
- last active Super Admin must remain

## Custom Data

- CustomTable is metadata.
- CustomRecord is JSONB.
- Unknown keys are rejected.
- Validation uses active CustomFields.
- Relations live only in relation models.
- Relation cardinality is enforced in service logic.

## Deletion

- soft delete immediately
- about 10 seconds Undo
- 30-day admin recovery
- no early hard delete
- conflict-aware restore
- grouped operations use DeletionGroup where appropriate

## Audit

Never audit secrets.

## Analytics

Only real metrics.

Do not fabricate visibility increase, bookings, revenue, or traffic.

## GIS

Use PostGIS and parameterized queries.

## Transactions

Use transactions for any business action whose writes must succeed or fail together.
