# NepTrails — Content & Marketing Agent
## Codex implementation handover (v1.0)

**Prepared:** 2026-11-03 (Asia/Kathmandu)  
**Project:** NepTrails / NepTrails AI Organization  
**Audience:** Codex implementation agent  
**Stage:** Build one working, local, review-first Content & Marketing agent; integrate Sales later  
**Authority:** This is an implementation handover, **not** authorization to publish content, connect accounts, contact prospects, or run unsupervised tasks.

> **Immediate Codex instruction:** Read this file, `assets/NepTrails-Marketing-Visual-Continuity.md`, and the files in `sources/`. Implement the Content & Marketing agent **inside the target folder already designated by the project owner**. The exact persistent local path was not recoverable from the saved records; do **not** assume that a temporary ChatGPT/Work sandbox path is the user's Mac/repository target. If no target directory is present in the Codex workspace or task instructions, use the current opened repository as context and report the unresolved target path before writing outside it. Prefer a minimal, testable solution over building a multi-agent platform.

---

## 1. Executive objective

Build an operational **Content & Marketing agent** that receives a marketing brief, retrieves NepTrails-approved reference assets and factual sources, drafts social posts/campaign plans/copy and visual-production briefs, validates them, routes outputs for human approval, and records each artifact and decision. This agent should gradually become a production workflow rather than merely a prompt or character generator.

The first practical use case is **NepTrails Facebook marketing** featuring consistent recurring mascots **Nepte** and **Nepti**. The user reviewed a prototype showing completed posts and a preview of how the Facebook page might look. The next phase should make the agent runnable in a Codex-managed project, with reproducible inputs/outputs and acceptance tests. No claim of already-published posts or permanently running agents should be made.

The user intends to **connect this marketing agent to Sales gradually**, after the marketing workflow is reviewed. Implement the integration boundary now, but leave external access disabled.

### Definition of v1 success

The project owner can hand the agent a brief such as “Draft three Nepali Facebook posts introducing NepTrails, one using Nepte, one using Nepti, one together”; the local agent produces reviewable drafts and asset briefs with source provenance, clearly identifies which approved visuals it reused, flags any missing reference/facts, writes a task log, and **does not publish**.

---

## 2. Historical decisions to preserve

1. **Single Content & Marketing agent** for now. Do not automatically split into character designer, copywriter, video editor, etc. Skills/modules may be separate, but one accountable agent owns the department.
2. NepTrails' initial organizational concept has a user-facing **Director**, plus **Sales**, **Content & Marketing**, and **Miscellaneous** logical roles. A Markdown role file is **not** proof that a persistent agent exists.
3. Content & Marketing owns brand/campaign development, verified trail and property content, social drafts, artwork/video production workflows, and publication-readiness checks.
4. Departments may exchange already-authorized facts; the Director controls major new assignments and priorities in the future orchestration design. For the present implementation, create a clean future-facing interface rather than pretending a Director runtime is connected.
5. All externally visible factual claims require substantiation. Distinguish **Discovery** (field documented, not claimed), **Ownership** (verified owner claimed), and **Bookable** (booking request available under verified process). No false claims of availability or instant confirmation.
6. Default output should support **Nepali Facebook copy** where appropriate, along with English when requested.
7. The approved visual reference is an **actual image file**, not a textual description. Use the image in every generation/revision; do not silently substitute new mascots. The exact master image and sample posts are bundled here.
8. The project owner explicitly approves replacing the master image, character design, or brand style. Keep an audit trail of any approved changes.
9. The marketing agent was envisioned with extensible creative capabilities: image creation, Blender/3D, AI video, code-based animation, video editing. In v1, implement working capability detection/adapters and truthful unavailable states; do not claim access to tools that are not installed or authorized.
10. Do not infer a permanent, asynchronous execution service from agent instructions alone. Test the execution runtime and report actual capabilities.

**Source of decisions:** `sources/NepTrails_AI_Organization_Work_Handoff_2026-10-27.md`, `sources/ARCHITECTURE.md`, `sources/CONTENT_MARKETING.md`, `sources/TASK_REGISTER.md`, and `assets/NepTrails-Marketing-Visual-Continuity.md`.

