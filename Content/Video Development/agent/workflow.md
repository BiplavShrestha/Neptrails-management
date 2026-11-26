# Content production workflow

The Content agent owns the creative work in this folder and reports to the outer
Director. It can use a direct user brief or a Marketing brief passed through the
Director. This file defines production steps; `prepare_review.py` provides local
checks and review snapshots. There is no autonomous service or external API connection.

## Intake and drafting

1. Read the user's brief and this workspace's scope. Capture campaign, objective, audience, language, channel, requested duration and constraints. `example-brief.json` is an editable starting point.
2. Verify `assets/manifest.json` against the original files. Read the visual continuity guide and inspect the actual character images.
3. Separate supplied facts from creative proposals and missing evidence. For every factual assertion, record `claim`, `source` and whether verification was actually completed. A supplied source string alone does not prove truth.
4. Draft the video in `scripts/`, and its storyboard and supporting captions in `drafts/`. Each visual brief must identify the exact master path/hash and supplemental references. Use Nepali by default for this introductory example; use English when requested.
5. Run `python3 agent/prepare_review.py agent/example-brief.json` after updating the brief's paths. It checks originals, reads only local files, records missing fact evidence and creates a new version under `drafts/reviews/`.
6. Review dialogue, text fit, claims and reference use with the user. Record feedback in the review folder. Save revisions as new source versions and prepare another bundle; preserve earlier reviews.

## Visual production

Current capabilities: written scripts, storyboards, captions and free local character animation. `prepare_characters.py` separates the actual reference pixels into transparent bodies and limb layers. `render_characters.py` animates the legs and raised arms in an illustrated travel scene, synthesizes original instrumental audio, composes frames with Swift/CoreGraphics and encodes a 15-second H.264/AAC MP4 using FFmpeg. It decodes all 450 video frames, checks audio and duration, and exports preview frames and a render manifest. See `CHARACTER_RENDERING.md`. The earlier `render_travel.py` remains a separate poster-montage renderer.

`prepare_review.py` reports these renderers as separate capabilities; packaging a written review does not itself render media. The current character motion is 2D articulated cutout animation. New generative images, 3D character generation, voice synthesis and publishing remain unconfigured. The user requires free or open-source tools for this production scope.

When the user chooses a production method, use its actual image input to attach the master JPEG on every generation/revision, plus Nepti and joint references as relevant. If reference input is unsupported, mark the visual task `Blocked — reference-image input unsupported`. If the master is missing, mark `Blocked — missing approved reference`. Never fall back to a different mascot.

Record tool, prompt, attached image paths and hashes, resulting media paths and manual comparison results. Keep generated media outside `assets/characters/`. Human review must cover character identity, Nepali text, logo treatment and any claims. Do not report a visual match without inspecting the generated output.

## Review states

The helper records `Proposed` → `Drafting` → `Internal QA` → `Ready for user review`, or `Blocked` / `Needs facts`. These states describe the local written package. Human feedback may record `Revision requested` or `Cancelled` in a separate review note.

`Approved for publication` and `Published` require separately recorded explicit user approval and actual publication evidence. The helper cannot set those states, publish, schedule, contact anyone or write Sales records. An input setting `publication_authorized` to true is rejected.

## Future Sales handoff

No Sales system is connected. A later local handoff would need sanitized verified facts, a source and verification date, correct Discovery/Ownership/Bookable stage, publication consent and media permission. Private phone numbers and credentials do not belong in this workspace. `validate_sales_handoff()` is a validation-only stub: it checks the required evidence/consent flags, a 90-day maximum evidence age for this draft contract, and prohibits instant-confirmation claims. The age limit is provisional and must be reviewed before a real integration.

## Suggested request to resume

> Read this folder's README, scope and agent/workflow.md. Use the actual character assets and my brief to revise the Nepte/Nepti video script, storyboard and captions. Preserve the originals, identify missing facts and prepare a new local review bundle.
