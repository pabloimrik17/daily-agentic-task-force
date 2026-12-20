# Proposal

Task: linear:DOT-263

## Why

The triage phase reads and writes Beads only in the local Dolt database. With more than one machine on the same tracker, it asks about tasks already closed on another machine, and the answers it saves stay on one machine, so another machine asks the same questions again. Linear and GitHub are not affected: their CLIs read the server.

## What Changes

- At the start of every triage phase that reads Beads, the runner pulls the Beads database and checks that no conflict is unresolved before it lists the Beads tasks for questions.
- A pull that fails, or an unresolved conflict, skips only the Beads questions. The report says why, the Linear and GitHub questions are still asked, and the loop still starts.
- A Beads database with no remote is not synchronised, and no warning is shown.
- Answer mode records when it saves a triage answer to a Beads task.
- A new mode, `--apply --triage-push`, ends the triage phase. It pushes the Beads database once if the phase saved at least one answer to Beads. A push rejected because the remote is ahead is retried once, after a pull. A push that fails only warns that the answers are on this machine only.
- `/autonomous:loop --apply`, `/autonomous:loop --apply --task <task>`, `/autonomous:loop-restart` without `--no-handoff`, and `/autonomous:run` after it applies the answers to a run's or a `--triage-questions` handoff, run the triage push once when their asking ends. This includes asking cut short by a round answered `Later`.
- `/autonomous:run --apply` pulls before the `label-triage` step lists Beads tasks, but only when the run can hand off questions (no `--no-handoff`, no `--task`).
- Iterations of the loop and of a task loop, and runs with `--no-handoff`, never pull or push Beads for the triage phase.
- `--triage-questions` no longer writes nothing: it may pull Beads. It still writes no task label and takes no lock.
- The push gets more time than the 120 s CLI limit, because bd's integrity check before a push sometimes times out.

## Capabilities

### New Capabilities

- `triage-sync`: keeping the Beads data of the triage phase in step with other machines. It covers the pull at the start, the conflict check, the case with no remote, the record of unpushed answers, the triage push mode and its report, and where each command pulls and pushes.

### Modified Capabilities

- `autonomous-run`: "Triage questions mode" now pulls Beads before it reads the tasks. "Triage questions flags and exit code" now exits 0 when only the Beads questions were skipped because the sync failed. "The command does not reinterpret the report" now allows the triage push after answer mode. "Single handoff round" now runs the triage push once after answer mode, before it ends. "No-handoff flag" now also skips the Beads pull and the clearing of the record of unpushed answers.
- `autonomous-loop`: "The command relays only notices" now lets the triage push join the update check and the rounds as the only other things the command does before the loop starts, and the restart runs it after its own rounds unless given `--no-handoff`.

## Impact

- Code in `plugins/autonomous/src/`: a new Beads sync module beside `label-triage/trackers/beads.ts`; new modules `label-triage/unpushed.ts` (the record of unpushed answers) and `label-triage/triage-push.ts` (the triage push mode); `runner.ts`, `label-triage/questions-mode.ts`, `label-triage/step.ts`, `run.ts`, `args.ts` and `exec.ts`, which gains an environment option.
- Command prompts: `commands/loop.md`, `commands/loop-restart.md` and `commands/run.md`.
- Docs: `plugins/autonomous/README.md` and `plugins/autonomous/GLOSSARY.md`.
- External: `bd dolt remote list`, `bd dolt pull`, `bd conflicts list` and `bd dolt push --no-adopt` run against the configured Beads directory. A push publishes everything pending in that database, not only the answers.
