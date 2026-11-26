# Owner onboarding sales and content plan

**Week:** Monday, November 23–Sunday, November 29, 2026 (Asia/Kathmandu)  
**Prepared by:** Director  
**Status:** Planning only. No calls, live record changes, content assets, or posts have been made.

## Assignment brief

- **Owner:** Director (coordination)
- **Requested by:** User, November 22, 2026
- **Objective:** Run a small owner outreach pilot, learn which owners progress toward onboarding and why others do not, then use anonymized patterns to choose useful Nepali photo content.
- **Write scope:** This Director plan only. Use the existing Discovery workflow for call records; no software changes.
- **Inputs:** Existing Discovery call/status workflow; Marketing campaign workflow; Content Photo Development workflow; departmental planning handoffs.
- **Deliverables:** 20-owner call cohort, follow-up snapshot, anonymized Discovery-to-Marketing handoff, then a Marketing brief and Content photo batch if the data supports a topic.
- **Done when:** 20 distinct owners have a first call attempt logged; due follow-ups are logged or scheduled; the report separates reached, pending, active phase, closed reason, and confirmed onboarding outcomes; Marketing has an anonymized evidence handoff.
- **Dependencies:** Confirm what event/date in the other onboarding project counts as completed onboarding. That project must provide a reliable completion date to calculate time-to-onboard.
- **Constraints:** Keep owner identifiers, phone details, recordings, and raw conversation notes inside their existing restricted workflows. Do not treat a no-answer as a refusal or a Discovery phase as completed onboarding.
- **External actions:** Calls and onboarding are performed by the user/team. This plan does not authorize publishing, messaging, account access, or changes to live records by the Director.

## Recommendation

The 20-call idea is a good first pilot if **20 means 20 distinct owners receiving a first call attempt**, with follow-up attempts counted separately. That makes the goal measurable even when some owners do not answer. Report how many conversations actually reached the owner separately from how many first attempts were made.

Count distinct people, not property records. If one owner has multiple properties, count the person once and keep the linked Discovery identifiers in the restricted workflow.

## Week schedule

| Day | New first attempts | Follow-up and work |
| --- | ---: | --- |
| Mon, Nov 23 | 4 | Select/dedupe the 20-owner cohort, note each starting phase, agree the other project's completion event, and use one consistent Purpose label for the pilot. |
| Tue, Nov 24 | 4 | Log each attempt the same day and create a task for every promised next step. |
| Wed, Nov 25 | 4 | Attempt Monday's no-answer follow-ups after about two business days; log each attempt. |
| Thu, Nov 26 | 4 | Attempt Tuesday's no-answer follow-ups; continue new calls. |
| Fri, Nov 27 | 4 | Attempt Wednesday's no-answer follow-ups; reconcile the 20 first attempts and prepare an initial aggregate. |
| Nov 28–29 | 0 | Review open tasks and report a preliminary snapshot. Keep later follow-ups pending with due dates; Friday no-answer follow-ups will generally fall on Tuesday, Dec 1. |

If an owner asks for a specific follow-up date, use that date. Respect any request not to be contacted again. A missed call remains pending unless there is a confirmed reason to close the record. Do not label a no-answer as a rejection.

## Call logging and outcomes

Use the existing Contact Log for each attempt with:

- **Contact Mode:** `Phone Call`
- **Purpose:** `Owner onboarding pilot — week of 2026-11-23`
- **Attempt State:** choose a consistent existing value: `Reached`, `No Answer`, `Busy`, `Voicemail`, or `Failed`.
- **Feedback:** use `Interested`, `Follow Up`, `Wrong Number`, `Not Interested`, or `Information Collected` where it fits.
- **Follow-up:** create a dated task for each agreed next step.
- **Status reason:** record a concise reason whenever a status changes, even where the form makes it optional.

The current workflow in `Neptrails-Discovery-and-Sales-Management-System/STATUS_WORKFLOW.md` uses four active phases—`DISCOVERED`, `VERIFICATION_CONTACT`, `OWNERSHIP_CLAIM`, and `MAKING_BOOKABLE`—plus `REJECTED`. Older statuses such as `ONBOARDING`, `LISTED`, `UNREACHABLE`, and `NOT_INTERESTED` are legacy values; do not use them as current phases. `MAKING_BOOKABLE` means work is in progress, not that onboarding or booking setup is complete. Use `REJECTED` only when closing a record, and include the reason (for example, explicit decline or unable to reach after the agreed attempt limit). A wrong number or unanswered call should not be silently treated as owner refusal.

