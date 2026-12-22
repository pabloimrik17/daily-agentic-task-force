# Spec Delta

## MODIFIED Requirements

### Requirement: A task without a single repository is excluded

A task for which repository inference does not find exactly one repository SHALL be excluded as **repository**, after split and before no free slot. In an iteration with hosts listed, the exclusion SHALL apply only when no host that is in, the local host included, has exactly one repository for the task. The exclusion SHALL carry the reason that `launch` would give on the loop's machine: the signals that matched nothing, or the repositories that matched.

#### Scenario: No signal

- **WHEN** a Beads task carries only contract labels
- **THEN** it is excluded as repository, with the reason `no repository under the workspace root matches beads signals [none]`

#### Scenario: Signal that names no directory

- **WHEN** a Beads task carries `datf` and no directory under the workspace root is named `datf`
- **THEN** it is excluded as repository, and the reason lists `datf`

#### Scenario: Several repositories

- **WHEN** a Beads task carries `dotfiles` and `monolab`, and both are repositories under the workspace root
- **THEN** it is excluded as repository, and the reason names both

#### Scenario: Blocked task without a repository

- **WHEN** a task has an open blocker and no inferable repository
- **THEN** it is excluded as blocked, not as repository

#### Scenario: Repository only on a listed host

- **WHEN** an iteration finds no repository for a task on the loop's machine and `studio`, which is in, has exactly one
- **THEN** the task is not excluded as repository, and only `studio` can take it

#### Scenario: Workspace root cannot be read

- **WHEN** the workspace root cannot be listed
- **THEN** the step is `not-evaluable` with that error

### Requirement: The chosen task's prerequisites are checked

After a choice, the step SHALL check the prerequisites of the chosen task's stage, as `launch` does, unless dispatch will send the task to another host: that host then checks them when it is asked to launch. When they fail, the task SHALL be excluded as **prerequisites** with the prerequisite's reason, and the step SHALL choose again among the remaining candidates, applying the most-advanced-stage rule again. The step SHALL check at most 4 chosen tasks in a run. A prerequisite that cannot be read SHALL make the step `not-evaluable`.

#### Scenario: Second choice launches

- **WHEN** the chosen task's prerequisites fail and another candidate remains whose prerequisites hold
- **THEN** the first task is excluded as prerequisites, the second is selected, and the step is `advance`

#### Scenario: Less advanced stage after a failure

- **WHEN** the only `implement` candidate fails its prerequisites and two `proposal` candidates were set aside
- **THEN** the `implement` task is excluded as prerequisites and the choice is made between the two `proposal` candidates

#### Scenario: Choices run out

- **WHEN** four chosen tasks in a row fail their prerequisites
- **THEN** all four are excluded as prerequisites and no fifth choice is made

#### Scenario: Prerequisites cannot be read

- **WHEN** the chosen task's prerequisites fail as unreadable
- **THEN** the step is `not-evaluable` with that reason, the task is not excluded, and no other task is chosen

#### Scenario: Task that goes to another host

- **WHEN** an iteration chooses a task that dispatch will send to `studio`
- **THEN** its prerequisites are not checked on the loop's machine, and `studio` checks them before it launches anything

#### Scenario: Supplied stage

- **WHEN** the run is given `--task`
- **THEN** selection does not run, and `launch` alone checks the prerequisites
