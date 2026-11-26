# Agent setup — November 15, 2026

The outer workspace now has a Director and three department owners configured
for Codex. Discovery owns the existing inner application, Marketing owns its
planned folder, and Content owns its creative projects. The user requested this
folder-based structure; application staff roles and database permissions are
separate from these agent responsibilities.

## Files added

- `AGENTS.md` and `README.md` at the outer workspace root.
- `.codex/config.toml` and `.codex/agents/director.toml`, `discovery.toml`,
  `marketing.toml`, and `content.toml`.
- `Director/README.md`, `PROJECTS.md`, `BRIEF_TEMPLATE.md`, and this report.
- `Marketing/AGENTS.md` and `Marketing/README.md`.
- `Content/AGENTS.md` and `Content/README.md`.

The outer root documentation paths were absent at the start after the existing
application relocation. Their new contents describe the multi-project workspace.

## Files updated

- `Neptrails-Discovery-and-Sales-Management-System/AGENTS.md`: identifies Discovery
  as the project owner and distinguishes application code from campaign planning.
- `Content/Video Development/AGENTS.md` and `README.md`: assign the project to
  Content under the Director while retaining production requirements.
- `Content/Video Development/agent/workflow.md`: names the Content production
  owner and describes incoming briefs.
- `Content/Video Development/references/README.md`: identifies the copied combined
  Content & Marketing documents as historical context for the new structure.

## Validation

Validated with the installed `codex-cli 0.166.0-alpha.6`:

- Python 3.12 `tomllib` parsed the project settings and all four agent files.
  Each named file has `name`, `description`, and `developer_instructions`.
- All 33 local Markdown links present in the initial setup documents resolved.
- `codex app-server --strict-config --print-startup-config` exited successfully.
- `codex debug prompt-input` loaded the root Director instructions and included
  the descriptions of all four custom agents in the native model-visible prompt.
  Only presence checks were retained; the full prompt was not saved in the project.
- SHA-256 comparisons found no changes in the 338 existing files tracked under
  application `src/`, `prisma/`, and original character assets.
- Reviewed diffs for the five updated existing instruction and documentation files.

The first prompt diagnostic attempt used an unsupported `--strict-config` flag
with `codex debug`; the corrected command succeeded. The prompt diagnostic needed
the tool's approval check because the workspace sandbox blocked the native CLI
diagnostic. Installing `.codex/` files also used the protected-path approval flow.

Application tests, builds, and Prisma commands were not needed for these
configuration and documentation changes. No model task, campaign, publication,
or live database operation was run as a setup test.

## Current limits and next use

The native configurations and instructions are ready for tasks. They are loaded
when a Codex session starts; an existing chat may need a fresh session to select
new custom roles. Folder ownership is an instruction boundary, not filesystem
isolation. Models and permissions inherit from the session.

Marketing stays planned until the user provides a first brief. The agents run
during assigned Codex tasks; there is no permanent background service. The working
tree already contained an application-folder relocation, which should be considered
when reviewing a future commit.

Recommended first task:

> Director, review the Discovery and Content projects and recommend the next
> priority. Keep Marketing planned for later.

The configuration format and instruction discovery follow the official
[custom agent documentation](https://learn.chatgpt.com/docs/agent-configuration/subagents)
and [AGENTS.md documentation](https://learn.chatgpt.com/docs/agent-configuration/agents-md).
