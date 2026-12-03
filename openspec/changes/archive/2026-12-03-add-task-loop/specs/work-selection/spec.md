# Spec Delta

## ADDED Requirements

### Requirement: A task a task loop follows is excluded

The `select` step SHALL exclude a task that a live task loop follows as **task loop**, naming that task loop, after classification and before every other exclusion. A task loop whose process no longer exists SHALL exclude nothing. A supplied task SHALL NOT be excluded for it. A task excluded as task loop SHALL NOT be stuck.

#### Scenario: Task followed between two stages

- **WHEN** the task loop of `linear:DOT-120` is alive and has finalised `linear:DOT-120:proposal:1`, the task now carries `implement`, and an iteration of the loop then runs
- **THEN** `select` excludes `linear:DOT-120` as task loop and the iteration does not launch it

#### Scenario: Task loop that died

- **WHEN** the lock of the task loop of `linear:DOT-120` names a process that no longer exists
- **THEN** `linear:DOT-120` is not excluded as task loop and may be selected

#### Scenario: Supplied task

- **WHEN** a task loop of `linear:DOT-120` is alive and `/autonomous:run --task linear:DOT-120` runs
- **THEN** the task is not excluded as task loop

#### Scenario: Not counted as stuck

- **WHEN** an iteration of the loop excludes `linear:DOT-120` as task loop
- **THEN** no stuck notice names it and the summary line's count of tasks that need the person does not include it

## MODIFIED Requirements

### Requirement: Waiting for review bots

A task SHALL be excluded as waiting for review bots when its next stage is `external-review` and its pull request is not settled, or cannot be read, as the review bots define. This exclusion SHALL apply after the repository and repository prerequisites exclusions and before no free slot, and SHALL NOT apply to a task supplied with `--task`, except in a task loop.

#### Scenario: Review bot still reviewing

- **WHEN** a task carries `personal`, `AFK` and `external-review`, nothing earlier excludes it, and a review bot is reviewing its pull request's head commit
- **THEN** it is excluded as waiting for review bots

#### Scenario: Settled pull request

- **WHEN** the same task's pull request is settled
- **THEN** it is a candidate

#### Scenario: Taken task in external-review

- **WHEN** a task carries `external-review` and `taken`
- **THEN** it is excluded as taken, and its pull request is not read

#### Scenario: Task in external-review without a repository

- **WHEN** a task carries `personal`, `AFK` and `external-review`, and repository inference finds no repository for it
- **THEN** it is excluded as repository, and its pull request is not read

#### Scenario: Task loop in external-review

- **WHEN** an iteration of the task loop of the same task runs while a review bot is reviewing its pull request's head commit
- **THEN** its `launch` waits with the task waiting for review bots, and the task loop keeps iterating
