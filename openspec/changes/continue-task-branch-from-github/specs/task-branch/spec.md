# Spec Delta

## Purpose

Lets a launch continue a task on whichever machine runs it: defines how the task's branch is found on that machine and on GitHub, which states of it allow a launch, and how the workspace reaches the right commit without losing the local work that the reading sees.

## ADDED Requirements

### Requirement: The branch is read before a launch

Before a stage's own prerequisites, `launch`, and `select` for a task whose prerequisites it checks, SHALL fetch from the `origin` remote of the task's repository and read the task's branch on the machine and on GitHub. This SHALL hold for every stage that can be launched. The reading SHALL change no local branch and no worktree.

#### Scenario: Branch pushed after the last fetch

- **WHEN** a task in `verify` has a branch that another machine pushed after this machine last fetched
- **THEN** the branch is found on GitHub

#### Scenario: Branch deleted on GitHub

- **WHEN** this machine still holds `origin/<branch>` from an earlier fetch and the branch was deleted on GitHub
- **THEN** the branch counts as missing on GitHub

#### Scenario: Run without apply

- **WHEN** a run without `--apply` would launch a task whose local branch is behind GitHub
- **THEN** every local branch and worktree is as it was before the run

#### Scenario: Task launched on another host

- **WHEN** dispatch sends the task to `studio`
- **THEN** `studio` reads the branch in its own repository before it launches, and the loop's machine does not read it

### Requirement: The name of the task's branch

The task's branch SHALL be the one its latest attempt record on the machine names, or else the one derived from its title. With no record, when the derived name exists neither on the machine nor on GitHub, the branch SHALL be looked up in both places by the task's id, as `feature/<task id>-` followed by anything. One match SHALL be the task's branch; with none, the derived name SHALL stand.

#### Scenario: Title edited since the first attempt

- **WHEN** `DOT-9` has no record here, its title now derives `feature/DOT-9-new-title`, and GitHub holds only `feature/DOT-9-old-title`
- **THEN** the task's branch is `feature/DOT-9-old-title`, and the attempt's record names it

#### Scenario: Id that starts another id

- **WHEN** the branch of `DOT-9` is looked up by id and only `feature/DOT-91-other` exists
- **THEN** it is no match, and the derived name stands

#### Scenario: Subtask of a Beads task

- **WHEN** the branch of `agentic-task-1647w` is looked up by id and only `feature/agentic-task-1647w.1-forge` exists
- **THEN** it is no match, and the derived name stands

#### Scenario: Same branch in both places

- **WHEN** `feature/DOT-9-old-title` exists on the machine and on GitHub and nothing else matches
- **THEN** it counts as one match

#### Scenario: Record on this machine

- **WHEN** the task's latest record here names `feature/DOT-9-old-title`
- **THEN** that is the task's branch, whatever its title says now

### Requirement: Several branches of one task

When the lookup by the task's id finds more than one branch, the launch SHALL be refused, naming every match.

#### Scenario: Two matches

- **WHEN** `DOT-9` has no record here, its derived branch exists nowhere, and `feature/DOT-9-one` and `feature/DOT-9-two` exist
- **THEN** the task is refused with a reason that names both branches

### Requirement: A branch only on GitHub is continued

When the task's branch exists on GitHub and not on the machine, the launch SHALL create the local branch at GitHub's latest commit. A branch that exists on GitHub SHALL never be created from the default branch, at any stage.

#### Scenario: Verify on a second machine

- **WHEN** a task in `verify` has a pushed branch with an open pull request, and this machine's clone has no local branch, worktree or record of it
- **THEN** `select` finds the task's OpenSpec change, and the launch gets a workspace at the pull request's head commit

#### Scenario: Proposal on a second machine

- **WHEN** a task in `proposal` has a branch with the grill's commits on GitHub and none on this machine
- **THEN** the workspace holds those commits

### Requirement: A branch behind GitHub is fast-forwarded

When the local branch only lacks commits that GitHub has, and its worktree, if any, has no uncommitted change, the launch SHALL fast-forward the local branch to GitHub's latest commit before the session starts.

#### Scenario: Behind with a clean worktree

- **WHEN** the local branch is two commits behind GitHub and its worktree is clean
- **THEN** the workspace is at GitHub's latest commit when the session starts

#### Scenario: Behind with no worktree

- **WHEN** the local branch is behind GitHub and no worktree holds it
- **THEN** the branch is fast-forwarded and the new worktree is at GitHub's latest commit

