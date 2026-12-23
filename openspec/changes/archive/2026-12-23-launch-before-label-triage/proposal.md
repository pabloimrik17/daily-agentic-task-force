# Proposal

Task: linear:DOT-228

## Why

Every launch waits for the label triage, and gains nothing from it: a task labelled in a run is excluded from that run's selection. In the five loop iterations logged on 2026-12-21, `label-triage` took 11 to 39 s in four of them and 161 s in the day's first start. Most of that is the model call, so even one or two tasks to judge hold the launch.

## What Changes

- The step order of every run and every iteration of the loop becomes `reconcile`, `capacity`, `quota-gate`, `select`, `launch`, `label-triage`, whatever the number of tasks to label.
- `label-triage` also runs when `select` or `launch` does not advance. The run's outcome, and so its exit code, stays the one that step gave. When `reconcile`, `capacity` or `quota-gate` stops the run, the triage does not run, as today.
- The selection exclusion "labelled this run" is removed. A task labelled in one run can be selected in the next, as today.
- A task whose stale `triage-me` mark the triage removes is selectable from the next run on. Today it could be selected in the same run.
- `/autonomous:run --apply` still hands off the triage questions, now after the launch.
- A run with `--task` and a task loop still run no triage.

This is about the **label triage**, the step that labels tasks and never asks anyone. The **triage phase**, in which a person answers questions before the loop starts, does not change.

No flag, configuration key or report schema changes. The `steps` array of the JSON report lists the steps in the new order, and the exclusion reason `labelled-this-run` no longer appears in it.

**Non-goals:** the time `select` takes and the wait for a held run lock (DOT-247); the time a person spends on the triage questions before the loop starts, and answering them beside the running loop (DOT-175); the GitHub account that cannot write labels and the repeated judgement of one issue (`agentic-task-vypb`); making the triage itself faster.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `autonomous-run`: the step order, the label triage running after a `select` or `launch` that does not advance, and the run's outcome in those cases.
- `work-selection`: `select` runs before `label-triage`; the exclusion "labelled this run" goes away; a mark removed later in the run still excludes its task in that run.
- `autonomous-loop`: the order of the first iteration's step lines, and what the summary line says when the triage runs after the launch or after nothing to launch.
- `stage-sessions`: the `launch` step is no longer described as the last one.

## Impact

- Code in `plugins/autonomous/src/`: `run.ts` (step order), `runner.ts` (which step runs after a non-advance), `label-triage/step.ts`, and the removal of the exclusion in `select/candidates.ts`, `select/step.ts`, `select/types.ts`, `select/render.ts` and `attempts/launch.ts`, with their tests.
- Docs: `plugins/autonomous/README.md`, `plugins/autonomous/commands/run.md`. `plugins/autonomous/GLOSSARY.md` ("Iteration") already says it.
- Release: a `feat(autonomous)` minor release through release-please.
- The target of a first launch in under 2 minutes also needs DOT-247. This change does not wait for it.