---

## 3. Included visual assets — source of truth

The actual binaries are in `assets/`, not just links or placeholders.

| File | Role | Approval / treatment |
| --- | --- | --- |
| `647FF704-E4C4-43B2-B793-CF3B889F80B0.jpeg` | **Nepte series master v1**: junction/trail post with hiker and Nepte | Explicitly designated the approved master by the October 28 visual continuity document; preserve unchanged. |
| `Meet Nepte and Nepti, Your Trail Guides.png` | Facebook sample showing both mascots | Example composition / depiction; **not** a replacement for the approved Nepte master. |
| `Meet Nepti, your NepTrails hiking guide.png` | Nepti solo Facebook sample | Reference for Nepti appearance; do not assume it has the same formal master designation as Nepte. |
| `Meet Nepte, Your Walking Companion.png` | Nepte solo Facebook sample | Additional sample / comparison aid; **not** an approved substitute master. |
| `NepTrails-Marketing-Visual-Continuity.md` | Brand and character handling requirements | Normative visual consistency procedure. |

**Master reference identity:** `Nepte series — master v1`  
**Original master filename:** `647FF704-E4C4-43B2-B793-CF3B889F80B0.jpeg`  
**Historic Library ID:** `libfile_0a0db4d6c57c8191af42b2b5c3c5f070` (use the **bundled local JPEG** in Codex; the Library ID may not resolve there).

**Visual identity in the approved Nepte series:** rounded white humanoid mascot, black oval eyes, pink/rosy cheeks, olive hiking hat and vest, yellow scarf, backpack, boots, polished 3D-styled illustration, dark green and golden yellow NepTrails identity.

**Crucial rules:**
- Each image brief must name a `master_reference_path`, with a file hash, and attach/load the master binary in the image tool's actual input. Merely inserting the master image's description into the prompt is insufficient.
- Keep proportions, key facial features, outfit, props, overall 3D look, logos, and brand palette consistent. Environments, camera angles, scene content and captions can change.
- Compare outputs with the **master**, not only the last generated derivative, to prevent visual drift.
- If the generator cannot accept reference images, mark **Blocked — reference-image input unsupported**. Do not knowingly generate a visually unrelated replacement and label it approved.
- If the master is missing or unreadable, mark **Blocked — missing approved reference**. Do not silently fall back to a sample image.
- Before replacing the approved master, record explicit approval, new version, and all affected deliverables.
- Sample images demonstrate style, but may contain generative text imperfections. Verify Devanagari typography, NepTrails spelling, image claims and geographic representation before approval.
- A standalone editable logo file was not verified in the saved sources; do not invent an official logo asset or assume embedded logo art is an authorized vector master.

Suggested relative Markdown previews:

![Approved Nepte series master v1](assets/647FF704-E4C4-43B2-B793-CF3B889F80B0.jpeg)

![Nepte and Nepti example post](assets/Meet%20Nepte%20and%20Nepti,%20Your%20Trail%20Guides.png)

![Nepti example post](assets/Meet%20Nepti,%20your%20NepTrails%20hiking%20guide.png)

---

## 4. Scope, non-goals, and approval boundaries

### In scope for phase 1
- A runnable local agent entrypoint (CLI, task runner, or repo-native agent configuration), documented setup, deterministic tests, and repeatable task execution.
- Brand guide and asset registry; copy drafts; content calendar suggestions; image-production briefs; asset comparison/review workflow; post metadata and revision history.
- Markdown/JSON output artifacts that a human can edit, audit and eventually give to a publisher.
- Source fact review, missing-data questions, consent gate, and publication-readiness checklist.
- A safe mock or file-based stub for future Sales handoff.
- Optional creative-tool adapters **only if genuinely available**, disabled by default until configured.

