# USER_FLOWS.md

# Neptrails Discovery and Sales Management System

## Authentication

### Login

1. User enters email and password.
2. Email is normalized.
3. System checks active user and lock state.
4. Argon2id password is verified.
5. On success, failed attempts reset.
6. Session is created.
7. Raw token is placed in HttpOnly cookie.
8. User is redirected to the app.
9. If `mustChangePassword=true`, access is restricted until password change.

### Failed Login

1. Invalid login increments failure count safely.
2. At 5 failures, set 15-minute lock.
3. Return generic message: `Invalid email or password.`

### Logout

1. Revoke current Session.
2. Clear cookie.
3. Redirect to login.

### Admin User Creation

1. Authorized admin creates internal user.
2. Temporary password is set and hashed.
3. `mustChangePassword=true`.
4. Roles are assigned.
5. Audit event is written.

### Disable User

1. Authorized admin disables user.
2. Revoke active sessions.
3. Future authentication is denied.

### Admin Password Reset

1. Authorized admin sets temporary password.
2. Hash with Argon2id.
3. Revoke all sessions.
4. Force password change.
5. Audit action without recording secret.

## Discovery

### List / Search

1. Open Discovery list.
2. Search by approved text fields.
3. Filter by Type, Area, Status.
4. Use server pagination.
5. Open Discovery details.

### Create Discovery

1. Enter preserved core information.
2. Choose Type/Area if known.
3. Enter coordinates where available.
4. Store image fields in approved JSON shape.
5. New Discovery defaults to DISCOVERED.
6. Audit creation.

### Edit Discovery

1. Edit permitted fields.
2. Generic edit cannot change status.
3. Audit meaningful changes.

### Status Change

1. User chooses a permitted transition.
2. System validates permission and transition.
3. Reason is collected when required/recommended.
4. Update Discovery.status.
5. Create DiscoveryStatusHistory.
6. Create AuditLog.
7. Commit transaction.

## Contact

### Add Contact Log

1. Open Discovery.
2. Add date/time, mode, attempt state, outcome, purpose, details.
3. Optionally request a status transition.
4. If status changes, contact + status history + audit are committed in one transaction.

## Tasks

### Create Follow-Up Task

1. Open Discovery.
2. Create task.
3. Assign staff optionally.
4. Add dueAt.
5. Task starts PENDING.

### Complete Task

1. Add optional completion note.
2. status -> COMPLETED.
3. completedAt set.

### Overdue

No OVERDUE database status.
A task is overdue when `PENDING && dueAt < now`.

## Verification

1. Open Discovery.
2. Add verification type.
3. Select result: VERIFIED / FAILED / NEEDS_REVIEW.
4. Add notes.
5. Store historical event.

## Ownership Claim

1. Create manual claim.
2. Claim begins PENDING.
3. Authorized reviewer approves or rejects.
4. Approval may update ownerName/ownerPhone.
5. If appropriate, transition to OWNERSHIP_TAKEN.
6. Claim + Discovery + history + audit occur transactionally.

## Manual Onboarding / Listed / Bookable

Successful path:

OWNERSHIP_TAKEN → ONBOARDING → LISTED → BOOKABLE

No external synchronization occurs.

## Removal / Invalid / Duplicate

Use business statuses:

- REMOVAL_REQUESTED
- REMOVED
- INVALID
- DUPLICATE

These are not database soft-deletion.

## Soft Delete / Undo / Recovery

### Delete

1. Authorized user chooses Delete.
2. Record gets deletedAt/deletedById/purgeAfter.
3. DeletionRecord is created.
4. Record disappears from normal views.
5. UI shows Undo for about 10 seconds.

### Undo / Restore

1. User invokes restore.
2. System checks recovery status and conflicts.
3. Clear deletion fields.
4. Mark recovery metadata.
5. Audit restore.

### Deleted Items

Authorized users can recover eligible records for 30 days.

## Custom Data

### Create Custom Table

1. Authorized user defines name, slug, description.
2. Metadata record is created.
3. No physical runtime database table is created.

### Add Field

1. Define stable key.
2. Define label and type.
3. Configure required/unique/searchable/filterable.
4. Save metadata.

### Create Custom Record

1. Load field definitions.
2. Validate input.
3. Apply defaults.
4. Validate dynamic uniqueness.
5. Save JSONB.

### Custom Relation

1. Define source/target CustomTable.
2. Define relation type.
3. Link records using CustomRelationValue.
4. Validate table membership and cardinality.

## Import

Upload → map columns → preview → validate → duplicate review → confirm → commit → results.

## Export

1. User selects approved scope.
2. Server checks permission.
3. Export only permitted data.

## Analytics

1. User opens dashboard/analytics.
2. System computes real metrics from database.
3. Staff-specific metrics require dedicated permission.
