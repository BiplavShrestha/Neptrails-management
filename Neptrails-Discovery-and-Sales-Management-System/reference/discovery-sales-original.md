# Discovery Sales — Original Planning Reference

> Historical planning input only. Current approved root specifications override this file where they differ.

## Original Discovery Table

| fid | Listing Table uid | Discovery Type | Name | Phone | Property Details | Neptrails property link | Coordinate |
| --- | ----------------- | -------------- | ---- | ----- | ---------------- | ----------------------- | ---------- |
|     |                   |                |      |       |                  |                         |            |

## Expanded Concept

| fid | Discovery Type | Name | Phone | Details | Location | Neptrails link | Area/Zone | Online listing | State | Contact log |
| --- | -------------- | ---- | ----- | ------- | -------- | -------------- | --------- | -------------- | ----- | ----------- |
| 1 | | | | | finalpoint / Listings in Neptrails website | | Annapurna / Kathmandu / Nagarjun / Pokhara | Facebook; TikTok; Instagram; Google map; Booking.com; Airbnb; OSM map data | Took ownership; Turned bookable; will schedule later; Not interested + Reason; Requested for removing his property | |

## Details

Original notes included `Discovery_fid` and flexible additional details.

## Contact Log

| fid | Date | Contact mode | Contact attempt state | Purpose / Task | Details | State change |
| --- | ---- | ------------ | --------------------- | -------------- | ------- | ------------ |
| 1 | 2026-10-02 10:30:23 | Phone call; SMS; WhatsApp message; Email; WhatsApp; Call | Success | Discovery conversion of Expidtion Kushma - Batch B5 | | Took ownership |

## Original Task / Strategy Notes

Task example:

- Discovery conversion of EK
- Description
- Details
- Strategy

Strategy ideas included:

- market Discovery in person to owners
- create location-specific Facebook/Instagram/YouTube posts
- create content representing an Area and its significance
- show recent Discoveries/conversions
- create small posts saying properties were discovered in a village/place
- guide users to discoveries/trails/packages/activities related to that Area

An example marketing idea mentioned a claim such as a property's visibility increasing by `x%`.

**Current rule:** never use such a claim unless actual analytics support it.

## Original Owner Outreach Concept

The original concept proposed telling owners that:

- their property was discovered
- a profile had been created
- they could log in using phone number
- location/how-to-reach/images had been added
- people could see property details from the NepTrails website
- the property could be made bookable now or later

It also proposed recording impression:

- negative
- positive
- enthusiastic

And outcomes:

- Took ownership
- Turned bookable
- will schedule later
- Not interested
- Requested removal

## Current Architecture Difference

Those owner-login/main-platform concepts are **not** current requirements.

The approved current system is:

- standalone
- internally operated
- manually maintained
- staff email/password authentication
- no main NepTrails integration
- no owner self-service login
- no Listing synchronization
- no Booking synchronization

Legacy outcome mapping:

- Took ownership → OWNERSHIP_TAKEN
- Turned bookable → BOOKABLE
- will schedule later → FOLLOW_UP
- Not interested → NOT_INTERESTED
- Requested removing property → REMOVAL_REQUESTED
