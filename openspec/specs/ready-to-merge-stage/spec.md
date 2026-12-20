# ready-to-merge-stage Specification

## Purpose

The ready to merge stage: the last stage of a task, whose session asks the human whether to merge the task's pull request and, on their answer, merges it and closes the task.

## Requirements

### Requirement: The ready to merge stage

The system SHALL register a stage with the id `ready-to-merge`, launched for a task that carries that label, whatever its autonomy. Its Claude session SHALL be advised, with the shipped default pair `sonnet` and `low`. It SHALL declare no repository prerequisites.

#### Scenario: Launch

- **WHEN** a task carrying `personal`, `AFK` and `ready-to-merge` is selected and its prerequisites hold
- **THEN** an attempt `<source>:<task>:ready-to-merge:1` is launched with the pair of its advice

#### Scenario: Repository without OpenSpec

- **WHEN** the repository of a task in `ready-to-merge` has no OpenSpec root
- **THEN** the task is not excluded for its repository prerequisites

#### Scenario: Advice switched off

- **WHEN** `advice.enabled` is false, the stage's default is the shipped one, and a `ready-to-merge` attempt is launched
- **THEN** its session is created with `--model sonnet --effort low`

### Requirement: Merge guards

The merge guards SHALL hold when the task's branch has an open pull request that is not a draft, whose base branch does not require a merge queue, no check of its head commit has failed or is still running, every review thread on it is resolved, and GitHub reports its merge state as `CLEAN`. A guard that fails SHALL give a reason naming what failed. A guard that cannot be read SHALL be reported as unreadable, not as failed.

#### Scenario: Unresolved thread

- **WHEN** the pull request has one unresolved review thread
- **THEN** the guards fail, and the reason names the thread

#### Scenario: Conflict with the default branch

- **WHEN** GitHub reports the merge state `DIRTY`
- **THEN** the guards fail, and the reason names the merge state

#### Scenario: Review requesting changes

- **WHEN** every thread is resolved, every check passed, and GitHub reports the merge state `BLOCKED`
- **THEN** the guards fail, and the reason names the merge state

#### Scenario: Draft pull request

- **WHEN** the pull request is a draft
- **THEN** the guards fail, and the reason says so

#### Scenario: Base branch requires a merge queue

- **WHEN** the base branch of the pull request requires a merge queue
- **THEN** the guards fail, and the reason names the merge queue

#### Scenario: GitHub cannot be read

- **WHEN** reading the pull request fails
- **THEN** the guards are unreadable, with the error

### Requirement: Ready to merge prerequisites

The stage's prerequisites SHALL be the merge guards, and then that the branch adds at most one OpenSpec change. A branch whose pull request was closed without being merged, or that has none, SHALL fail them with that reason. A branch that adds more than one OpenSpec change compared with the default branch, archived changes included, SHALL fail them, and the reason SHALL name the changes.

#### Scenario: Guards hold

- **WHEN** the merge guards hold for a task in `ready-to-merge` and the branch adds at most one OpenSpec change
- **THEN** the stage can be launched

#### Scenario: Pull request closed without a merge

- **WHEN** the branch's pull request was closed and not merged
- **THEN** the prerequisites fail, saying so, and the task is a stuck task

#### Scenario: Failed check

- **WHEN** a check of the head commit failed
- **THEN** no session is launched, and the task is excluded as prerequisites with the check's name

#### Scenario: Branch adding more than one change

- **WHEN** the merge guards hold and the branch adds the changes `one` and `two` under `openspec/changes/` compared with the default branch
- **THEN** the prerequisites fail, saying the branch adds more than one OpenSpec change and naming `one` and `two`, no session is launched, and the task is a stuck task

### Requirement: What the prerequisites read reaches the question

The prerequisites SHALL read the pull request's number, link and head commit, and, when the branch holds an OpenSpec change, its name, whether it is archived and its unchecked tasks. The merge question SHALL be composed from that reading and never from the agent's text.

#### Scenario: Change not archived

- **WHEN** the branch's change is not archived and has two unchecked tasks
- **THEN** the question says the change is not archived and lists the two tasks

#### Scenario: Branch without a change

- **WHEN** the branch holds no OpenSpec change
- **THEN** the question says nothing about a change

### Requirement: The merge question

The merge question SHALL have the same id shape and step as the transition question, and the same header rule with `merge` in place of `autonomy`. Its text SHALL name the source, task id, title and labels, the pull request's link and head commit, and that its checks passed and its threads are resolved. Its options SHALL be `Merge`, with the value `merge@<head commit>`, and `Later`, with the value `later`, and it SHALL accept a single choice.

#### Scenario: Options

