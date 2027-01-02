# Spec Delta

## Purpose

Keeps the Beads database of the loop's machine and those of the hosts it dispatches to in step around the dispatched work: who pushes and pulls, when, and what a failure does.

## ADDED Requirements

### Requirement: One push after a command that wrote on a host

Each command that writes to a Beads task with a dispatched attempt on the host it runs on SHALL be followed by one push of that host's Beads database, whatever the number of writes. A command that writes neither to such a task nor to one that another host holds SHALL cause no push. When the database has no remote, or another push already carried the writes, there SHALL be no push.

#### Scenario: Several labels in one command

- **WHEN** a session on `studio` leaves `implement` for `verify`, which adds one label, removes another and writes the state of `beads:X-12`
- **THEN** the Beads database of `studio` is pushed once

#### Scenario: Stage finalised on the host

- **WHEN** a `status` request makes `studio` finalise two attempts of Beads tasks and remove `taken` from both
- **THEN** the Beads database of `studio` is pushed once

#### Scenario: Task of another source

- **WHEN** a session on `studio` persists the stage summary of `linear:DOT-9`
- **THEN** nothing is pushed

#### Scenario: Launched by hand on the host

- **WHEN** a person launches `beads:X-13` on `studio` with `--task`, no loop having dispatched it there, and its session persists
- **THEN** nothing is pushed

### Requirement: Commands run on the host push before they end

A command run on the host itself SHALL print its report, unchanged, then make that push, which SHALL end within 9 minutes of the command's start. One line on the error output SHALL say that it pushed or why it could not. There SHALL be no line when nothing is left to push, because the database has no remote or another push already carried the writes. A failed push SHALL NOT change the exit code of the command, whose writes stand.

#### Scenario: Persisted and pushed

- **WHEN** a session on `studio` runs persist mode for `beads:X-12:implement:1`
- **THEN** the comment is saved, the report is printed, the database is pushed, and a line says so

#### Scenario: Push fails after a close

- **WHEN** a grill on `studio` closes `beads:X-12` and the push fails
- **THEN** the close succeeds with exit code 0, and the line says that the push failed, why, and that the loop does not see the close yet

#### Scenario: Database with no remote

- **WHEN** the remote of the Beads database of `studio` was removed after the dispatch and a session there runs persist mode for `beads:X-12:implement:1`
- **THEN** the comment is saved, nothing is pushed, no line appears, and `studio` has nothing left to push

#### Scenario: Stopped during the push

- **WHEN** a transition on `studio` moved the task and the command is stopped while it pushes
- **THEN** the report of the transition was already printed, and the next `status` answer says that `studio` has Beads writes to push

### Requirement: The machine that asked requests the push

The `status`, `launch`, `discard` and `transition` requests SHALL NOT push. When the answer says that the host has Beads writes to push, the machine that asked SHALL send it one `push` request. In an iteration, the pushes that follow the `status` answers SHALL run in parallel across hosts and end before the iteration pulls Beads.

#### Scenario: Next stage in the same iteration

- **WHEN** `studio` answers `status` with `beads:X-12:implement:1` finalised, its task in `verify`, and its push succeeds
- **THEN** the pull of the same iteration brings the task in `verify` without `taken`, and it can be selected

#### Scenario: Launch on a host

- **WHEN** `studio` answers that it launched `beads:X-12:proposal:1`
- **THEN** the loop sends it one `push` request, and the launch stands whatever that push answers

#### Scenario: Discard from the loop's machine

- **WHEN** a person discards `beads:X-12:implement:1`, open on `studio`, from the loop's machine
- **THEN** that run sends `studio` one `push` request after the discard, and its report says whether it pushed

### Requirement: The record of what a host has to push

A host, and the loop's machine for its writes to a Beads task that another host holds, SHALL record that it has Beads writes to push before the first of them, and have writes to push until a push made after the last of them succeeds or finds that the database has no remote. The record SHALL be apart from the one of unpushed triage answers, and neither SHALL set or clear the other.

