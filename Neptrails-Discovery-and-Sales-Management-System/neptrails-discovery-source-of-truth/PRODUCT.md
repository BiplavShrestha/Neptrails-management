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

`VERIFIED` and `PUBLISHED` are legacy values preserved for existing records and
history. New workflows skip both.

DISCOVERED → CONTACTED → INTERESTED → OWNERSHIP_REQUESTED → OWNERSHIP_TAKEN → ONBOARDING → LISTED → BOOKABLE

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

## Out of Scope

Current MVP does not include:

- main NepTrails integration
- owner self-service portal
- bookings
- payments
- public account registration
- external listing synchronization
