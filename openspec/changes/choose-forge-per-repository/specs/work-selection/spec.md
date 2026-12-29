# Spec Delta

## ADDED Requirements

### Requirement: Tasks set aside for a forge failure

When a forge read of the step is a forge failure, every task that would otherwise be a candidate to launch on this machine and whose repository the failure reaches SHALL be excluded as **forge failure** with its reason: all tasks of that forge, or those of that repository. The step SHALL make no further read of what failed in that run and SHALL go on with the other tasks. The exclusion SHALL come after repository prerequisites and SHALL NOT make a task stuck.

#### Scenario: Forge that cannot be used

- **WHEN** three Bitbucket repositories have 22 candidates, one is chosen, and `twg` has no login
- **THEN** the 22 are excluded as forge failure, no other `twg` read runs, and the choice is made again among the GitHub candidates

#### Scenario: One repository

- **WHEN** the pull requests of one GitHub repository cannot be read because it is not visible
- **THEN** its tasks alone are excluded as forge failure, and those of other GitHub repositories stay candidates

#### Scenario: Empty lookup in a mixed selection

- **WHEN** the chosen task is a grill of a Bitbucket repository whose branch was never pushed, and its lookup finds no pull request
- **THEN** nothing is excluded for it, its grill is selected, and the tasks of the other repositories stay candidates

#### Scenario: Outside the loop

- **WHEN** `/autonomous:run` without `--task` meets a forge failure
- **THEN** the tasks are excluded the same way, and the step is not `not-evaluable` for it

#### Scenario: Every task set aside

- **WHEN** a forge failure excludes the last candidates
- **THEN** the step is `wait`, and its reasons give the count of tasks excluded as forge failure

### Requirement: Forge failures belong to one machine

"Tasks set aside for a forge failure", with its rule that no task is stuck, SHALL hold only for the forge reads of the machine the step runs on. A forge failure on another host SHALL have the effect that "A launch that waits on a host" and "A task whose host is out is excluded" in the `host-dispatch` spec give it. When that host marked the task's draft ready before the failure, the task SHALL be excluded as waiting for review bots, with the failure as the reason.

#### Scenario: Failure of another host

- **WHEN** `studio` answered two launches in a row of `linear:DOT-9` with a forge failure and no other host can take the task
- **THEN** the task is excluded as prerequisites and stuck, not as forge failure, and the step gives no forge failure for it

### Requirement: Tasks that go to another host are not set aside

A forge failure on this machine SHALL NOT set aside a task that dispatch will send to another host: that host checks it when it is asked to launch. A task it reaches that has no host and that dispatch would keep on this machine SHALL be set aside, whether or not another host can take it. So SHALL a task whose own merge lookup or review wait met it here, wherever dispatch would send it, unless an earlier exclusion applies.

#### Scenario: Task that goes to another host

- **WHEN** `twg` has no login on the loop's machine, which would launch `linear:DOT-1` and `linear:DOT-2`, and `studio` is the host of `linear:DOT-9`, is in and found nothing that stops it; the three are of Bitbucket repositories
- **THEN** `linear:DOT-1` and `linear:DOT-2` are excluded as forge failure and the failure counts 2 tasks, while `linear:DOT-9` stays a candidate that dispatch can send to `studio`

#### Scenario: Task that two hosts can take

- **WHEN** the same failure reaches a task with no host that both machines can take, and the dispatch order chooses the loop's machine
- **THEN** the task is excluded as forge failure, and it is a candidate in a later iteration whose dispatch order chooses `studio`

### Requirement: Every forge read of the step follows the rule

The rule SHALL hold for the prerequisites of a chosen or remembered task, for the lookup of a pull request merged by hand, and for the waits of external review and wrap-up. A task excluded for another reason that comes first SHALL keep it. A closed task whose lookup fails SHALL be left out, and the next run SHALL look again.

#### Scenario: Merged by hand cannot be looked up

- **WHEN** the lookup for a task in `ready-to-merge` fails because the network is down
- **THEN** the task is excluded as forge failure, nothing is written to it, and the step goes on

#### Scenario: No-loop task

- **WHEN** the same lookup fails for a task that carries `no-loop`
- **THEN** it is excluded as no-loop

#### Scenario: Review bots cannot be read

- **WHEN** the pull request of a task in `external-review` cannot be read because GitHub answers with a server error
- **THEN** the task is excluded as forge failure, and the pull requests of the other waiting tasks are not read

### Requirement: Forge failures earlier in the loop

In an iteration of the loop, the task whose forge read failed in an earlier iteration of the same loop SHALL have its prerequisites checked before the comparison, unless dispatch will send it to another host. When its forge read fails again, the tasks that the failure sets aside SHALL be excluded before any comparison. Outside an iteration nothing SHALL be remembered.

#### Scenario: Still failing

- **WHEN** the previous iteration met a failure of the whole of Bitbucket and `twg` still has no login
- **THEN** one read finds it again, the tasks of Bitbucket that this machine would launch are excluded, and the comparison is not given them

#### Scenario: Remembered task that now goes to another host

- **WHEN** the previous iteration met the failure in a read of `linear:DOT-9`, and dispatch will now send that task to `studio`
- **THEN** its prerequisites are not checked on the loop's machine, and the task is a candidate

#### Scenario: Working again

- **WHEN** the forge read of that task now succeeds and its prerequisites hold
- **THEN** it and the other tasks of its forge are candidates

