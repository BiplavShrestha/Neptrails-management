# NepTrails Option B task backlog

Updated November 17, 2026. Discovery stays separate. Marketing and Content work through local Codex runs and versioned files. The user may give Marketing a Discovery analytics screenshot or export, or give a topic and title directly. Marketing owns campaign decisions, evaluation, publishing, and results. Content owns production and creative revisions. The user chooses and approves each release.

The local workflow is implemented in `../Marketing/pipeline/campaign.py`. See [the Marketing run guide](../Marketing/README.md). Marketing and Content still perform creative analysis, image/video production, and review during Codex runs. The scripts save and validate their handoffs. Buffer live verification awaits connected channels, credentials, hosted media and a human-approved release. Predicted success rates await comparable published results.

## MKT-01 — Set up campaign folders and lifecycle

**Owner:** Marketing. **Depends on:** None. **State:** Implemented locally.

Create `Marketing/campaigns/<campaign-id>/` with an index that links the intake, brief, Content batch, evaluation, human approval, Buffer releases, and measured results. Use stable IDs, versioned records, and clear states from draft through published or failed. Record the origin as `discovery_screenshot`, `discovery_export`, or `direct_topic`.

**Done when:** A campaign started from either route can be resumed from its ID and all related versions are traceable without changing older records.

## MKT-02 — Receive Discovery screenshot or export

**Owner:** Marketing. **Depends on:** MKT-01. **State:** Implemented locally.

Add an intake command or agent procedure that accepts a user-provided screenshot, CSV, PDF, or JSON export. Prefer the existing Discovery dashboard CSV with its `section,key,label,value,period` fields. For screenshots, the Marketing agent reads the visible figures and records them in a normalized intake file; the script validates the resulting data and flags uncertain readings for human review. For exports, parse supported fields into the same format. Capture source file and hash, received time, reporting period, filters, metric name, value, unit, and any missing context. Record capture time as unknown when it is absent from the source. Keep record-level contacts and prospect data out of the campaign brief. Preserve the supplied source so the analysis can be checked.

**Done when:** One screenshot and one export can produce reviewable summaries that distinguish visible facts from assumptions and retain the period and source. Uncertain numbers and dates from a screenshot are confirmed by a person or remain unknown. An incomplete screenshot records missing details without inventing them. Discovery app changes are outside this ticket because the user will supply the data manually.

## MKT-03 — Create a campaign from a direct topic and title

**Owner:** Marketing. **Depends on:** MKT-01. **State:** Implemented locally.

Add a command such as `campaign create --topic "Trail sign close-ups" --title "Read the trail signs" --outputs photo,video`. Permit optional area, audience, language, channel, format, and goal. Save the topic and title exactly as supplied and mark the origin as direct user input. Generate the same campaign record used by MKT-02 without requiring a Discovery export.

**Done when:** A topic and title alone create a valid campaign and Content request. Optional fields can be filled later without losing the original user wording.

## MKT-04 — Recommend the topic, area, focus, and Content brief

**Owner:** Marketing. **Depends on:** MKT-02 or MKT-03. **State:** Implemented locally.

Create a local analysis step that turns the normalized input into a proposed topic, area when the evidence supports one, the specific issue or opportunity to focus on, a working title, audience, objective, message, language, channel and format, requested photo or video outputs, sourced claims, and a success metric. When the user supplies the topic or title, keep those instructions as the campaign choice. Put the brief in the campaign folder and hand it to Content through the Director. Allow a decision such as data correction or event planning when a social post would not address the finding.

**Done when:** The brief explains why it recommends its focus, identifies the evidence or user instruction behind each choice, and gives Content enough information to start a photo batch, video, or both.

## CON-01 — Accept the brief and return one batch manifest

**Owner:** Content. **Depends on:** MKT-04. **State:** Implemented locally.

Adapt the existing Photo Development and Video Development workflows to accept a shared campaign request. Keep their current render pipelines. Add a small indexer that returns one versioned manifest with campaign ID, asset ID, theme or shot ID, exact path, format, dimensions or duration, file hash, caption and on-image copy, language, source assets, creative QA, and unresolved factual or publication-rights questions. Label unfinished and revised outputs explicitly. Return the manifest to Marketing.

**Done when:** The existing 11-photo packing batch and one existing video can be indexed, and a new brief can produce a batch that the Marketing evaluator reads without retyping file paths. Every asset links to its actual export and review evidence.

