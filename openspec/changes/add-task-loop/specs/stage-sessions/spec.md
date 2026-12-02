# Spec Delta

## ADDED Requirements

### Requirement: Which attempts reconcile takes

In an iteration of a task loop, `reconcile` SHALL take only the attempts of that task loop's task. Every other run SHALL take every attempt except those of a task that a live task loop follows. When the task loop's process no longer exists, its task's attempts SHALL be taken by the next run like any other.

#### Scenario: Attempt of a followed task

- **WHEN** an iteration of the loop runs while the task loop of `linear:DOT-120` is alive and `linear:DOT-120:proposal:1` has completed its stage
- **THEN** the loop's `reconcile` leaves that attempt alone, and the task loop's next iteration finalises it and tells it

#### Scenario: Task loop that died

- **WHEN** the task loop of `linear:DOT-120` died while `linear:DOT-120:proposal:1` was started, and that attempt has since completed
- **THEN** the loop's next iteration finalises it

## MODIFIED Requirements

### Requirement: The reconcile step

`/autonomous:run` SHALL run a `reconcile` step first, before `quota-gate`, so a completed stage is recorded and its session removed even when no quota is left. The step SHALL resolve `pending` attempts, observe every `created` or `started` attempt it takes, finalise, retain or report each as the requirements below define, retry pending cleanups, and SHALL NOT return `wait`. Without `--apply` it SHALL observe and report what it would do, writing nothing.

#### Scenario: Quota exhausted

- **WHEN** a started attempt has completed its stage and the Claude account has no quota left
- **THEN** `reconcile` finalises the attempt and `quota-gate` then returns `wait`

#### Scenario: Nothing to reconcile

- **WHEN** the state directory holds no attempt
- **THEN** the step is `advance` with the reason that there is nothing to reconcile, and no session manager command is run

#### Scenario: Session manager unreadable

- **WHEN** a started attempt exists and the session manager cannot list sessions
- **THEN** the step is `not-evaluable` with a reason naming the command, and no attempt changes state
