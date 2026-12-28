# host-dispatch Specification

## Purpose
Dispatch: which host runs the work unit that selection chose, when no host can take a task and how that is told, how the loop launches on another host, and what a failed launch costs that host.

## Requirements

### Requirement: The task's host

The task's host SHALL be the host that holds the task's latest attempt, the local host included. An attempt for which no session was ever created SHALL NOT count. A task with no such attempt SHALL have no host.

#### Scenario: Earlier attempt on another host

- **WHEN** `linear:DOT-9:proposal:1` was completed on `studio` and the task now carries `implement`
- **THEN** the task's host is `studio`

#### Scenario: Launch that never created a session

- **WHEN** the only attempt of a task on `studio` was aborted before its session was created
- **THEN** the task has no host

### Requirement: Hosts that can take a task

A host SHALL be able to take a task when all of these hold: it is the local host, or it is another machine, in the inventory, that answered this iteration's `status` call; its quota gate advances; its scope is `work`, or the task is `personal`; exactly one of its repositories is inferred for the task; the task has no host, or this is it; and the task is not from Beads, or this is the local host.

#### Scenario: Personal task on a work host

- **WHEN** a `personal` task with no host is a candidate and `studio`, in the inventory with quota and the repository, has the scope `work`
- **THEN** `studio` can take it

#### Scenario: Work task on a personal loop machine

- **WHEN** the loop's machine is `personal`, `studio` is `work` and a `work` task has no host
- **THEN** `studio` can take it and the loop's machine cannot

#### Scenario: Repository only on the other host

- **WHEN** a task's repository is under `studio`'s workspace root and not under the loop machine's
- **THEN** `studio` can take it and the loop's machine cannot

#### Scenario: Beads task

- **WHEN** a Beads task with no host is a candidate and `studio` is in the inventory
- **THEN** only the loop's machine can take it

### Requirement: The dispatch order

When several hosts can take the selected task, dispatch SHALL choose the one with the fewest open attempts launched by this loop. On a tie it SHALL choose the local host, and otherwise the first in the order of the `hosts` block. The choice SHALL be made in code.

#### Scenario: Fewest attempts

- **WHEN** the loop has two open attempts on its own machine and one on `studio`, and both can take the task
- **THEN** the task goes to `studio`

#### Scenario: Tie

- **WHEN** the loop has one open attempt on its own machine and one on `studio`, and both can take the task
- **THEN** the task stays on the loop's machine

### Requirement: The dispatch step

An iteration of a loop with hosts listed SHALL run a `dispatch` step after `select` and before `launch`. It SHALL name the chosen host and why, and each other host with why it was not chosen, in the text report and in JSON. It SHALL write nothing and make no host call. With no host listed the step SHALL NOT run or appear in any report, notice or log.

#### Scenario: Host chosen

- **WHEN** `select` chose `linear:DOT-9`, whose host is `studio`
- **THEN** the step's report says that `linear:DOT-9` goes to `studio` because its earlier attempts are there

#### Scenario: No host listed

- **WHEN** the configuration has `"hosts": []` and no dispatched attempt is on record
- **THEN** an iteration runs the same steps and records the same lines as before this change

### Requirement: A task whose host is out is excluded

In an iteration, a task whose host is out, did not answer, has no quota or is no longer listed SHALL be excluded as **its host is out**. So SHALL one whose host is in but could not check it, its run lock held or a read failed, or, unless the reason is the repository, left it out of its answer or checked it for another stage. The exclusion SHALL name the host and the reason. It SHALL apply after blocked and split and before every check of a repository or a wait, and SHALL NOT make the task stuck.

#### Scenario: Host unreachable

- **WHEN** `linear:DOT-9`'s host is `studio` and `studio` does not answer
- **THEN** the task is excluded as its host is out, with `studio` and `unreachable`, and another candidate can be selected in the same iteration

#### Scenario: Host back

