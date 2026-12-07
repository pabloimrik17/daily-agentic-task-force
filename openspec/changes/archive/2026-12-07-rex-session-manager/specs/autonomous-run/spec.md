## ADDED Requirements

### Requirement: Session manager flag

The run SHALL accept `--session-manager <rex|aoe>`, with or without `--task`, which selects the session manager of the session the run launches, over the user's file. It SHALL change nothing for the attempts already open. Any other value SHALL be a usage error with exit code 1, and so SHALL the flag in a mode that runs no step.

#### Scenario: Flag on a run

- **WHEN** `/autonomous:run --apply --session-manager aoe` is invoked, the file selects Rex and a unit is launched
- **THEN** its session is created in Agent of Empires, and the open attempts recorded in Rex are reconciled through Rex

#### Scenario: Flag with a supplied task

- **WHEN** `/autonomous:run --apply --task linear:DOT-120 --session-manager rex` is invoked
- **THEN** the session of `linear:DOT-120` is created in Rex

#### Scenario: Unknown manager

- **WHEN** the run is invoked with `--session-manager tmux`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Flag in discard mode

- **WHEN** the run is invoked with `--apply --discard linear:DOT-120:implement:1 --session-manager rex`
- **THEN** the run prints a usage message and exits with code 1
