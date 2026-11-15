# API.md

## Task 1 workflow API (2026-11-01)

This section and [STATUS_WORKFLOW.md](STATUS_WORKFLOW.md) supersede older status
transition descriptions below. Status mutation and Contact-with-status accept
`DISCOVERED`, `VERIFICATION_CONTACT`, `OWNERSHIP_CLAIM`, `MAKING_BOOKABLE`,
and `REJECTED`. Rejected is reachable from any phase and can return to any phase.
Reasons are optional; unchanged status returns
`history: null` and writes no history. Legacy history remains readable.
Contact create/edit no longer accept `behaviourStatus`; existing stored values are
preserved. `outcome` remains the Feedback field.
Claim approval retains its existing request key `transitionToOwnershipTaken` for
compatibility; when selected, its target is now `OWNERSHIP_CLAIM`.

Migration Review is restricted to active Admin/Super Admin roles on every page/API:

- `GET /api/discoveries/migration-review`: `state` (PENDING/REVIEWED/AUTOMATIC/EXCLUDED),
  optional `search`, `originalStatus`, `page`; 20 records per page.
- `GET /api/discoveries/migration-review/:id`: original classification, current
  Discovery, decision history and status history; contacts additionally require CONTACT_VIEW.
- `POST /api/discoveries/migration-review/:id`: `action` (assign/correct/restore),
  `status`, `expectedVersion`, `expectedStatus`, `expectedUpdatedAt`, optional `reason`.
  Same-origin, strict validation, active role recheck, lifecycle lock and atomic audit.
  Stale decisions return 409; corrections never overwrite earlier decisions.

Dashboard summary now exposes `discovery`, `verificationContact`, `ownershipClaim`,
`makingBookable`, and `rejected`, each with a matching drilldown key. Rejected
records are excluded from active phase counts. All current scopes exclude pending
reviews, excluded records and soft-deleted rows.


# Neptrails Discovery and Sales Management System

## Shared Stage Question Guides

- `GET /api/discovery-stage-guides/:status` requires `DISCOVERY_VIEW` and returns
  the stage, guide version, active questions, edit capability and recoverable
  questions visible to editors. It never creates data.
- `POST /api/discovery-stage-guides/:status` requires same-origin protection,
  `DISCOVERY_VIEW` and `DISCOVERY_EDIT`. Body: `expectedVersion` and `action`
  (`add`, `edit`, `delete`, `restore`), `id` for existing questions, and `text` for
  add/edit. Unknown fields are rejected. Limits: 16 KiB body, 1,000 characters
  per question, 50 active questions per stage. No hotel IDs or answers are accepted.
- Current workflow stages are accepted for guide reads and writes. Legacy
  status values remain accepted for historical reads: GET returns any preserved
  guide as non-editable (or an empty guide when absent), and POST accepts only
  recovery of previously deleted questions. Other legacy edits fail with `VALIDATION_ERROR`. A parameterized transaction
  advisory lock serializes each stage; stale versions return `STAGE_GUIDE_CHANGED`
  (409). Guide mutation and `DISCOVERY_STAGE_QUESTION_ADDED/UPDATED/DELETED/RESTORED`
  audit are atomic. Current active permissions are rechecked inside the transaction.
- Deletion retains question data. The deleting editor can Undo within 10 seconds;
  other/later restoration requires `DELETED_ITEMS_RESTORE` within 30 days. Recovery
  is available inside the stage guide; no hard-delete or purge endpoint is provided.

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
- Create/PATCH accepts optional `trailRouteIds: string[]` (max 20 UUIDs, deduplicated).
  IDs must refer to existing routes; new inactive assignments are rejected. Empty
  array clears links; omission preserves them. The retired `trailRoutes` write key
  is rejected. List/detail return current names in `trailRoutes` plus safe linked
  objects in `assignedTrailRoutes`; assignment options include `trailRoutes`.
  `GET /api/discoveries?trailRouteId=<uuid>` filters by the stable route connection.
  Discovery create/edit permissions, transaction/audit and status rules remain.
- `GET /api/discoveries/:id/images/:collection/:index?size=thumb|preview`
- `DELETE /api/discoveries/:id`

Dedicated status endpoint:

- `POST /api/discoveries/:id/status`
- `GET /api/discoveries/:id/status-options` returns currentStatus,
  allowedTransitions and nullable previousTransition (`status`, `reasonRequired`,
  `historyId`). A previous transition is offered only for the latest matching
  history entry whose previous status is active.
