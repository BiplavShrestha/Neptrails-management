# Pack the Right Things · v003 revision notes

This new version is based on outputs/pack-the-right-things_v002. The nine themes listed in carry-forward.json were copied without changes, including their prompt, PNG, JPG, and render.json files. Their SHA-256 hashes are recorded in revision-source/carry-forward-hashes.json.

## Revised themes

- story-poster: retained the two-character packing scene, headline, four gear categories, and overall composition. Added the two-line Nepali qualifier that the poster shows selected day-hike items and is not a complete list.
- 04-whats-in-the-pack: retained the overhead layout and eight groups around the open pack, added a folded layer and map inside the bag, applied the same qualifier, and changed the emergency-shelter label to आपत्कालीन आश्रय.

Both outputs use the exact horizontal NepTrails logo asset listed in the brand manifest. ImageGen left a clean header area; the supplied PNG was overlaid with Pillow using alpha compositing and uniform Lanczos scaling. The asset hash and placement are recorded in revision-source/source-manifest.json and each render.json. The original ImageGen outputs and composited inputs are included under revision-source/.

## Review scope

Visual/editorial review checked that each composition remains legible, the requested two mascots are present, category labels match their pictured gear, the qualifier is readable, and the exact logo asset is used. Nepali received an editorial text check only; fluent human language signoff remains pending.

The campaign source remains the National Park Service Ten Essentials page: https://www.nps.gov/articles/10essentials.htm. This is a selected-items visual, not a complete checklist. No publication or external distribution occurred.