## MKT-05 — Evaluate every completed photo and video

**Owner:** Marketing. **Depends on:** CON-01. **State:** Implemented locally.

Move the existing `evaluate_batch.py` prototype into `Marketing/` and extend its input to the shared batch manifest. The Marketing agent inspects each image or video and supplies criterion ratings and reasons; the script validates ratings, computes a 0–100 editorial readiness score, and ranks comparable assets per channel and format. Include factual accuracy, brand/character consistency, visual and copy clarity, objective fit, and channel format. Return revision requests to Content. Show a posting-time suggestion only when it has relevant channel history and mark its evidence quality.

**Done when:** Every completed asset in a batch receives a traceable review or an explicit skipped reason. The report ranks each platform/format group and explains its scores. Success probability remains unknown until MKT-09 has sufficient observed outcomes to calibrate it.

## MKT-06 — Record the human selection and exact approval

**Owner:** Marketing. **Depends on:** MKT-05. **State:** Implemented locally.

Present the batch, scores, reasons, and timing options to the user. Save the selected asset version, caption, channel, posting action and time for each destination. Bind the approval to a stable release ID and a hash of the exact approved content and destination details. Changes to any approved detail require a new approval before submission. A rejection or revision returns the relevant asset to Content and then Marketing for review.

**Done when:** Editing the media, caption, channel, or time invalidates the prior approval. Each approved destination can be traced to the user-selected asset and evaluation.

## MKT-07 — Publish or schedule through Buffer on multiple channels

**Owner:** Marketing. **Depends on:** MKT-06. **State:** Implemented locally, live verification awaits external setup and an approved release.

Move and extend the existing `buffer_publish.py` prototype into `Marketing/`. Prepare a separate Buffer post for each approved connected channel, with its own caption, media, action, time zone, and channel-specific settings. Host the approved media at a stable direct HTTPS URL for Buffer to fetch. Store a receipt keyed by campaign, release ID, and channel, plus Buffer post ID and status. Handle partial success across channels, ambiguous responses, and repeat runs without duplicate posts. Keep a preview/dry-run entry point before live submission.

**Done when:** A simulated release to two channels creates two correct previews and separate receipts; retrying after one accepted and one failed request only revisits the unresolved channel. Live release requires the user's approved record, connected Buffer channels, usable hosted media, and credentials.

## MKT-08 — Collect published results and send a summary to Discovery

**Owner:** Marketing. **Depends on:** MKT-07. **State:** Implemented locally.

Record Buffer delivery status and actual publish time for each channel. Import comparable post results from user-provided Buffer Insights exports or platform reports. Store metric definitions, numerator/denominator, measurement window, source, and whether a post was paid or organic. Compare outcomes with the campaign objective, record what to change next, and prepare an aggregate summary for Discovery. Keep social engagement and Discovery sales metrics distinct.

**Done when:** A published post can be matched to its approved release and measured result. A failed or cancelled post is recorded and does not appear as a successful outcome.

## MKT-09 — Calibrate success estimates and posting times

**Owner:** Marketing. **Depends on:** MKT-08 and enough comparable published results. **State:** Awaiting comparable published results.

Define a specific target such as saves per 1,000 impressions or clicks per 1,000 views for each channel and format. Compare earlier readiness scores and posting windows with later outcomes using a held-out period or another honest calibration check. Only then show an estimated success percentage with the sample size, target definition, and uncertainty. Until there is enough evidence, show editorial readiness and unknown success probability.

**Done when:** The estimate is checked against real comparable outcomes and users can see the exact target and evidence behind the percentage.

## DIR-01 — Check the full handoff before connecting a live account

**Owner:** Director. **Depends on:** MKT-01 through MKT-08. **State:** Offline end-to-end checks passed using existing media and simulated publishing.

Run one campaign from a supplied analytics export and one from a direct topic/title through Content, Marketing evaluation, human approval, Buffer preview, simulated multi-channel delivery, and result import. Use existing photo and video assets for the first run. Review the outputs and return missing ownership or data questions to the relevant agent.

**Done when:** Both input routes reach a linked campaign record, media changes invalidate approval, and each destination's state and outcome can be followed from the original brief.

## Build order

MKT-01 → MKT-02 and MKT-03 → MKT-04 → CON-01 → MKT-05 → MKT-06 → MKT-07 → MKT-08 → DIR-01. MKT-09 follows after comparable results accumulate.
