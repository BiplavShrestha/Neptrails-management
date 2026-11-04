# Discovery workflow — Task 1

Approved decision source: [List Requirements First](https://chatgpt.com/share/6ae6dbc9-a868-83e8-9b3d-33d16c560c2a), Task 1 review, followed by implementation authorization in Codex.
The 2026-11-03 follow-up adds Rejected as a current outcome and dashboard metric.

## Current workflow

There is one current `Discovery.status`. There is no parallel phase field.

| Stored value | Display |
| --- | --- |
| `DISCOVERED` | Discovery |
| `VERIFICATION_CONTACT` | Phase 1 — Verification & Contact |
| `OWNERSHIP_CLAIM` | Phase 2 — Ownership Claim |
| `MAKING_BOOKABLE` | Phase 3 — Making Bookable |
| `REJECTED` | Rejected |

Every current state can transition directly to every other current state, including
Rejected from any phase and reopening a rejected Discovery into a phase. Returning, skipping and
backward movement need no prerequisites. A reason is optional. Selecting the
current state is a successful no-op and does not add history or audit entries.
An actual change writes Discovery, DiscoveryStatusHistory and AuditLog atomically,
under the Discovery lifecycle lock, with authorization rechecked in the transaction.
Generic Discovery create/update bodies do not accept status changes.

## Independent activities

All activities remain optional and can be recorded regardless of current phase:

- Verification: existing `DiscoveryVerification` records.
- Contact and feedback: existing Contact Logs.
- Claim links, channel, guides/videos shared and follow-ups: Contact Log
  `purpose`, `contactMode`, `details`, and existing Tasks.
- Manual ownership confirmation: existing claim approval and owner fields.
  Its optional phase move now targets `OWNERSHIP_CLAIM`; approval is not required
  to enter or leave that phase.
- Listing, pricing, availability and booking discussions, setup follow-up and
  manual bookable confirmation: Contact Logs using Purpose/Details.

Making Bookable is a work phase, not confirmed bookability. No messaging,
WhatsApp, booking synchronization, main application authentication or other
external integration is introduced.

## Feedback and contact history

`outcome` remains the API and database field. Only its visible label changes to
Feedback. Its current suggestions, text handling, limits and validation are kept.
Attempt State is unchanged.

Behaviour Status has been removed from the active Contact Log form, history display,
and API. Previously stored values remain in the nullable database column and
historical audit records; editing a Contact Log does not erase them.

Shared question guides are optional prompts. Existing persisted guides are kept;
legacy guide rows remain readable and cannot be edited, except to restore a
previously deleted question within its existing recovery window. Current phases have their
own guides and continue to support the established deletion/Undo/recovery rules.

## Migration

Historical enum values and status history are retained unchanged.

| Original status | Treatment |
| --- | --- |
| DISCOVERED | Discovery (same stored status; no synthetic status change) |
| VERIFIED, CONTACTED | Verification & Contact |
| OWNERSHIP_REQUESTED, OWNERSHIP_TAKEN | Ownership Claim |
| BOOKABLE | Making Bookable; original BOOKABLE evidence retained |
| PUBLISHED, FOLLOW_UP, INTERESTED, ONBOARDING, LISTED, NOT_INTERESTED, UNREACHABLE, REMOVAL_REQUESTED | Pending administrator review; no inferred phase |
| REMOVED, INVALID, DUPLICATE | Excluded until explicitly restored |

Every pre-migration record has an immutable original-status snapshot in
`DiscoveryWorkflowMigration`. Automatic assignments and every later manual
assignment, correction or restoration are recorded in append-only
`DiscoveryWorkflowMigrationDecision` rows. The original INTERESTED/NOT_INTERESTED,
PUBLISHED/LISTED and BOOKABLE meanings remain available as historical facts;
the migration does not fabricate Contact Logs, verification or ownership claims.
Soft-deleted records keep their deletion metadata and are never reactivated by migration.

`/app/admin/migration-review` supports search, previous-status filter and pagination,
with pending, reviewed, automatic and excluded lists. Only active Admin and Super
Admin users may access its page or APIs. Decisions include reviewer ID/name,
timestamp, original status, previous/new state, optional full reason and version.
Corrections retain all earlier decisions. Excluded records require an explicit
restoration action. A stale version, current status or record timestamp is rejected.

Normal status endpoints cannot move pending/excluded records into active work.
Normal lists and global search include the four active phases plus Rejected, and
exclude soft-deleted records. Active dashboard/analytics/marketing scopes include
only the four active phases. The Rejected dashboard chip counts non-deleted
Discoveries currently in Rejected; those records are outside active phase totals.
The Rejected drilldown and Discovery views show the phase immediately before the
current rejection from the latest matching status-history entry. If that entry
is missing, they show that the previous phase is unavailable rather than
inferring one.
Historical transitions
remain historical events, including migration transitions; phase counts are not
conversion rates or evidence of approved ownership/bookability.

## Delivery and deployment

See [Task 1 deployment and implementation notes](reference/task1-workflow-20261101.md).
The previous workflow is archived in
[workflow-before-task1-20261101.md](reference/workflow-before-task1-20261101.md).
This specification supersedes historical status rules in older task notes.
