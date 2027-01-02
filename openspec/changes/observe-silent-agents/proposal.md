# Proposal

## Why

The runner learns from Rex whether an agent works, through the status the agent reports, and reads an agent that reports none (a silent agent, `plugins/autonomous/GLOSSARY.md`) as busy. So a finished attempt is never finalised while its silent agent stays open, its task does not reach the next stage and its slot stays taken; and a silent agent that waits for a person is shown as busy, so nobody is told. On 2026-12-29 three attempts had waited this way for a day. Tracked as beads:agentic-task-wmlbp.

## What Changes

- For a silent Claude Code in Rex, each observation reads the terminal's title once. `◐` or `◑` at its start means the agent works, `✳` that it does not, and anything else that its state is unknown.
- A silent agent that does not work is no longer busy: an attempt whose two proofs hold is finalised in the run that observes it.
- A silent agent that does not work, on an attempt whose proofs do not hold, is reported as needing a person, with the reason. The attempt stays `started`.
- A silent agent whose state is unknown stays busy. When both proofs hold, the attempt stays `completing` and is now also reported as needing a person, with the reason.
- The reason is shown on the attempt's line and under `needs a person`, and travels in fields that `--json` and a host's `status` answer already have.
- An agent whose reported status Rex dropped, as a reset of its terminal does, counts as a silent agent until it reports again.
- Unchanged: agents whose reported status Rex still holds, whose title is not read; Agent of Empires sessions; attempt states; configuration.

Not in this change: making Claude Code report its status again; why the reports are missing after a Rex restore (agentic-task-mgkjk); reading the state of a silent Codex from its title; a new notice of the loop.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `stage-sessions`: "Observed session state in Rex" no longer reads every agent without a status as busy. New requirements define how the title of a silent agent is read, when it counts, and when a silent agent is reported as needing a person.

## Impact

- Code: `plugins/autonomous/src/sessions/rex.ts`, `plugins/autonomous/src/sessions/manager.ts`, `plugins/autonomous/src/attempts/reconcile.ts`, `plugins/autonomous/src/attempts/reconcile-render.ts`, and their tests. `plugins/autonomous/src/hosts/request-status.ts` is not modified.
- Docs: `plugins/autonomous/README.md`. The glossary term "Silent agent" is already on the branch.
- Rex: one more read-only call, `rex block call title`, for silent agents only. Verified on Rex 1.0.1 (API revision 31).
- Hosts on other versions: no field is added to an attempt record or to a host's answer, so old and new versions read each other.
- Release: `fix(autonomous)`, a patch version.
