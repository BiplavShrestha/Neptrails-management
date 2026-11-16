# ROLES_PERMISSIONS.md

## Permission Model

Authorization is server-side and default-deny.

Multiple active Roles combine permissions.

Inactive Roles grant nothing.

Shared stage question guides use `DISCOVERY_VIEW` for reads and additionally
`DISCOVERY_EDIT` for add/edit/delete. This is a global edit across all hotels in
the selected stage and is labeled in the UI. The deleting editor may Undo within
10 seconds; later restoration additionally requires `DELETED_ITEMS_RESTORE`
and must occur within 30 days. No new permission keys or role-name bypasses were
introduced. All guide mutations re-resolve the actor's active permissions inside
the transaction.

## Runtime Role Administration

`ROLE_MANAGE` controls Role list/detail, custom Role creation and metadata,
custom Role activation, Permission catalog viewing, and RolePermission
replacement. Role names are normalized to uppercase identifiers. No Permission
can be created, renamed, or deleted through the application, and there is no
Role hard-delete endpoint.

The eight seeded Roles are marked system-managed. Their names and metadata
cannot be changed through Role Administration. The `SUPER_ADMIN` Role cannot
be deactivated, renamed, or have its canonical permission assignment edited;
it retains every approved Permission. Other seeded Roles may have Permission
assignments changed by a Role administrator. The seed is additive: it does not
remove assignments, so a later seed run restores any seeded default that was
removed at runtime. Custom Roles and their assignments are not part of the seed.

Each RolePermission replacement re-resolves the acting User's current
`ROLE_MANAGE` permission inside a serializable transaction and writes an audit
summary of added and removed Permission keys. An authorized administrator may
remove their own future `ROLE_MANAGE`; that committed change applies on their
next request. Active Super Admin account protection remains under its existing
shared advisory lock and is not weakened by Role Administration.

## Permission Catalog

### Discovery
- DISCOVERY_VIEW
- DISCOVERY_CREATE
- DISCOVERY_EDIT
- DISCOVERY_DELETE
- DISCOVERY_RESTORE
- DISCOVERY_STATUS_CHANGE

### Types
- TYPE_VIEW
- TYPE_CREATE
- TYPE_EDIT
- TYPE_DISABLE

### Areas and Trail Routes
- AREA_VIEW
- AREA_CREATE
- AREA_EDIT
- AREA_DISABLE

### Sources
- SOURCE_VIEW
- SOURCE_CREATE
- SOURCE_EDIT

### Contacts
- CONTACT_VIEW
- CONTACT_CREATE
- CONTACT_EDIT
- CONTACT_DELETE

### Tasks
- TASK_VIEW
- TASK_CREATE
- TASK_EDIT
- TASK_ASSIGN
- TASK_COMPLETE
- TASK_CANCEL
- TASK_DELETE

### Verification
- VERIFICATION_VIEW
- VERIFICATION_CREATE
- VERIFICATION_EDIT

### Claims
- CLAIM_VIEW
- CLAIM_CREATE
- CLAIM_APPROVE
- CLAIM_REJECT

### Internal Notes
- DISCOVERY_INTERNAL_NOTE_VIEW
- DISCOVERY_INTERNAL_NOTE_CREATE
- DISCOVERY_INTERNAL_NOTE_EDIT
- DISCOVERY_INTERNAL_NOTE_DELETE

### Users
- USER_VIEW
- USER_CREATE
- USER_EDIT
- USER_DISABLE
- USER_PASSWORD_RESET

### Roles
- ROLE_MANAGE

### Custom Tables
- CUSTOM_TABLE_VIEW
- CUSTOM_TABLE_CREATE
- CUSTOM_TABLE_EDIT
- CUSTOM_TABLE_DELETE

### Custom Fields
- CUSTOM_FIELD_VIEW
- CUSTOM_FIELD_CREATE
- CUSTOM_FIELD_EDIT
- CUSTOM_FIELD_DELETE

### Custom Records
- CUSTOM_RECORD_VIEW
- CUSTOM_RECORD_CREATE
- CUSTOM_RECORD_EDIT
- CUSTOM_RECORD_DELETE

### Custom Relations
- CUSTOM_RELATION_VIEW
- CUSTOM_RELATION_CREATE
- CUSTOM_RELATION_EDIT
- CUSTOM_RELATION_DELETE

