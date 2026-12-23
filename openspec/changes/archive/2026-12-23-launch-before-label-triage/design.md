# Design

## Context

See `proposal.md` for the motivation. `STEPS` in `plugins/autonomous/src/run.ts` holds the order, and `SUPPLIED_TASK_STEPS` filters it for `--task`. `runSteps` in `plugins/autonomous/src/runner.ts` runs the list and returns at the first step that does not advance, with that step's outcome. The loop wraps the same steps with `observeSteps` (`src/loop/step-observer.ts`), which spreads each step and replaces its `run`.

What reads the results by step already looks them up by id, not by position:

- `whatHappened` in `src/loop/notices.ts` prefers the launch, then names the first step that did not advance. Both stay right with the triage last.
- `newlyMarked` in the same file finds the triage by id.
- The handoff takes questions in step order. Only `label-triage` contributes any, so its order does not change.

## Goals / Non-Goals

**Goals:**

- No launch waits for the label triage, in one order for the loop and `/autonomous:run`.
- A run with nothing to launch still labels tasks.

**Non-Goals:** see `proposal.md`.

## Decisions

### D1. A step declares the non-advances it runs after

`Step` gains an optional `runsDespite?: readonly string[]`: the ids of earlier steps whose non-advance does not stop this one. `labelTriageStep` sets `["select", "launch"]`; no other step sets it. `runSteps` goes through the whole list and runs a step only when every earlier step that did not advance is in its `runsDespite`. So after a `select` that waits, `launch` is skipped and `label-triage` runs; after a `quota-gate` that waits, neither runs.

`observeSteps` spreads the step, so the property survives the wrapper. A loop test covers it, because losing it would bring back the old behaviour silently.

Alternatives considered: a second list of "closing steps" passed to `runSteps` needs a rule of its own for which stops allow it, and a second path in the loop's wrapper and in the tests that inject steps. Making `select` and `launch` return `advance` when there is nothing to launch would change the exit codes and the summary line.

### D2. The run's outcome is that of the first step that did not advance

This is today's rule, now stated for a run that goes on. After a `select` or `launch` that does not advance, the triage cannot change the outcome. When every earlier step advanced and the triage is `not-evaluable` (a tracker cannot be read), the run is `not-evaluable` and exits with 3, as it does today for that failure; the report still shows the launch.

Alternative considered: ignoring the triage's outcome always. Rejected: a manual run would exit with 0 while its labelling failed. The loop goes on after any outcome, and its summary line still says `▶ launched`.

### D3. Remove the "labelled this run" exclusion entirely

With no triage before `select` or `launch`, `labelledThisRun` always returns an empty set. The function, the `labelledThisRun` field of `CandidateDeps`, the check in `BEFORE_DETAIL`, the `labelled-this-run` member of `Exclusion`, its text in `select/render.ts` and the call in `attempts/launch.ts` all go, with the tests that only cover them. Fixtures that pass an empty set lose the field.

The exclusion was never stuck, so no `stuck` record in a state directory names it, and no migration is needed.

### D4. `select` does not anticipate the triage

A task that is complete but still carries a stale `triage-me` stays excluded as triage-me in that run; the triage then removes the mark and the next run can select it. Alternative considered: treating a complete marked task as unmarked in `select`. Rejected: it gives the mark two meanings to save one interval, and only when a person added the labels by hand in the tracker. Answers given through the command remove the mark themselves.

## Assumptions (AFK, no human asked)

- A1. The definition fixes the outcome only when `select` or `launch` does not advance. For a triage that is not evaluable after a launch that advanced, D2 keeps today's rule.
- A2. A task whose stale mark is removed waits one more run (D4). The definition says so for labels, not for the mark.
- A3. In `/autonomous:run --apply` with a handoff, the Beads pull stays inside `label-triage`, so `select` and `launch` now read Beads before that pull. This is what every iteration of the loop already does, since it never pulls. `triage-sync` only asks for the pull before the questions are listed, so it does not change.
- A4. The live check counts to the end of the `launch` step in `loop.log`, not to the summary line (see Risks).
- A5 (implementation). The run recorded in `evals/run-nobody-to-ask.test.ts` keeps the old step order. Its graders read the outcome, the handoff line and the exit code, none of which the order changes, and its own rule asks for a refresh only when the triage's question text changes.
- A6 (implementation). Task 3.1 ran dry iterations with a temporary state directory and a copy of the configuration, so they neither took the running loop's lock nor counted its attempts. A missing workspace root made `select` not evaluable. The final code was run with a `launch` that advances and with that `select`; the `launch` that waits was seen before the exclusion was removed, and the tests cover it after. "Nothing was written" means trackers, sessions, worktrees and state: a dry run still takes the run lock and may fetch in the repositories, as before this change.
- A7 (implementation). The README said that a run without a configuration file reaches `label-triage`. It stops at `reconcile`, already before this change; the sentence is corrected here because the new order made it more misleading.
- A8 (verification). The proposal had missed `stage-sessions`, whose requirement "The launch step" still said that `launch` runs last. The delta was added during the verification so that the main specs do not contradict each other after the archive. No behaviour changes.

## Risks / Trade-offs

- [The `▶ launched` summary line is recorded when the iteration ends, so it now follows the triage] → The session has already started. The `launch` step line and the log's `launch ended` line show it in time.
- [A triage failure after a launch does not show in the summary line] → The log's step lines and the iteration's report hold it. `select` reads the same trackers first, so an unreachable tracker usually shows there.
- [A runner error thrown by the triage now loses the report of a launch that happened] → The attempt is recorded on disk before the session starts, so the next run's `reconcile` takes it up. Tracker failures are results, not exceptions.
- [The launched session runs while the triage still holds the run lock] → Other sessions already run beside the triage today, the triage only adds missing labels after re-reading the task, and a selected task is complete, so the triage has nothing to write to it.
- [Pull request #218 (DOT-129) also modifies "Candidates and exclusions" of `work-selection` and still lists "labelled this run"; it also edits `select/candidates.ts`] → Whichever is archived second must drop "labelled this run" from that requirement, keep the scope exclusion, and name the requirement "Taken, unsupported, blocked and split tasks", which replaces "Exclusions from taken to split" here because `openspec` does not let a modified requirement lose scenarios. "Read the tasks again" becomes "Selection reads the tasks itself" for the same reason.
- [Pull request #219 (DOT-140) also edits `run.ts` and `runner.ts`] → It adds fields to the run context and does not touch the step order or `runSteps`; the overlap is textual.
- [DOT-247 may edit `run.ts` and the README's description of `select`] → The overlap is textual; neither change needs the other.

## Migration Plan

None. The new order takes effect with the release, when the loop restarts on it. Going back is reverting the change.

## Open Questions

None.
