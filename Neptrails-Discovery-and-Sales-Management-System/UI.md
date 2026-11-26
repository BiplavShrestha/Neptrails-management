# UI.md

# Neptrails Discovery and Sales Management System

## Theme and Brand

The app header, login and password pages provide Light, Dark and System appearance
options. The browser remembers the selection under `neptrails-discovery-theme`;
System is the default and follows the device preference. A fixed initialization
script applies the saved theme before paint. Preference changes synchronize across
tabs, and theme switching still works for the current page when storage is blocked.

Use explicit Tailwind `dark:` variants (the root `data-theme` attribute controls
them) for new surfaces, text, borders and interaction states. Status colors must
remain readable, and SVG charts use theme-aware colors. Images are never inverted.

The sidebar and authentication pages use unchanged local copies of the NepTrails
standard and white wordmarks from the other project's frontend public assets.
The standard logo appears in light mode and the white wordmark in dark mode.
No external logo fetch or connection to the main NepTrails service is needed.

## Visual System and Responsive Layout

Use a restrained operations-console style: neutral light and dark surfaces, clear
system typography, fine borders, compact controls, and a quiet forest-green accent.
Keep the existing NepTrails wordmark and domain language; avoid decorative gradients,
floating effects, and illustration that does not help staff complete a task.

Shared page containers use fluid spacing and a wide desktop maximum. Page headings
stack with their actions on narrower screens. Dashboard metrics and chart panels
auto-fit the available width. The desktop sidebar becomes a mobile navigation drawer,
and wide data tables scroll horizontally on small screens without hiding columns.
Sign-in and password pages keep the form as the focus and remain usable on short
screens and narrow viewports. These presentation rules do not change workflows,
permissions, or data.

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
- Marketing
- Data Management
- Analytics
- Admin

The authenticated header includes a permission-gated Discovery search for users
with `DISCOVERY_VIEW`. It searches the protected Discovery list endpoint by FID,
property/text, phone and source ID and links directly to a matching record.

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

The first row shows up to four available operational metrics. Other permitted
metrics remain available under More operational metrics. Users with
`DISCOVERY_VIEW` also see the eight most recently updated Discoveries, with
their Area, current Status, and update date. This table uses real saved records
and links to each Discovery and the complete list.

Possible initial cards:

- Rejected, counting current rejected Discoveries separately from active phases

- Total Discoveries
- Ever Contacted / clearly named contact metric
- Follow-Ups Due
- Interested
- Ownership Taken
- Listed
- Bookable
- No Answer Attempts, classified from each active Discovery's latest Contact Log,
  with a separate unique tracked-number count
- Wrong Number Attempts, classified from each active Discovery's latest Contact Log,
  with a separate unique tracked-number count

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
- FID and Primary phone columns
- Detail is the former Name heading only; its existing contents are unchanged.
- Owner Name shows the separate owner contact name, never approved ownership.
- Call info column opens the property Call info page; no image column in the list
- exact FID search, separate phone/source-FID search modes
- manually editable five-level onboarding likelihood column (DISCOVERY_EDIT)
- likelihood filtering and sorting; Not assessed is the initial value

Shared titles apply throughout the list, create/edit forms, record detail, Call info,
search/sort copy, extraction review, confirmation/history and validation messages:
`propertyName` → Property Name; `name` → Detail; `ownerContactName` → Owner Name.
The separate long `details` field is Business Details, not Detail. Approved Owner
Name remains the protected ownership field. These are display labels only; stored
values, API/JSON keys, source records, permissions and Undo mappings do not change.

## Discovery Call Info

The recording form supports an explicit browser microphone flow with
Start/Pause/Resume/Stop, elapsed time, local preview and discard. Audio stays in
the browser until the user confirms the existing consent form and upload. The
existing supported-file upload remains available when browser recording is not
supported or microphone access is denied.

