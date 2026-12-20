# triage-sync Specification

## Purpose
Keeps the Beads data that the triage phase reads and writes in step with the other machines on the same tracker: one pull before the Beads tasks are listed for questions, and one push when the asking ends.

## Requirements

### Requirement: Pull at the start of the triage phase

Before it lists the Beads tasks for questions, a triage phase SHALL pull the Beads database from its remote and then check that no conflict is unresolved. It SHALL do so once per phase, never per round. It SHALL make no `bd` sync call when Beads is not enabled, or when `--task` names a task of another source.

#### Scenario: Task closed on another machine

- **WHEN** machine A closes a marked Beads task and pushes, and then `/autonomous:loop --apply` starts on machine B
- **THEN** machine B pulls before it lists the questions, and asks no question about that task

#### Scenario: Question answered on another machine

- **WHEN** machine A answers a Beads task's triage question and pushes, and then `/autonomous:loop --apply` starts on machine B
- **THEN** machine B does not ask that question again

#### Scenario: Task of another source

- **WHEN** `/autonomous:loop --apply --task linear:DOT-120` starts
- **THEN** Beads is neither pulled nor pushed

#### Scenario: Beads not enabled

- **WHEN** a triage phase starts and the Beads source is not enabled
- **THEN** no `bd` sync command runs

### Requirement: Beads database with no remote

When the Beads database has no remote, the triage phase SHALL neither pull nor push, SHALL show no warning, SHALL ask the Beads questions as it does with a remote, and SHALL configure no remote.

#### Scenario: Single-machine tracker

- **WHEN** a triage phase starts, the Beads database has no remote, and two Beads tasks have questions
- **THEN** both questions are asked, nothing is synchronised, no warning appears, and the database still has no remote

### Requirement: Failed pull skips the Beads questions

When the pull fails, when the remote cannot be listed, or when a conflict is unresolved after the pull, the triage phase SHALL ask no Beads question and SHALL give the reason in its report. It SHALL still ask the questions of the other sources, and the loop or task loop SHALL still start.

#### Scenario: Remote unreachable

- **WHEN** `/autonomous:loop --apply` starts, the Beads remote cannot be reached, and one Beads task and one Linear task have questions
- **THEN** the report says the Beads questions were skipped because the pull failed, only the Linear question is asked, and the loop starts

#### Scenario: Unresolved conflict

- **WHEN** the pull succeeds but leaves an unresolved conflict
- **THEN** no Beads question is asked, the report says a conflict is unresolved, and the runner does not try to resolve it

#### Scenario: Only Beads has questions

- **WHEN** the pull fails and only Beads tasks have questions
- **THEN** no question is asked, the report gives the reason, the exit code is 0, and the loop starts

### Requirement: Record of unpushed answers

Answer mode SHALL record, in the state directory, that it saved a triage answer to a Beads task whenever it applies one. The start of a triage phase SHALL clear that record. Transition answers and answers to other sources SHALL NOT set it.

#### Scenario: Beads answer applied

- **WHEN** answer mode applies `AFK` to a Beads task's triage question
- **THEN** the record of unpushed answers is set

#### Scenario: Only Linear answers

- **WHEN** answer mode applies triage answers only to Linear tasks
- **THEN** the record of unpushed answers is not set

### Requirement: Triage push mode

With `--apply --triage-push`, the run SHALL push the Beads database once when the record of unpushed answers is set, then clear the record, and SHALL do nothing else. When the record is not set, or the database has no remote, it SHALL make no push. It runs no step, needs no quota and takes no lock.

#### Scenario: Answers saved to Beads

- **WHEN** a triage phase saved two answers to Beads in two rounds and the triage push runs
- **THEN** the Beads database is pushed exactly once

#### Scenario: Nothing saved to Beads

- **WHEN** a triage phase saved no answer to Beads and the triage push runs
- **THEN** no push is made

### Requirement: Push behind the remote

When the push is rejected because the remote has changes the local database lacks, the triage push SHALL pull, check that no conflict is unresolved, and push again, once. It SHALL NOT retry a second time.

