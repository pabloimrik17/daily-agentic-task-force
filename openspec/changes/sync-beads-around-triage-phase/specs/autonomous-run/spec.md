# Spec Delta

## MODIFIED Requirements

### Requirement: Triage questions mode

With `--triage-questions`, the run SHALL read the open tasks of every enabled source as `label-triage` does, compose the questions of the marked tasks as that step does, print them and exit. Before it reads Beads, it SHALL pull Beads as the `triage-sync` capability defines; when that sync fails, it SHALL leave Beads out of the sources read and give the reason in the report. For a marked task with a question whose listing carries no description, it SHALL read the task for its description; a read that fails SHALL leave the question without one. No step SHALL run, no judgement SHALL be requested and no task SHALL be written. It needs no quota and takes no lock.

#### Scenario: Marked tasks waiting

- **WHEN** the run is invoked with `--triage-questions` and six marked tasks each lack one group
- **THEN** no step runs, no task is written and the report lists six questions

#### Scenario: Nothing marked

- **WHEN** the run is invoked with `--triage-questions` and no task carries `triage-me`
- **THEN** the report says there is no marked task and the process exits with code 0

#### Scenario: Description not listed

- **WHEN** the run is invoked with `--triage-questions` and a marked Linear task lacks an autonomy label
- **THEN** the task is read and its question includes the first 300 characters of its description

#### Scenario: Description unreadable

- **WHEN** the description of a marked Linear task cannot be read
- **THEN** its question is listed without a description and the exit code is 0

#### Scenario: Beads pulled first

- **WHEN** the run is invoked with `--triage-questions`, Beads is enabled and its database has a remote
- **THEN** the Beads database is pulled and checked for conflicts before the Beads tasks are listed

#### Scenario: Beads sync failed

- **WHEN** the run is invoked with `--triage-questions` and the Beads pull fails
- **THEN** no Beads task is listed, the report gives the reason, and the questions of the other sources are listed

### Requirement: Triage questions flags and exit code

`--triage-questions` MAY be combined with `--json` and `--task` only; any other flag SHALL be a usage error with exit code 1. The exit code SHALL be 0 when every enabled source was read (with `--task`, when that task's source was read or is not enabled), or when only Beads was left out because its sync failed, and 3 when a source or the configuration could not be read; in that case the report SHALL give the reason and print no question.

#### Scenario: Source unreachable

- **WHEN** the run is invoked with `--triage-questions` and Linear cannot be read
- **THEN** the reason names Linear and the command, no question is printed, and the process exits with code 3

#### Scenario: Combined with apply

- **WHEN** the run is invoked with `--triage-questions --apply`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Combined with a task

- **WHEN** the run is invoked with `--triage-questions --task linear:DOT-120 --json`
- **THEN** the flags are accepted and the report is one JSON document

#### Scenario: Beads left out after a failed sync

- **WHEN** the run is invoked with `--triage-questions`, the Beads pull fails and Linear is read
- **THEN** the report gives the Beads reason, lists the Linear questions, and the process exits with code 0

### Requirement: The command does not reinterpret the report

The command SHALL relay the runner's output as-is and act only on a `handoff`, the mapping questions the report carries, or the triage push that follows answer mode; otherwise it takes no further action. When no answer is kept or it cannot ask, it SHALL end after the first report. Outside the mapping round it SHALL NOT ask a second round, compose a question, retry an answer, or pass an answer the user did not give.

#### Scenario: Report without handoff

- **WHEN** the runner finishes without a `handoff`
- **THEN** the agent shows the report and ends the command

#### Scenario: Nobody to ask

- **WHEN** the report carries a handoff and the session cannot ask the user
- **THEN** the agent shows the report and ends the command without running the answer mode

### Requirement: Single handoff round

When the report carries a `handoff` and the agent can ask the user, the agent SHALL run a single round. It SHALL ask every question of the handoff in one round, with the header, question text, option labels and descriptions, and multi-choice setting as given, never rewording, reordering or adding to them. When at least one answer was kept, it SHALL run the runner once with `--apply`, the kept answers, and `--json` when the user gave it, and relay its output as-is. It SHALL then run the triage push once and end.

#### Scenario: Handoff answered

- **WHEN** the report carries a handoff with two questions and the user picks an option for each
- **THEN** the agent runs the runner once in answer mode with both answers, relays that report, runs the triage push once and ends

### Requirement: No-handoff flag

The run SHALL accept `--no-handoff`, which prevents the report from carrying a `handoff` and changes nothing else about the run, except that the `label-triage` step does not pull Beads and does not clear the record of unpushed answers. It is meant for invocations with no human present, such as a `/loop`. The flag MAY be combined with every run flag, and SHALL NOT be combined with `--bootstrap-labels`, `--answer` or `--transition`.

#### Scenario: Loop invocation

- **WHEN** `/loop` runs `/autonomous:run --apply --no-handoff`
- **THEN** the steps run and write as with `--apply`, and no question is asked

#### Scenario: Transition without a handoff

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110 --no-handoff`
- **THEN** the run prints a usage message and exits with code 1