- **WHEN** the merge question is composed for a pull request whose head commit is `4f2a9c1`
- **THEN** it offers `Merge` with the value `merge@4f2a9c1` and `Later` with the value `later`, and nothing else

#### Scenario: Asked for an AFK task

- **WHEN** the question is composed for a task carrying `AFK`
- **THEN** it is the same question as for a task carrying `HITL`

### Requirement: The ready to merge prompt

The stage prompt SHALL tell the agent to request the transition, to put the handed-off merge question to the human with the question tool whatever the task's autonomy, to pass the human's choice to answer mode unchanged, and to write the result marker: `completed` after an applied merge, `deferred` after an applied `later`. It SHALL tell the agent to wait for the answer for as long as it takes, and that a failed merge ends with no marker and the reason told to the human.

#### Scenario: AFK task

- **WHEN** the prompt is rendered for a task carrying `AFK`
- **THEN** it tells the agent to ask the human, as for a task carrying `HITL`

#### Scenario: Nobody answers

- **WHEN** the human has not answered the question
- **THEN** the session stays open with its slot, and no marker is written

### Requirement: The stage never merges by hand and never changes the branch

The stage prompt SHALL forbid the agent to merge the pull request by any means other than answer mode, and to edit, commit or push anything on the task's branch.

#### Scenario: Merge command

- **WHEN** the agent's session reaches the merge
- **THEN** the only command it runs for it is the answer mode invocation

### Requirement: Merging

On the answer `merge@<head>`, the run SHALL check the merge guards again, refuse when the pull request's head commit is not `<head>`, merge the pull request by the configured method in a way that fails if the head moved, read it back as merged, close the task in its tracker, remove `ready-to-merge` from it and read it back. The first step that fails SHALL make the answer `failed` with its reason, and no later step SHALL run.

#### Scenario: Merged

- **WHEN** the answer `merge@4f2a9c1` arrives, the guards hold and the head commit is `4f2a9c1`
- **THEN** the pull request is merged by squash, the task is closed and carries no `ready-to-merge`, and the answer is `applied`

#### Scenario: Head moved since the question

- **WHEN** the answer `merge@4f2a9c1` arrives and the head commit is now `9d0e1b7`
- **THEN** nothing is merged, the answer is `failed`, and the reason names both commits

#### Scenario: Guard failed since the question

- **WHEN** the answer arrives after a check of the head commit failed
- **THEN** nothing is merged, the answer is `failed` with the check's name, and the task keeps `ready-to-merge`

#### Scenario: GitHub refuses the merge

- **WHEN** the merge command fails
- **THEN** the task keeps `ready-to-merge` and stays open, and the answer is `failed` with the error

### Requirement: A merge cut short is finished

A `merge@<head>` answer for a task that still carries `ready-to-merge` and whose pull request already reads as merged SHALL run the steps that follow the merge and be `applied` when they succeed.

#### Scenario: Task left open after the merge

- **WHEN** the pull request was merged, closing the task failed, and the answer is given again
- **THEN** nothing is merged again, the task is closed and carries no `ready-to-merge`, and the answer is `applied`

### Requirement: The merge leaves a logbook entry

After an applied merge, the run SHALL publish one logbook entry on the pull request, composed by the run and never by the agent: the header of a logbook entry, then who answered, when, the head commit and the merge method. A failure to publish it SHALL be reported as a note and SHALL NOT change the status of the answer. The answer `later` SHALL publish nothing.

#### Scenario: Entry after the merge

- **WHEN** a merge is applied from an open ready-to-merge attempt
- **THEN** the merged pull request holds one more comment, with the stage, the attempt, the time of the answer, the head commit and `squash`

#### Scenario: Entry for a pull request already merged

- **WHEN** a merge answer is applied for a pull request that already read as merged
- **THEN** the entry names no merge method and says that nothing was merged on that answer

#### Scenario: Entry cannot be published

- **WHEN** publishing the entry fails after the merge
- **THEN** the answer is `applied` and the report carries the failure as a note

#### Scenario: Later

- **WHEN** the answer is `later`
- **THEN** no comment is added to the pull request

### Requirement: Answering Later

On the answer `later`, the run SHALL write nothing to the tracker or the pull request, and the answer SHALL be `applied`. It SHALL be recorded in the open ready-to-merge attempt of the task, with its time.

#### Scenario: Later with an open attempt

- **WHEN** the answer `later` arrives for a task whose ready-to-merge attempt is started
- **THEN** the attempt's directory holds the record of the answer with its time, and the task's labels are unchanged

#### Scenario: Later with no open attempt

- **WHEN** the answer `later` arrives for a task with no open attempt
- **THEN** the answer is `applied` and nothing is recorded

### Requirement: Ready to merge completion