Each recording row has Open and, with CONTACT_DELETE, Delete recording. A dialog
identifies the call and explains retained audio/history, 10-second Undo, 30-day
recovery and unchanged contact fields. Only Confirm deletion sends the request;
Cancel makes no change. Deleted rows leave the active list and their open audio
player closes. The existing global Undo banner and Admin → Deleted Items restore
the same call. Failed conversation requests no longer display endless loading.

`/app/discoveries/:id/call-info` requires DISCOVERY_VIEW. The Contact numbers
section has rows for Owner Primary/Secondary, Hotel Primary/Secondary and two
Other/unassigned contacts. Columns show Contact, Number, Info and messaging apps
(WhatsApp, Viber and a named Other app). DISCOVERY_EDIT enables editing. Legacy
slots remain Other/unassigned with their original numbers and Info; source phone
is shown separately and initially prefills Other 1. Move in draft transfers all
contact attributes to an empty slot and requires Save contacts. Empty slots stay
empty; no role/app is inferred. Unknown app availability remains unconfirmed.
The table scrolls on small screens and all input labels identify their slot.
Empty Other 3/4 rows are retired and absent from the table, move menu and new-number
mapping choices. Existing values in those legacy keys remain in a collapsed
Previously saved additional contacts section and can be moved into active rows.
Historical receipts and Undo keep their original keys. The table links directly to
recordings and explains Extract information → choose destinations → review → confirm.
Recordings & conversations appears below the phone directory for users with
CONTACT_VIEW. It includes private upload/playback, full transcript revisions,
manual AI-result import, evidence, field comparisons, final confirmation,
10-second Undo and review/recovery history. No changed values are preselected.
Previous phone-contacts page links redirect to Call info. See
reference/contact-call-review-20261013.md for the precise first-slice scope.
Full conversation now offers Groq Free Plan transcription with disabled-setup
guidance, per-request external consent, Nepali/English-only language selection
(Nepali by default, or the last explicit request language),
processing/failure/cooldown states and manual status reload. Drafts are visibly
unreviewed; loading a draft into the editor never saves it. Users must separately
confirm the reviewed transcript. Original provider output remains readable.
For mixed speech, choose the main spoken language; this is transcription, not
translation. An unaccepted draft blocks duplicate submission only for the same
language. Users can explicitly retry old auto-detected drafts or select the other
supported language, with fresh consent; previous draft records remain preserved.
Provider-reported language mismatches show manual retry guidance and save no draft.
No speaker attribution or timestamps are fabricated.

Extracted information offers Extract information with fresh external-text consent,
setup/permission/length guidance, pending/failure/cooldown/reload states, and success
guidance leading to existing comparison cards. No changes are preselected.
Business name/address/details and explicitly identified owner contact name may
be field suggestions. Phone candidates have evidence, Info and optional app flags;
staff selects every destination (same saved number or empty slot). Existing
different numbers cannot be overwritten through candidate mapping. The final
confirmation lists every actual field change; 10-second Undo restores the batch.
Clean directory forms refresh after apply/Undo; dirty drafts offer manual reload.
The copy/paste JSON workflow stays under Advanced. Extract again with contact
mapping requires fresh external consent, preserves prior history and makes a new
request. Ordinary retries still reuse successful results.
The saved-transcript empty state explicitly explains that transcription alone does
not fill numbers. Phone suggestions show their count and the final confirmation steps.

Below recordings and conversations, Call info contains Current Status (including
the shared stage questions), Contact Logs, then Follow-Up Tasks. Their existing
view/action permissions and dedicated workflow APIs remain unchanged. Status
changes refresh both status controls without remounting open drafts. Sources and
Internal Notes remain on Discovery detail; no records are moved or reset.

## Discovery Detail

Sections/tabs may include:

- Overview
- Location
- Images
- Sources
- Read-only current status and approved ownership summary
- Internal Notes
- Audit reference where appropriate

