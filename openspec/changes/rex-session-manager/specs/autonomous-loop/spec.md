## MODIFIED Requirements

### Requirement: Loop flags

`--loop` SHALL combine only with `--apply`, `--force`, `--json`, `--grills`, `--parallel`, `--interval`, `--session-manager` and `--task`, as the task loop's flags allow. `--grills`, `--parallel` and `--interval` SHALL require `--loop` or `--restart-loop`. `--notices` SHALL combine only with `--task`. `--stop-loop` SHALL combine only with `--task`. A broken combination or a value that is not an integer in range SHALL be a usage error with exit code 1.

#### Scenario: Limit flag on a run

- **WHEN** `/autonomous:run --parallel 3` is invoked
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Loop with a supplied task

- **WHEN** the step runner is invoked with `--loop --task linear:DOT-120`
- **THEN** it runs the dry iteration of a task loop of `linear:DOT-120`

#### Scenario: Interval of zero

- **WHEN** the loop is started with `--interval 0`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Stop with another flag

- **WHEN** the step runner is invoked with `--stop-loop --apply`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Limit flag on a restart

- **WHEN** the step runner is invoked with `--restart-loop --parallel 1`
- **THEN** the flag is accepted and replaces the recorded `--parallel`

#### Scenario: Stop of a task loop

- **WHEN** the step runner is invoked with `--stop-loop --task linear:DOT-120`
- **THEN** the flags are accepted and only the task loop of `linear:DOT-120` is asked to stop

#### Scenario: Notices with another flag

- **WHEN** the step runner is invoked with `--notices 0 --json`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Session manager of a loop

- **WHEN** the loop is started with `--loop --apply --session-manager aoe`
- **THEN** the flag is recorded with the loop's arguments, and every iteration launches its session in Agent of Empires

#### Scenario: Session manager on a restart

- **WHEN** the step runner is invoked with `--restart-loop --session-manager rex` and the loop recorded `--session-manager aoe`
- **THEN** the flag is accepted and replaces the recorded `--session-manager`

### Requirement: Restart and update check flags

`--restart-loop` SHALL combine only with `--apply`, `--force`, `--json`, `--grills`, `--parallel`, `--interval`, `--session-manager` and `--task`, as the task loop's flags allow. `--update-check` SHALL combine only with `--apply`, `--json` and `--accept-hold`, and `--accept-hold` SHALL require `--update-check` and `--apply`. A broken combination SHALL be a usage error with exit code 1.

#### Scenario: Restart with a supplied task

- **WHEN** the step runner is invoked with `--restart-loop --task linear:DOT-120`
- **THEN** the flags are accepted and only the task loop of `linear:DOT-120` is restarted

#### Scenario: Update check with a loop flag

- **WHEN** the step runner is invoked with `--update-check --parallel 2`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Restart keeps the recorded session manager

- **WHEN** the loop recorded `--apply --session-manager aoe` and `--restart-loop` is invoked without `--session-manager`
- **THEN** the loop starts again with `--session-manager aoe`

#### Scenario: Update check with a session manager

- **WHEN** the step runner is invoked with `--update-check --session-manager rex`
- **THEN** it prints a usage message and exits with code 1
