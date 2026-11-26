# NepTrails Marketing workflow

Marketing turns a user topic or supplied Discovery evidence into a campaign brief. Content uses its existing Codex photo and video workflows, then returns versioned exports. Marketing scores the batch and prepares a release for human approval. Buffer submits each destination separately. Marketing imports actual results and prepares an aggregate summary to hand back to Discovery.

## Start a campaign

Run these commands from the NepTrails Management project. The script uses Python 3.9 or later and the standard library. PDF text extraction optionally uses `pdftotext`. The existing photo pipeline uses image generation in Codex. Its generated run command selects a local Python 3.11+ interpreter with Pillow >=10,<14 when one is available; set `NEPTRAILS_PHOTO_PYTHON=/absolute/path/to/python3.12` before `prepare-content` to choose a specific compatible environment. The handoff states when its fallback interpreter has not been verified. Video production uses the tools documented by Content. `setup` reports local paths and whether a Buffer token is set.

```sh
cd /Users/biplavshrestha_office/Documents/Github/Neptrails-Management
python3 -B Marketing/pipeline/campaign.py setup
python3 -B Marketing/pipeline/campaign.py create --campaign-id trail-signs --topic 'Trail sign close-ups' --title 'Read the trail signs' --outputs photo,video
python3 -B Marketing/pipeline/campaign.py prepare-content trail-signs
```

Keep the printed campaign ID. Files live in `Marketing/campaigns/<campaign-id>/` and the index points to the current records. Older revisions stay under `history/`. Use `--campaigns-root /absolute/path` before the subcommand to work in another directory. Also place `--project-root` before the subcommand if the Content folders are in a different checkout.

### Start from Discovery evidence

Supply a redacted screenshot, a CSV/JSON with dashboard metric rows, or a supported PDF. The display-only screenshot route needs reviewed transcription. The source record stores the path and hash, so keep the redacted original at that path.

```sh
python3 -B Marketing/pipeline/campaign.py create --campaign-id discovery-example --source /path/to/dashboard.csv
python3 -B Marketing/pipeline/campaign.py brief discovery-example

python3 -B Marketing/pipeline/campaign.py transcription-template --source /path/to/dashboard.png > transcription.json
python3 -B Marketing/pipeline/campaign.py create --campaign-id screenshot-example --source /path/to/dashboard.png
python3 -B Marketing/pipeline/campaign.py intake screenshot-example --transcription transcription.json
```

Before importing the transcription, fill in the reviewer, timestamp with a timezone offset, and verified values in `metrics`. Every metric needs `section`, `key`, `label`, `value` and `period`. Items with unresolved figures or reporting periods can remain out of the confirmed rows. The intake reports missing context. Keep contact records and prospect-level data in Discovery.

Marketing reviews the recommendation and chooses the campaign action. Save a brief decision such as the following in `brief-decisions.json` when an evidence-backed topic or cautious evergreen post is appropriate. The brief can also carry audience, objective, area, language, platform, format, call to action, success metric and measurement window. Only include verified claims with a source.

```json
{
  "publication_action": "social_post",
  "rationale": "The export supports an internal workload review. The separate evergreen post uses approved public trail guidance.",
  "claims": [
    {"claim": "Use an example claim only after verification.", "verified": false, "source": ""}
  ]
}
```

```sh
python3 -B Marketing/pipeline/campaign.py brief discovery-example --input brief-decisions.json
python3 -B Marketing/pipeline/campaign.py prepare-content discovery-example
```

For an internal action, record `publication_action` as `internal_review` and hand the finding back through the Director. Use `brief CAMPAIGN --input FILE --user-directed` when the user explicitly revises their original wording.

## Produce and review Content

Give Content the `request_markdown` returned by `prepare-content`. The handoff also returns a photo brief and the command to stage the existing photo workflow, and a video request and workflow path. Content follows those instructions in Codex, produces the requested exports, and hands their run directories back to Marketing. Preparing the brief stages the request so the agent can write the copy, use the photo tools, and render the video in separate Content work.

```sh
python3 -B Marketing/pipeline/campaign.py attach trail-signs --source /path/to/photo-run /path/to/video-run
python3 -B Marketing/pipeline/campaign.py review-template trail-signs > ratings.json
python3 -B Marketing/pipeline/campaign.py evaluate trail-signs --input ratings.json
```

When a revised run contains the complete replacement batch, pass `--replace` with all the run directories that should stay current. The older batch remains in campaign history. A fresh review template is required for the current batch.

```sh
python3 -B Marketing/pipeline/campaign.py attach trail-signs --replace --source /path/to/revised-photo-run /path/to/video-run
```

Marketing views every complete image and video and fills in `reviewer`, the integer ratings from 0 to 5, and a reason per criterion. The template already lists each asset ID, file hash and proposed platform/format. For an extra channel or format, duplicate an asset's review row and evaluate it for the new placement. A skipped review uses `skip_reason` in place of `ratings`, `reasons` and `revision_request`. A revision request holds that asset until Content returns a revised export and Marketing reviews it. In-progress or integrity-mismatched exports are listed as pending.

Readiness is a 0–100 editorial score based on objective fit, hook, clarity, factual accuracy, brand fit and platform fit. Success probability remains unknown. To compare posting windows, add rows to `posting_slots` with the platform, post format, future `publish_at` with timezone offset, historical source and `history` object with `metric`, `average` and `post_count`. Use comparable history for the same success metric. The recommended slot is empty without relevant history.

