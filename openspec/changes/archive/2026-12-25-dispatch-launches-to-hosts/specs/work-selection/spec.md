# Spec Delta

## MODIFIED Requirements

### Requirement: A task without a single repository is excluded

A task for which repository inference does not find exactly one repository SHALL be excluded as **repository**, after split and before no free slot. In an iteration with hosts listed, the exclusion SHALL apply only when no host that is in, the local host included, has exactly one repository for the task; for a task with a host, only that host counts. The exclusion SHALL carry the reason that `launch` would give on the loop's machine: the signals that matched nothing, or the repositories that matched.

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

### Requirement: A task whose repository fails a stage's repository prerequisites is excluded

A task whose inferred repository fails a repository prerequisite of the task's next stage SHALL be excluded as **repository prerequisites**, after repository and before no free slot, with the prerequisite's reason. The check SHALL be made once per stage and repository in a run. A repository prerequisite that cannot be read SHALL make the step `not-evaluable` with the read error, and SHALL exclude no task. In an iteration with hosts listed, a task that dispatch will send to another host SHALL NOT be checked on the loop's machine: that host checks its repository when it is asked to launch.

#### Scenario: Repository without an OpenSpec root

- **WHEN** two tasks in `proposal` belong to a repository that has no OpenSpec root
- **THEN** both are excluded as repository prerequisites with the reason naming the repository, and the repository is checked once

#### Scenario: Grill in the same repository

- **WHEN** a task in `grill-me` belongs to a repository that has no OpenSpec root
- **THEN** it is not excluded as repository prerequisites

#### Scenario: OpenSpec root cannot be read

- **WHEN** the OpenSpec root of a task's repository cannot be read for a reason other than its absence
- **THEN** the step is `not-evaluable` with the read error and the task is not excluded

#### Scenario: Task that goes to another host

- **WHEN** a task in `proposal` with no host belongs to a repository that has no OpenSpec root on the loop's machine, and dispatch will send the task to `studio`
- **THEN** it is not excluded as repository prerequisites, no repository is checked for it on the loop's machine, and `studio` checks its own copy of the repository before it launches anything

### Requirement: The chosen task's prerequisites are checked

After a choice, the step SHALL check the prerequisites of the chosen task's stage, as `launch` does, unless dispatch will send the task to another host: that host then checks them when it is asked to launch. When they fail, the task SHALL be excluded as **prerequisites** with the prerequisite's reason, and the step SHALL choose again among the remaining candidates, applying the most-advanced-stage rule again. The step SHALL check at most 4 chosen tasks in a run. A prerequisite that cannot be read SHALL make the step `not-evaluable`. The checks that "Prerequisites that failed earlier in the loop" and "Prerequisites that could not be read earlier in the loop" make before the comparison SHALL likewise not be made for a task that dispatch will send to another host.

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

#### Scenario: Remembered task that goes to another host

- **WHEN** an earlier iteration excluded a task as prerequisites on the loop's machine, and dispatch will now send it to `studio`
- **THEN** its prerequisites are not checked on the loop's machine and the task is a candidate

#### Scenario: Supplied stage

- **WHEN** the run is given `--task`
- **THEN** selection does not run, and `launch` alone checks the prerequisites

### Requirement: Scope not accepted on this machine

A `personal` machine SHALL accept only `personal` tasks; a `work` machine SHALL accept `work` and `personal` tasks. In an iteration of a loop with hosts listed, the accepted scopes SHALL be those that "Scopes with hosts listed" of the `host-dispatch` spec gives. A task of a scope the machine does not accept SHALL be excluded as **scope not accepted on this machine** in a run, in an iteration and when supplied with `--task`, after every other exclusion of the candidate list, so another exclusion that applies is reported instead. The exclusion SHALL NOT make a task stuck, and no machine setting or task state SHALL waive it.

#### Scenario: Work task on a personal machine

- **WHEN** the machine scope is `personal` and the only task is a `work` task in `proposal` that nothing else excludes
- **THEN** it is excluded as scope not accepted on this machine, nothing is selected and the step is `wait`

#### Scenario: Work task that is the most advanced

- **WHEN** the machine scope is `personal`, a `work` task is in `implement` and a `personal` task is in `grill-me`
- **THEN** the `work` task is excluded as scope not accepted on this machine and the `personal` task is selected

#### Scenario: Another exclusion comes first

- **WHEN** the machine scope is `personal` and a `work` task is excluded as repository
- **THEN** it is reported as repository, not as scope not accepted on this machine

#### Scenario: Personal task on a work machine

- **WHEN** the machine scope is `work` and a `personal` task is a candidate
- **THEN** it is not excluded for its scope

#### Scenario: Supplied task of a scope the machine does not accept

- **WHEN** the machine scope is `personal` and a `work` task is supplied with `--task`
- **THEN** it is excluded as scope not accepted on this machine

#### Scenario: No tracker write

- **WHEN** a run with `--apply` excludes four tasks as scope not accepted on this machine
- **THEN** no label is added to or removed from any of them

#### Scenario: Work task with a work host in

- **WHEN** an iteration's machine scope is `personal`, `studio` is in with scope `work`, and a `work` task is a candidate
- **THEN** it is not excluded for its scope

### Requirement: A failed bulk read

A bulk read SHALL be complete or failed. When the call fails, or its answer lacks a task it was asked for, the step SHALL be `not-evaluable` with a reason naming the source and the command, SHALL NOT retry it, and SHALL have finished no task merged by hand in that run, except those that another host finished in its `status` call.

#### Scenario: One issue gone

- **WHEN** one of the 40 issues of a batch was deleted after the listing, so `linear issue view` fails
- **THEN** the step is `not-evaluable`, and the reason names Linear, `linear issue view` and the issue that the CLI reports

#### Scenario: Issue missing from the answer

- **WHEN** `linear issue view` succeeds with 39 of the 40 issues asked for
- **THEN** the step is `not-evaluable`, and the reason names the missing issue

#### Scenario: Failure before the merges by hand

- **WHEN** a run with `--apply` lists a task in `ready-to-merge` whose pull request was merged by hand, and a bulk read fails
- **THEN** the step is `not-evaluable` and that task is unchanged

#### Scenario: Merge finished on another host

- **WHEN** `studio`, the host of a task merged by hand, finishes it in its `status` call, and a bulk read of the same iteration's `select` then fails
- **THEN** the step is `not-evaluable`, the task stays closed, and the next iteration of that loop whose `select` runs to its end tells the merge