## Pilot report

At the weekly snapshot, report counts with denominators:

1. Unique owners selected and unique owners with a first attempt (target: 20).
2. Total call attempts, owners reached, and owners whose authority/ownership was confirmed.
3. Current phase counts across the four active phases and `REJECTED`.
4. Feedback/reason counts: interested, follow-up requested, explicit decline, wrong number, still unreached, and other documented reasons.
5. Follow-ups due, completed, and pending.
6. Confirmed onboarding completions in the other project as of the report date.
7. Elapsed calendar days from first call attempt to the other project's confirmed completion date, when available.

Show counts such as `3 of 20` alongside any rate. The current Discovery dashboard is not filtered to this 20-owner cohort, so use the consistent Purpose label and a restricted cohort list to reconcile records. Share only anonymized aggregates with Marketing and Content. If the other project has no dependable completion event/date, report onboarding completion and time-to-onboard as unavailable rather than guessing.

## Discovery → Marketing → Content handoff

After the first-attempt cohort is reconciled, Discovery should provide Marketing:

- the call window, source, and report date;
- counts and denominators by current phase, call outcome, and reason;
- recurring owner questions or barriers as anonymized themes;
- 3–5 candidate title angles grounded in those themes, with no owner names, contact details, recordings, or identifying quotations;
- limitations, including pending follow-ups and the small exploratory sample.

Marketing selects a theme only when the aggregate supports it, verifies public-facing claims, and finalizes the audience, message, title, Nepali copy, CTA, platform, format, and campaign brief. A small call sample is exploratory; do not turn its percentages into broad market claims. Create the Marketing campaign record with `pipeline/campaign.py` once the exact topic and evidence are ready.

For this week, the user selected **1 Feed post per day** (7 posts across Nov 23–29) and the working Story cadence remains **up to 2 lightweight Story frames per day**. Treat two Stories as useful frames (such as a question/poll followed by an answer), not two fully produced campaigns. This is a one-week test, not an evidence-backed optimal frequency. One Photo Development topic run generates 11 square variations as options; select distinct, reviewed assets rather than posting all 11. A call-derived post must wait until Discovery provides an anonymized theme and Marketing verifies its claims. Earlier-week posts should use already approved, evidence-backed topics. Content can make 1–2 separate vertical Story adaptations from the chosen theme; other Story frames can be simple Q&A or updates. The user's approval of the exact release is still required before publication.

Measure each post at the same 7-day window. Capture reach or impressions, saves, shares, profile visits/link clicks where available, and owner inquiries only when their source is known. Separate observed results from targets and hypotheses.

## Current dashboard and topic handoff

The user supplied a dashboard summary with a November 22 current snapshot and a September 1–November 22 contact period. It reports 313 active Discoveries: 298 in Discovery, 13 in Verification & Contact, two in Ownership Claim, and none in Making Bookable; Rejected is one. Sixteen active Discoveries were ever contacted. This points to an early-stage engagement gap, but the dashboard gives no cause or owner feedback. Its one No Answer attempt and one Wrong Number attempt are too few for broad conclusions.

Marketing's evidence-limited seven-day slate is saved in [owner-onboarding-topic-slate-20261123.md](../Marketing/owner-onboarding-topic-slate-20261123.md). Its invitation-led topic is a test hypothesis based on the state distribution, not a finding from owner calls. Content reviewed the slate and refined two Nepali titles; it recommends one primary Story each day with an optional simple second frame, rather than producing 14 new Story images. Discovery call themes may refine the slate after the 20-owner cohort has been contacted and summarized.

## Departmental planning inputs

- **Discovery:** call measurement plan and current workflow review; no records or application files accessed or changed.
- **Marketing:** campaign creation waits for verified aggregate evidence. The user selected 1 Feed post/day for Nov 23–29 and up to 2 light Story frames/day; treat this as a one-week test and measure results.
- **Content:** one topic run, select 2–3 Feed images, and adapt 1–2 designs into vertical Stories; no images or files created.

## References

- [Discovery current status workflow](../Neptrails-Discovery-and-Sales-Management-System/STATUS_WORKFLOW.md)
- [Discovery analytics definitions](../Neptrails-Discovery-and-Sales-Management-System/ANALYTICS.md)
- [Marketing campaign workflow](../Marketing/README.md)
- [Photo Development workflow](../Content/Photo%20Development/README.md)
- [Photo run instructions](../Content/Photo%20Development/agent/workflow.md)
- [Marketing handoff and cadence input](../Marketing/README.md)

