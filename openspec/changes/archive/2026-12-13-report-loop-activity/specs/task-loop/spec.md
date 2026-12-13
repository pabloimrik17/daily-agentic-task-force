## MODIFIED Requirements

### Requirement: What a task loop shares with the loop

For itself, a task loop SHALL follow what the loop's requirements say of the interval, the iteration log, the start line, the step lines in its notices, on its standard output and in its log, the summary, detail and stop lines, the notice symbols and times, the update check before the start and between iterations, the restart and held lines, failed update checks, and the stop before its files are removed.

#### Scenario: Summary line of a launch

- **WHEN** an iteration of the task loop of `linear:DOT-120` ends at 10:40, launches `implement` and the interval is 10 minutes
- **THEN** its summary line is `10:40 ▶ launched`, the emoji the `implement` stage declares, `implement linear:DOT-120 · next 10:50`

#### Scenario: Release published while the task loop runs

- **WHEN** an update check between two iterations installs 2.10.0 while the task loop runs 2.9.0
- **THEN** the task loop records the restart line in its own notices and keeps iterating

#### Scenario: First iteration of a task loop

- **WHEN** `/autonomous:loop --apply --task linear:DOT-120` starts a task loop at 10:37 and its first iteration runs `reconcile`, `capacity`, `quota-gate` and `launch`
- **THEN** the task loop's own notices start with `10:37 ▷ loop started · first iteration running`, then hold one step line for each of those four steps, then the summary line, and the loop's notices gain none of them

## ADDED Requirements

### Requirement: Facts on a task loop's step lines

A task loop's `reconcile` step line SHALL count only the open attempts of its task. Its `launch` step line SHALL name its task as `<source>:<id>` without a stage, since a task loop runs no `select` and its next stage is read only by the `launch` step.

#### Scenario: Reconcile of a task loop

- **WHEN** the `reconcile` step of the task loop of `linear:DOT-120` starts at 10:37 while that task has one started attempt and three other tasks have open attempts
- **THEN** its step line is `10:37 ⋯ reconcile · 1 open attempt`

#### Scenario: Launch of a task loop

- **WHEN** the `launch` step of the task loop of `linear:DOT-120` starts at 10:43
- **THEN** its step line is `10:43 ⋯ launch linear:DOT-120`
