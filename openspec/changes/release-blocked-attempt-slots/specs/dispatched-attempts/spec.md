# Spec Delta

## MODIFIED Requirements

### Requirement: Dispatched attempts in reconcile

In an iteration, `reconcile` SHALL take from the `status` answers what each host did with its dispatched attempts, and report it as for a local attempt, naming the host. An attempt that is no longer open SHALL close its pointer. A host that could not reconcile an attempt SHALL have that error reported, without making the step `not-evaluable` for the rest.

#### Scenario: Finalised on the host

- **WHEN** `studio` answers that it finalised `linear:DOT-9:implement:1` and that the task carries `verify`
- **THEN** the iteration records `✔ linear:DOT-9 implement → verify on studio`, the pointer is closed and its slot is free in the same iteration

#### Scenario: Retained on the host

- **WHEN** `studio` answers that it retained the attempt because its session exited
- **THEN** the iteration tells it as retained on `studio` with the reason, the attempt stays open and occupies no slot, and its task counts among those that need the person

#### Scenario: Finalised by a person's run on the host

- **WHEN** a person's run on `studio` finalised the attempt between two iterations
- **THEN** the next iteration closes the pointer and tells the attempt as completed

#### Scenario: Error on one host

- **WHEN** `studio` answers that its session manager cannot be read
- **THEN** the report gives that error with `studio`, its attempts stay open, and the iteration goes on to `capacity`

#### Scenario: Blocked on the host

- **WHEN** `studio` answers that `linear:DOT-9:implement:1` is blocked because `the push is rejected`
- **THEN** the iteration tells the block on `studio` with the reason, the pointer stays open, and the attempt occupies no slot in that same iteration

### Requirement: A host that does not answer keeps its attempts

While a host with open dispatched attempts does not answer or cannot be read, those attempts SHALL stay open in the loop, each keeping its slot or none as the host last answered, and the loop SHALL ask again in every iteration. Every iteration's report SHALL name the host, the reason and those attempts. The loop SHALL record a detail line when the host stops answering and one when it answers again, and none in between.

#### Scenario: Host asleep for three iterations

- **WHEN** `studio`, with two open attempts, does not answer in three iterations in a row and answers in the fourth
- **THEN** each of the three reports names `studio` as unreachable with its two attempts, which keep two slots, and the notices hold one line for the first and one for the fourth

#### Scenario: Blocked attempt on a silent host

- **WHEN** `studio` answered that one of its two attempts is blocked and then does not answer
- **THEN** one slot is kept, the blocked attempt still counts for the blocked limit, and no line tells its block again

### Requirement: Dispatched attempts exclude their task

A task with an open pointer SHALL be excluded as open attempt, in the loop and in every other run on the loop's machine, with the attempt and its host. It SHALL be stuck when the last answer said the attempt is `retained` or blocked. For "Stuck task notices" and "Stuck count in the summary line" of the `autonomous-loop` spec, the scope of a task stuck for that SHALL count as accepted, also while its host is out.

#### Scenario: Running on a host

- **WHEN** `linear:DOT-9:implement:1` is open on `studio`
- **THEN** `linear:DOT-9` is excluded as open attempt, naming that attempt on `studio`

#### Scenario: Retained work task while its host is out

- **WHEN** the loop's machine is `personal`, the attempt of a `work` task is retained on `studio`, and `studio`, the only `work` host, does not answer in an iteration whose selection runs
- **THEN** a stuck task notice names the task, unless the loop already told it with that reason, and the summary line's `need you` counts it

#### Scenario: Blocked on a host

- **WHEN** the last answer of `studio` said that `linear:DOT-9:implement:1` is blocked because `the push is rejected`
- **THEN** `linear:DOT-9` is excluded as open attempt and stuck, with the attempt, `studio` and the reason

## ADDED Requirements

### Requirement: The block of a dispatched attempt

The loop SHALL keep, beside the pointer and in a file apart from it, the block its host last answered for a dispatched attempt: the reason, when it was declared, whether the attempt is resumed, and whether the loop told it. An answer that gives the attempt no block SHALL clear it. An earlier version SHALL still read every pointer.

#### Scenario: Loop restarted while blocked

- **WHEN** the loop restarts after it told a block on `studio`, and `studio` answers the same block
- **THEN** the attempt still occupies no slot and its block is not told again

#### Scenario: Resumed on the host

- **WHEN** `studio` answers that the attempt is resumed
- **THEN** it occupies a slot of the loop again, even above the limit

#### Scenario: Host updated to an earlier version

- **WHEN** `studio` answers with a version that gives no block for an attempt that was blocked
- **THEN** the attempt occupies its slot, as any open attempt

#### Scenario: Earlier version on the loop's machine

- **WHEN** a version that knows no block reads the pointers while an attempt is blocked on `studio`
- **THEN** it reads them all and counts that attempt's slot
