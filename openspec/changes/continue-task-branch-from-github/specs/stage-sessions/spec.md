# Spec Delta

## MODIFIED Requirements

### Requirement: Workspace preparation

A workspace SHALL be a git worktree of the task's repository on the branch `feature/<task id>-<slug>`, where the slug is derived from the task title. A worktree that holds the branch SHALL be reused. The branch SHALL be created from the default branch only when it exists neither on the machine nor on GitHub. The runner SHALL never remove a worktree except on `--discard --release-workspace`, and SHALL never delete a branch. The runner SHALL NOT wait for background hooks of the workspace tool.

#### Scenario: Branch exists

- **WHEN** `feature/DOT-109-stage-session-manager` already has a worktree
- **THEN** the attempt uses that worktree and no branch is created

#### Scenario: Worktree reused across attempts

- **WHEN** attempt 2 of a task is launched after attempt 1 was discarded with the workspace kept
- **THEN** attempt 2 uses the same worktree

#### Scenario: Branch only on GitHub

- **WHEN** the task's branch exists on GitHub and not on the machine
- **THEN** the worktree is on a local branch that starts at GitHub's latest commit, not at the default branch