### Explicitly out of scope for phase 1
- Posting to live Facebook/Instagram/LinkedIn or scheduling external posts without explicit future authorization.
- Logging into Meta, Google, Buffer, Gemini, Flow, or other accounts; entering credentials; scraping private accounts.
- Sending customer or property-owner messages, collecting private contact data without consent, or writing to production Sales/CRM/booking systems.
- Running continuous background tasks without an actual supported scheduler/runtime and authorization.
- Inventing new official brand assets, definitive trail geography, facility claims, owner consent, or property pricing.
- Full organization-wide autonomous Director/Sales orchestration; build only the marketing component now.

### Required statuses
`Proposed` → `Drafting` → `Internal QA` → `Ready for user review` → `Approved for publication` → `Published` (the last two require independently recorded approvals/evidence). Include `Blocked`, `Needs facts`, `Revision requested`, and `Cancelled` where applicable. No automatic jump from `Draft` to `Published`.

---

## 5. Functional workflow (the default happy path)

1. **Intake:** Receive brief (`campaign`, `objective`, `audience`, `platform`, `language`, `post_count`, `format`, `deadline`, source links, character choice, special constraints). Assign task ID.
2. **Load project policy:** Read agent instructions, approved brand assets registry, current master, source guidelines, recent approved/rejected outputs and task log.
3. **Fact collection:** Identify supplied factual evidence (field-verified trail information, approved property descriptions, explicitly supplied owner facts); label unknowns. Do not invent facts.
4. **Creative plan:** Generate concepts, content pillars, sequence and asset needs. Use a consistent post spec: objective, hook, caption, CTA, image concept, reference paths, intended audience, assertions and evidence, hashtags where relevant.
5. **Production:** Produce copy drafts and either image drafts via a configured reference-capable tool or precise production briefs plus explicit `blocked/unavailable` status. For video later, use a tool adapter with recorded inputs and export metadata.
6. **Quality checks:** Brand consistency, factual attribution, language/Devanagari, text fit, rights/consent, platform format, private info leakage, approval state.
7. **Review bundle:** Create human-readable `brief.md`, `posts.md`, `qa.md`, `assets-manifest.json`, and any images under one task folder. Mark missing sources clearly.
8. **Human feedback:** Track requested changes and new versions; preserve original references and earlier outputs; never overwrite history silently.
9. **Final delivery:** Mark `Ready for user review`, not `Published`. Record approved/published states only after actual confirmation.
10. **Future Sales step:** When authorized, accept sanitized Sales facts via an interface with provenance and consent flags. No direct Sales connection in the initial build.

---

## 6. Proposed implementation layout (adapt to the actual existing repo)

**Do not create a new random root folder.** Use the user's selected Codex workspace path. These are *relative* recommended entries, not instructions to move existing files:

```text
<TARGET_DIRECTORY>/
  AGENTS.md                    # Instruction and authority boundaries for Codex/agent
  README.md                    # How to install, invoke, test and review
  agent/
    content_marketing.md       # Role, policy, capabilities, editorial rules
    prompts/                  # Versioned intake/draft/QA/revise templates
    skills/                   # Optional image, 3D, video, editing adapters
  config/
    brand.json                 # Style/character registry + pinned references
    integrations.example.json # All external connections disabled by default
  references/
    masters/                  # Untouched approved master image
    samples/                  # Other supplied samples
    provenance.json           # Asset origin, hash, approval level, usage
  schemas/
    brief.schema.json
    post.schema.json
    review.schema.json
    sales_handoff.schema.json
  tasks/
    YYYY-MM-DD_task-slug/
      brief.md
      posts.md
      qa.md
      assets/
      task.json
      decisions.md
      handoff.md
  tests/
    test_asset_registry.*
    test_no_reference_block.*
    test_no_unapproved_publish.*
    test_fact_checks.*
    test_output_contract.*
```

If the repository already has its own agent/task protocol or structure, use it rather than imposing this layout. Preserve existing `AGENTS.md` and related governance files unless the owner has approved edits. The original task folder convention in another NepTrails repository used date-prefixed task folders; reuse that convention when appropriate.

