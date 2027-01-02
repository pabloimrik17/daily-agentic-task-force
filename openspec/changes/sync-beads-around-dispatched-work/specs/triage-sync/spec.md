# Spec Delta

## MODIFIED Requirements

### Requirement: The triage of a run uses the run's pull

The `label-triage` step SHALL NOT pull Beads. When the run's `beads-pull` step failed, only the Beads questions SHALL leave the step's questions, and the step's reasons SHALL say why; the step still triages the Beads tasks it read.

#### Scenario: Pull failed earlier in the run

- **WHEN** the `beads-pull` step of `/autonomous:run --apply` fails, and a Beads task and a GitHub task each have a question
- **THEN** the handoff carries only the GitHub question, the report says the Beads questions were skipped and why, and `label-triage` tries no second pull

#### Scenario: Label triage after the launch

- **WHEN** a run with `--apply` launches a session and `label-triage` then runs
- **THEN** `label-triage` runs no `bd` sync command

### Requirement: Runs that open no triage phase

An iteration of the loop or of a task loop, a run with `--no-handoff`, a run with `--task`, and a run without `--apply` SHALL neither clear the record of unpushed answers nor push Beads for the triage phase. When one of them pulls Beads, that is its `beads-pull` step. The pushes around dispatched work, and the pull that retries one, are those of the `host-beads-sync` capability, and leave that record as it is.

#### Scenario: Iteration while an answer waits for its push

- **WHEN** the record of unpushed answers is set and an iteration of a loop with no hosts listed runs
- **THEN** the iteration pulls Beads, pushes nothing, and the record is still set when it ends

#### Scenario: Failed pull and the record

- **WHEN** the record of unpushed answers is set and `/autonomous:run --apply` runs with a Beads pull that fails
- **THEN** the record is cleared all the same, since a run with a handoff opens a triage phase

#### Scenario: Push before a launch on another host

- **WHEN** the record of unpushed answers is set and an iteration pushes Beads before it launches a Beads task on `studio`
- **THEN** the record is still set when the iteration ends
