# Spec Delta

## ADDED Requirements

### Requirement: The triage of a run uses the run's pull

The `label-triage` step SHALL NOT pull Beads. When the run's `beads-pull` step failed, only the Beads questions SHALL leave the step's questions, and the step's reasons SHALL say why; the step still triages the Beads tasks it read.

#### Scenario: Pull failed earlier in the run

- **WHEN** the `beads-pull` step of `/autonomous:run --apply` fails, and a Beads task and a GitHub task each have a question
- **THEN** the handoff carries only the GitHub question, the report says the Beads questions were skipped and why, and no second pull is tried

#### Scenario: Label triage after the launch

- **WHEN** a run with `--apply` launches a session and `label-triage` then runs
- **THEN** no `bd` sync command runs after the launch

### Requirement: Runs that open no triage phase

An iteration of the loop or of a task loop, a run with `--no-handoff`, a run with `--task`, and a run without `--apply` SHALL neither clear the record of unpushed answers nor push Beads. When one of them pulls Beads, that is its `beads-pull` step.

#### Scenario: Iteration while an answer waits for its push

- **WHEN** the record of unpushed answers is set and an iteration of the loop runs
- **THEN** the iteration pulls Beads, pushes nothing, and the record is still set when it ends

#### Scenario: Failed pull and the record

- **WHEN** the record of unpushed answers is set and `/autonomous:run --apply` runs with a Beads pull that fails
- **THEN** the record is cleared all the same, since a run with a handoff opens a triage phase

## MODIFIED Requirements

### Requirement: Pull at the start of the triage phase

Before it lists the Beads tasks for questions, a triage phase SHALL have the Beads database pulled from its remote and checked for unresolved conflicts, once per phase, never per round. The phase of a run with a handoff SHALL use the pull of that run's `beads-pull` step; any other SHALL make its own. There SHALL be no `bd` sync call when Beads is not enabled, or when `--task` names a task of another source.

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

## REMOVED Requirements

### Requirement: Pull in a run that hands off questions

**Reason**: The run now pulls before `select`, in the `beads-pull` step, so that no task is chosen or launched from old Beads data.
**Migration**: "The Beads pull step" of `autonomous-run` says when a run pulls, and "The triage of a run uses the run's pull" what a failure does to the questions.

### Requirement: No sync outside the triage phase

**Reason**: An iteration, a run with `--no-handoff` and a run with `--task` of a Beads task now pull Beads before they choose or launch a task.
**Migration**: "The Beads pull step" and "Runs that do not pull Beads" of `autonomous-run` say which runs pull. "Runs that open no triage phase" keeps the rest: no push, and the record untouched.
