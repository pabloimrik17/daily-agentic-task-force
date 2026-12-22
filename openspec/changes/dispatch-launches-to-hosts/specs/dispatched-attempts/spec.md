# Spec Delta

## Purpose

How the loop follows an attempt that another host keeps: the pointer it holds, how the attempt is finalised, counted and reported, what happens while its host does not answer, and how a person discards it or moves its task on from the loop's machine.

## ADDED Requirements

### Requirement: The loop's pointer to a dispatched attempt

For each launch it asks of another host, the loop SHALL keep a pointer in its state directory with the host's label, the task, the stage, the launch's identifier, the attempt's id once known, and whether it is open. It SHALL keep no copy of the attempt's record, prompt or files. Pointers SHALL live apart from the attempt records, and a pointer that is no longer open SHALL be kept, because it names the task's host.

#### Scenario: Pointer of a launched attempt

- **WHEN** `studio` answers that it launched `linear:DOT-9:implement:1`
- **THEN** the loop's state directory holds an open pointer to that attempt on `studio`, and no attempt record

#### Scenario: Loop restarted

- **WHEN** the loop restarts while the pointer is open
- **THEN** its first iteration asks `studio` for the attempt

### Requirement: A launch whose answer is lost

The loop SHALL write the pointer, open, before it asks the host to launch, and SHALL close it when the host answers that it launched nothing. When no answer comes, the pointer SHALL stay open, hold its task and occupy its slot until a `status` answer gives the launch's attempt, which the pointer then names, or says that the host has none, which closes it.

#### Scenario: Launched, but the answer was lost

- **WHEN** the connection to `studio` drops after it launched `linear:DOT-9:implement:1`
- **THEN** the next `status` answer names that attempt for the launch, the loop follows it, and no second session is launched for the task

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

A task with an open pointer SHALL be excluded as open attempt, in the loop and in every other run on the loop's machine, with the attempt and its host. It SHALL be stuck when the last answer said the attempt is `retained`.

#### Scenario: Running on a host

- **WHEN** `linear:DOT-9:implement:1` is open on `studio`
- **THEN** `linear:DOT-9` is excluded as open attempt, naming that attempt on `studio`

### Requirement: Checks of a task on its host

For a task whose host is another one and which has no open attempt, `select` SHALL use what that host answered in this iteration instead of its own checks of the repository, its prerequisites, the review bots, the replies and reviews of a person, a merge by hand and a merge asked later. The interval and `merge.askAgainIterations` SHALL be the loop's. When the task's stage is not the one the host answered for, the task SHALL be left for the next iteration.

#### Scenario: Merge asked later on the host

- **WHEN** a person answered `Later` to the merge question in a session on `studio` 30 minutes ago, the loop's interval is 10 minutes and `merge.askAgainIterations` is 10
- **THEN** the task is excluded as asked later, with the time 70 minutes from now

#### Scenario: Branch of the next stage

- **WHEN** `linear:DOT-9` goes to `studio` for `verify`
- **THEN** the attempt uses the branch of the task's latest record on `studio`

### Requirement: Dispatched attempts in the capacity report

The capacity report SHALL list a dispatched attempt among the attempts that occupy the loop's slots, with its host. On the host, the capacity report SHALL list it apart, as dispatched by another machine and not counted.

#### Scenario: Limits across hosts

- **WHEN** the work limit is 3, two work attempts are open on the loop's machine and one on `studio`
- **THEN** `capacity` reports 3 of 3 work slots and the iteration launches no work stage on any host

#### Scenario: Run on the host

- **WHEN** a person runs `/autonomous:run` on `studio` while that attempt is open
- **THEN** its capacity report counts 0 work slots and lists the attempt as dispatched, not counted

### Requirement: The host in the loop's lines

The summary line of a launch on another host SHALL name the host after the task, as `on <label>`, and so SHALL the `launch` step line and every detail line about a dispatched attempt. Lines about the local host SHALL stay as they are.

#### Scenario: Launch on a host

- **WHEN** an iteration that ends at 10:40 launches `linear:DOT-9` for `implement` on `studio` and the interval is 10 minutes
- **THEN** its summary line is `10:40 ▶ launched`, the emoji the `implement` stage declares, `implement linear:DOT-9 on studio · next 10:50`

### Requirement: Discarding a dispatched attempt

`--discard` on the loop's machine, for an attempt or a task whose open attempt is on another host, SHALL be sent to that host with `--release-workspace` when given. The host SHALL discard it as it discards its own, and the loop's machine SHALL print that report, naming the host, and close the pointer. When the host does not answer, is busy or fails, the pointer SHALL stay as it was and the run SHALL exit with code 3 and the reason.

#### Scenario: Discard by attempt

- **WHEN** `/autonomous:run --apply --discard linear:DOT-9:implement:1` runs on the loop's machine and that attempt is open on `studio`
- **THEN** `studio` removes its session and `taken` and marks it `discarded`, the report says so naming `studio`, and its slot is free

#### Scenario: Host unreachable

- **WHEN** the same command runs while `studio` cannot be reached
- **THEN** nothing changes and the run exits with code 3, saying `studio` could not be reached

#### Scenario: Several open attempts

- **WHEN** `--discard linear:DOT-9` finds an open attempt on the loop's machine and one on `studio`
- **THEN** nothing changes and the run reports both, each with its host

### Requirement: Transition of a task on another host

`--transition` on the loop's machine, for a task whose host is another one, SHALL be carried out by that host: its guards, the reading of its receipts, its writes and the marking of its pull request as ready. The loop's machine SHALL print the host's report, its question included, and SHALL send the answer to that question to the same host. When the host does not answer, nothing SHALL change and the run SHALL exit with code 3 and the reason.

#### Scenario: Leaving QA from the loop's machine

- **WHEN** a person runs `/autonomous:run --apply --transition linear:DOT-9` on the loop's machine and the task's `qa` attempt is on `studio`
- **THEN** the guards read the workspace and the receipts on `studio`, and once the person approves, `studio` moves the label and marks the pull request ready

### Requirement: Stage commands of an attempt on another host

A mode that takes an attempt id and is given one that only another host holds SHALL change nothing, and its error SHALL name that host.

#### Scenario: Persist on the wrong machine

- **WHEN** `--persist linear:DOT-9:implement:1` runs on the loop's machine and the attempt is on `studio`
- **THEN** the run exits with code 3 and says that the attempt is on `studio`

### Requirement: Stopping the loop leaves dispatched attempts

Stopping or restarting the loop SHALL send nothing to any host about its dispatched attempts. Their sessions SHALL keep running and their pointers SHALL stay open.

#### Scenario: Loop stopped

- **WHEN** `/autonomous:loop-stop` stops a loop with an open attempt on `studio`
- **THEN** the session on `studio` keeps running, and the next loop on that machine follows the attempt again
