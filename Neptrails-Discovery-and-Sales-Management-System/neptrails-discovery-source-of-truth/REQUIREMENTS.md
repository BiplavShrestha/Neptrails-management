# REQUIREMENTS.md

# Neptrails Discovery and Sales Management System

## Architecture

- SYS-001: The system shall be a standalone application.
- SYS-002: The system shall use its own PostgreSQL/PostGIS database.
- SYS-003: The system shall not connect to the main NepTrails platform in the current scope.
- SYS-004: The system shall not require main NepTrails Owner, Listing, Booking, or authentication models.

## Authentication

- AUTH-001: Users authenticate with email and password.
- AUTH-002: Passwords shall be hashed with Argon2id.
- AUTH-003: The system shall use server-side sessions.
- AUTH-004: Raw session tokens shall not be stored in the database.
- AUTH-005: Session cookies shall be HttpOnly.
- AUTH-006: Production session cookies shall use Secure.
- AUTH-007: SameSite shall initially be Lax.
- AUTH-008: Initial session lifetime shall be 8 hours.
- AUTH-009: Five failed login attempts shall cause a 15-minute temporary lock.
- AUTH-010: Invalid login response shall be generic.
- AUTH-011: Public registration shall not exist.
- AUTH-012: Admin-created users shall initially change their temporary password.
- AUTH-013: First Super Admin shall be created through secure CLI bootstrap.

## RBAC

- RBAC-001: Authorization shall be enforced server-side.
- RBAC-002: Default policy is deny unless explicitly permitted.
- RBAC-003: Users may have multiple Roles.
- RBAC-004: Effective permissions are the union of active Roles.
- RBAC-005: Inactive Roles grant no permissions.
- RBAC-006: At least one active SUPER_ADMIN must always remain.

## Users

- USER-001: Authorized users may view users.
- USER-002: Authorized users may create users.
- USER-003: Authorized users may edit permitted user details.
- USER-004: Authorized users may enable/disable users.
- USER-005: Authorized users may reset another user's password.

## Discovery

- DISC-001: Preserve current Discovery source fields.
- DISC-002: `finalpointFid` shall be nullable string and not unique until source inspection.
- DISC-003: Discovery shall have one current status.
- DISC-004: Discovery shall support optional Type.
- DISC-005: Discovery shall support optional Area.
- DISC-006: Discovery shall support manual ownerName/ownerPhone.
- DISC-007: Generic edit shall not silently modify status.

## Types

- TYPE-001: DiscoveryType shall be separately managed.
- TYPE-002: Type deletion while in use shall be restricted; deactivation preferred.

## Areas

- AREA-001: DiscoveryArea shall support hierarchy.
- AREA-002: Self-parenting shall be prevented.
- AREA-003: Hierarchy cycles shall be prevented.
- AREA-004: Areas shall support optional location/boundary geometry.
- AREA-005: Deactivation is preferred while in use.

## GIS

- GIS-001: PostgreSQL PostGIS shall be enabled.
- GIS-002: Discovery location uses geography(Point,4326).
- GIS-003: Area location uses geography(Point,4326).
- GIS-004: Area boundary uses geometry(MultiPolygon,4326).
- GIS-005: Spatial indexes shall be added in migration SQL.

## Images

- IMG-001: `photos` remains on Discovery.
- IMG-002: `discoveryListingImages` remains on Discovery.
- IMG-003: `informationImages` remains on Discovery.
- IMG-004: No separate Media table in current scope.

## Workflow

- STATUS-001: Use exactly one current Discovery status.
- STATUS-002: Status changes shall use a dedicated service.
- STATUS-003: Every status change shall create history.
- STATUS-004: LISTED and BOOKABLE are manual internal states.
- STATUS-005: REMOVED business status is distinct from soft deletion.

## Sources

- SOURCE-001: A Discovery may have multiple Sources.
- SOURCE-002: Source may include type, URL, external reference, collected date, and notes.

## Contacts

- CONTACT-001: Contact Logs shall store contactedAt.
- CONTACT-002: Contact mode shall be tracked.
- CONTACT-003: Attempt state and outcome shall remain distinct.
- CONTACT-004: Contact + status change shall be transactional.
- CONTACT-005: Contact history shall normally be preserved.

## Tasks

- TASK-001: Tasks support PENDING, COMPLETED, CANCELLED.
- TASK-002: Overdue shall be computed from status + dueAt.
- TASK-003: Tasks support assignment and completion notes.
- TASK-004: Supported task deletion shall use recovery rules.

## Verification

- VERIFY-001: Verification shall use DiscoveryVerification records.
- VERIFY-002: Results are VERIFIED, FAILED, NEEDS_REVIEW.

## Ownership Claims

- CLAIM-001: Ownership claims are internal/manual.
- CLAIM-002: No OTP is required.
- CLAIM-003: Claims support approve/reject/cancel.
- CLAIM-004: Claim approval may update owner fields and status transactionally.

## Notes

- NOTE-001: Internal Notes shall be separately permissioned.
- NOTE-002: Notes shall not be merged into Discovery.details.

## Deletion & Recovery

- DELETE-001: Supported deletion shall soft-delete immediately.
- DELETE-002: UI shall offer about 10 seconds of Undo.
- DELETE-003: Recovery window shall be 30 days.
- DELETE-004: Deleted Items shall be available to authorized users.
- DELETE-005: No early hard-delete action in current scope.
- DELETE-006: Group deletion/restoration shall use DeletionGroup where required.
- DELETE-007: Restore shall detect conflicts.

## Audit

- AUDIT-001: Important changes shall be auditable.
- AUDIT-002: Passwords, hashes, raw session tokens, and temporary passwords shall never be audited.

## Custom Data

- CUSTOM-001: CustomTable shall be metadata, not physical runtime DDL.
- CUSTOM-002: CustomRecord.data shall use JSONB.
- CUSTOM-003: CustomField.key is stable.
- CUSTOM-004: CustomField.label may be edited.
- CUSTOM-005: Unknown record keys shall be rejected.
- CUSTOM-006: Required/type/select/default validation is server-side.
- CUSTOM-007: Dynamic uniqueness is enforced by service logic.
- CUSTOM-008: Relations are stored only in CustomRelation/CustomRelationValue.
- CUSTOM-009: Relation cardinality is enforced transactionally.
- CUSTOM-010: Soft-deleted field values remain in JSON during recovery.

## Import / Export

- IMPORT-001: Import shall support preview before commit.
- IMPORT-002: Existing source formats shall be inspected first.
- EXPORT-001: Export shall require explicit permission.

## Analytics

- ANALYTICS-001: Use real system data only.
- ANALYTICS-002: Current pipeline uses Discovery.status.
- ANALYTICS-003: Historical funnel uses DiscoveryStatusHistory.
- ANALYTICS-004: Staff analytics requires ANALYTICS_STAFF_VIEW.
- ANALYTICS-005: Do not claim main NepTrails bookings/revenue/traffic.

## Security / Reliability

- SEC-001: State-changing cookie-auth requests require CSRF/origin protection.
- SEC-002: Raw SQL shall be parameterized.
- SEC-003: Search/filter/sort inputs shall be whitelisted.
- REL-001: Multi-write business operations shall use transactions.
- REL-002: Production data shall never be reset to solve migration issues.