## Approve and submit through Buffer

To approve a photo or video release and hold it in the queue until its handoff is due, use [the NepTrails scheduler](SCHEDULER.md).

### Keep the Buffer key local and verify it

The CLI accepts `BUFFER_API_TOKEN` from the process environment. If that variable
is absent, it reads `Marketing/.env.local`. That file must be owned by the current
user, have no group or other permissions (`chmod 600 Marketing/.env.local`), and
contain exactly one unquoted line in this form:

```text
BUFFER_API_TOKEN=YOUR_KEY_HERE
```

The file is ignored by Git. Edit it as a private file; do not source it as a shell
script, paste the real key into commands, or add it to campaign JSON. The parser
does not execute shell syntax. The process environment takes precedence over the
local file. `setup` reports only whether a key is available and its source.

```sh
python3 -B Marketing/pipeline/campaign.py setup
python3 -B Marketing/pipeline/campaign.py verify-buffer
```

`verify-buffer` makes one read-only Buffer GraphQL `account { id }` query and
returns only authentication status, never the key or account ID. It creates no
post and needs no connected social channel. A successful check means the key can
authenticate; it does not authorize publication or prove that a channel is
connected. See [Buffer's Quick Start](https://developers.buffer.com/guides/getting-started.html).

For a local upload package, stage exact bytes from the current Content batch in a directory you choose. The command returns a direct URL and local path for every completed asset, using its SHA256 hash as the filename.

```sh
python3 -B Marketing/pipeline/campaign.py export-media trail-signs --output-dir /path/to/upload-package --base-url https://media.example.com/neptrails > hosted-media.json
```

Use your own host and replace the example URL. Upload only the selected exports you intend to use, preserving the generated filenames. This command prepares local copies and does not connect to a host.

```sh
python3 -B Marketing/pipeline/campaign.py release-template trail-signs > selection.json
python3 -B Marketing/pipeline/campaign.py release trail-signs --input selection.json
python3 -B Marketing/pipeline/campaign.py publish trail-signs RELEASE_ID
python3 -B Marketing/pipeline/campaign.py approve trail-signs RELEASE_ID --by 'Human approver' --digest RELEASE_DIGEST
```

Fill in the reviewed asset ID and the exact caption, actual Buffer channel ID and direct media URL for each destination. Choose `"action": "now"` or `"action": "schedule"` with a timezone-aware `publish_at` such as `2030-01-01T18:30:00+05:45`. That example represents 6:30 p.m. in Nepal. Add the channel-specific Buffer `metadata` where its format requires it. Review each payload in the preview, then use the release ID and full digest printed by the release or preview. A changed asset, caption, URL, channel or time needs a new release and approval.

For live use, connect the destinations in Buffer, provide `BUFFER_API_TOKEN` through the private local file or process environment, and host each approved export at an immutable direct public HTTPS URL. A URL containing the file hash is one way to preserve those bytes through the scheduled time. When `--execute` runs, the CLI verifies the local file and checks the hosted bytes against that hash before submitting. Buffer fetches the media again when the post publishes. [Buffer media hosting](https://developers.buffer.com/guides/hosting-media.html) · [Buffer scheduling](https://developers.buffer.com/guides/posts-and-scheduling.html)

```sh
python3 -B Marketing/pipeline/campaign.py publish trail-signs RELEASE_ID --execute
```

Each target has its own receipt and Buffer response. Repeating an accepted target returns its prior receipt. A definitive rejection can be retried, while an unknown or interrupted response needs reconciliation against Buffer first. After an ambiguous attempt, record a known matching post ID through `delivery` or record `not_submitted` with evidence that the post is absent. An accepted response is a submission receipt. Confirm actual publishing in Buffer.

## Log delivery and results

```sh
python3 -B Marketing/pipeline/campaign.py delivery-template trail-signs RELEASE_ID --channel CHANNEL_ID > delivery.json
python3 -B Marketing/pipeline/campaign.py delivery trail-signs RELEASE_ID --input delivery.json
python3 -B Marketing/pipeline/campaign.py results-template trail-signs RELEASE_ID > results.json
python3 -B Marketing/pipeline/campaign.py results trail-signs RELEASE_ID --input results.json
python3 -B Marketing/pipeline/campaign.py status trail-signs
python3 -B Marketing/pipeline/campaign.py summary trail-signs
```

Fill each delivery record with its observed state and source. Use the exact Buffer post ID and an observed publish time for the `published` state. Remove the `actual_publish_at` field for other states. For a verified `not_submitted` reconciliation, also remove `buffer_post_id`.

For results, transcribe per-post figures from Buffer Insights or the native platform report with the exact metric definition, numerator, denominator, scale, measurement window, paid/organic status and source. For example, the numerator for saves per 1,000 impressions is saves, the denominator is impressions, and the scale is 1,000. Add a `next_action` if the evidence warrants one. The aggregate summary can go to Discovery through the Director. The summary reports social outcomes by platform, format, metric, window duration, scale and paid/organic status.

## Check locally

```sh
python3 -B -m unittest discover -s Marketing/tests -v
python3 -B -m unittest discover -s Marketing/pipeline -p 'test_*.py' -v
```

The workflow tests use the existing packing-photo batch and character video, synthetic analytics and mocked Buffer submission. They use a temporary campaign directory.

## Public photo media

For the separate public marketing R2 bucket, exact photo approval and verified upload, see [R2 media setup](R2_MEDIA.md).
