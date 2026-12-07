## MODIFIED Requirements

### Requirement: Task loop flags

With `--loop`, `--task` SHALL combine only with `--apply`, `--force`, `--json`, `--interval` and `--session-manager`. `--grills` or `--parallel` together with `--task`, and `--stage` together with `--loop`, SHALL be a usage error with exit code 1.

#### Scenario: Interval of a task loop

- **WHEN** the step runner is invoked with `--loop --apply --task linear:DOT-120 --interval 5`
- **THEN** the task loop starts and waits 5 minutes between two iterations

#### Scenario: Slot limit with a task

- **WHEN** the step runner is invoked with `--loop --task linear:DOT-120 --parallel 2`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Stage with a task loop

- **WHEN** the step runner is invoked with `--loop --task linear:DOT-120 --stage implement`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Session manager of a task loop

- **WHEN** the step runner is invoked with `--loop --apply --task linear:DOT-120 --session-manager aoe`
- **THEN** the task loop starts, and every session it launches for `linear:DOT-120` is created in Agent of Empires
