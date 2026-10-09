# ANALYTICS.md

# Neptrails Discovery and Sales Management System

## Principles

- Use real system data only.
- Do not fabricate percentages or marketing claims.
- Do not report main NepTrails bookings, revenue, traffic, or owner activity because this system is standalone.

## Current Pipeline

Current pipeline is derived from:

`Discovery.status`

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