#### Scenario: Killed between the write and the push

- **WHEN** a transition on `studio` moves the labels and its process is killed before the push
- **THEN** the next `status` answer of `studio` says that it has Beads writes to push

#### Scenario: Write during a push

- **WHEN** a session writes to `beads:X-12` while another command's push is running
- **THEN** the host still has Beads writes to push once that push succeeds

### Requirement: The push request

A `push` request SHALL push the host's Beads database when it has writes to push, and do nothing else. It SHALL take no run lock. Its answer SHALL be `pushed`, `nothing to push`, also when the database has no remote, or `failed` with the reason.

#### Scenario: Run lock held

- **WHEN** a person's run holds the run lock of `studio` when a `push` request arrives
- **THEN** the push is made

#### Scenario: Pushed in the meantime

- **WHEN** a session's own command pushed after the `status` answer
- **THEN** the answer is `nothing to push` and no push is made

### Requirement: A push rejected as behind

When a push of this capability is rejected because the remote has changes the database lacks, the machine SHALL pull, check that no conflict is unresolved, and push once more. It SHALL NOT retry a second time, nor resolve a conflict.

#### Scenario: Remote ahead

- **WHEN** the first push of `studio` is rejected as behind and the pull brings no conflict
- **THEN** it pushes a second time, and the writes of both machines are kept

#### Scenario: Conflict

- **WHEN** the pull after the rejection leaves a conflict
- **THEN** no second push is made, and the push fails with that reason

### Requirement: A failed push is told and repeated

While a host has Beads writes to push, each iteration whose `status` call it answers SHALL ask it to push again, and its report SHALL name the host and the reason of a failure. The iteration SHALL go on. The loop SHALL record one detail line when the push of a host, or of the loop's own machine, starts to fail and one when it works again, none in between.

#### Scenario: Three failures in a row

- **WHEN** the push of `studio` fails in three iterations in a row and succeeds in the fourth
- **THEN** three reports give the reason, and the notices hold one line for the first and one for the fourth

#### Scenario: The next write pushes too

- **WHEN** the push after persist mode fails on `studio` and the session then runs its transition
- **THEN** the push after the transition carries the writes of both

### Requirement: A host pulls in the status call

A host with Beads enabled SHALL pull its database once in each `status` call that holds its run lock, before it reads or writes a Beads task, within 45 seconds. The answer SHALL say that Beads is in step, or why not: not enabled, no remote, the pull failed, a conflict is unresolved, or the run lock was held. Without that pull, no Beads task SHALL be judged there.

#### Scenario: Label changed on the loop's machine

- **WHEN** a person adds `no-loop` to `beads:X-12`, whose host is `studio`, and pushes
- **THEN** the next `status` call of `studio` reads that label

#### Scenario: Remote unreachable from the host

- **WHEN** the pull of `studio` fails
- **THEN** its answer says so with the reason, still finalises its attempts, and still answers for the tasks of the other sources

### Requirement: Beads in step on a host

For the choice of a host, the Beads of another machine SHALL be in step when its answer to this iteration's `status` call says so, the Beads database of the loop's machine has a remote, and the last push of the loop's machine, if any, did not fail. Otherwise that host SHALL NOT be able to take a Beads task, and the report SHALL give the reason.

#### Scenario: No remote on the loop's machine

- **WHEN** the Beads database of the loop's machine has no remote and `studio` answers that Beads is in step
- **THEN** a Beads task with no host can only go to the loop's machine, and the reason for `studio` says that this machine has no Beads remote

#### Scenario: Other sources

- **WHEN** Beads is not in step on `studio`, which is in with quota
- **THEN** `studio` can still take a Linear or GitHub task

### Requirement: A host pulls before it launches a Beads task

A host asked to launch a Beads task SHALL pull its database before it reads the task. When the pull fails or a conflict is unresolved, it SHALL launch and write nothing, and answer `waits` with the reason. That answer SHALL NOT put the host out.