#### Scenario: Remote ahead

- **WHEN** the first push is rejected as behind the remote and the pull that follows succeeds without a conflict
- **THEN** the push is made a second time and succeeds

#### Scenario: Rejected twice

- **WHEN** the second push is rejected too
- **THEN** no third push is made and the triage push reports a failed push

### Requirement: Failed push only warns

When the push fails, the triage push SHALL report that the answers are saved on this machine only and that another machine may ask the same questions, and SHALL exit with code 3. The command that ran it SHALL show that warning and SHALL still start the loop or task loop.

#### Scenario: Push fails before the loop starts

- **WHEN** `/autonomous:loop --apply` saved an answer to Beads and the push fails
- **THEN** the output says the answers are only on this machine and another machine may ask again, and the loop starts

### Requirement: Time limits of the sync

Each push SHALL have a time limit longer than the 120 s CLI limit, and the triage push as a whole, retry included, SHALL end within the 600 s that a command gives a step runner invocation.

#### Scenario: Slow integrity check

- **WHEN** bd's integrity check before the push takes 150 s
- **THEN** the push is not stopped at 120 s

### Requirement: Triage push report and flags

`--triage-push` SHALL require `--apply` and MAY be combined with `--json` only; any other flag SHALL be a usage error with exit code 1. The report SHALL give the outcome (`pushed`, `nothing to push`, `no remote` or `failed`), whether the push was retried, and the reason of a failure. With `--json` it SHALL be one JSON document identified by `schema: "autonomous.triage-push.v1"`. The exit code SHALL be 0 except for `failed`.

#### Scenario: Without apply

- **WHEN** the run is invoked with `--triage-push` and no `--apply`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Nothing to push

- **WHEN** the run is invoked with `--apply --triage-push --json` and no answer was saved to Beads
- **THEN** it prints one JSON document with the outcome `nothing to push` and exits with code 0

### Requirement: Where the triage push runs

`/autonomous:loop --apply`, with or without `--task`, and `/autonomous:loop-restart` without `--no-handoff` SHALL run the triage push once when their asking ends and before the loop starts, also when it ended on a round answered `Later`. `/autonomous:run` SHALL run it once after answer mode applied the answers to a run's or a `--triage-questions` handoff.

#### Scenario: Asking cut short by Later

- **WHEN** the first round of `/autonomous:loop --apply` saves an answer to Beads and every question of the second round is answered `Later`
- **THEN** the triage push runs once and pushes, and then the loop starts

#### Scenario: Push not finished in time

- **WHEN** the command's time limit stops the triage push
- **THEN** the command says the answers may be only on this machine, does not run the triage push again, and starts the loop

#### Scenario: Run that hands off questions

- **WHEN** `/autonomous:run --apply` hands off a Beads task's question and the user answers it
- **THEN** answer mode applies it and the command then runs the triage push once

### Requirement: Pull in a run that hands off questions

With `--apply`, and without `--no-handoff` or `--task`, the `label-triage` step SHALL pull Beads as "Pull at the start of the triage phase" says before it lists the Beads tasks. When the sync fails, only the Beads questions SHALL leave the step's questions, and the step's reasons SHALL say why; the step still triages the Beads tasks it read.

#### Scenario: Pull fails in a run

- **WHEN** `/autonomous:run --apply` runs, the Beads pull fails, and a Beads task and a GitHub task each have a question
- **THEN** the handoff carries only the GitHub question and the report says the Beads questions were skipped

### Requirement: No sync outside the triage phase

An iteration of the loop or of a task loop, a run with `--no-handoff`, a run with `--task`, and a run without `--apply` SHALL neither pull nor push Beads for the triage phase.

#### Scenario: Loop iteration

- **WHEN** the loop's process runs an iteration
- **THEN** no `bd dolt pull` or `bd dolt push` runs for the triage phase

#### Scenario: Run without handoff

- **WHEN** the run is invoked with `--apply --no-handoff`
- **THEN** the `label-triage` step neither pulls nor pushes Beads