### Requirement: Forge failures in the report

The text and the JSON report of the step SHALL give each forge failure of the run once, with the forge, the repository when it reaches only one, the reason and the number of tasks set aside for it. A run that met none SHALL say nothing of forges.

#### Scenario: One failure and many tasks

- **WHEN** 22 tasks are excluded because `twg` is not installed
- **THEN** the report gives one failure of Bitbucket with its reason and 22 tasks, and lists the tasks under forge failure

## MODIFIED Requirements

### Requirement: Waiting for review bots

A task SHALL be excluded as waiting for review bots when its next stage is `external-review` or `wrap-up` and its pull request is not settled, or cannot be read for a reason other than a forge failure, as the review bots define. This exclusion SHALL apply after the repository and repository prerequisites exclusions and before no free slot, and SHALL NOT apply to a task supplied with `--task`, except in a task loop.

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

#### Scenario: Wrap-up after the archive push

- **WHEN** a task carries `personal`, `AFK` and `wrap-up`, nothing earlier excludes it, and CodeRabbit is reviewing the head commit its last wrap-up round pushed
- **THEN** it is excluded as waiting for review bots

### Requirement: A task waiting for replies in its decision threads is excluded

A task in `wrap-up` SHALL be excluded as **waiting for your replies** while a decision thread of its latest wrap-up round has no reply from a trusted person or cannot be read, a forge failure aside. The reason SHALL give the count, as in `waiting for your replies in 2 decision threads`, or the read error. It SHALL apply after repository prerequisites and before waiting for review bots, SHALL NOT make the task stuck, and SHALL NOT apply to a task supplied with `--task`, except in a task loop.

#### Scenario: Decision threads without a reply

- **WHEN** a task carries `personal`, `AFK` and `wrap-up`, nothing earlier excludes it, and its latest wrap-up round opened two decision threads, neither with a reply
- **THEN** it is excluded as waiting for your replies with the reason `waiting for your replies in 2 decision threads`, it is not stuck, and no slot is held for it

#### Scenario: Reply from a trusted person

- **WHEN** each of those decision threads holds a later comment that carries no hidden marker of the runner, whose author's association with the repository is `OWNER`, `MEMBER` or `COLLABORATOR`, and whose author is no configured review bot
- **THEN** each comment is a reply, and the task is not excluded as waiting for your replies

#### Scenario: Comment of the runner

- **WHEN** the only later comment in a decision thread carries the runner's hidden marker, though it was posted with the person's own account
- **THEN** it is not a reply, and the task stays excluded as waiting for your replies

#### Scenario: Comment of a review bot or of an untrusted author

- **WHEN** the only later comment in a decision thread is CodeRabbit's, or is by an author whose association is `CONTRIBUTOR` or `NONE`
- **THEN** it is not a reply, and the task stays excluded as waiting for your replies

#### Scenario: Reply that starts with no option's word

- **WHEN** a trusted person's reply in a decision thread starts with none of the reply words the thread lists
- **THEN** it counts as a reply for this exclusion, so the next round can put the decision to the person again in that thread

#### Scenario: Supplied task

- **WHEN** the same task is supplied with `--task` while one decision thread has no reply
- **THEN** it is not excluded as waiting for your replies

#### Scenario: Task loop waiting for replies

- **WHEN** an iteration of the task loop of the same task runs while one decision thread has no reply
- **THEN** its `launch` waits with the task waiting for your replies, and the task loop keeps iterating

### Requirement: The chosen task's prerequisites are checked

After a choice, the step SHALL check the prerequisites of the chosen task's stage, as `launch` does, unless dispatch will send the task to another host: that host then checks them when it is asked to launch. When they fail, the task SHALL be excluded as **prerequisites** with the prerequisite's reason, and the step SHALL choose again among the remaining candidates, applying the most-advanced-stage rule again. The step SHALL check at most 4 chosen tasks in a run, leaving out those that met a forge failure. A prerequisite that cannot be read SHALL make the step `not-evaluable`; a forge failure is not one. The checks that "Prerequisites that failed earlier in the loop" and "Prerequisites that could not be read earlier in the loop" make before the comparison SHALL likewise not be made for a task that dispatch will send to another host.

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

#### Scenario: Forge failures use no choice

- **WHEN** five chosen tasks in a row, of five repositories, each meet a forge failure of their own repository
- **THEN** the tasks of the five repositories are excluded as forge failure, and a sixth choice is made among the candidates left

### Requirement: At most three tasks are excluded as unreadable prerequisites

A run SHALL exclude at most 3 tasks as unreadable prerequisites. When the prerequisites of one more task cannot be read, the step SHALL be `not-evaluable` with that reason, whether or not an earlier iteration named the task. A task set aside for a forge failure SHALL NOT count among the 3.

#### Scenario: Three at once

- **WHEN** three tasks named by earlier iterations still cannot be read and a fourth candidate's prerequisites hold
- **THEN** the three are excluded as unreadable prerequisites and the fourth is selected

#### Scenario: A fourth at once

- **WHEN** four tasks named by earlier iterations still cannot be read
- **THEN** the step is `not-evaluable` with the fourth task's reason, and nothing is selected

#### Scenario: Forge failures beside them

- **WHEN** three tasks are excluded as unreadable prerequisites and ten more are excluded as forge failure
- **THEN** the step goes on, and a candidate whose prerequisites hold is selected