- POST accepts optional `previousHistoryId` (UUID) alongside `status` and `reason`
  for an explicit return. This requires a reason and matching latest history and
  target under the Discovery lock; stale returns give `STATUS_HISTORY_CHANGED`
  (409). Returns use the same status permission, transaction, history and audit
  write as regular changes. No history is deleted. Regular transitions and Contact
  Log status options keep their existing map.

Generic PATCH must not mutate:

- fid (automatically generated on POST)
- status
- deletedAt
- deletedById
- purgeAfter

Discovery list/detail return the system `fid`, nullable `onboardingLikelihood`,
and nullable read-only `sourceDiscoveryId`. The source Discovery ID is not the
internal `Discovery.id`, is not unique, and is rejected by generic create/update
request schemas.
Creation always generates a new FID even when `finalpointFid` is supplied.
POST/PATCH accept `onboardingLikelihood` as integer 1–5 or null; changes require
the existing Discovery create/edit permissions and are audited.

List `searchMode` is `auto` (default), `fid`, `phone`, `text`, or `sourceFid`.
Auto treats digits as an exact system FID; phone substring searching requires
Phone or All text fields mode. Source FID mode matches original IDs exactly.
The list also supports `onboardingLikelihood` 1–5 as a filter and `fid` or
`onboardingLikelihood` as sort keys. Null likelihood sorts last.

Image collections are `photos`, `discoveryListingImages`, or `informationImages`;
index is 0–99. The image route resolves only the referenced record's approved
local JPG/PNG paths, checks `DISCOVERY_VIEW`, rejects deleted Discoveries and
path/symlink escapes, and returns private, no-store WebP previews without EXIF.
It does not proxy arbitrary remote URLs or expose original filesystem paths.

## Phone directory

- `GET /api/discoveries/:id/phone-contacts`: DISCOVERY_VIEW.
- `PUT /api/discoveries/:id/phone-contacts`: DISCOVERY_EDIT and same-origin protection.

PUT accepts exactly `contacts` and `expectedContacts`. Keys are ownerPrimary,
ownerSecondary, hotelPrimary, hotelSecondary plus legacy primary/secondary/third/
fourth (Other/unassigned). Legacy payloads receive empty defaults for the new slots.
The table offers six active rows; third/fourth remain storage/receipt compatibility
keys. Saved values are preserved. New candidate and alternative-number mappings to
an empty third/fourth row are rejected; an existing same-number contact is reviewable.
Each slot has number (max 100), info (max 500), nullable whatsapp/viber booleans
(default null), and otherApps text (max 100, default empty). All text is trimmed.
Info/app attributes require a number. Empty strings/null app flags clear a slot.
Body size is bounded at 96 KiB for both eight-slot UTF-8 snapshots. The previous contact snapshot is required; a
conflicting save returns `DISCOVERY_CONTACTS_CHANGED` (409). Permission is
rechecked inside the transaction; soft-deleted Discoveries cannot be accessed.

The response includes Discovery identity, read-only current status, sourcePhone,
contacts and usingSourcePhone. Status is metadata for the Call info workflow;
directory PUT cannot change it.
List rows expose primaryPhone and phoneContactCount; Phone and All text search
also match numbers in all eight slots. Numeric automatic search remains exact FID.
Text search also includes ownerContactName. Lists show hotelPrimary then
ownerPrimary then legacy Primary as primaryPhone. A directory no-op performs no
write. Generic Discovery POST/PATCH permits ownerContactName (max 500) but continues
to forbid protected ownerName/ownerPhone and status.
Generic Discovery POST/PATCH cannot set phoneContacts. Directory saves never
create ContactLogs or change status, source phone, FID or owner fields. Audit
action `DISCOVERY_PHONE_CONTACTS_UPDATED` stores slot names/counts, not numbers/info.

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

Create/edit accepts optional `contactNumber`; the server derives the private
comparison key. `contactNumberKey` is never accepted from clients. `No Answer`
belongs in attempt state and `Wrong Number` in outcome. Dashboard results expose
latest matching Contact Log counts per active Discovery and unique tracked-number
counts, not the stored number keys. Historical Contact Logs remain preserved;
older outcomes are superseded in these dashboard cards by a newer Contact Log.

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

