# Spec Delta

## ADDED Requirements

### Requirement: The launch marks the task as worked on

Once the session has started, `launch` SHALL add `by-autonomous` to the task and read it back, at every stage and for a selected and a supplied task alike. When the task, as the launch read it, already carries the label, it SHALL write nothing. A dry run SHALL NOT add it.

#### Scenario: First launch by selection

- **WHEN** a launch of a selected task without `by-autonomous` starts its session
- **THEN** the task carries `by-autonomous`

#### Scenario: Named launch

- **WHEN** a run with `--task linear:DOT-142 --stage grill-me --apply` starts its session
- **THEN** the task carries `by-autonomous`

#### Scenario: Later launch

- **WHEN** a launch starts the session of a task that already carries `by-autonomous`
- **THEN** no write of the label is made and the report carries no warning

#### Scenario: Removed by a person

- **WHEN** a person removed `by-autonomous` from a task and the runner launches it again
- **THEN** the launch adds the label back

### Requirement: A failure to mark the task is a warning

When `by-autonomous` cannot be added or its read-back does not show it, the launch SHALL still succeed: the step is `advance` and the attempt stays `started`. The step's reasons SHALL give a warning with the failure after the launch, in the text report and with `--json`. When the tracker's labels lack `by-autonomous` where the task needs it, the warning SHALL name `--bootstrap-labels`. The task's next launch SHALL try again.

#### Scenario: Label missing on the tracker

- **WHEN** a launch starts the session of a GitHub task whose repository has no `by-autonomous` label
- **THEN** the step is `advance`, its first reason names the launch, and a second one is a warning that names the failed write and `--bootstrap-labels`

#### Scenario: Write fails for another reason

- **WHEN** the label exists on the tracker and the command that adds it to the task fails
- **THEN** the step is `advance` and the warning gives the command's error without naming `--bootstrap-labels`

#### Scenario: The tracker's labels cannot be read

- **WHEN** adding the label fails and the tracker's labels cannot be read either
- **THEN** the step is `advance` and the warning gives the error of the write

#### Scenario: Next launch

- **WHEN** a launch could not add the label and the task's next launch starts its session
- **THEN** that launch tries to add it

### Requirement: Reconcile does not mark the task

`reconcile` SHALL NOT add `by-autonomous` when it adopts, starts or finalises an attempt whose launch was cut short. The task's next launch SHALL add the label.

#### Scenario: Launch cut short after the session was created

- **WHEN** the runner is killed after the session was created, and `reconcile` later starts the attempt
- **THEN** the task does not carry `by-autonomous` until its next launch adds it

## MODIFIED Requirements

### Requirement: Launch sequence

With `--apply`, `launch` SHALL, in order: prepare the workspace; write the attempt record as `pending` with the workspace path and the title of the session; add `taken` to the task and record it; write the prompt; create the session; record its id and mark `created`; start the session and mark `started`; add `by-autonomous` to the task. A failure at any point before the last SHALL leave the record in the last state reached and make the step `not-evaluable` with the reason; a failure to add `taken` SHALL create no session.

#### Scenario: Taken cannot be written

- **WHEN** adding `taken` to the task fails
- **THEN** no session is created, the attempt reads `pending`, and the step is `not-evaluable` naming the write

#### Scenario: Launched

- **WHEN** every step of the sequence succeeds
- **THEN** the task carries `taken` and `by-autonomous`, the record reads `started` with the session id, and the step is `advance`

#### Scenario: Creation fails

- **WHEN** creating the session fails after `taken` was added
- **THEN** the attempt stays `pending`, `by-autonomous` is not added, and the next `reconcile` resolves it

#### Scenario: Start fails

- **WHEN** the session is created and starting it fails
- **THEN** the attempt stays `created`, the step is `not-evaluable`, and `by-autonomous` is not added