The stage's completion check SHALL hold when the task is closed in its tracker. Its check of a deferred merge SHALL hold when the task carries `ready-to-merge`.

#### Scenario: Merged and closed

- **WHEN** the task is closed and the marker reports `completed`
- **THEN** the attempt is eligible for finalisation

#### Scenario: Marker without the merge

- **WHEN** the marker reports `completed` and the task is still open
- **THEN** the attempt is not completed

### Requirement: A task asked later waits

A task in `ready-to-merge` whose latest ready-to-merge attempt on this machine recorded the answer `later` SHALL be excluded from selection as **asked later** until `merge.askAgainIterations` times the loop's interval has passed since that answer. The exclusion SHALL apply after the repository exclusions and before no free slot, SHALL NOT make the task stuck, and SHALL NOT apply to a task supplied with `--task`, except in a task loop. The report SHALL give the time the wait ends.

#### Scenario: Within the wait

- **WHEN** the answer `later` was recorded 30 minutes ago, the interval is 10 minutes and `merge.askAgainIterations` is 10
- **THEN** the task is excluded as asked later, and the report gives the time 70 minutes from now

#### Scenario: Wait over

- **WHEN** the answer `later` was recorded 100 minutes ago under the same settings
- **THEN** the task is a candidate

#### Scenario: Supplied task

- **WHEN** the same task is supplied with `--task` within the wait
- **THEN** it is launched

#### Scenario: Interval changed

- **WHEN** the interval is set to 5 minutes and the answer was recorded 50 minutes ago
- **THEN** the task is a candidate

#### Scenario: Task loop within the wait

- **WHEN** the task loop of the same task runs an iteration 30 minutes after the answer, with an interval of 10 minutes and `merge.askAgainIterations` of 10
- **THEN** its `launch` waits with the task asked later, and the task loop keeps iterating

### Requirement: A pull request merged by hand finishes the task

In the `select` step, and in an iteration of a task loop, a task in `ready-to-merge` whose latest attempt's branch has a merged pull request SHALL be excluded as **merged**. With `--apply` the step SHALL remove `ready-to-merge` from it, close it in its tracker and remove its workspace as after a merge; without `--apply` it SHALL only report it. It SHALL launch no session for it. A failure SHALL be reported with its reason and tried again by the next run.

#### Scenario: Merged by hand

- **WHEN** a run with `--apply` finds a task in `ready-to-merge` whose pull request a person merged
- **THEN** the task is closed and carries no `ready-to-merge`, the report lists it as merged, and no session is launched for it

#### Scenario: Dry run

- **WHEN** the same run is invoked without `--apply`
- **THEN** the report lists the task as merged and nothing is written

#### Scenario: Merged during the wait

- **WHEN** the task was asked later and its pull request is merged by hand within the wait
- **THEN** it is excluded as merged, not as asked later

#### Scenario: No attempt record

- **WHEN** this machine holds no attempt record of the task
- **THEN** its pull request is not looked for by this rule

#### Scenario: Merged by hand while a task loop follows it

- **WHEN** an iteration of the task loop of a task in `ready-to-merge` runs with `--apply` after a person merged its pull request
- **THEN** the task is closed and carries no `ready-to-merge`, no session is launched, and the task loop ends

### Requirement: The workspace is removed after a merge

When a ready-to-merge attempt whose marker reports `completed` is finalised, its workspace SHALL be removed when it has no uncommitted or untracked change, never by force, and its branch SHALL be kept. A workspace that has such a change, or whose removal fails, SHALL be kept and reported as a note.

#### Scenario: Clean workspace

- **WHEN** the attempt is finalised and its worktree is clean
- **THEN** the worktree is removed and the branch still exists

#### Scenario: Workspace with changes

- **WHEN** the worktree holds an untracked file
- **THEN** the worktree is kept, the attempt reads `completed`, and the report carries a note

#### Scenario: Deferred merge

- **WHEN** an attempt whose marker reports `deferred` is finalised
- **THEN** its workspace is kept

### Requirement: Merge settings

The configuration SHALL hold, under `merge`: `method`, one of `squash`, `merge` and `rebase`, and `askAgainIterations`, an integer of 1 or more. The shipped defaults SHALL be `squash` and 10.

#### Scenario: Shipped defaults

- **WHEN** the file carries no `merge` block
- **THEN** pull requests are merged by squash, and a task asked later waits 10 times the interval

#### Scenario: Unknown method

- **WHEN** the file sets `merge.method` to `"fast-forward"`
- **THEN** the configuration is rejected with the path `merge.method`

#### Scenario: Zero iterations

- **WHEN** the file sets `merge.askAgainIterations` to `0`
- **THEN** the configuration is rejected with the path `merge.askAgainIterations`
