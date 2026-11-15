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
- DISC-008: A property may have multiple manually assigned catalogue Trail Routes,
  separate from Area. Preserve existing fields, validate on the server, require
  existing create/edit permissions, and audit route edits transactionally.
- DISC-009: Discovery list search/filter/sort/page state shall be URL-backed and
  restored when the user returns from Discovery detail or Call info.
- DISC-010: Authenticated users with DISCOVERY_VIEW shall have a global header
  search using the protected whitelisted Discovery list query, including the
  dedicated phone and source-ID search modes where applicable.
- DISC-011: Saving coordinates shall queue automatic Area assignment. Use the
  place names in the reverse-geocoded address even when the returned OSM object
  is a road or building. Normal assignment and updates to OSM-assigned Areas
  require no manual selection or approval. Preserve explicitly manual overrides.
  Never attach a road/building OSM identity to its parent locality.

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

- STATUS-REJECTED: Any current Discovery phase can move to Rejected through the
  authorized status workflow. A rejected Discovery may return to a current phase.
  Changes retain status history and audit entries. Dashboard Rejected counts are
  separate from active phase totals and link to matching records.

- CONTACT-001: Contact Logs shall store contactedAt.
- CONTACT-002: Contact mode shall be tracked.
- CONTACT-003: Attempt state and outcome shall remain distinct.
- CONTACT-004: Contact + status change shall be transactional.
- CONTACT-005: Contact history shall normally be preserved.
- CONTACT-006: A Contact Log may store the exact number used for that attempt;
  its comparison key is server-derived and not client-editable.
- CONTACT-007: `No Answer` is an attempt state and `Wrong Number` is an outcome.
  Dashboard attempt cards classify each active Discovery by its latest Contact
  Log (`contactedAt`, then `createdAt`, then stable `id` tie-break). A newer
  Contact Log supersedes older attempt states and outcomes for these cards;
  historical Contact Logs remain preserved. Unique known number keys are counted
  only among latest matching logs, and missing numbers are never inferred.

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

## Marketing — October 14, 2026

- MKT-001: Provide a Marketing entry under Workspace, requiring ANALYTICS_VIEW.
- MKT-002: Gate Discovery, Contact, Task and Source data by their existing view
  permissions on the server; hidden data is not zero and produces no recommendations.
- MKT-003: Reuse existing operational metric definitions and exclude soft-deleted parents.
- MKT-004: Distinguish current inventory, actual dated stage history and user assumptions.
- MKT-005: Risks/actions must show evidence and measurement criteria, without invented uplift.
- MKT-006: What-if planning is client-local arithmetic with validated bounds, unknown
  response rates by default, limited-history warnings, and no operational writes.
- MKT-007: An experiment worksheet is an explicitly unsaved draft, not a campaign or approval.
- MKT-008: No autonomous agents, campaign dispatch, external provider requests, or revenue
  attribution are implied by this initial workspace. Document the next data requirements.
- MKT-009: Areas and Trail Routes are primary Marketing dimensions, with current
  assignment coverage, route/Area breakdowns and an Area × Route comparison.
  Unknown assignments remain explicit; do not seed or infer geographic data.
- MKT-010: A multi-route property counts once per route. Overlapping route counts
  are not summed as unique audience size, demand, conversion, or market size.

## Security / Reliability

- SEC-001: State-changing cookie-auth requests require CSRF/origin protection.
- SEC-002: Raw SQL shall be parameterized.
- SEC-003: Search/filter/sort inputs shall be whitelisted.
- REL-001: Multi-write business operations shall use transactions.
- REL-002: Production data shall never be reset to solve migration issues.

## Manual Call Review — October 13, 2026

- CALL-001: Call info accepts private recordings with explicit consent confirmation.
- CALL-002: Full conversations are saved as separate immutable transcript revisions.
- CALL-003: Manual transcription/extraction remains available. User-initiated Groq
  transcription and text extraction are approved only with a server key and explicit administrator
  confirmation that its account remains on the Free Plan. No paid fallback,
  automatic retries, billing upgrades or other AI provider calls are permitted.
- CALL-004: Imported extraction JSON is server-validated and supported by transcript evidence.
- CALL-005: Same values do not update Discovery; all additions/replacements require review and confirmation.
- CALL-006: Missing AI values never clear data; source phone and FIDs are preserved.
- CALL-007: Apply is atomic, concurrency-checked and idempotent per extraction.
- CALL-008: Provide 10-second Undo and 30-day authorized recovery, rejecting newer edits and preserving history.
- CALL-009: Protected workflow suggestions stay findings and use existing business services.
- CALL-010: Audio/transcript access is permission-controlled and suppressed for deleted Discoveries.
- CALL-011: Groq requests require CONTACT_CREATE + EXPORT_DATA, current permissions,
  explicit external-processing consent, and audio <= 25,000,000 bytes. Persistent
  request IDs/leases prevent duplicate submissions. Quota failures stop processing.
- CALL-012: Groq output is a separate draft. Human confirmation creates a new
  transcript revision with original-output provenance; stale drafts cannot overwrite
  newer transcripts. Generation alone never changes Discovery or extracts facts.

First-slice field support and limits: reference/contact-call-review-20261013.md.

- CALL-013: Each recording offers permission-gated, explicitly confirmed deletion,
  central 10-second Undo and 30-day recovery. Deleted calls and their audio/history
  are unavailable until restored. No early hard delete or automatic file purge.
- CALL-014: Deletion preserves approved contact-field changes and audit history;
  pending transcription results cannot be saved after deletion, including after
  immediate Undo. No existing Contact Logs or source Discovery data are deleted.
- CALL-015: A user-initiated Extract information button sends only the latest saved
  transcript to Groq after explicit consent and CONTACT_CREATE + EXPORT_DATA checks.
  Validated suggestions feed the existing review; generation never applies changes.
- CALL-016: Automatic field proposals cover propertyName, address, details and
  explicitly identified ownerContactName with verbatim values/evidence. Phone
  candidates require human destination mapping to grouped contacts. Missing app
  attributes stay unknown/unchanged. Protected ownership never changes through
  extraction. Legacy manual imports and review receipts remain compatible.
- CALL-017: Durable requests prevent duplicate submissions; quota failures stop,
  corrections/deletions cancel pending output, and late results cannot replace a
  newer manual extraction. Initial automatic limit: 12,000 UTF-8 transcript bytes,
  5 requests/minute and 100/rolling day, no silent truncation or paid fallback.
- CALL-018: Authorized users may deliberately record microphone audio in the
  browser with pause/resume/stop, local preview and discard. Nothing uploads
  before the existing consent confirmation; supported file upload remains the
  fallback. Browser recording reuses the same private call storage and review
  workflow and does not add an external calling provider.

## Managed Trail Routes

- Reuse Area view/create/edit/disable permissions for geographic catalogue management.
- Stable shared route IDs connect to properties; rename propagation is automatic.
- Preserve original labels, existing inactive links and deleted-parent history.
- Catalogue names/slugs are unique; no runtime DDL, inferred routes or hard deletion.