Verification and Ownership Claims panels are not shown on Discovery detail.
Existing records and server APIs remain preserved. New Discovery workflow
actions move directly from Discovered to Contacted; old Verified/Published
records remain labeled as legacy so their saved status is clear.

Property information shows the imported Discovery ID as a full-width, read-only
code value after Owner Name/FID, with a Copy button and accessible success/failure
feedback. Missing values show an em dash. Internal route/database UUIDs are not
substituted for this source identifier.

On Call info, the status section displays only the current stage and Change Status control;
saved history remains available to the existing server/audit workflows. Each current
stage displays its shared five-question starting guide, with no hotel-specific answer
fields. Legacy Verified/Published records show a notice and no guide editor; the
existing Change Status flow remains available to move them into a current stage.
Discovery editors can add/edit/delete questions. Each confirmation states that
the change affects every hotel in that stage. Other open guides refresh on focus
and every 30 seconds while idle; an open editor keeps its draft and detects stale
saves. Deleted questions have 10-second Undo and a local Deleted questions recovery
list for 30 days (later recovery requires `DELETED_ITEMS_RESTORE`).

Change Status refreshes its options when opened and includes a separately labeled
"Return to [stage] — previous status" option when the latest recorded transition
has a valid previous active status. Returning requires a reason. When none exists,
the dialog says that no previous active status is recorded.

Beside Add question, View other stages opens a read-only question browser. Its
selector includes all 15 current stages and marks the hotel's current stage.
Selecting a stage loads that shared guide, including any saved edits, without
changing status or requiring the hotel to have visited the stage. Loading,
empty-guide and retry states are supported; retired stages are excluded.

## Discovery Forms

Preserve current source fields.

Status is not edited through the generic form.

System FID is read-only; Source FID remains editable legacy metadata. The edit
form includes the five-level onboarding likelihood assessment. Detail images
render as galleries with larger previews and an expandable Information Images
section; missing/unsupported references have a readable fallback.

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

## Marketing

Workspace → Marketing (`/app/marketing`) has five views:

- Overview & actions: current metrics, evidence-backed risk/action cards, actual
  unique stage entries and a bounded manually rated sales handoff shortlist.
- Areas & Trail Routes: assignment coverage, separate area/route charts, Area ×
  Trail Route counts, honest empty states and data-collection guidance. The Overview
  also highlights geographic readiness and links to this view.
- Audience & channels: Type/Area segments, recorded contact modes/attempts/outcomes,
  Sources, manual assessment coverage and missing-field checks.
- Forecast & experiments: accessible activity line chart/table, preceding-period
  comparison, editable 7/30/90-day what-if calculator and an unsaved experiment brief.
- Teams & data roadmap: current Sales/Marketing responsibilities and explicit
  planned Controller, Support and separate AI-agent capabilities/data needs.

Refresh/date filters support existing UTC presets and custom ranges. Failures
retain the last successful snapshot with an explicit warning. Missing permissions
show guidance, never invented zero counts. No campaign sending or data mutation.
Experiment drafts reset when leaving their tab or reloading; they are not saved
campaigns, Tasks, approvals, or exports.

Discovery → **Trail Routes** opens `/app/discoveries/trail-routes`, alongside Types
and Areas. AREA_VIEW controls navigation/page/list access. AREA_CREATE, AREA_EDIT
and AREA_DISABLE control create, edit and activation. Search, stable pagination,
active filtering, sorting and confirmation dialogs follow existing metadata pages.
There is no hard-delete action. With DISCOVERY_VIEW, View properties opens the real
Trail Route filter on the Discovery list.

The main property table includes **Trail Route** after Area, and a route filter.
Property detail shows current shared names. Create/edit uses a searchable checkbox
list (up to 20 routes); existing inactive links are clearly labeled. No selection
means unassigned. Unchanged editors omit the assignment field to preserve newer
values. Routes are managed centrally, not entered ad hoc or inferred from calls.
All new surfaces support light and dark themes.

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
