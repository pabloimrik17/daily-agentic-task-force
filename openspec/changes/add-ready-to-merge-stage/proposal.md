# Proposal

## Why

A task that passes wrap-up stops at `ready-to-merge` with no stage behind the label: a person finds it, checks its pull request, merges it by hand, closes the task and removes its workspace. DOT-186 adds the stage that holds the task there and asks, as decided in its grill. Wrap-up does not exist yet (DOT-147), so until it does a task reaches `ready-to-merge` only when a person sets the label.

## What Changes

- **A new stage, `ready-to-merge`**, registered and supported, the most advanced one. Its session asks the human whether to merge the task's pull request, with the options `Merge` and `Later`, whatever the task's autonomy, and waits for the answer with no timeout.
- **Merge slots.** Its attempts occupy a third kind of slot with its own limit, `runner.merges` (default 2), so a task waiting for the answer never holds a work slot.
- **Merge guards**, checked before launch and again at the merge: the pull request is open and not a draft, its base branch requires no merge queue, no check of its head failed or is running, every review thread is resolved, and GitHub reports the merge state `CLEAN`. A task that fails them is a stuck task, with the reason.
- **The merge is the seventh transition**, requested through transition mode and applied through answer mode: it merges the pull request by `merge.method` (default squash) only if the head is the one the question named, reads it back as merged, removes `ready-to-merge`, closes the task in its tracker and publishes a logbook entry the run composes.
- **`Later` ends the attempt** through a third result marker outcome, `deferred`, and frees the slot. The task is a candidate again after `merge.askAgainIterations` (default 10) times the loop's interval. The wait binds only selection: a person can launch the task with `--task`.
- **After a merge**, the finalisation of the attempt removes the workspace when it is clean, never by force, and keeps the branch.
- **A pull request merged by hand** while its task is in `ready-to-merge` is detected by selection, with no session: the task is closed and its label removed.
- Trackers gain an operation that closes a task, and the pull-request port gains the merge, the merge state and the lookup of a merged pull request.
- Documentation: the README, `commands/run.md`, the glossary (Ready to merge, Merge slot, Work slot, Wrap-up and Stage label were updated in the grill; Result marker and Transition follow here) and ADR 0004 (amended in the grill).

Not in this change: the wrap-up stage, the archive of a task's change and the guards of the earlier transitions (DOT-147); an `AFK` task that merges on its own; the `autonomous` label (DOT-185); a transition back to an earlier stage; a loop flag for the merge slot limit.

## Capabilities

### New Capabilities

- `ready-to-merge-stage`: the stage itself: its merge guards and prerequisites, the merge question, its prompt, the merge and what follows it, the answer `Later` and its wait, a pull request merged by hand, and the merge settings.

### Modified Capabilities

- `autonomous-run`: transition mode and the transition answers gain `ready-to-merge`, and the answer `later` to the merge question leaves a record.
- `label-contract`: a seventh transition that adds no stage, the rule that leaving `ready-to-merge` always needs an answer, the optional `merge` block and `runner.merges`.
- `work-selection`: `ready-to-merge` is a supported stage and the most advanced one, and the select step may finish a task whose pull request was merged by hand.
- `stage-sessions`: an attempt may name `ready-to-merge`, a result marker may report `deferred`, and finalisation removes the workspace after a merge.
- `slot-limits`: a third kind of slot, the merge slot, with its limit.

## Impact

- **Code** (`plugins/autonomous/src`): new `stages/ready-to-merge/` and `merge/` (guards, question, apply, logbook entry, wait); changes in `transition/` (mode, answer), `pull-request/` (merge, merge state, any-state lookup), `label-triage/trackers/` (close a task, three trackers), `select/` (stage support and order, the exclusions asked later and merged), `capacity/`, `attempts/` (result marker, reconcile, workspace removal), `stages/stage.ts`, `config.ts`, `config.defaults.json` and `config.example.json`.
- **Docs**: README, `commands/run.md`, `GLOSSARY.md`, `docs/adr/0004-…`.
- **Runtime dependencies**: `gh` (`pr merge`, GraphQL merge state), `linear`, `bd`. No new package.
- **GitHub and trackers**: the runner now merges pull requests and closes tasks, with the user's own accounts, and only on the human's answer or after a merge a person made.
- **Releases**: additive and optional configuration, a minor release. A loop running an older version excludes a task in `ready-to-merge` as an unsupported stage, as today.
- **Order of archives**: the deltas of this change build on the requirements as `add-external-review-stage` leaves them, so that change is archived first.
