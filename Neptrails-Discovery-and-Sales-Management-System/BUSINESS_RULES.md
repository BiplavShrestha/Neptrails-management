# BUSINESS_RULES.md

# Neptrails Discovery and Sales Management System

## Standalone

- All operational data is stored in this system.
- No current main NepTrails integration.
- LISTED/BOOKABLE are internal manual statuses.

## Discovery

- Preserve legacy/source fields.
- `finalpointFid` is not assumed unique.
- System `fid` is unique, automatic, immutable through application mutations, and
  retained through soft deletion/restoration. Supplied source FIDs do not override it.
- Onboarding likelihood is manually set from 1 (Very low) to 5 (Very high), or
  cleared to Not assessed. It never advances workflow status automatically.
- Type is a relation.
- Area is a hierarchical relation.
- There is one current status.
- Status changes use a dedicated service.
- The active success path moves directly from DISCOVERED to CONTACTED. VERIFIED
  and PUBLISHED are legacy values retained for existing records/history; new
  transitions cannot enter them.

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
- Image previews require `DISCOVERY_VIEW` and an active, non-deleted Discovery.
  Local originals are private; only bounded previews are served by the application.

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

## Property phone directory

Each active Discovery has Owner Primary/Secondary, Hotel Primary/Secondary and two
Other/unassigned contacts. Number, Info and explicit messaging apps are maintained
with Discovery edit permission. Legacy slots retain their keys/data and are never
assumed to be Owner/Hotel. Source phone remains preserved in the Other 1 fallback.
The old third/fourth keys are retained for saved data, prior reviews and Undo, but
are retired as empty UI rows and new candidate/alternative-number destinations.
`ownerContactName` is separate contact identity, not approved ownership. The list's
Detail heading retains the original `name` contents.
Directory changes are audited and concurrency checked. They do not imply an
actual contact attempt, ownership, a status transition, or Ever Contacted.

## Call recording review

Recording deletion is recoverable, never immediate erasure. It hides the audio
and conversation together while retaining their history. It does not undo approved
Discovery field changes. An in-flight external transcription cannot be recalled,
but its pending output is invalidated even if the recording is restored.

Audio, full transcript revisions and manual AI extractions are separate private
call records. Import only creates suggestions. Same values produce no Discovery
write; empty fields and conflicts require explicit choices and final confirmation.
Missing AI information never clears existing values. Only approved name/address/
business-details, owner contact name and grouped directory fields can be applied.
Status, ownership, likelihood, task and other protected suggestions remain findings
for existing workflows. Source phone and FIDs are never altered by call review.
Application is transactional, version-checked, audited and idempotent per extraction.
Immediate reviewer Undo lasts 10 seconds; authorized recovery lasts 30 days and
stops after later Discovery edits. Transcript and review history survive Undo.
Full scope and limits: reference/contact-call-review-20261013.md.

Groq transcription is opt-in and Free Plan only. The account owner must verify
the plan; an API request cannot force free billing or detect a later upgrade.
Never enable a paid fallback or auto-retry. Sending audio additionally requires
EXPORT_DATA and an explicit per-request external-processing confirmation. Store
the provider output as a draft; only a human-reviewed transcript revision can
enter extraction. Existing confirmation/Undo and protected workflows stay intact.

User-initiated Groq extraction sends only the latest saved transcript and fixed
instructions/schema, never the existing CRM snapshot. Fresh external-processing
consent and EXPORT_DATA are mandatory. Exact evidence, verbatim proposed values,
allowed fields and shape are checked server-side. Only explicitly identified owner
names become ownerContactName proposals; ambiguous personal names stay findings.
Phone candidates have no destination until staff chooses one. Same number/data is
a no-op; missing attributes never clear saved values. Different saved numbers must
be preserved in their slots: use an empty destination or organize the directory
separately. Duplicate numbers and overlapping proposals are blocked. All additions
and replacements still require final confirmation and support batch Undo.
If automatic AI output uses an old phone-field key, a grounded number is converted
to an UNKNOWN-role candidate without trusting the guessed slot. Missing or short
phone numbers are never invented or repaired. Explicitly stated short test numbers
are still reviewable; they are not certified as valid phone numbers.
Durable attempts, quota stops and stale-result checks preserve prior work; recording
or Discovery deletion cancels pending extraction even after immediate restore.
