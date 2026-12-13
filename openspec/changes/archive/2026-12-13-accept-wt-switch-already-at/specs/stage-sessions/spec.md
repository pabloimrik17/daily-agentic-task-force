# stage-sessions

## ADDED Requirements

### Requirement: Workspace preparation from any directory

Workspace preparation SHALL reuse the worktree that already holds the task's branch whatever directory the run is started from, the worktree itself included. The workspace tool's report that it is already at that worktree SHALL count as a reuse: the reported path is the workspace and nothing was created. A report of an action the runner does not recognise SHALL fail the launch with a reason naming the workspace command.

#### Scenario: Run started inside the task's worktree

- **WHEN** a task loop is started from inside the worktree of `feature/DOT-200-accept-wt-switch-s-already-at-action-whe`, and the workspace tool reports that it is already at that worktree
- **THEN** the attempt uses that worktree, no branch is created, and the launch goes on to create the session instead of reporting the step `not-evaluable`

#### Scenario: Run started elsewhere

- **WHEN** the same branch already has a worktree and the run is started from any other directory
- **THEN** the attempt uses that worktree and no branch is created, as before

#### Scenario: Unknown action

- **WHEN** the workspace tool reports an action other than a created, an existing or an already-at worktree
- **THEN** the launch fails with a reason naming the workspace command and the action, and no `taken` is written
