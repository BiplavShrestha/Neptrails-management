# Option B implementation assignment

Requested November 17, 2026. The user asked the Director to assign department agents and build the complete local workflow.

## Owners and scope

| Owner | Assignment | Write scope |
| --- | --- | --- |
| Discovery | Parse supplied dashboard exports and reviewed screenshot transcriptions, preserve evidence and missing context | Marketing intake adapter and its tests, delegated cross-project scope |
| Content | Convert campaign briefs into existing production requests and index actual photo/video outputs for Marketing | Content handoff adapter and its tests, delegated cross-project scope |
| Marketing | Campaign records, direct topic command, briefs, evaluation, human selections, approved releases, Buffer dispatch, delivery and outcomes | Marketing project, excluding the two delegated adapters |
| Director | Coordinate contracts, inspect implementation, install changes, check end-to-end behavior, update backlog status | Director project and reviewed installation of department outputs |

## Expected behavior

The user supplies a Discovery screenshot/export or a direct topic and title. Marketing creates a saved campaign and brief. Content uses the existing photo and video workflows and returns versioned media. Marketing evaluates each completed asset, then the user selects the media, caption, channel and timing. Approved releases support multiple Buffer destinations and record each result separately. Published outcomes remain linked to their original campaign.

## Acceptance

- Direct topics preserve the user's wording and work without analytics input.
- Export and screenshot inputs retain source evidence and uncertainty.
- The Content adapter indexes the existing eleven-photo packing batch and actual character animation, including incomplete outputs.
- Evaluation consumes explicit Marketing reviews and explains its editorial scores.
- Approval binds every release detail and detects later changes.
- Buffer preview works offline. Mocked dispatch verifies multiple channels, partial failure, duplicate prevention and ambiguous responses.
- Delivery and observed performance can be recorded and summarized for Discovery.
- A walkthrough documents commands and the Codex agent steps needed for creative analysis and rendering.

## Completion evidence

Installed in the actual `Marketing/` folder and verified on November 17, 2026 with Python 3.9.6.

- `python3 -B -m unittest discover -s Marketing/tests -v` passed 2 tests covering three complete input routes, the actual eleven-photo batch plus character video, media export and hash checking, exact release approval, multi-channel dispatch, ambiguous outcome reconciliation, duplicate avoidance, and sourced results.
- `python3 -B -m unittest discover -s Marketing/pipeline -p 'test_*.py' -v` passed 17 intake and Content adapter tests.
- `python3 -B Marketing/pipeline/campaign.py setup` found both existing Content workflows. The current environment has no Buffer token and no `pdftotext` executable. Reviewed PDF transcription is available through the same intake contract used for screenshots.
- Buffer responses, analytics input and approval identities in tests were synthetic. Existing media was read and copied into temporary test directories. Creative rendering and Marketing visual review remain Codex agent steps documented in the run guide.
- Implementation and verification wrote Marketing and Director files only. Discovery and Content application/source folders were read-only inputs.

Live publication still needs the connected destination channels, credentials, immutable hosted media and the user's exact release approval. Upload the SHA-named media package to the user's chosen host, then use the live publish command. Delivery confirmation and post metrics are recorded through sourced operator input. Success probability calibration awaits comparable published outcomes.