### Requirement: A branch behind GitHub with uncommitted work is refused

When the local branch only lacks commits that GitHub has and its worktree has uncommitted changes, the launch SHALL be refused. An untracked file SHALL count as an uncommitted change, and so SHALL an ignored file at a path that the missing commits add. Any other change SHALL count only when `git status` shows it, which it may not for an entry marked with `git update-index --assume-unchanged` or `--skip-worktree`.

#### Scenario: Modified file

- **WHEN** the local branch is behind GitHub and its worktree has a modified file
- **THEN** the task is refused, and the file and the branch are unchanged

#### Scenario: Untracked file

- **WHEN** the local branch is behind GitHub and its worktree holds a new file that was never added
- **THEN** the task is refused, and the file is unchanged

#### Scenario: Ignored file in the way

- **WHEN** the worktree is clean, it holds an ignored `notes.md`, and the commits it lacks add `notes.md`
- **THEN** the task is refused naming `notes.md`, and the file is unchanged

#### Scenario: Ignored file not in the way

- **WHEN** the worktree is clean apart from ignored files at paths the missing commits do not add
- **THEN** the branch is fast-forwarded

### Requirement: A branch behind GitHub with a busy worktree is refused

When the local branch only lacks commits that GitHub has, and its worktree has an unfinished merge or cherry-pick or a locked index, the launch SHALL be refused.

#### Scenario: Unfinished merge

- **WHEN** the local branch is behind GitHub and its worktree has an unfinished merge
- **THEN** the task is refused with a reason that says to finish or abort it, and the worktree is unchanged

#### Scenario: Locked index

- **WHEN** the local branch is behind GitHub and another Git process holds the index of its worktree
- **THEN** the task is refused with a reason that says to wait for it

### Requirement: A diverged branch is refused

When the local branch and the branch on GitHub each have a commit the other lacks, the launch SHALL be refused.

#### Scenario: One commit on each side

- **WHEN** the local branch has one commit GitHub lacks and lacks one that GitHub has
- **THEN** the task is refused with a reason that gives both counts, and both branches are unchanged

### Requirement: Local work that GitHub lacks is launched as it is

When the local branch is at GitHub's commit, is only ahead of it, or exists only on the machine, and no unusable worktree holds it, the launch SHALL use the local branch as it is.

#### Scenario: Same commit

- **WHEN** the local branch is at GitHub's latest commit, with or without uncommitted changes in its worktree
- **THEN** the task is launched on it and its worktree is not changed

#### Scenario: Only ahead

- **WHEN** the local branch has a commit that GitHub lacks and lacks none
- **THEN** the task is launched on the local branch, that commit included

#### Scenario: Only on the machine

- **WHEN** a task in `proposal` has a local branch that was never pushed
- **THEN** the task is launched on the local branch

### Requirement: A branch that exists nowhere

When the task's branch exists neither on the machine nor on GitHub, a launch for `grill-me`, `proposal` or `test` SHALL create it from the repository's default branch, unless a worktree is still on it, and a launch for any other stage SHALL be refused.

#### Scenario: First grill

- **WHEN** a task in `grill-me` has no branch anywhere
- **THEN** its branch is created from the default branch

#### Scenario: Implementation with no branch

- **WHEN** a task in `implement` has no branch anywhere
- **THEN** the task is refused, and no branch is created

### Requirement: A missing branch in ready-to-merge

When the branch of a task in `ready-to-merge` exists nowhere, the launch SHALL still be refused, with the reason the merge guards give when they fail.

#### Scenario: Branch deleted after a merge

- **WHEN** a person merged the pull request, the branch was deleted on GitHub, and this machine has neither the branch nor a record of the task
- **THEN** the task is refused, saying that its pull request is already merged

### Requirement: A branch held by an unusable worktree is refused

Whatever the state of the task's branch on GitHub, the launch SHALL be refused, naming the worktree, when the branch is held by a worktree whose directory is gone, that a bisect of the branch has taken off the branch, that has a rebase in progress that will move the branch, or that is on the branch while the branch has no commit on the machine.

#### Scenario: Worktree deleted by hand

- **WHEN** the directory of the branch's worktree was deleted without Git
- **THEN** the task is refused with a reason that says how to clear the stale worktree

#### Scenario: Rebase in progress

- **WHEN** the branch's worktree stopped in the middle of a rebase
- **THEN** the task is refused with a reason that says to finish or abort it, and the worktree is unchanged

#### Scenario: Rebase of another branch that moves this one