#### Scenario: Task created today

- **WHEN** `beads:X-20` was created and labelled on the loop's machine after the last `status` call of `studio`, and the loop dispatches it there
- **THEN** `studio` finds the task with those labels and launches it

#### Scenario: Pull fails on the host

- **WHEN** the pull before the launch fails on `studio`
- **THEN** the iteration's `launch` is `wait` with that reason, and `studio` can still take a Linear task in the next iteration

### Requirement: The loop's machine pushes before a Beads launch elsewhere

Before it asks another host to launch a Beads task, an iteration SHALL push the Beads database of the loop's machine, once. When that push fails, it SHALL ask for no launch and `launch` SHALL be `wait` with the reason. Each later iteration SHALL then push again, before the choice of a task, until a push succeeds.

#### Scenario: Labels written by the label triage

- **WHEN** `label-triage` completed the labels of `beads:X-20` in the last iteration and this one dispatches the task to `studio`
- **THEN** the loop's machine pushes, then asks `studio`, which reads those labels

#### Scenario: Push fails

- **WHEN** that push fails
- **THEN** nothing is launched in this iteration, and until a push succeeds Beads tasks that have no host can still be launched on the loop's machine

#### Scenario: Launch on the loop's machine

- **WHEN** dispatch leaves `beads:X-20` on the loop's machine
- **THEN** no push is made

### Requirement: The loop's machine pushes what it writes to a task held elsewhere

Another host holds a Beads task while a launch of this machine's loop is open there or it is the task's host. While the loop's machine has writes to such a task to push and another host is listed, each iteration SHALL push its Beads database before the choice of a task. A run started by hand that made such a write SHALL push at its end, as a command on a host does. The push before a Beads launch elsewhere SHALL carry those writes too.

#### Scenario: Mark removed by the label triage

- **WHEN** `label-triage` removes `triage-me` from `beads:X-12`, whose host is `studio`
- **THEN** the next iteration pushes once before it chooses a task, the ones after it make no push for that write, and `studio` offers the task again once its `status` call reads it without the mark

#### Scenario: Loop restarted before the push

- **WHEN** the loop ends after `label-triage` wrote to `beads:X-12`, whose host is `studio`, and is started again
- **THEN** its first iteration pushes

#### Scenario: Run started by hand

- **WHEN** a person runs `/autonomous:run --apply` on the loop's machine and its `label-triage` writes to `beads:X-12`, whose host is `studio`
- **THEN** the report is printed, the database is pushed, and a line says so, or that the push failed, why, and that the task's host does not see the change yet

#### Scenario: Task with no host

- **WHEN** `label-triage` completes the labels of `beads:X-20`, which has no attempt
- **THEN** no push is made for it until the one before its launch on another host

#### Scenario: No host listed any more

- **WHEN** the loop's machine has such writes to push and `hosts` is now empty
- **THEN** no iteration pushes, and the writes are still to push

### Requirement: A Beads task the host reads differently

When a host answers to the launch of a Beads task that the task is not open there or is in another stage, that host SHALL NOT be able to take the task at that stage until the next inventory. While no other host can take it, and unless an exclusion that comes first applies, as `host-dispatch` orders them, the task SHALL be excluded as no host, with that answer as the reason, and SHALL NOT be stuck.

#### Scenario: Another database on the host

- **WHEN** the Beads directory of `studio` holds another database, in step with its own remote, and `studio` answers that `beads:X-20` is not an open task
- **THEN** the next iteration does not dispatch `beads:X-20` to `studio`, and can select another candidate

### Requirement: No hosts, no change

With no host listed and no dispatched attempt on record, a machine SHALL make no pull or push of this capability and keep no record of it.

#### Scenario: Single machine

- **WHEN** a loop with `"hosts": []` launches, finalises and transitions Beads tasks
- **THEN** it makes the same `bd dolt` calls as before this change
