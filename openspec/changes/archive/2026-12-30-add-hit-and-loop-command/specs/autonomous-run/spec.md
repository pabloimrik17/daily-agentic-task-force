# Spec Delta

## MODIFIED Requirements

### Requirement: Single entry command

The `autonomous` plugin SHALL expose five commands: `/autonomous:run`, which advances one task by one stage, `/autonomous:loop`, the continuous mode, `/autonomous:loop-stop`, which stops a running loop, `/autonomous:loop-restart`, which restarts it, and `/autonomous:hit-and-loop`, which turns a prompt into one task and runs `/autonomous:loop`. Only the first four SHALL execute the same step runner directly. The arguments of `/autonomous:run` SHALL be passed through to the step runner unchanged.

#### Scenario: Command invocation

- **WHEN** the user runs `/autonomous:run --apply --json`
- **THEN** the step runner is executed with `--apply --json`

#### Scenario: Three commands

- **WHEN** the plugin is installed
- **THEN** it offers `/autonomous:run`, `/autonomous:loop`, `/autonomous:loop-stop`, `/autonomous:loop-restart` and `/autonomous:hit-and-loop` and no other command
