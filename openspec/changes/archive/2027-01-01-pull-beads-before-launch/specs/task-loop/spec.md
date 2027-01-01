# Spec Delta

## ADDED Requirements

### Requirement: A task loop of a Beads task pulls in each iteration

An iteration of a task loop with `--apply` whose task is a Beads task SHALL run the `beads-pull` step before `launch`. A failed pull SHALL NOT end the task loop nor make its task stuck: the iteration launches nothing, and the next one tries again.

#### Scenario: Pull fails and then works

- **WHEN** the Beads pull fails in one iteration of the task loop of `beads:X-12`, and works in the next, with the task ready for `implement`
- **THEN** the first iteration launches nothing, its summary line carries `✖ not evaluable: beads-pull:` and the reason, the task loop goes on, and the second launches `implement`

#### Scenario: Closed on another machine

- **WHEN** no attempt of `beads:X-12` is open and the pull brings the task as closed
- **THEN** the iteration launches nothing and the task loop ends with a stop line that says the task is not open

#### Scenario: Taken on another machine

- **WHEN** no attempt of `beads:X-12` is open and the pull brings the task with `taken`
- **THEN** the iteration launches nothing and the task loop ends with a stop line that says someone else holds the task

#### Scenario: Task loop of another source

- **WHEN** an iteration of the task loop of `linear:DOT-120` runs
- **THEN** no `bd` sync command runs