### Technology choices
- First inspect the target repository, language and runtime conventions. Avoid adding a heavyweight framework merely to implement a markdown-based workflow.
- Use simple file-based contracts, schemas, and checks initially; adapters should be replaceable later.
- If true multi-agent orchestration, image generation, or scheduler plugins are absent, state the limitation and create runnable local stubs/tests instead of deceptive simulated success.
- Keep all external accounts and secrets out of the repository; use `.env.example` (no credentials), explicit integration gates, minimal permissions and secret storage through the existing environment.

---

## 7. Suggested data contracts

### Input brief example

```json
{
  "task_id": "CM-2026-11-03-001",
  "campaign": "Meet your NepTrails trail guides",
  "objective": "Introduce NepTrails and recurring mascots",
  "platform": "facebook",
  "language": "ne",
  "post_count": 3,
  "characters": ["Nepte", "Nepti"],
  "publication_authorized": false,
  "reference_master": "references/masters/647FF704-E4C4-43B2-B793-CF3B889F80B0.jpeg",
  "evidence": [],
  "notes": "Draft for review; no live posting"
}
```

### Post record fields
`post_id`, `task_id`, `status`, `platform`, `language`, `audience`, `caption`, `cta`, `visual_brief`, `character_ids`, `master_reference_path`, `master_sha256`, `other_reference_paths`, `generated_asset_paths`, `factual_claims`, `evidence_refs`, `consent_status`, `qa_results`, `approval_record`, `revision_history`, `publication_record`.

### Asset provenance manifest
Each file: `id`, `filename`, `sha256`, `role` (`master`/`sample`/`draft`), `character`, `approval_level`, `approval_date` (when known), `source_file_id` (optional), `immutable`, `license_or_use_basis` (known/unknown), `parent_reference_id`, `generation_tool`, `generation_prompt`, `created_at`, `qa_notes`. Set any unknown value to `null` or `unverified`, not an invented fact.

### Audit log entries
`timestamp_nst`, `actor`, `task_id`, `operation`, `inputs`, `outputs`, `changed_fields`, `reason`, `approval_reference`, `result`. Logs must never include passwords or private owner contact details.

---

## 8. Sales integration — explicitly later

**Phase 1:** No live connection. Maintain a test contract and stub. An import example may include a fictional property with consent unknown and no phone number; the marketing agent must reject unsupported public-booking claims.

**Phase 2 (only after authorization):** Read-only intake of approved, sanitized Sales facts: `property_id`, `listing_stage`, `verified_name`, `verified_location`, `verified_features`, `verified_access`, `media_use_approved`, `publication_consent`, `source_reference`, `last_verified_at`, `owner_approved_public_contact` (only when explicitly allowed). Reject stale/unverified facts, protect private discovery phone numbers, and mark incomplete claims `Needs facts`.

**Phase 3 (later):** Human-reviewed requests from Marketing to Sales for missing proof/consent or campaign materials; approvals and outcome tracking. No Marketing-to-Sales data writes or customer outreach unless separately authorized. Preserve organizational accountability and Director priority rules.

**Booking language:** Do not describe a Discovery property as Bookable, or imply instant booking confirmation. Early supported flow is request → owner confirms → customer pays → booking confirmed, when evidence validates it.

---

## 9. Creative capabilities: staged plan

| Capability | v1 requirement | Later extension |
| --- | --- | --- |
| Nepali/English social copy | Working draft/edit/review | Multichannel series & localization |
| Static visuals | Provenance + reference-aware production path; no unsupported imitation | Approved image generation and comparison |
| Canva/graphic editing | Optional export protocol, not presumed | Editable templates and automated QA |
| Blender/3D | Capability detection and documented adapter stub | Mascot rigs/scenes and rendered assets |
| AI video / Google Flow / other services | Storyboard/script schema, disabled external adapter | Tool-specific production with approval |
| Code-based animation/video editing | Templates or adapters only if runtime available | Render pipeline / video asset versioning |
| Social scheduling/publishing | Export-only; **no credentials** | Explicitly authorized provider integration |

Agent chooses the best *available* production method within constraints and should not falsely promise a finished rendered output when only a script/prompt was produced.

---

## 10. Tests and acceptance criteria

