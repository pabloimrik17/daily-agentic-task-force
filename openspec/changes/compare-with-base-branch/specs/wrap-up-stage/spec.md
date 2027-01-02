# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: The default branch is merged into the branch`
- TO: `### Requirement: The base branch is merged into the branch`

## MODIFIED Requirements

### Requirement: The base branch is merged into the branch

When GitHub reports the pull request in conflict with its base, or behind it, the prompt SHALL tell the agent to merge the base branch into the branch in one merge commit, resolving what it can, and never to rebase or force-push. A conflict it cannot resolve without a decision on behaviour SHALL be a finding of the round. Earlier stages SHALL NOT merge the base branch.

#### Scenario: Conflict in a lock file

- **WHEN** the merge state is `DIRTY` because of a conflict in `bun.lock`
- **THEN** the agent merges the base branch, resolves the lock file, and the merge commit is part of the round's push

#### Scenario: Conflict on behaviour

- **WHEN** both branches changed the same rule in different ways
- **THEN** the conflict is a finding, and nothing is force-pushed

#### Scenario: Pull request into another branch

- **WHEN** the default branch is `main`, and the pull request targets `develop` and is behind it
- **THEN** the agent merges `develop`, not `main`

### Requirement: A new attempt resumes the round

The prompt SHALL tell the agent to look first for what an earlier attempt left: commits the remote branch lacks, uncommitted changes and an unfinished merge. Unpushed commits are part of this round's single push; uncommitted changes and an unfinished merge are unfinished work, never discarded.

#### Scenario: Unfinished merge

- **WHEN** a second attempt finds a merge of the base branch with unresolved files
- **THEN** the prompt's instructions lead the agent to finish the merge, not to abort it
