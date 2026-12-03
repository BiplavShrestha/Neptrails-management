# NepTrails workspace

A Director coordinates four project agents.

```text
Director
├── Discovery → Neptrails-Discovery-and-Sales-Management-System/
├── Marketing → Marketing/                         (planned)
├── Content   → Content/
└── Miscellaneous (Incubator) → Miscellaneous/
```

The main Codex chat acts as Director and delegates work to the relevant project
owner. [Responsibilities and handoffs](Director/README.md) explain each role;
[project status](Director/PROJECTS.md) records ownership and current readiness.

## Start using the team

Open this outer folder as the Codex project. For a fresh session, say:

> Director, review the project overview and recommend the next priority.

For an assignment, say for example:

> Director, ask the Discovery agent to investigate the issue I describe below.
> Review its findings and tell me what should change.

Or address an owner directly:

> Content agent, use the existing Nepte and Nepti references to draft a new
> 15-second video script. Save a new draft for review.

The native custom agent definitions are in `.codex/agents/`. The root
[`AGENTS.md`](AGENTS.md) gives the main chat its Director role. The agents inherit
the session's model and permissions. They work when assigned a task; there is no
always-running service. Use a fresh session if newly added agent definitions are
not yet available in the current chat.

## Projects

- [Discovery application](Neptrails-Discovery-and-Sales-Management-System/README.md):
  the existing standalone Discovery and Sales application. Run its application
  commands inside that directory.
- [Marketing](Marketing/README.md): agent instructions are ready; project work is
  deferred until you provide its first assignment.
- [Content](Content/README.md): creative projects and the existing video workflow.
- [Miscellaneous](Miscellaneous/README.md) handles unclassified tasks and
  assesses whether recurring work warrants a dedicated role.
- [Director](Director/README.md): priorities, delegation, ownership, and reviews.

Configuration follows the official [Codex custom agent documentation](https://learn.chatgpt.com/docs/agent-configuration/subagents)
and [AGENTS.md guidance](https://learn.chatgpt.com/docs/agent-configuration/agents-md).