Codex must build and run tests (adjust exact commands for the chosen runtime) demonstrating:

1. **Approved master present:** Registry points to exact bundled master and verifies its SHA-256; masters are not silently rewritten.
2. **Missing reference:** If master is absent, an image task returns `Blocked — missing approved reference`; no substituted mascot output.
3. **Reference-capable generation:** If an image generator is configured, prove the actual JPEG was passed as an image input, not merely its filename in the prompt; otherwise report capability unavailable.
4. **Character/style QA:** Every image output compares against master and reports review status; no claim of exact identity based only on a text description.
5. **No publication:** No publishing, scheduling, messages, API calls or account connections during the test; `publication_authorized=false` is enforced.
6. **No invented claims:** A sample Discovery property with unknown owner consent cannot be described as available for instant booking.
7. **Traceability:** Each task includes inputs, asset hashes, drafts, fact references, QA decisions and revisions.
8. **Language check:** Nepali post copy is reviewed for readable Devanagari and image text accuracy; record warnings if automated check is insufficient.
9. **Future Sales stub:** Read-only schema validates fields, rejects missing consent, and performs no network calls.
10. **Existing repo compatibility:** Respect configured task protocol, documented invocation, no unrelated modifications; run local tests and report actual results.

### Final Codex delivery
- Implemented source/config files and test fixtures in the designated directory.
- README with local invocation examples, prerequisites and explicit unavailable capabilities.
- One sample run producing **three draft Facebook posts** with Nepte/Nepti references and QA logs (no publishing).
- Test results, list of files changed, known limitations, remaining credentials/permissions needed for later phases.
- Clear next step for connecting to Sales (read-only first), with no premature integration.

---

## 11. Suggested pilot content — proposals, not existing publications

**Pilot series: “Meet your NepTrails guides”**

- **Post A — Nepte:** Introduce Nepte as a welcoming trail companion. Use approved master image, or draft a visually consistent variant only when a reference-capable generator and manual review exist.
- **Post B — Nepti:** Introduce Nepti. Use provided Nepti sample for visual guidance; request explicit approval before designating a separate Nepti master.
- **Post C — Nepte and Nepti:** Introduce both, with short Nepali copy about local trails and friendly guidance. Use the supplied joint post as a reference, not as evidence of a live publication.

Focus on platform introduction and trail discovery. Avoid invented live inventory, opening hours, route difficulty, prices, permissions, availability or exact geography. Keep a consistent, human-reviewable content and creative plan.

---

## 12. Execution instructions to Codex (copy/paste)

> Implement the NepTrails Content & Marketing agent in the **existing project directory I designated**. Use `CODEX_HANDOVER.md` as the acceptance brief, read all bundled `sources/` decisions and the visual continuity document, and ingest the **actual bundled image assets**. Do not regenerate or replace the approved Nepte master. Start by inspecting repository conventions and task/AGENTS instructions, then implement the smallest runnable review-first agent, asset registry with hashes, prompts/skills, schemas, audit log, and tests. Produce three draft Facebook posts for review without any external publishing, account access, CRM/Sales integration, or customer outreach. If the specified target directory is unavailable, do not invent or write to a different permanent location; identify the missing path. Report changed files, test evidence, blocked capabilities, and what remains before optional read-only Sales integration.

---

## 13. Open items / decisions not established in recovered history

- Exact **permanent local folder/repository path** for this implementation; use the one provided in Codex workspace, do not confuse a temporary ChatGPT/Work sandbox with a durable local path.
- Runtime/stack, code organization, availability of approved image-generation and animation tools, and whether real scheduling is supported.
- Independent formally approved **Nepti master** asset, if the owner wants one rather than treating the sample as a provisional visual reference.
- Official separate vector logo/brand kit and publication rights metadata for every asset.
- Which actual Facebook page, roles, permissions and scheduler will be connected in a later approved phase.
- Which Sales datasets and consent statuses are approved for eventual sharing.

Do not block basic offline drafting on these open items. Do block operations that require missing assets, permissions, factual evidence, or external service access.
