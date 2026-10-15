# ANALYTICS.md

# Neptrails Discovery and Sales Management System

## Principles

- Use real system data only.
- Do not fabricate percentages or marketing claims.
- Do not report main NepTrails bookings, revenue, traffic, or owner activity because this system is standalone.

## Current Pipeline

Current pipeline is derived from:

`Discovery.status`

The current pipeline skips VERIFIED and PUBLISHED. Those legacy values remain
visible with a legacy label in current-status breakdowns when old records use
them; they are not part of the active workflow.

Examples:

- currently DISCOVERED
- currently INTERESTED
- currently OWNERSHIP_TAKEN
- currently LISTED
- currently BOOKABLE

## Historical Funnel

Historical funnel is derived from:

`DiscoveryStatusHistory`

For funnel reporting, count unique Discoveries that actually reached each stage.

Imported data may begin at an advanced status without complete historical stages.

Do not fabricate missing previous-stage history.

## Contact Metrics

Clearly distinguish:

- Contact attempts
- unique Discoveries contacted
- successful attempts
- outcomes
- contact modes

Avoid a vague metric called simply "Contacted" unless the definition is explicitly shown.

## Task Metrics

Examples:

- pending
- due today
- overdue
- completed
- cancelled
- by assignee

Overdue is computed using:

`status == PENDING && dueAt < now`

## Claims

Examples:

- pending claims
- approved claims
- rejected claims
- time to review
- claims by staff

## Type / Area

Analytics may group by:

- DiscoveryType
- DiscoveryArea

When including child Areas, state clearly whether a metric is:

- direct records only
- Area + descendants

## Sources

Examples:

- Discoveries by sourceType
- conversion to selected stages by sourceType
- source completeness

## Verification

Examples:

- verified
- failed
- needs review
- verification type
- verification completion rate

## Listed / Bookable

Describe these as manually recorded internal statuses.

Do not imply synchronization with the main NepTrails platform.

## Staff Analytics

Requires `ANALYTICS_STAFF_VIEW`.

Metrics must be operational/factual, for example:

- contacts recorded
- tasks completed
- claims reviewed
- verification events

Avoid misleading productivity scoring without approved methodology.

## Data Quality

Possible metrics:

- missing phone
- missing Type
- missing Area
- missing location
- missing images
- suspected duplicates
- records not recently updated

## Date Semantics

Every metric must define the date it uses, such as:

- Discovery.createdAt
- contactedAt
- changedAt
- requestedAt
- reviewedAt
- dueAt
- completedAt

API returns ISO 8601 timestamps.

## Initial Dashboard

Recommended initial operational metrics:

- Total Discoveries
- Ever Contacted
- Follow-Ups Due
- Interested
- Ownership Taken
- Listed
- Bookable

The implementation should use one consistent definition for each.

## Marketing workspace definitions

`/app/marketing` reuses operational analytics, not a separate invented metrics set.
All inventory counts refer to non-soft-deleted Discoveries, including non-prospect
business statuses. They are not consented audiences or market-size estimates.

- Current pipeline is independent of the date filter. Unique stage entries count
  a Discovery once per stage with `DiscoveryStatusHistory.changedAt` in the range.
  Re-entry does not inflate a stage, and imported advanced statuses do not imply
  earlier history. These overlapping stage counts are not cohort conversion rates.
- Contact mode, attempt and outcome labels are recorded free text, not AI-classified
  success. Source bars count Source records, not unique or attributed acquisitions.
- Area grouping is direct only; inactive linked Types/Areas remain labeled.
- Area and Trail Route assignment coverage are first-class current snapshots.
  Route coverage counts properties with at least one saved route connection once.
  Route bars count DISTINCT properties per stable catalogue route ID;
  several routes can include the same property, so bar totals may exceed inventory.
  Area × Route counts retain missing/inactive Areas and linked inactive routes. No child-area rollup, alias
  inference, address lookup, route safety, demand or seasonal forecast is performed.
  Empty datasets show setup guidance, not sample routes or estimates.
- Data quality checks record presence, not phone validity or marketing consent.
  A NULL directory uses source phone; a saved empty directory stays empty. Preserved
  retired slots count as recorded numbers. Owner Name is `ownerContactName`, not
  approved ownership. Stale means Discovery.updatedAt older than 30 days.
- Warm properties without tasks: current INTERESTED/FOLLOW_UP with no non-deleted
  PENDING task. This check needs TASK_VIEW. Overdue uses existing task semantics.
- Sales handoff shortlist: at most 10 manually rated 4–5 properties in DISCOVERED,
  CONTACTED, FOLLOW_UP or INTERESTED, sorted by updatedAt ascending then id. Not a
  predictive ranking; no listed, invalid, duplicate or removal-state audience.
- The comparison window immediately precedes the selected range and has equal
  elapsed duration. A zero prior count has no percentage-growth claim.
- Historical periods use UTC [from, toExclusive); future ends are capped at now
  and future-only ranges fail validation. Snapshot panels remain current.
- Scenario contact estimate = observed Contact Logs / elapsed days × horizon
  (7/30/90 days) × user volume factor (−100% to +200%). Response estimates require
  explicit user assumptions (0–100%); blanks remain unknown, not zero. Responses
  are events, not unique partners. Fewer than 20 logs or 7 days shows a limited-data
  warning; exceeding those thresholds does not establish statistical reliability.
- No confidence interval, seasonality model, causal improvement, ROI, revenue or
  booking forecast is claimed. Manual 1–5 ratings are not probabilities.

Insights are deterministic operating rules, not an AI agent. Raw transcripts,
unapproved extraction findings, internal Notes and staff-level performance data
are not queried by Marketing. All planning inputs are local, unsaved and non-mutating.
