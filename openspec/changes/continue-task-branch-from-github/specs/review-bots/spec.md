# Spec Delta

## MODIFIED Requirements

### Requirement: The pull request of a task in external-review or wrap-up

The pull request of a task in `external-review` or `wrap-up` SHALL be the open pull request of the task's branch, looked up in the task's repository. That branch SHALL be the workspace branch of the task's latest attempt record or, with no record in the state directory, the one found by the task's title or id. A task whose repository or branch cannot be told, or whose branch has no open pull request, cannot be read, and its reason SHALL say which.

#### Scenario: No attempt record

- **WHEN** a task carries `external-review`, the state directory holds no attempt of it, and its branch is on GitHub with an open pull request
- **THEN** that pull request is the one read for the task, and once it is settled the task is a candidate

#### Scenario: Task in wrap-up

- **WHEN** a task carries `wrap-up` and its latest attempt record is a `wrap-up` attempt whose workspace branch has an open pull request
- **THEN** that pull request is the one read for the task

#### Scenario: Several branches and no record

- **WHEN** a task carries `external-review`, the state directory holds no attempt of it, and two branches match its id
- **THEN** it is excluded as waiting for review bots, with a reason that names both branches

#### Scenario: Workspace removed

- **WHEN** a task carries `external-review` and the worktree its latest attempt record names no longer exists
- **THEN** the open pull request of that record's branch is still the one read for the task