With Discovery and Contact view permissions, dashboard data includes No Answer
and Wrong Number counts based on each active Discovery's latest Contact Log, plus
distinct tracked-number totals among those latest matching logs. Historical
Contact Logs remain visible in Discovery history but older states do not drive
these dashboard cards. Missing numbers are never inferred.

Expose only factual metrics.

Staff-specific endpoints require `ANALYTICS_STAFF_VIEW`.

### Marketing overview

`GET /api/marketing/overview` uses the same strict `preset`, `from`, `to` date
query contract as operational analytics. It requires an active session, completed
password-change state and ANALYTICS_VIEW. Property/Contact/Task/Source sections
require their additional view permissions. Future-only ranges return 400; future
end dates are capped at request time. Response: `{ marketing: { analytics, signals } }`,
with `signals: null` when Discovery view is absent. Hidden child metrics are null.
Geographic signals add `quality.missingTrailRoutes`, unique-property route
breakdowns in `trailRoutes`, and `areaRoutes` grouped by direct Area and stable
route ID (including null/inactive Areas and linked inactive routes). These are current inventory snapshots,
not period-specific counts or inferred demand.
All responses use Cache-Control: no-store. Unexpected service failures return
503 MARKETING_UNAVAILABLE without query details. No POST or other mutations.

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

## Call recordings and manual AI review

All routes are Discovery-scoped below /api/discoveries/:id/calls and require
DISCOVERY_VIEW + CONTACT_VIEW. Mutations also require CONTACT_CREATE and an
allowed Origin. Every mutation rechecks active permissions transactionally.

- GET /?page=1: 20 call summaries per page and hasMore.
- POST /: bounded multipart with exactly audio and metadata. metadata JSON:
  calledAt (ISO), contactName, direction (INCOMING/OUTGOING), consentConfirmed:
  true, consentNote, consentAt (ISO). Supported audio headers; 30 MiB maximum.
- GET /:callId: full conversation, latest 10 transcript revisions, latest 20
  extractions and receipts, and the current editable Discovery snapshot/version.
- GET /:callId/audio: private byte-range audio; ?download=1 also needs EXPORT_DATA.
- DELETE /:callId: strict JSON `{confirmed:true}` and CONTACT_DELETE additionally
  required. Soft-deletes the recording through central Deleted Items; returns
  `{deletion}` with the recovery record and Undo deadline. Blocks call, audio,
  transcript, extraction and review access while deleted. No file is unlinked.
  The original deleter can use the existing Deleted Items restore endpoint for
  an ungrouped recording within 10 seconds, with current view/delete permissions.
  Later recovery requires DELETED_ITEMS_RESTORE and an active parent Discovery,
  and is rejected at the 30-day deadline. Existing non-call restore rules remain.
- POST /:callId/transcripts: text (150,000 characters maximum), language,
  expectedVersion, confirmed: true, optional sourceTranscriptionId. Creates an
  immutable MANUAL_AI revision, or GROQ_WHISPER_REVIEWED linked to a successful
  unaccepted draft from the same call and base version. Preserves the original draft.
- POST /:callId/transcribe: requestId (UUID), expectedVersion, language
  (ne/en only; auto and other languages are rejected), externalProcessingConfirmed: true. Additionally requires
  EXPORT_DATA. Server-only GROQ_API_KEY + GROQ_FREE_PLAN_CONFIRMED=true enable it.
  The selected input language is always sent explicitly to Groq. A response that
  reports a different language fails with LANGUAGE_MISMATCH without saving a draft
  or retrying automatically. Historic auto-detected drafts remain preserved; a new
  explicit-language request may replace the latest draft view, not saved transcripts.
  Groq whisper-large-v3 only, fixed endpoint, <=25,000,000 audio bytes, checksum
  validation, 90-second timeout, no redirects/fallback/retries. Persist request
  and 120-second lease before I/O. Reuse identical requests/current drafts;
  return config and latest attempt (PROCESSING/SUCCEEDED/FAILED). The call GET
  includes this same transcription state, never the API key. On errors, inspect
  the persisted sanitized errorCode and optional retryAt; failed requests require
  a new requestId to manually retry after cooldown. Expired PROCESSING attempts
  are treated as interrupted by the UI and can be retried manually.