### Recovery
- DELETED_ITEMS_VIEW
- DELETED_ITEMS_RESTORE

### Data
- IMPORT_DATA
- EXPORT_DATA

### Analytics
- ANALYTICS_VIEW
- ANALYTICS_STAFF_VIEW

### Audit
- AUDIT_VIEW

## Default Roles

### SUPER_ADMIN
All permissions, including ROLE_MANAGE.

### ADMIN
Broad administration, including User management, Audit, Deleted Items, Custom Data, Discovery/Sales operations.

Does **not** receive ROLE_MANAGE by default.

### DISCOVERY_MANAGER
- Discovery view/create/edit/status
- Type/Area view
- Source view/create/edit
- Contact view/create
- Task view/create/edit/assign/complete/cancel
- Verification view/create/edit
- Claim view/create
- Internal Note view/create/edit
- Import/Export
- Analytics + staff analytics

### DISCOVERY_STAFF
- Discovery view/create/edit
- Type/Area view
- Source view/create
- Contact view
- Task view/create/complete
- Verification view/create
- Internal Note view/create

### SALES_MANAGER
- Discovery view/edit/status
- Type/Area view
- Contact view/create/edit
- Task view/create/edit/assign/complete/cancel
- Claim view/create/approve/reject
- Internal Note view/create/edit
- Export
- Analytics + staff analytics

### SALES_STAFF
- Discovery view/status
- Type/Area view
- Contact view/create
- Task view/create/complete
- Claim view/create
- Internal Note view/create

### DATA_MANAGER
- Discovery view
- Type/Area view
- all Custom Table/Field/Record/Relation permissions
- Deleted Items view/restore
- Import/Export
- Analytics

### VIEWER
- Discovery view
- Type view
- Area view
- Source view
- Analytics view

## Marketing workspace

Marketing navigation/page/API require ANALYTICS_VIEW; there is no role-name
bypass and no new permission or seeded-role grant. DISCOVERY_VIEW gates property
insights; CONTACT_VIEW, TASK_VIEW and SOURCE_VIEW additionally gate their own
data and derived recommendations. No staff-level analytics are exposed. Provider
consent, field edits, Contact Logs and Tasks retain their existing workflows;
Marketing adds no write endpoint or external-data disclosure.

## Contact Deletion

`CONTACT_DELETE` exists in the catalog but is intentionally not granted to ordinary default roles.

Contact Logs are historical and should normally be preserved.

## Super Admin Protection

The application must prevent removing/disabling/demoting the last active SUPER_ADMIN.

The check must be concurrency-safe.

## Call Review Permissions

Reuse the existing catalog: DISCOVERY_VIEW + CONTACT_VIEW to read recordings,
transcripts, extractions and review receipts. CONTACT_CREATE additionally permits
upload, manual transcript revisions and extraction import. DISCOVERY_EDIT is also
required for confirmed field application and revert. EXPORT_DATA gates audio
download and the combined transcript-copy control. DELETED_ITEMS_RESTORE permits
recovery for 30 days after the original reviewer's 10-second Undo window.
No seeded permissions or Role assignments are changed by this feature.
Sending a recording to Groq additionally requires EXPORT_DATA and per-request
external-processing confirmation. Human-reviewed draft acceptance uses
CONTACT_CREATE; viewers may read drafts but cannot cause external disclosure.
Sending saved text for extraction has the same CONTACT_CREATE + EXPORT_DATA and
fresh external-consent requirement. No additional role grants are introduced.
Applying suggestions still needs DISCOVERY_EDIT; extraction alone cannot edit fields.

Recording deletion additionally requires CONTACT_DELETE, plus DISCOVERY_VIEW and
CONTACT_VIEW. No role grants change. The original deleter may Undo their own single
recording for 10 seconds with those permissions still active; this narrow exception
does not restore groups, Contact Logs, or another user's deletion. Later recovery
requires DELETED_ITEMS_RESTORE within 30 days. Deleted Items browsing still requires
DELETED_ITEMS_VIEW. Contact Logs remain append-oriented and unchanged.

Trail Route administration shares AREA_VIEW/CREATE/EDIT/DISABLE. Assigning catalogue
routes to a property requires DISCOVERY_CREATE/EDIT; safe assignment choices are
available under existing Discovery access, like Type/Area choices. No permission
or role seed changes. Each mutation rechecks current permissions transactionally.
