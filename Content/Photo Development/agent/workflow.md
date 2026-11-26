# Photo Development workflow

One prompt starts a single run with one independent photo per selected catalog theme on the same topic.
The [theme catalog](../themes/catalog.json) defines the exact designs and
artwork. The [visual continuity guide](<../../Video Development/references/NepTrails-Marketing-Visual-Continuity.md>)
and [shared asset guide](<../../Video Development/assets/README.md>) govern
Nepte and Nepti's appearance and the NepTrails branding.

## Prepare the whole run

1. Read the prompt and resolve the story, audience, requested characters,
   format and shared facts. Use supplied materials where applicable. Verify
   property, location, access, price, product and availability claims before
   including them. If a map, app screen or property scene is illustrative,
   keep it clearly distinguishable from a documented real example.
2. Draft the exact Nepali words for each theme. Follow the theme's copy
   guidance and choose detail from the topic. A dense subject may need comic
   beats, map labels, a Split Screen checklist or a supporting line. A simple subject may need just one
   line, or no caption if the image communicates it and the user did not
   request text. Give the richer layouts the extra detail, and retain the
   defining structure and breathing room of the sparse layouts. Never carry
   a past topic or headline over just because it appears in a reference.
3. Write a temporary JSON brief yourself. In the Photo Development folder,
   use Python 3.11+ with Pillow. Run:

   ```sh
   python agent/photo_run.py start /absolute/path/to/brief.json
   python agent/photo_run.py status /absolute/path/to/run
   ```

   The helper verifies the shared artwork, creates a numbered run and writes
   a prompt and reference list for every theme. When the repo is read-only to the
   active chat, put the run in a permitted staging directory with
   `start ... --output-dir /absolute/path/to/staging` and save the finished
   run to the project's `outputs/` when file access permits.

## Render and review every theme

For each pending job from `status`:

1. Open and inspect the job's actual source images and the layout tile. Resolve
   paths in `references` from the **Neptrails-Management** repository root.
   Attach the original approved Nepte image, the supporting character
   references, the supplied NepTrails brand PNG from the job, any other
   applicable user image, and the layout reference last. The brand PNG
   governs the logo treatment; older layout samples may show older artwork. Read that job's `prompt.txt`.
2. Use the available reference-based image tool in the session (built-in
   ImageGen in Codex) to generate **one finished standalone image** with that
   prompt and reference set. Create one independent image per theme. Keep
   the same topic across all images and preserve the topic's key message. The
   visual examples are layout references. Any illustration of an app
   screen should avoid unsupported feature or availability claims.
3. Inspect the intended layout, character identity, clear action, readable
   Nepali, factual claims and fidelity to the supplied brand PNG. The only characters allowed are the official
   Nepte and Nepti mascots. Show just the named mascot if the brief asks for
   one. Ignore the human hiker in the master and any other characters shown
   in the style references. A candidate with another character must be revised
   with the same approved references before saving. Record the revised prompt
   in the job's `prompt.txt`.
4. Save the reviewed image (use its absolute local path) with:

   ```sh
   python agent/photo_run.py save /absolute/path/to/run THEME_ID /absolute/path/to/image.png --review "What was visually checked"
   ```

   The helper preserves reviewed exports and writes both formats and a
   source record. Save results sequentially so the index records each one.
5. Continue through the remaining jobs. A run is complete when `status`
   reports all its jobs complete. Give the user the `index.md` and views
   or links for the finished images. If the image tool cannot finish a job,
   report the specific pending theme and keep its prompt. Resume at the
   pending jobs in that same run when the tool is available.

The compositor `agent/render_photo.py` remains available for specific
cutout work using a local background and existing poses. The standard
multi-theme run uses the reference-based image workflow above.

## Expand an earlier run

When the user asks only for newly added themes on an existing topic, create a
new version from the complete current catalog. Carry forward the previous
themes with their original prompts, image files and render records after
checking that their references and hashes match. Record which version supplied
them. Render the pending themes and leave the earlier run available.

## Internal brief

Provide `slug` (lowercase letters, digits and hyphens), `topic` (short label)
and `prompt` (the original request). Add `facts` (an array of verified text
items) and `sources` or input references when relevant. The default brand asset
is `icon`; use `brand_asset: horizontal` or `brand_asset: white-text` in the
brief when the user requests that version. See the [brand asset guide](../assets/brand/README.md).
Set `copy_by_theme`
to an object keyed by all theme IDs in the catalog. Each value may
contain `headline`, `caption` and `labels` (an array). Use an empty object
for a theme without on-image copy. Follow the user's language request if
specified. The user only supplies a normal prompt. Content writes the brief.