- **WHEN** `studio` answers in a later iteration and nothing else excludes the task
- **THEN** the task is a candidate, and dispatch sends it to `studio`

#### Scenario: Host in that could not check the task

- **WHEN** `linear:DOT-9`'s host is `studio`, which is in with quota, and another run holds the run lock of `studio` when it answers the `status` call
- **THEN** the task is excluded as its host is out, with `studio` and the run lock held there, is not stuck, and another candidate can be selected in the same iteration

### Requirement: A task no host can take is excluded

In an iteration of a loop with hosts listed, a task SHALL be excluded as **no host**, with each host's reason, when it has no host and none can take it, or its host is in with quota but refuses its scope, or it is a Beads task whose host is not the local one. This comes after every other exclusion but no free slot and scope not accepted, and SHALL NOT make the task stuck. When the task's host lacks its repository, the exclusion SHALL be repository, from that host's answer.

#### Scenario: No work host

- **WHEN** the loop's machine is `personal`, `studio` is `work` and out as `not logged in`, and a `work` task is otherwise a candidate
- **THEN** the task is excluded as no host, saying that this machine is `personal` and that `studio` is out: not logged in

#### Scenario: The task's host no longer accepts its scope

- **WHEN** the loop's machine is `personal`, a task's host is `studio`, which is in with quota and is now `personal`, and the task was relabelled `work`
- **THEN** the task is excluded as no host, with each host's reason, and is not stuck

#### Scenario: Another candidate goes on

- **WHEN** one candidate is excluded as no host and another can go to the loop's machine
- **THEN** the second is selected and launched in the same iteration

### Requirement: Scopes with hosts listed

With hosts listed, an iteration SHALL accept each scope that some host that is in, the local host included, can run. The first scope tier SHALL be the scope of the loop's own machine, and the second the other scope, when accepted. In that iteration these SHALL take precedence over what the `work-selection` and `autonomous-loop` specs derive from the machine scope, notices and summary line included. A `work` task SHALL never be launched on a host whose scope is `personal`.

#### Scenario: Personal loop machine with a work host

- **WHEN** the loop's machine is `personal`, `studio` is in with scope `work`, and only a `work` task is a candidate
- **THEN** the task is selected and dispatched to `studio`

#### Scenario: Both scopes

- **WHEN** the same loop has a `personal` candidate in `grill-me` and a `work` candidate in `implement`
- **THEN** the `personal` candidate is selected, and the `work` candidate is set aside as lower scope tier

#### Scenario: Stuck work task

- **WHEN** the same loop excludes a `work` task as repository for the first time
- **THEN** one stuck task notice names it, and `need you` counts it

#### Scenario: Scope changed on the host

- **WHEN** a host asked to launch a `work` task reads that its own scope is now `personal`
- **THEN** it launches nothing and answers that it does not accept the task's scope

### Requirement: Comparison without local quota

When the local quota gate does not advance and two or more candidates remain, the comparison SHALL be made on a host whose quota gate advances, with the request, the model, the effort and the validation of a local comparison. The host SHALL be one that can take some of the candidates, with the fewest open attempts of this loop. The report SHALL name it. When that call fails, `select` SHALL be `not-evaluable` with the reason, and no fixed order SHALL replace it.

#### Scenario: Two candidates and no local quota

- **WHEN** the loop's account is out of quota, `studio` has quota and two candidates that `studio` can take remain
- **THEN** the comparison runs on `studio`, its choice is validated as a local one is, and the chosen task is dispatched to `studio`

#### Scenario: Work candidates

- **WHEN** the candidates are `work` tasks and the hosts with quota are `studio`, `work`, and `laptop`, `personal`
- **THEN** the comparison runs on `studio`, and `laptop` receives nothing about them

#### Scenario: One candidate

- **WHEN** the same iteration has one candidate
- **THEN** it is selected without a comparison and no `compare` call is made

### Requirement: Launch on another host

