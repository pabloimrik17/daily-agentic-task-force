# dispatched-attempts Specification

## Purpose
How the loop follows an attempt that another host keeps: the pointer it holds, how the attempt is finalised, counted and reported, what happens while its host does not answer, and how a person discards it or moves its task on from the loop's machine.

## Requirements

### Requirement: The loop's pointer to a dispatched attempt

For each launch it asks of another host, the loop SHALL keep a pointer in its state directory with the host's label, the task, the stage, the launch's identifier, the attempt's id once known, and whether it is open. It SHALL keep no copy of the attempt's record, prompt or files. Pointers SHALL live apart from the attempt records, and a pointer that is no longer open SHALL be kept, because it names the task's host.

#### Scenario: Pointer of a launched attempt

- **WHEN** `studio` answers that it launched `linear:DOT-9:implement:1`
- **THEN** the loop's state directory holds an open pointer to that attempt on `studio`, and no attempt record

#### Scenario: Loop restarted

- **WHEN** the loop restarts while the pointer is open
- **THEN** its first iteration asks `studio` for the attempt

### Requirement: A launch whose answer is lost

The loop SHALL write the pointer, open, before it asks the host to launch, and SHALL close it when the host answers `waits` or `busy`. When the host answers `failed` or no answer comes, the pointer SHALL stay open, hold its task and occupy its slot until a `status` answer gives the launch's attempt, which the pointer then names, or says that the host has none, which closes it.

#### Scenario: Launched, but the answer was lost

- **WHEN** the connection to `studio` drops after it launched `linear:DOT-9:implement:1`
- **THEN** the next `status` answer names that attempt for the launch, the loop follows it, and no second session is launched for the task

#### Scenario: Failed after its session exists

- **WHEN** `studio` answers `failed` for a launch whose session it had already created
- **THEN** the pointer stays open, the next `status` answer names the attempt, the loop follows it, and no second session is launched for the task

#### Scenario: Never launched

- **WHEN** the connection drops before the host did anything
- **THEN** the next `status` answer says the host has no attempt for that launch, the pointer is closed and its slot is free

### Requirement: Dispatched attempts in reconcile

In an iteration, `reconcile` SHALL take from the `status` answers what each host did with its dispatched attempts, and report it as for a local attempt, naming the host. An attempt that is no longer open SHALL close its pointer. A host that could not reconcile an attempt SHALL have that error reported, without making the step `not-evaluable` for the rest.

#### Scenario: Finalised on the host

- **WHEN** `studio` answers that it finalised `linear:DOT-9:implement:1` and that the task carries `verify`
- **THEN** the iteration records `✔ linear:DOT-9 implement → verify on studio`, the pointer is closed and its slot is free in the same iteration

#### Scenario: Retained on the host

- **WHEN** `studio` answers that it retained the attempt because its session exited
- **THEN** the iteration tells it as retained on `studio` with the reason, the attempt keeps its slot, and its task counts among those that need the person

#### Scenario: Finalised by a person's run on the host

- **WHEN** a person's run on `studio` finalised the attempt between two iterations
- **THEN** the next iteration closes the pointer and tells the attempt as completed

#### Scenario: Error on one host

- **WHEN** `studio` answers that its session manager cannot be read
- **THEN** the report gives that error with `studio`, its attempts stay open, and the iteration goes on to `capacity`

### Requirement: A host that does not answer keeps its attempts

While a host with open dispatched attempts does not answer or cannot be read, those attempts SHALL stay open in the loop and keep their slots, and the loop SHALL ask again in every iteration. Every iteration's report SHALL name the host, the reason and those attempts. The loop SHALL record a detail line when the host stops answering and one when it answers again, and none in between.

#### Scenario: Host asleep for three iterations

- **WHEN** `studio`, with two open attempts, does not answer in three iterations in a row and answers in the fourth
- **THEN** each of the three reports names `studio` as unreachable with its two attempts, which keep two slots, and the notices hold one line for the first and one for the fourth

### Requirement: Dispatched attempts exclude their task

A task with an open pointer SHALL be excluded as open attempt, in the loop and in every other run on the loop's machine, with the attempt and its host. It SHALL be stuck when the last answer said the attempt is `retained`. For "Stuck task notices" and "Stuck count in the summary line" of the `autonomous-loop` spec, the scope of a task stuck for that SHALL count as accepted, also while its host is out.

#### Scenario: Running on a host

- **WHEN** `linear:DOT-9:implement:1` is open on `studio`
- **THEN** `linear:DOT-9` is excluded as open attempt, naming that attempt on `studio`