- POST /:callId/extractions: transcriptId and result matching the strict
  schemaVersion: 1 contract in src/lib/contact-call-contract.ts. Evidence quotes
  and supplied timestamps must occur in the latest transcript. No Discovery write.
  Optional contacts (max 8) contains number, role OWNER/HOTEL/OTHER/UNKNOWN,
  nullable info/whatsapp/viber/otherApps, evidence, timestamp, confidence. Number,
  Info and app names must occur in their quote. These are unassigned candidates.
  Legacy results without contacts and legacy phone fact keys remain supported.
- POST /:callId/extract: strict JSON requestId (UUID), transcriptId (UUID),
  externalProcessingConfirmed: true, optional regenerate boolean. Requires CONTACT_CREATE + EXPORT_DATA as
  well as both view permissions. Uses the existing server key/Free Plan attestation
  and fixed Groq chat-completions endpoint/model openai/gpt-oss-20b, strict JSON,
  90-second timeout/120-second lease, no tools/retry/fallback/redirects. Saves
  suggestions only after authoritative validation. Converts grounded legacy
  phone-slot facts into unassigned UNKNOWN-role contact
  candidates rather than trusting an AI-selected destination. Short explicitly
  stated phone numbers are reviewable; no digit correction or number validity is inferred.
  Returns {config, latest}; call GET includes automaticExtraction with the latest request for its current
  transcript. Requests/current successful results are reused unless regenerate is
  explicitly true; active requests and exact request-ID retries are always reused.
  Regeneration preserves all earlier results. Limit: 12,000 UTF-8
  bytes, 2,048 completion tokens, 5 requests/minute and 100/rolling day; Groq may
  impose lower organization/token limits. CONTACT_CALL_EXTRACTION_UNAVAILABLE is
  503 for disabled setup and 429 for local cap/cooldown. Sanitized provider errors
  are stored as FAILED; no raw upstream payloads are exposed. A corrected/deleted
  transcript/call/Discovery or newer imported result blocks late completion.
- POST /:callId/apply: extractionId, expectedDiscoveryVersion, decisions and
  confirmed: true. Additionally requires DISCOVERY_EDIT. Decisions must cover
  every fact: field, action (KEEP/APPLY/ADD_ALTERNATIVE), optional targetSlot for
  alternatives. Every candidate also needs a decision keyed contact:0 through
  contact:7: KEEP, or APPLY with an explicit targetSlot. Only an empty slot or the
  same saved number is accepted; duplicates and overlapping destinations fail.
  A final server comparison prevents stale writes. Missing attributes are omitted
  from the write. App booleans are stored as booleans and represented as true/false
  strings in field-change receipts; Undo restores the exact prior JSON.
- POST /:callId/undo: changeSetId and confirmed: true. Requires DISCOVERY_EDIT;
  reviewer can Undo within 10 seconds, DELETED_ITEMS_RESTORE allows 30-day recovery.
  Entire batch is rejected if the Discovery has since changed. No history erased.

No arbitrary field names, source-phone/FID edits, status bypass, background AI
worker or permanent audio deletion endpoint. Extraction is explicitly user-initiated,
never automatically triggered by transcription. JSON bodies are limited to 1 MiB. Recordings and
transcripts become inaccessible while their Discovery is soft-deleted. Errors
CONTACT_CALL_NOT_FOUND (404) and CONTACT_CALL_CONFLICT (409) are added.
CONTACT_CALL_TRANSCRIPTION_UNAVAILABLE uses 503 for disabled configuration and
429 for local caps/cooldown. Provider failures are stored on the attempt, without
raw upstream messages. Auth/deletion are rechecked before disclosure and completion.

## Trail Routes

- `GET /api/discovery-trail-routes`: AREA_VIEW; strict pagination/search/status/sort.
- `POST /api/discovery-trail-routes`: AREA_CREATE; name, slug, optional description.
- `GET /api/discovery-trail-routes/:id`: AREA_VIEW; safe catalogue metadata.
- `PATCH /api/discovery-trail-routes/:id`: AREA_EDIT; metadata only.
- `POST /api/discovery-trail-routes/:id/disable` and `/enable`: AREA_DISABLE.

List response: `{ routes, pagination }`; single/mutation response: `{ route }`.
Mutations enforce same origin, current active permissions within a Serializable
transaction, and audit. JSON input is bounded to 64 KiB. No DELETE, new permission
keys, arbitrary links, route inference or external API. Existing Discovery access
allows selecting safe route metadata via `/api/discoveries/options`, like Areas.
