# Spec Delta

## ADDED Requirements

### Requirement: Update check at the start of a run

A run in its pipeline mode, with or without `--task`, SHALL run one update check before its steps, with `--apply` when the run has it, and its steps SHALL run on the copy it runs from whatever the check finds. Answer mode, the loop's iterations, `--discard`, `--bootstrap-labels`, `--triage-questions`, `--transition`, `--persist`, `--pull-request`, `--log` and `--publish` SHALL NOT run one.

#### Scenario: Run after a release

- **WHEN** the session runs 2.7.0, 2.8.0 is released, and the user runs `/autonomous:run --apply`
- **THEN** the run installs 2.8.0, its steps run on 2.7.0, and its report shows `autonomous 2.8.0 installed (this session runs 2.7.0) · /reload-plugins to load it here`

#### Scenario: Dry run after a release

- **WHEN** 2.8.0 is released and the user runs `/autonomous:run` without `--apply` from 2.7.0
- **THEN** nothing is installed and the report shows `update available: 2.7.0 → 2.8.0`

#### Scenario: Answer mode

- **WHEN** the agent runs the runner with `--apply --answer` after a round of questions
- **THEN** no update check runs

#### Scenario: Mode of a stage session

- **WHEN** a stage session runs the runner with `--apply --persist <attempt>`
- **THEN** no update check runs

#### Scenario: Iteration of the loop

- **WHEN** the loop runs an iteration
- **THEN** the iteration runs no update check of its own; the loop runs its own between iterations

### Requirement: The update in the run report

A run report SHALL carry the outcome of its update check as `update`, with the running and installed versions, the holds and the outcome line, or null when no check ran and no hold is pending. The text report SHALL show the outcome line unless the version that runs is current. A failed check SHALL NOT change the run's outcome or exit code.

#### Scenario: Current version

- **WHEN** a run's update check finds that the version that runs is the latest
- **THEN** the JSON report's `update` holds outcome `current`, and the text report shows no update line

#### Scenario: Failed check

- **WHEN** a run's update check fails and every step advances
- **THEN** the text report shows `update check failed:` followed by the reason, and the run exits with code 0

#### Scenario: Pending hold

- **WHEN** a run's update check reports the pending hold `qa-stage`
- **THEN** the text report shows the held update's reason, the run asks nothing about it, and its steps run on the copy it runs from

#### Scenario: Checks turned off

- **WHEN** `runner.updateCheckMinutes` is `0` and no hold is pending
- **THEN** the JSON report's `update` is null and the text report shows no update line

### Requirement: A hold on an unsettled check in the run report

When a run's update check is off, skipped or failed and carries a pending hold, its `update` SHALL also carry `held`, the text `autonomous <version> waits for you: <reasons>` with the version of the copy at its root, and the text report SHALL show it before the outcome line.

#### Scenario: Pending hold on a failed check

- **WHEN** a run's update check fails, and the copy at its root declares the pending hold `qa-stage`
- **THEN** the text report shows `autonomous <version> waits for you:` with that hold's reason, then `update check failed:` followed by the reason

## MODIFIED Requirements

### Requirement: Single entry command

The `autonomous` plugin SHALL expose four commands: `/autonomous:run`, which advances one task by one stage, `/autonomous:loop`, the continuous mode, `/autonomous:loop-stop`, which stops a running loop, and `/autonomous:loop-restart`, which restarts it. All four SHALL execute the same step runner. The arguments of `/autonomous:run` SHALL be passed through to the step runner unchanged.

#### Scenario: Command invocation

- **WHEN** the user runs `/autonomous:run --apply --json`
- **THEN** the step runner is executed with `--apply --json`

#### Scenario: Three commands

- **WHEN** the plugin is installed
- **THEN** it offers `/autonomous:run`, `/autonomous:loop`, `/autonomous:loop-stop` and `/autonomous:loop-restart` and no other command
