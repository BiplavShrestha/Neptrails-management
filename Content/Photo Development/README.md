# NepTrails Photo Development

In Codex, open **Neptrails-Management** and give Content a prompt:

> $neptrails-photo Create photos of Nepte and Nepti discovering new hotels.
> Use Nepali wording that fits each theme.

One prompt creates **eleven separate images** on the same topic. They share
the approved Nepte and Nepti artwork and NepTrails branding. Each uses its
own layout and only as much Nepali text as the subject and design need.

| Theme | What defines it |
| --- | --- |
| Original · Trail Junction Story | A scene that shows the main action, with a short headline and explanation when useful |
| A · Cinematic Full Bleed | A dramatic scene that fills the frame |
| B · Phone Hero | The phone is the focal point, with the characters around it |
| D · Three-Panel Comic | Three frames can show a sequence or explain a process |
| G · Topo Map Diorama | A miniature terrain model with paths, pins or labels when useful |
| H · Split Screen | Character-led scene on one side, a clean explanation or checklist on the other |
| I · Sticker Poster | Bold outlines, punchy colors and a short hook |
| J · Misty Minimalist | A small scene with generous space and restrained copy |
| 01 · Plan the Hike | An over-the-shoulder view of the characters using a planning prop |
| 02 · Trail Sign Close-up | A close view of one sign or topic object between the characters |
| 04 · What's in the Pack? | A top-down flat lay with an open pack and well-spaced items |

Each run gets a versioned folder in `outputs/` with an `index.md`, the
brief, eleven prompts, and individual PNG and JPEG exports. Unfinished
themes stay pending so Content can resume the run.

The [neptrails-photo skill](<../../.agents/skills/neptrails-photo/SKILL.md>)
uses the image tool in Codex, the [theme references](themes/REFERENCE_NOTES.md),
and the original [character artwork](<../Video Development/assets/README.md>).
New runs use the supplied [NepTrails icon and logos](assets/brand/README.md),
with the icon selected by default.
Open a new Codex chat in this project if the updated skill has not appeared.

From the repository root, you can also run the prompt with Codex CLI
when that session has access to the image tool:

```sh
codex exec --sandbox workspace-write '$neptrails-photo Create photos of Nepte and Nepti discovering new hotels.'
```

The [workflow](agent/workflow.md) describes the internal run helper. It
uses Python 3.11+ and Pillow. If Pillow is unavailable, install the project
dependency in a local environment using `requirements.txt`.
