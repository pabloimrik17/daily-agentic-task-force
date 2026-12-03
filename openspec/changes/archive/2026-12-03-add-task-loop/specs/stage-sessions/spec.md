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

### Requirement: Supplied task

With `--task <source>:<id>`, the run SHALL skip `label-triage` and `select` and give that task to `launch` as the selected unit, with the task's next stage, or the stage named by `--stage`. `launch` SHALL apply every precondition as usual, except that a `retained` attempt of the task SHALL make it `wait` first, naming the attempt. `--stage` SHALL be accepted only together with `--task` and SHALL name a registered stage.

#### Scenario: Supplied task with the test stage

- **WHEN** the run is invoked with `--apply --task linear:DOT-109 --stage test`
- **THEN** `reconcile`, `quota-gate` and `launch` run, `label-triage` and `select` do not, and an attempt `linear:DOT-109:test:<n>` is launched

#### Scenario: Stage without task

- **WHEN** the run is invoked with `--stage test` and no `--task`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Supplied task excluded

- **WHEN** the supplied task carries no scope label
- **THEN** `launch` is `wait` with the exclusion reason

#### Scenario: Supplied task with a retained attempt

- **WHEN** the supplied task carries `taken` and its attempt `linear:DOT-109:implement:1` is `retained`
- **THEN** `launch` is `wait` with the reason `attempt linear:DOT-109:implement:1 is retained`, not the exclusion `taken`
