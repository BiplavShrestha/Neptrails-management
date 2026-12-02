# Project ownership

Updated: November 26, 2026 (Asia/Kathmandu).

This is the Director's project overview. The state describes project work, not a
background process. The Director is its single writer; departments return updates
to the Director.

| Project | Accountable agent | Folder | Current state | Next assignment |
| --- | --- | --- | --- | --- |
| Discovery and Sales | `discovery` | `Neptrails-Discovery-and-Sales-Management-System/` | PR #2 merged into `main` at `8f01d866`; Vercel Production is Ready with verified sign-in, Discoveries, and protected photo requests. Supabase restore preserves all 45 table counts; private R2 holds 583 photos and 24 recordings. An active Production call-audio route returned 302 to R2, and the matching object passed a 206 byte-range read with expected size. Future Preview deployments are disabled; old Preview deployments were deleted (old branch URL returns 404), and Preview database/storage variables were removed while Production variables remain. `.env` files were not pushed. | The user chose Vercel Hobby for evaluation; Vercel restricts it to non-commercial use. The senior developer reports the older broad R2 token revoked. Afterward, Vercel Production remained Ready, the protected photo returned HTTP 200 and rendered in Chrome, and an active recording returned a matching-size 206 R2 byte range with the newer credentials. The user chose Vercel Hobby for evaluation; Vercel restricts it to non-commercial use. |
| Marketing | `marketing` | `Marketing/` | Feed A v003 and the first vertical Story image v001 were published automatically on Instagram `neptrails_morning` on 2026-11-18. [Feed post](https://www.instagram.com/p/Df4JFU4luQ6/) (`6afd6a281da11ba0179c534e`) and [Story](https://www.instagram.com/stories/neptrails_morning/4033015843973589701) (`6afd6b4d45783105f43c7cff`) both show Buffer `sent` with verified timestamps; delivery ledgers are recorded. | Measure actual outcomes after the stated windows; keep editorial readiness separate from observed results. |
| Content | `content` | `Content/` | Junction website photo run v003 complete with 11 themes (A v003 and Story v001 live). Under `Content/Video Development/Infographics/`, 5 new studio motion-infographics Reels based on the latest Facebook posts were rendered and verified with free local offline `SPRINGLab/Indic-Mio` Nepali voiceovers (`what-is-neptrails-v001`, `trail-navigation-guide-v001`, `stays-and-rest-stops-v001`, `trip-planning-checklist-v001`, and `upper-mustang-permit-v002`), alongside preserved earlier `owner-invitation` and `nagarjun-hike` Reels. | Await explicit user review and approval of the 5 new infographic Reels (and Nepti master confirmation) before any scheduling or publication. |

The Director owns coordination in `Director/` and the shared agent setup. No new
campaign, software feature, video, deadline, or budget is assigned by creating
these roles. Changes to this overview should link to the relevant brief or output
when one exists.

## Existing project entry points

- Discovery: `Neptrails-Discovery-and-Sales-Management-System/README.md` and
  `AGENTS.md` inside that directory.
- Marketing: `Marketing/README.md` and `Marketing/AGENTS.md`.
- Content: `Content/README.md`, `Content/AGENTS.md`, and
  `Content/Video Development/README.md`, and [Photo Development](<../Content/Photo Development/README.md>).

## Discovery sheet sources

Discovery accepts GIS and website sheets. The [November 20 website import](../Neptrails-Discovery-and-Sales-Management-System/reference/website-sheet-import-20261120.md) added 57 website profiles with their supplied Discovery IDs, linked photos where available, and the requested follow-up task.

## Discovery load performance

Discovery audited the path from opening Discoveries to seeing the first rows. The user confirmed the production Supabase database is in Mumbai, matching the saved pooler configuration. The dashboard-only redeployment assigned the list function to Washington, D.C. Discovery then set the Mumbai region in the app’s `vercel.json`. PR #6 merged into production `main` at `327e5604`. Vercel reported success and signed-out requests to `/login`, `/app/discoveries`, `/api/discoveries`, and `/api/discoveries/options` all reported `bom1::bom1`, verifying Mumbai execution on the live domain. The signed-in first-row performance after the region change remains unmeasured. [Discovery performance audit](../Neptrails-Discovery-and-Sales-Management-System/reference/discoveries-performance-audit-20261201.md) · [PR #6](https://github.com/BiplavShrestha/Neptrails-Discovery-and-Sales-Management-System/pull/6) · [Vercel deployment](https://vercel.com/biplavshresthaneptrails-9695/neptrails-discovery-and-sales-management-system/Fc199bqajVn2HYrnpBiXm6EB52Yq)


## November 23–26 content launch

The user approved all eight captions. Content has 16 reviewed exports and Marketing has a release preview for each. Buffer accepted the initial 28 placements and eight additional November 26 placements. See the [original posting schedule](../Marketing/weekly/2026-11-23/posting-review.v002.md).

On November 25, the live Buffer queue confirmed both November 26 topics as Feed posts and Stories on Instagram and Facebook, at 7:00 a.m. and 10:00 a.m. Nepal time. Both existing TikTok posts for November 26 were also confirmed. See the [verified November 26 schedule](../Marketing/weekly/2026-11-23/posting-review.v003.md). The initial schedule omitted the November 25 owner invitation on Instagram and Facebook. Hotel spotlights await user-provided property details. Sales calls remain with the user.

## Marketing scheduler

The [scheduler](../Marketing/SCHEDULER.md) checks Buffer per channel about 15 minutes before publication and records any capacity delay and Buffer receipt. The user reviewed the six November 27–29 posts and captions in chat and told the Director to proceed. The [approval ledger](../Marketing/weekly/2026-11-23/weekend-user-approval-ledger.v002.json) includes the revised November 27 introduction Feed image. Its exact public media bytes were verified and its three prior Feed targets canceled. The scheduler was enabled again with 30 approved, unique placements waiting. Introductions are scheduled for 10:00 a.m. and owner invitations for noon, with handoffs at 9:45 and 11:45 a.m. Nepal time. No weekend placements were sent directly to Buffer.

The Director checked the live read-only queue query and exercised 15 simulated placements, including a full channel and a lost submission response. The macOS LaunchAgent was removed after the OS denied project access in Documents. The current local worker runs from a session with project access and needs to be restarted after a Mac reboot.
