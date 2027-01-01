# Spec Delta

## MODIFIED Requirements

### Requirement: A task loop ends when its task cannot advance

A task loop SHALL end after an iteration whose report shows any of these: it was merged by hand and finishing it did not fail; its next stage has no implementation; an attempt of it, here or on another host, is retained or blocked; it is stuck; it carries `triage-me`; it is excluded as split; its host is another machine and no attempt of it is open there; or, while no attempt of it is open, here or on another host, its task is not open, lacks a label group or carries `taken`.

#### Scenario: Task merged

- **WHEN** an iteration finalises the task's `ready-to-merge` attempt and the task is closed
- **THEN** the iteration records the detail line `✔ linear:DOT-120 ready-to-merge → closed`, and the task loop ends with a stop line that says the task is not open

#### Scenario: Task closed while its attempt is open

- **WHEN** the merge closed `linear:DOT-120` and an iteration finds its `ready-to-merge` attempt still started
- **THEN** the task loop keeps iterating, and the iteration that finalises the attempt records the detail line `✔ linear:DOT-120 ready-to-merge → closed` and ends the task loop

#### Scenario: Task not found

- **WHEN** a task loop is started for `linear:DOT-9999`, which no enabled source lists
- **THEN** its first iteration ends it with a stop line that says the task is not open

#### Scenario: Next stage without an implementation

- **WHEN** an iteration finalises an attempt of the task and the task now carries a declared stage that has no implementation
- **THEN** the task loop ends with a stop line that names that stage

#### Scenario: External review followed by wrap-up

- **WHEN** an iteration finalises the task's `external-review` attempt and the task now carries `wrap-up`
- **THEN** the task loop does not end, and the same iteration launches `linear:DOT-120:wrap-up:1`

#### Scenario: Attempt retained

- **WHEN** an iteration retains `linear:DOT-120:implement:1` because its session exited
- **THEN** the task loop ends with a stop line that names that attempt and the reason

#### Scenario: No repository

- **WHEN** no repository can be inferred for the task
- **THEN** the task loop ends with a stop line that gives the stuck reason

#### Scenario: Marked task

- **WHEN** the task carries `triage-me`
- **THEN** the task loop ends with a stop line that says the task waits for its triage questions

#### Scenario: Split by its grill

- **WHEN** the grill of `linear:DOT-120` ends with two open subtasks, `linear:DOT-121` and `linear:DOT-122`
- **THEN** the task loop ends with a stop line that names both subtasks

#### Scenario: Taken by someone else

- **WHEN** the task carries `taken` and no attempt of the task is open, here or on another host
- **THEN** the task loop ends with a stop line that says someone else holds the task

#### Scenario: Attempt retained on another host

- **WHEN** an iteration of a task loop finds `linear:DOT-120:implement:1`, which the loop launched on `studio`, retained there
- **THEN** the task loop ends with a stop line that names that attempt and `studio`

#### Scenario: Task whose host is another machine

- **WHEN** the host of `linear:DOT-120` is `studio`, no attempt of the task is open there and it has no open blocker
- **THEN** the task loop ends with a stop line that names `studio`, having launched nothing, since only the loop launches on that host and it leaves a followed task alone, and the loop can then launch the task's next stage there, unless the task carries `no-loop`

#### Scenario: Attempt blocked

- **WHEN** an iteration reads that `linear:DOT-120:implement:1` declared a block with the reason `the tests need a credential`
- **THEN** the task loop ends with a stop line that names that attempt and the reason, its session stays open, and the loop's next iteration follows the attempt like any other

#### Scenario: Started while the attempt is blocked

- **WHEN** a task loop is started for a task whose attempt is blocked and not resumed
- **THEN** its first iteration ends it with a stop line that names that attempt and the reason

### Requirement: A task loop keeps waiting

An iteration that ends in `wait` or `not-evaluable` for any other reason SHALL NOT end the task loop. Such reasons include an exhausted quota, an unreachable tracker, an open attempt of the task that is neither retained nor blocked, the review bots' wait, the waits for decision-thread replies and a person's review, an open blocker, and a merge answered `Later`. Its scenarios are of a task whose host is this machine, or that has no host.

#### Scenario: Quota exhausted

- **WHEN** an iteration of a task loop waits at the quota gate
- **THEN** the task loop waits the interval and runs the next iteration

#### Scenario: Session waiting for the person

- **WHEN** the session of the task's `grill-me` attempt waits for the person's answer
- **THEN** the task loop keeps iterating and launches nothing

#### Scenario: Cleanup pending

- **WHEN** the task's last attempt completed but its session could not be removed, so the task still carries `taken`
- **THEN** the task loop keeps iterating, and launches the next stage once a later iteration clears the cleanup

#### Scenario: Attempt launched by the loop

- **WHEN** a task loop starts while an attempt the loop launched for its task is started
- **THEN** it waits, and launches the task's next stage in the iteration that finalises that attempt

#### Scenario: Merge left for later

- **WHEN** the human answers `Later` to the merge question of `linear:DOT-120`
- **THEN** the task loop keeps iterating, and the merge is asked again as the loop would ask it

#### Scenario: Waiting for replies in decision threads

- **WHEN** a wrap-up round of `linear:DOT-120` ended `round-ended` with two decision threads open, and an iteration finds neither with a reply
- **THEN** the task loop keeps iterating and launches nothing, and the iteration that finds both replied launches the next wrap-up round

#### Scenario: Resumed attempt

- **WHEN** a task loop is started while the task's attempt is resumed
- **THEN** it keeps iterating, and launches the next stage in the iteration that finalises that attempt

### Requirement: The stop line of a task loop that ends

When a task loop ends by itself, its stop line SHALL be `<time> ■ loop stopped: <source>:<id> <why>`. The why SHALL say, in one line, which case ended it, and name what a person must look at: the retained attempt, the blocked attempt with its reason, the stage that has no implementation, the subtasks, the missing groups or the stuck reason.

#### Scenario: Retained attempt

- **WHEN** the task loop of `linear:DOT-120` ends at 11:02 because `linear:DOT-120:implement:1` is retained
- **THEN** its last notice starts with `11:02 ■ loop stopped: linear:DOT-120` and names `linear:DOT-120:implement:1`

#### Scenario: Blocked attempt

- **WHEN** the task loop of `linear:DOT-120` ends at 11:02 because `linear:DOT-120:implement:1` is blocked with the reason `the tests need a credential`
- **THEN** its last notice is `11:02 ■ loop stopped: linear:DOT-120 needs you: linear:DOT-120:implement:1 blocked: the tests need a credential`
