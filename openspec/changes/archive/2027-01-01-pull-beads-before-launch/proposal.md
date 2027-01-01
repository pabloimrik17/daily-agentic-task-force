# Proposal

Task: beads:agentic-task-5k9t5

## Why

The runner can start a session for a Beads task that another machine already took, closed or marked `no-loop`, because it chooses and launches from the local copy of the Beads database. `/autonomous:run --apply` pulls only after `launch`, inside `label-triage`; the loop pulls once, before it starts, and never in an iteration; runs with `--no-handoff` or `--task` never pull.

## What Changes

- A new step, `beads-pull`, runs between `quota-gate` and `select` in every run and iteration with `--apply` and Beads enabled. It makes the pull that exists today: list the remotes, pull, check for unresolved conflicts.
- With `--task beads:<id>`, in a run or a task loop, the step runs between `quota-gate` and `launch`.
- `label-triage` uses the result of that step and no longer pulls.
- After a pull that fails, or that leaves a conflict unresolved, `select` leaves Beads out and says why. Linear and GitHub tasks are selected and launched as usual, and no Beads question is asked.
- After the same failure with `--task beads:<id>`, nothing is launched: the run is `not-evaluable` and exits with 3. A task loop goes on and tries again in its next iteration.
- The loop and a task loop record one `⚠` line when the pull starts to fail and one line when it no longer fails.
- The part of the pull that can hold the run lock is capped at 2 minutes.

Not pulled, as today: a dry run, a run whose `--task` names a task of another tracker, a run with Beads disabled, and one that stops before `select` or `launch`. A database with no remote is not pulled and gives no warning.

**Visible besides the behaviour:** the JSON report's `steps` array gains an entry, and the first iteration's notices and the loop's log gain the step's lines. No flag, configuration key or exit code is added.

**Non-goals:** pushing Beads when the runner takes a task; resolving Beads conflicts; the pushes and pulls of the hosts that run dispatched work (DOT-272); the pull of `--triage-questions` and the triage push; moving `label-triage` back before `launch`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `autonomous-run`: the step order gains `beads-pull`; what the step does, when it does not run, what its failure does and its time limits; `--no-handoff` no longer prevents a pull.
- `work-selection`: `select` leaves Beads out after a failed pull, with a visible reason.
- `autonomous-loop`: the detail lines about the pull and their symbols, the new step line, and the no-loop line waiting until Beads is read.
- `triage-sync`: the triage of a run uses the run's pull instead of making its own.
- `task-loop`: a failed pull does not end a task loop.

## Impact

- Code in `plugins/autonomous/src/`: a new `beads-pull/` module; `run.ts` (step list and which steps run), `runner.ts` (a comment), `select/step.ts`, `select/types.ts`, `select/render.ts`, `label-triage/step.ts`, `label-triage/trackers/beads-sync.ts`, `loop/loop.ts`, `loop/notices.ts` and a new `loop/beads-pull-notices.ts`, with their tests. `attempts/launch.ts` does not change.
- Docs: `plugins/autonomous/README.md` and `plugins/autonomous/commands/run.md`. `plugins/autonomous/GLOSSARY.md` already defines "Beads pull".
- An iteration that reaches `select` takes about 3 s more, against the 82 s `select` took when measured.
- DOT-272 ([#255](https://github.com/pabloimrik17/daily-agentic-task-force/pull/255)) builds on this step and waits for it.
- Release: a `feat(autonomous)` minor release through release-please.
