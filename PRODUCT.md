# PRODUCT.md

# Neptrails Discovery and Sales Management System

## Product Summary

An internal standalone system for managing discovered tourism properties/businesses from initial discovery through verification, outreach, ownership conversion, onboarding, and manually confirmed listed/bookable states.

## Goals

- centralize Discovery data
- preserve current legacy/source fields
- organize Discoveries by Type and Area
- track online/offline Sources
- track Contact Logs and Follow-Ups
- track Tasks and assignments
- track Verification events
- track Ownership Claims
- track one current Discovery workflow state
- preserve status history
- allow a reasoned return to the previous recorded active status through Change Status
- show the current stage with a shared, editable five-question starting guide for each active stage (questions only, no per-hotel answers); legacy Verified/Published records remain readable but have no active guide
- allow browsing the shared questions of any active stage without changing the hotel's status
- support internal Notes
- provide safe deletion/recovery
- provide factual operational analytics
- support custom internal datasets using metadata + JSONB

## Users

Internal staff only.

Initial roles:

- SUPER_ADMIN
- ADMIN
- DISCOVERY_MANAGER
- DISCOVERY_STAFF
- SALES_MANAGER
- SALES_STAFF
- DATA_MANAGER
- VIEWER

## Discovery

Preserved fields:

- finalpoint_fid
- Name
- Property Name
- Type
- Phone
- Address
- Details
- Location Coordinate
- Photos
- Discovery Listing Images
- Information Images

## Types

Initial Types:

- Hotel
- Homestay
- Lodge
- Resort
- Campground
- Campsite
- Restaurant
- Tour Operator
- Other

## Areas

DiscoveryArea is hierarchical and searchable.

It may store:

- point location
- polygon/multipolygon boundary

## Workflow

Primary success path:

DISCOVERED → CONTACTED → INTERESTED → OWNERSHIP_REQUESTED → OWNERSHIP_TAKEN → ONBOARDING → LISTED → BOOKABLE

`VERIFIED` and `PUBLISHED` remain legacy values for existing Discovery records
and history. New workflows skip both and start outreach from `DISCOVERED` to
`CONTACTED`.

Alternative outcomes include:

- FOLLOW_UP
- NOT_INTERESTED
- UNREACHABLE
- REMOVAL_REQUESTED
- REMOVED
- INVALID
- DUPLICATE

## Ownership

Ownership is internal/manual.

No OTP or external Owner account.

Approved claims may update:

- ownerName
- ownerPhone
- Discovery status

## Contact & Tasks

The system tracks:

- ContactLog
- contact mode
- exact number used for the attempt (optional)
- attempt state
- outcome
- purpose
- details
- linked status change
- DiscoveryTask
- assignee
- due date
- completion/cancellation
- computed overdue state

Canonical outreach reporting uses `No Answer` as an attempt state and `Wrong
Number` as an outcome. Dashboard attempt cards classify each active Discovery by
its latest Contact Log, while older logs remain in the append-oriented history.
Distinct tracked-number totals use only those latest matching logs; missing
historical numbers are never inferred.

## Verification

Verification uses historical `DiscoveryVerification` events.

## Sources

A Discovery can have multiple DiscoverySource records such as:

- Facebook
- TikTok
- Instagram
- Google Maps
- Booking.com
- Airbnb
- OSM
- field discovery
- other approved sources

## Images

Keep image information on Discovery as JSON until legacy formats and storage needs are inspected.

Reviewed Sales photos are copied into private local application storage and shown
as authenticated galleries in their existing classifications on detail pages. The
Discovery list has no image column. A Call info link opens a property page with a
Contact numbers section: Primary, Secondary, Third and Fourth numbers and
information. Call info also supports private recording upload, manually supplied
full transcripts, AI-result JSON import, explicit field confirmation and Undo.
Optional Groq Free Plan transcription prepares a draft for human review; it does
not automatically update contact data or run extraction. Manual entry remains.
New audio transcription requests require an explicit Nepali or English selection;
automatic language detection is not offered. Existing recordings and transcripts
are preserved, and every corrected transcript still needs human confirmation.
Discovery
also has an automatic unique system FID and a manually set five-level onboarding
likelihood, independent of current workflow status.

## Authentication

Staff-only email/password authentication.

No public signup.

## Custom Data

Admins with permission can create custom metadata-defined tables, fields, records, and relations.

No runtime arbitrary schema DDL.

## Deletion

Recoverable deletion:

- immediate soft-delete
- 10-second Undo
- 30-day recovery
- controlled permanent cleanup after expiry

## Analytics

Use only actual system data.

Never fabricate visibility, conversion, booking, revenue, or traffic claims.

## Marketing workspace — first release

Workspace → Marketing uses existing Discovery and sales evidence for partner
acquisition planning: current pipeline, actual stage entries, audience Type/Area,
contact modes/outcomes, Sources, manual assessments, data gaps, rule-based actions,
activity trends, a hypothetical scenario calculator, and an unsaved experiment brief.
This is read-only; no marketing campaign, database field, or sales task is created.
Separate Sales/Marketing AI agents, Controller approvals and Support remain planned
capabilities, with their data requirements visible in the workspace. No provider
requests, external marketing integrations, booking data or paid services are added.

### Geographic targeting follow-up

Area and Trail Route are primary Marketing dimensions. Sales can manually assign
multiple routes from a shared catalogue per property, separate from Area, and see them in the main
Discovery table. Marketing shows assignment coverage, route counts and Area × Route
comparisons. Route data starts empty; no geographic associations are invented.
Discovery → Trail Routes manages the catalogue with the same access policy as
Areas. Names are shared across property records and Marketing; deactivation keeps
existing links. Seasonality, traveler profiles and route campaign performance
require verified datasets and remain later work.

## Out of Scope

Current MVP does not include:

- main NepTrails integration
- owner self-service portal
- bookings
- payments
- public account registration
- external listing synchronization