- **WHEN** a worktree stopped in the middle of a rebase of another branch that will also update the task's branch
- **THEN** the task is refused with a reason that says to finish or abort it

#### Scenario: Bisect in progress

- **WHEN** a bisect of the branch in progress has taken its worktree off the branch
- **THEN** the task is refused with a reason that says to end it

#### Scenario: Bisect still on the branch

- **WHEN** a bisect was started in the branch's worktree and the worktree is still on the branch
- **THEN** the launch goes on as it would without the bisect

#### Scenario: Locked worktree deleted by hand

- **WHEN** the directory of the branch's worktree was deleted without Git and the worktree is locked
- **THEN** the task is refused with a reason that says to bring it back or to unlock and clear it

#### Scenario: Worktree left on a deleted branch

- **WHEN** a worktree is still on the task's branch, whose local ref was deleted, and the branch is on GitHub or nowhere
- **THEN** the task is refused with a reason that says to switch that worktree to another branch and, unless it is the main worktree, to move it, and no branch is created

### Requirement: A refusal excludes only its task

A refused launch SHALL be a failed prerequisite of the task: `select` SHALL exclude the task as prerequisites and choose again in the same run, and `launch` SHALL wait. The reason SHALL name the branch, what is wrong with it and what to do about it.

#### Scenario: Next candidate in the same iteration

- **WHEN** the chosen task's branch has diverged and another candidate can be launched
- **THEN** the first task is excluded as prerequisites with that reason, and the second is selected in the same iteration

#### Scenario: Refused on another host

- **WHEN** `studio` refuses a dispatched task for its branch
- **THEN** `studio` answers that the launch waits, with the reason, and `studio` is not put out

### Requirement: A failed read is never a missing branch

Only an answer from GitHub without the branch SHALL count as the branch missing there. Any other failure of Git or of the network while the branch is read SHALL make the prerequisites unreadable, with its error, and SHALL create no branch.

#### Scenario: GitHub cannot be reached

- **WHEN** the fetch from `origin` fails for a task in `proposal` with no local branch
- **THEN** the prerequisites are unreadable with the fetch's error, and no branch is created

#### Scenario: Passing failure

- **WHEN** the first fetch fails because another Git process holds a ref, and a second one succeeds
- **THEN** the reading goes on

### Requirement: What a launch reads of the branch

The task's OpenSpec change at `implement`, `verify`, `code-review`, `qa` and `external-review`, the lagging stage label, and the task count and diff size of the session advice SHALL be read at the commit the workspace will be at, against the default branch as GitHub has it.

#### Scenario: Old copy of the default branch

- **WHEN** this machine's `origin/main` is older than the commit the task's branch starts from, and `main` gained another OpenSpec change in between
- **THEN** the task's branch adds one change, its own

#### Scenario: Change pushed from another machine

- **WHEN** the local branch is behind GitHub and the commits it lacks add the OpenSpec change
- **THEN** the prerequisites find the change before the branch is fast-forwarded

#### Scenario: Code pushed under a lagging label

- **WHEN** a task in `proposal` has a branch only on GitHub that changes `src/index.ts`
- **THEN** its stage label lags

#### Scenario: Diff of a branch only on GitHub

- **WHEN** the advice is made for `verify` and the task's branch exists only on GitHub
- **THEN** the judgement is given the branch's changed lines and files, not an unknown size

### Requirement: Preparation ends at the expected commit

Workspace preparation SHALL do what the reading decided, by fast-forward or creation only, and never by force. The launch SHALL go on only when the workspace is on the task's branch and at the commit the reading expected; otherwise it SHALL fail, naming the branch, that commit and what was found, before `taken` is written. A branch created from the default branch has no expected commit.

#### Scenario: Branch moved after the reading

- **WHEN** a commit is added to the local branch between the reading and the preparation
- **THEN** the launch fails with both commits, no `taken` is written, and the added commit is kept

#### Scenario: Uncommitted change made after the reading

- **WHEN** a file that the fast-forward would change is modified after the reading
- **THEN** the launch fails, and the modification is kept

### Requirement: The report says how the branch is obtained

When the launch creates the local branch from GitHub or fast-forwards it, the `launch` step's reasons SHALL say so with the commit. Without `--apply` they SHALL say what would be done.

#### Scenario: Dry run of a branch behind GitHub

- **WHEN** a run without `--apply` would launch a task whose local branch is three commits behind GitHub
- **THEN** the report says the branch would be fast-forwarded by 3 commits, and to which commit
