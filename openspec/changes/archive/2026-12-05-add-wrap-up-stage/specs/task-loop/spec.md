## MODIFIED Requirements

### Requirement: A task loop's iteration

An iteration of a task loop SHALL run the steps of a run given its task, in the same order and under the same rules, with no handoff, except that `reconcile` takes only the attempts of its task and `launch` waits for the review bots, for replies in decision threads, for a person's new review and on a merge asked later as `select` would. It SHALL launch at most one session, for the task's next stage.

#### Scenario: Stage completed and the next one launched

- **WHEN** an iteration finalises `linear:DOT-120:proposal:1` and the task now carries `implement`
- **THEN** the same iteration launches `linear:DOT-120:implement:1`

#### Scenario: Stage still running

- **WHEN** an iteration finds the task's `implement` attempt started
- **THEN** it launches nothing and the task loop waits the interval

#### Scenario: Another task's attempt completed

- **WHEN** an attempt of `beads:X-12`, which no task loop follows, has completed its stage when an iteration of the task loop of `linear:DOT-120` runs
- **THEN** that iteration leaves the attempt alone, records no line about it, and the loop's next iteration finalises it and tells it

#### Scenario: Review bots still reviewing

- **WHEN** the task's next stage is `external-review` and a review bot is reviewing its pull request's head commit
- **THEN** the iteration launches nothing and reports the task as waiting for review bots

#### Scenario: Decision threads without a reply

- **WHEN** the task's next stage is `wrap-up` and a decision thread of its latest wrap-up round has no reply
- **THEN** the iteration launches nothing and reports the task as waiting for your replies

### Requirement: A task loop ends when its task cannot advance

A task loop SHALL end after an iteration whose report shows any of these: it was merged by hand and finishing it did not fail; its next stage has no implementation; an attempt of it is retained; it is stuck; it carries `triage-me`; it is excluded as split; or, while no attempt of it is open in the state directory, its task is not open, lacks a label group or carries `taken`. The task loop SHALL then record its stop line, release its lock and exit with code 0.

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

- **WHEN** the task carries `taken` and no attempt of the task is open in the state directory
- **THEN** the task loop ends with a stop line that says someone else holds the task

### Requirement: A task loop keeps waiting

An iteration that ends in `wait` or `not-evaluable` for any other reason SHALL NOT end the task loop. Such reasons include an exhausted quota, an unreachable tracker, an open attempt of the task that is not retained, the review bots' wait, the waits for decision-thread replies and a person's review, an open blocker, and a merge answered `Later`. When the task has an open blocker, `launch` SHALL wait with a reason that names each open blocker, so the summary line of each iteration names them.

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

#### Scenario: Open blocker

- **WHEN** `linear:DOT-120` has the open blocker `DOT-119`
- **THEN** the task loop keeps iterating, and the summary line of each iteration names `DOT-119`

#### Scenario: Waiting for replies in decision threads

- **WHEN** a wrap-up round of `linear:DOT-120` ended `round-ended` with two decision threads open, and an iteration finds neither with a reply
- **THEN** the task loop keeps iterating and launches nothing, and the iteration that finds both replied launches the next wrap-up round
