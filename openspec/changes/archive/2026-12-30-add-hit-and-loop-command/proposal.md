# Proposal

## Why

Starting the loop on work thought of on the spot takes two steps: create the task with the right labels, then copy its id into `/autonomous:loop --apply --task <source>:<id>`. A free-text prompt can ask an agent for both, but nothing then guarantees that the task lands where the loop can infer its repository, that the person chooses its stage, or that this machine accepts its scope. The task loop then stops in its first iteration, or waits forever (linear:DOT-289).

## What Changes

- New command `/autonomous:hit-and-loop [--apply] [--force] [--json] [--interval <minutes>] [--session-manager <rex|aoe>] <prompt>`. With `--apply` it creates one task from the prompt and hands over to `/autonomous:loop --apply --task <source>:<id>` with the flags given.
- Before it creates anything, it settles the destination (repository and tracker), the stage, the scope and the bug mark. It asks what it cannot settle, and always asks the stage when the prompt does not say it. Anything left undecided ends the command with no task.
- It refuses, before creating, a destination that does not resolve to exactly one cloned repository and a scope this machine does not accept.
- Without `--apply` it creates nothing, starts nothing and asks nothing: it shows the draft, what it would ask and the loop command.
- Only a person can start it.
- A small read-only helper gives the command `launch`'s own answer on the repository, the scope and the repository's readiness for the stage. **This is the one part that is code.** The task's definition expected an instruction file alone and asked to be told if the check needed more: see design D2. The step runner does not change.
- The README documents the command, and tests cover its text and the helper.

## Capabilities

### New Capabilities

- `hit-and-loop`: creating one task from a person's prompt, with its destination, stage and labels settled first, and starting the task loop of that task.

### Modified Capabilities

- `autonomous-run`: "Single entry command" counts five commands, with `/autonomous:hit-and-loop` as the fifth.

`task-loop` and `label-at-creation` are used as they are: the command stops before the create call where that skill would create a task without a label (design D4).

## Impact

- New `plugins/autonomous/commands/hit-and-loop.md` and `plugins/autonomous/src/new-task/`, with tests, and one more entry for the plugin in `knip.config.ts`.
- `plugins/autonomous/README.md`: usage, the command's own section and an upgrade note.
- No change to `run.ts`, `commands/loop.md`, the `labelling-new-tasks` skill, the configuration or the label contract. No new dependency.
- Trackers: one more way to create a task, always started by a person.
