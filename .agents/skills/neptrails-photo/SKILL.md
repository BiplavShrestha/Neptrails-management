---
name: neptrails-photo
description: Create an eleven-theme NepTrails photo set from one prompt, using Nepte and Nepti, the approved visual references, and topic-specific Nepali copy.
---

# NepTrails Photo Development

Read [the photo workflow](<../../../Content/Photo Development/agent/workflow.md>).
Treat the user's message as the brief. The standard run produces **eleven
separate finished images** for the same topic: Original, A, B, D, G, H, I, J, 01, 02 and 04.
Use the reference and copy guidance for each layout. Only the official
Nepte and Nepti mascots may appear as characters. Match their artwork and
the NepTrails branding, then adapt the scene and Nepali wording to the topic.

Use the run helper to prepare the jobs, call the image tool once per pending
theme for one standalone image, review each result and save it to its own
folder. Check that all catalog themes are complete before calling the run complete.
Return the run index and the finished images or their links.
