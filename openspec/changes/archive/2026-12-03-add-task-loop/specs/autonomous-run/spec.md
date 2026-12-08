# Spec Delta

## ADDED Requirements

### Requirement: Triage questions of one task

With `--task <source>:<id>`, `--triage-questions` SHALL read only that task's source and list only that task's questions: its questions when it carries `triage-me`, and none otherwise. A task that is not open, or whose source is not enabled, SHALL have no question.

#### Scenario: One marked task among several

- **WHEN** the run is invoked with `--triage-questions --task linear:DOT-120`, that task lacks its autonomy and two other tasks are marked
- **THEN** the report lists one question, for `linear:DOT-120`

#### Scenario: Task not marked

- **WHEN** the run is invoked with `--triage-questions --task linear:DOT-120` and the task does not carry `triage-me`
- **THEN** the report lists no question, carries no `handoff`, and the process exits with code 0

#### Scenario: Task of a disabled source

- **WHEN** the run is invoked with `--triage-questions --task linear:DOT-120` and Linear is not enabled
- **THEN** no source is read, the report lists no question, and the process exits with code 0

## MODIFIED Requirements

### Requirement: Triage questions flags and exit code

`--triage-questions` MAY be combined with `--json` and `--task` only; any other flag SHALL be a usage error with exit code 1. The exit code SHALL be 0 when every enabled source was read (with `--task`, when that task's source was read or is not enabled), and 3 when a source or the configuration could not be read; in that case the report SHALL give the reason and print no question.

#### Scenario: Source unreachable

- **WHEN** the run is invoked with `--triage-questions` and Linear cannot be read
- **THEN** the reason names Linear and the command, no question is printed, and the process exits with code 3

#### Scenario: Combined with apply

- **WHEN** the run is invoked with `--triage-questions --apply`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Combined with a task

- **WHEN** the run is invoked with `--triage-questions --task linear:DOT-120 --json`
- **THEN** the flags are accepted and the report is one JSON document
