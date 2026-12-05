# Spec Delta

## MODIFIED Requirements

### Requirement: Loop flags

`--loop` SHALL combine only with `--apply`, `--force`, `--json`, `--grills`, `--parallel`, `--interval` and `--task`, as the task loop's flags allow. `--grills`, `--parallel` and `--interval` SHALL require `--loop` or `--restart-loop`. `--notices` SHALL combine only with `--task`. `--stop-loop` SHALL combine only with `--task`. A broken combination or a value that is not an integer in range SHALL be a usage error with exit code 1.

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

### Requirement: The stop command

The plugin SHALL expose `/autonomous:loop-stop`, which takes no argument other than an optional `--task <source>:<id>`, asks nothing, executes the step runner once with `--stop-loop` and that argument, and shows its standard output and standard error verbatim followed by its exit code. It SHALL add no text of its own.

#### Scenario: Loop stopped from a new session

- **WHEN** the user closed the session that started the loop and runs `/autonomous:loop-stop` in a new one
- **THEN** the step runner is executed with `--stop-loop` and the session shows `loop stopped` and exit code 0

#### Scenario: Nothing to stop

- **WHEN** the user runs `/autonomous:loop-stop` and no loop is alive
- **THEN** the session shows `loop stopped: not running` and exit code 2, and nothing else

#### Scenario: Task loop stopped

- **WHEN** the user runs `/autonomous:loop-stop --task linear:DOT-120` while that task loop and the loop are alive
- **THEN** the step runner is executed with `--stop-loop --task linear:DOT-120`, the session shows `loop stopped` and exit code 0, and the loop keeps running

### Requirement: Questions before a restart

Unless given `--no-handoff`, `/autonomous:loop-restart` SHALL ask the questions of the tasks marked `triage-me` after the loop has ended and before it starts the loop again, as `/autonomous:loop --apply` does before it starts the loop. For a task loop it SHALL ask only that task's questions. With `--no-handoff` it SHALL ask nothing.

#### Scenario: Questions waiting at a restart

- **WHEN** the user runs `/autonomous:loop-restart` and three marked tasks each lack one group
- **THEN** the command asks three questions in one round after the loop has ended, applies the answers, and then starts the loop

#### Scenario: Restart answering a restart line

- **WHEN** the relay runs `/autonomous:loop-restart --no-handoff` and two tasks are marked `triage-me`
- **THEN** no question is asked

#### Scenario: Questions at a task loop's restart

- **WHEN** the user runs `/autonomous:loop-restart --task linear:DOT-120`, that task is marked `triage-me` and two other tasks are marked
- **THEN** the command asks only the question of `linear:DOT-120` after the task loop has ended, and then starts it again

### Requirement: Restart and update check flags

`--restart-loop` SHALL combine only with `--apply`, `--force`, `--json`, `--grills`, `--parallel`, `--interval` and `--task`, as the task loop's flags allow. `--update-check` SHALL combine only with `--apply`, `--json` and `--accept-hold`, and `--accept-hold` SHALL require `--update-check` and `--apply`. A broken combination SHALL be a usage error with exit code 1.

#### Scenario: Restart with a supplied task

- **WHEN** the step runner is invoked with `--restart-loop --task linear:DOT-120`
- **THEN** the flags are accepted and only the task loop of `linear:DOT-120` is restarted

#### Scenario: Update check with a loop flag

- **WHEN** the step runner is invoked with `--update-check --parallel 2`
- **THEN** it prints a usage message and exits with code 1

### Requirement: The relay answers a restart line

While it relays notices, `/autonomous:loop --apply` and `/autonomous:loop-restart` SHALL, after showing a batch that holds a restart line, run `/autonomous:loop-restart --no-handoff --next <m>` once, with the count that batch printed and, when they relay a task loop, `--task <source>:<id>`, instead of waiting again. A held update's line SHALL NOT start a restart.

#### Scenario: Restart line relayed

- **WHEN** the wait prints `11:00 ↻ update 2.7.0 → 2.8.0: restarting the loop · /reload-plugins to load it here` and `next: 7`
- **THEN** the agent shows that line, does not wait again with `--notices 7`, and runs `/autonomous:loop-restart --no-handoff --next 7`

#### Scenario: Held update relayed

- **WHEN** the wait prints a `⚠ update 2.7.0 → 2.8.0 waits for you:` line and `next: 7`
- **THEN** the agent shows that line and waits again with `--notices 7`

#### Scenario: Restart line of a task loop

- **WHEN** the agent relays the task loop of `linear:DOT-120` and the wait prints a restart line and `next: 7`
- **THEN** the agent shows that line and runs `/autonomous:loop-restart --no-handoff --next 7 --task linear:DOT-120`