#### Scenario: Retained work task while its host is out

- **WHEN** the loop's machine is `personal`, the attempt of a `work` task is retained on `studio`, and `studio`, the only `work` host, does not answer in an iteration whose selection runs
- **THEN** a stuck task notice names the task, unless the loop already told it with that reason, and the summary line's `need you` counts it

### Requirement: Checks of a task on its host

For a task whose host is another one and which has no open attempt, `select` SHALL use what that host answered in this iteration instead of its own checks of the repository, its prerequisites, the review bots, the replies and reviews of a person, a merge by hand and a merge asked later. The interval and `merge.askAgainIterations` SHALL be the loop's. When the task's stage is not the one the host answered for, it SHALL be left for the next iteration, unless the host excluded it as repository.

#### Scenario: Merge asked later on the host

- **WHEN** a person answered `Later` to the merge question in a session on `studio` 30 minutes ago, the loop's interval is 10 minutes and `merge.askAgainIterations` is 10
- **THEN** the task is excluded as asked later, with the time 70 minutes from now

#### Scenario: Branch of the next stage

- **WHEN** `linear:DOT-9` goes to `studio` for `verify`
- **THEN** the attempt uses the branch of the task's latest record on `studio`

### Requirement: Discarding a dispatched attempt

`--discard` on the loop's machine, for a task whose open attempt is on another host, or for that attempt once a pointer names it, SHALL be sent to that host with `--release-workspace` when given. The host SHALL discard it as it discards its own, and the loop's machine SHALL print that report, naming the host, and close the pointer. When the host does not answer, is busy or fails, the pointer SHALL stay as it was and the run SHALL exit with code 3 and the reason.

#### Scenario: Discard by attempt

- **WHEN** `/autonomous:run --apply --discard linear:DOT-9:implement:1` runs on the loop's machine and that attempt is open on `studio`
- **THEN** `studio` removes its session and `taken` and marks it `discarded`, the report says so naming `studio`, and its slot is free

#### Scenario: Host unreachable

- **WHEN** the same command runs while `studio` cannot be reached
- **THEN** nothing changes and the run exits with code 3, saying `studio` could not be reached

### Requirement: Transition of a task on another host

`--transition` on the loop's machine, for a task whose host is another one or whose launch on another host is still open, SHALL be carried out by that host: its guards, receipts and writes, and marking its pull request ready. The loop's machine SHALL print the host's report and question, and send the answer to the same host. When the host does not answer, nothing SHALL change on the loop's machine, and the run SHALL exit with code 3 and the reason, which says if the host may have moved the task.

#### Scenario: Leaving QA from the loop's machine

- **WHEN** a person runs `/autonomous:run --apply --transition linear:DOT-9` on the loop's machine and the task's `qa` attempt is on `studio`
- **THEN** the guards read the workspace and the receipts on `studio`, and once the person approves, `studio` moves the label and marks the pull request ready

#### Scenario: Transition while the launch's answer is lost

- **WHEN** a person runs `/autonomous:run --apply --transition linear:DOT-9` on the loop's machine, the answer of the task's launch on `studio` is lost, and `studio` does not answer
- **THEN** the run asks `studio`, exits with code 3 and the reason, and nothing moves on the loop's machine

### Requirement: Stage commands of an attempt on another host

Except `--discard` of an open one, a mode that takes an attempt id and is given one that only another host holds SHALL change nothing, and its error SHALL name that host. `--discard`, given an id that no record of this machine and no pointer names, while the launch of that task and stage on another host has no answer yet, SHALL also change nothing, and its error SHALL name that host and how to discard by task.

#### Scenario: Persist on the wrong machine

- **WHEN** `--persist linear:DOT-9:implement:1` runs on the loop's machine and the attempt is on `studio`
- **THEN** the run exits with code 3 and says that the attempt is on `studio`

#### Scenario: Discard by id while the launch has no answer

- **WHEN** `--apply --discard linear:DOT-9:implement:1` runs on the loop's machine, no record there and no pointer names that id, and the launch of `linear:DOT-9` for `implement` on `studio` has no answer yet
- **THEN** the run sends and changes nothing, exits with code 3, and names `studio` and `--discard linear:DOT-9`

### Requirement: Stopping the loop leaves dispatched attempts

Stopping or restarting the loop SHALL send nothing to any host about its dispatched attempts. Their sessions SHALL keep running and their pointers SHALL stay open.

#### Scenario: Loop stopped

- **WHEN** `/autonomous:loop-stop` stops a loop with an open attempt on `studio`
- **THEN** the session on `studio` keeps running, and the next loop on that machine follows the attempt again
