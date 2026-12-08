## Why

Tasks wait in `grill-me` or `proposal` for weeks while the work moves on: on 2026-12-03, 913 open tasks sat in those two stages, 657 of them created more than 30 days earlier. Some are already done elsewhere, covered by another task, or defined for a direction the work no longer follows, and the loop still spends a grill or a proposal on them. On 2026-11-27 it picked agentic-task-fpym for `proposal` although the task was already implemented (Linear DOT-179).

## What Changes

- Every grill and every proposal preparation opens with an **obsolescence check**, a phase of the same session, not a stage: no new label, slot or session ([ADR 0015](../../../../plugins/autonomous/docs/adr/0015-obsolescence-is-checked-in-session-and-closed-only-in-the-grill.md)).
    - A **quick look** on every task: is it already done, or covered by other work? Work before the last definition is ignored only when a grill set it; for a task never grilled, any work counts.
    - A **full judgement** when its last definition is older than `obsolescence.fullJudgementAfterDays` days (default 30): does it still fit where the work is going?
    - The run computes the task's last definition in code at launch: the date of its last grill's stage summary, or its creation date.
- In a grill, an obsolete task is proposed for closing at the start. The human confirms, and a new **close mode** closes it as done, linking where the work was done, or by **cancellation**, with the reason. If the human declines, or if the task still holds or has drifted, the grill runs as usual.
- In proposal preparation, an obsolete or drifted task is sent back with the **return to the grill**, a new run mode and the only transition that goes backwards. It never asks, keeps the autonomy label, and leaves a stage summary that the next grill opens with.
- Only the grill closes tasks, and always with the human's confirmation.
- A task in `grill-me` or `proposal` whose branch or workspace already holds work beyond its stage has a **lagging stage label**: its stage's prerequisites fail, so it becomes a stuck task until a person corrects the label. Work beyond its stage means changes outside glossaries, ADRs and OpenSpec files, or a pull request that is ready for review or merged. This absorbs DOT-179.
- Trackers gain a close by cancellation: Linear's state of type canceled, GitHub's `not planned` reason, and Beads' `bd close` with a reason.

Non-goals: a bulk sweep of the backlog (Linear DOT-196); the check in any other stage; a new label, slot or stage; any change to how selection ranks candidates.

## Capabilities

### New Capabilities

- `obsolescence-check`: the phase that opens the grill and proposal preparation. It covers the quick look, the full judgement and its threshold, the last definition, the outcomes in each stage, and the lagging stage label.

### Modified Capabilities

- `grill-me-stage`: the prerequisites also fail on a lagging stage label; a closed task is closed through close mode.
- `proposal-stage`: the prerequisites also fail on a lagging stage label; completion also holds after a return to the grill; the return ends the session.
- `label-contract`: the return to the grill as a transition; the optional `obsolescence` configuration block.
- `autonomous-run`: return mode and close mode, with their preconditions and the close by cancellation in each tracker.

## Impact

- **Code:** `plugins/autonomous/src`.
    - `stages/grill-me` and `stages/proposal`: prompts, prerequisites, and the completion of proposal.
    - `context/`: the last definition, read from the comments and the task's creation time.
    - `transition/`: the return.
    - A new close mode.
    - `label-triage/trackers/*`: the close by cancellation, comments that keep their creation time, and the task's creation time in all three trackers.
    - `args.ts`, `run.ts`, `config.ts` and `config.defaults.json`.
- **Docs:** `plugins/autonomous/README.md`, `commands/run.md` and `config.example.json`. The glossary and ADR 0015 are already written.
- **Trackers:** new writes, all applied by a script: closing as cancelled, and moving a task from `proposal` back to `grill-me`.
- **Archived:** `add-wrap-up-stage` merged to main on 2026-12-05. It renamed "The eight transitions" to "The nine transitions" and modified, among others, "Expected stage", "Persist mode" and "Persist preconditions". This change modifies none of those requirements.
- **Release:** a minor `feat(autonomous)`. The new configuration is optional and has a shipped default.