When dispatch chose another host, `launch` SHALL ask that host to launch the stage for the task, and prepare, write and start nothing on the loop's machine but its own pointer. The host SHALL check every precondition of `launch` and follow its launch sequence with its own configuration, workspace root, state directory and Claude account. The report SHALL name the host and the attempt.

#### Scenario: Launched on a host

- **WHEN** dispatch chose `studio` for the `implement` stage of `linear:DOT-9` and every step succeeds there
- **THEN** `studio` holds `linear:DOT-9:implement:1` as `started` with its prompt and workspace, the task carries `taken`, and the loop's machine holds no attempt record or worktree for it

#### Scenario: Any stage and autonomy

- **WHEN** the selected unit is a `grill-me` stage or its task is `HITL`
- **THEN** it can be dispatched like any other

### Requirement: What a host answers to a launch

A host SHALL answer a launch request as `launched`, with the attempt and the launch's warnings, if any; as `waits`, with the reason, when a precondition about the task fails, such as a prerequisite, `taken` or an open attempt; as `busy`; or as `failed`, with the reason, when the host could not do its part: its configuration, a missing repository, its workspace, its tracker access or its session manager.

#### Scenario: Prerequisite not met

- **WHEN** the stage's prerequisites fail on `studio`
- **THEN** the answer is `waits` with the prerequisite's reason, and nothing was written there

#### Scenario: Label not added on the host

- **WHEN** the session starts on `studio` and adding `by-autonomous` to the task fails there
- **THEN** the answer is `launched` with that warning, the iteration's `launch` is `advance`, and its report gives the warning after the launch, naming `studio`

#### Scenario: Repository gone since the status call

- **WHEN** the task's repository is no longer under `studio`'s workspace root when the launch is asked
- **THEN** the answer is `failed`, naming the repository's signals

### Requirement: A launch that waits on a host

After a `waits` answer, the iteration's `launch` SHALL be `wait` with the host and the reason, and no other task SHALL be launched. When a prerequisite is unmet, or could not be read in two launches in a row (at most 3 such tasks per host), that host SHALL NOT be able to take the task at that stage until the next inventory. While no other host can take it, the task SHALL be excluded as prerequisites with the host's reason, and so be stuck.

#### Scenario: Prerequisite missing on one host

- **WHEN** `studio` answers that a prerequisite of `linear:DOT-9`, which has no host, fails, and the loop's machine can take the task
- **THEN** the next iteration can launch it on the loop's machine

#### Scenario: Prerequisite missing on the task's host

- **WHEN** the same answer comes from the task's host
- **THEN** the next iteration tells the task as stuck, naming `studio` and the prerequisite, and selects another candidate

### Requirement: A launch that fails puts the host out

A `failed` answer, a call that ends without an answer or one past its time limit SHALL put the host out with `launch failed` until the next inventory. The iteration's `launch` SHALL be `not-evaluable` with the host and the reason. The host's open attempts SHALL still be followed, and the launch's own pointer stays open until a `status` answer settles it, as "A launch whose answer is lost" says.

#### Scenario: Worktree cannot be prepared

- **WHEN** `studio` answers `failed` because its worktree could not be created
- **THEN** `studio` is out with `launch failed` and that reason, is still asked about the launch, and once its `status` answer has closed the pointer, an iteration can dispatch the task to another host when the task has none

#### Scenario: Next inventory

- **WHEN** the inventory after the next update check finds nothing wrong with `studio`
- **THEN** `studio` is in again

### Requirement: Runs that do not dispatch

A run outside the loop, a named launch and a task loop SHALL launch only on the local host. When the task's host is another one, they SHALL launch nothing: a run without a task SHALL exclude it as its host is out, saying that only the loop launches there, and a named launch or a task loop's iteration SHALL be `wait` with a reason that names the host.

#### Scenario: Named launch of a task on another host

- **WHEN** `/autonomous:run --apply --task linear:DOT-9` runs on the loop's machine and the task's host is `studio`
- **THEN** nothing is launched, and the reason says that the task's attempts are on `studio`
