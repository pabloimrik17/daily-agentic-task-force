# task-loop Specification

## Purpose

Advances one task a person chose through its stages, one iteration at a time at the loop's interval and beside the loop, until the task is closed or can no longer advance without a person.

## Requirements

### Requirement: Starting a task loop

`--loop --task <source>:<id>` SHALL start a task loop for that task, and `/autonomous:loop --task <source>:<id>` SHALL run the step runner with its arguments unchanged, as `/autonomous:loop` does. With `--apply` it SHALL start the task loop. Without `--apply` it SHALL run one dry iteration, as the loop's dry iteration does: it writes nothing, takes no loop lock, writes no notice and exits with the code of its outcome.

#### Scenario: Task loop started

- **WHEN** the user runs `/autonomous:loop --apply --task linear:DOT-120`
- **THEN** the step runner is executed with `--loop --apply --task linear:DOT-120` and iterations of that task start

#### Scenario: Dry iteration of a task loop

- **WHEN** the user runs `/autonomous:loop --task linear:DOT-120` without `--apply`
- **THEN** one iteration of the task loop runs as it would without `--apply`, its report is printed, nothing is written, and the process exits with the code of its outcome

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

### Requirement: Task loop flags

With `--loop`, `--task` SHALL combine only with `--apply`, `--force`, `--json`, `--interval` and `--session-manager`. `--grills` or `--parallel` together with `--task`, and `--stage` together with `--loop`, SHALL be a usage error with exit code 1.

#### Scenario: Interval of a task loop

- **WHEN** the step runner is invoked with `--loop --apply --task linear:DOT-120 --interval 5`
- **THEN** the task loop starts and waits 5 minutes between two iterations

#### Scenario: Slot limit with a task

- **WHEN** the step runner is invoked with `--loop --task linear:DOT-120 --parallel 2`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Stage with a task loop

- **WHEN** the step runner is invoked with `--loop --task linear:DOT-120 --stage implement`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Session manager of a task loop

- **WHEN** the step runner is invoked with `--loop --apply --task linear:DOT-120 --session-manager aoe`
- **THEN** the task loop starts, and every session it launches for `linear:DOT-120` is created in Agent of Empires

### Requirement: Task loops beside the loop

A task loop SHALL hold a lock of its own, named after its task, from its start to its end. It SHALL start whether or not the loop or task loops of other tasks are alive. A task loop that finds a live task loop of the same task SHALL NOT start: it SHALL name that task loop and exit with code 3. A lock left by a process that no longer exists SHALL be reclaimed.

#### Scenario: Beside the loop

- **WHEN** `--loop --apply --task linear:DOT-120` is started while the loop is alive
- **THEN** the task loop starts and the loop keeps running

#### Scenario: Two tasks at once

- **WHEN** task loops of `linear:DOT-120` and of `beads:X-12` are started
- **THEN** both run

#### Scenario: Same task twice

- **WHEN** a second task loop of `linear:DOT-120` is started while the first is alive
- **THEN** it exits with code 3, names the first and runs no iteration

#### Scenario: Task loop that died

- **WHEN** the lock of the task loop of `linear:DOT-120` names a process that no longer exists
- **THEN** a new task loop of that task reclaims the lock and starts

### Requirement: A task loop's files

A task loop SHALL keep its iteration log, its notices and its recorded arguments apart from the loop's and from those of every other task loop, named after its task, with the contents the loop keeps in its own. Its recorded arguments SHALL include `--task`.

#### Scenario: Arguments of a live task loop

- **WHEN** a task loop is started with `--loop --apply --task linear:DOT-120 --interval 5`
- **THEN** it records `--apply --task linear:DOT-120 --interval 5` and the directory of the copy it runs from, and the loop's recorded arguments do not change

### Requirement: What a task loop shares with the loop

For itself, a task loop SHALL follow what the loop's requirements say of the interval, the iteration log, the start line, the step lines in its notices, on its standard output and in its log, the summary, detail and stop lines, the notice symbols and times, the update check before the start and between iterations, the restart and held lines, failed update checks, and the stop before its files are removed.

#### Scenario: Summary line of a launch

- **WHEN** an iteration of the task loop of `linear:DOT-120` ends at 10:40, launches `implement` and the interval is 10 minutes, and the task carries `AFK`
- **THEN** its summary line is `10:40 ▶ launched`, 🌴 and the emoji the `implement` stage declares, `implement linear:DOT-120 · next 10:50`

#### Scenario: Release published while the task loop runs

- **WHEN** an update check between two iterations installs 2.10.0 while the task loop runs 2.9.0
- **THEN** the task loop records the restart line in its own notices and keeps iterating

#### Scenario: First iteration of a task loop

- **WHEN** `/autonomous:loop --apply --task linear:DOT-120` starts a task loop at 10:37 and its first iteration runs `reconcile`, `capacity`, `quota-gate` and `launch`
- **THEN** the task loop's own notices start with `10:37 ▷ loop started · first iteration running`, then hold one step line for each of those four steps, then the summary line, and the loop's notices gain none of them

### Requirement: A task loop ends when its task cannot advance

A task loop SHALL end after an iteration whose report shows any of these: it was merged by hand and finishing it did not fail; its next stage has no implementation; an attempt of it, here or on another host, is retained; it is stuck; it carries `triage-me`; it is excluded as split; its host is another machine and no attempt of it is open there; or, while no attempt of it is open, here or on another host, its task is not open, lacks a label group or carries `taken`.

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

### Requirement: What a task loop does when it ends so

A task loop that ends because its task cannot advance SHALL record its stop line, release its lock and exit with code 0.

#### Scenario: Stop line, lock and exit code

- **WHEN** a task loop ends because its task carries `triage-me`
- **THEN** its stop line is recorded, its lock is released and it exits with code 0

### Requirement: A task loop keeps waiting

An iteration that ends in `wait` or `not-evaluable` for any other reason SHALL NOT end the task loop. Such reasons include an exhausted quota, an unreachable tracker, an open attempt of the task that is not retained, the review bots' wait, the waits for decision-thread replies and a person's review, an open blocker, and a merge answered `Later`. Its scenarios are of a task whose host is this machine, or that has no host.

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

### Requirement: A task loop names the open blockers it waits for

When the task has an open blocker, `launch` SHALL wait with a reason that names each open blocker, so the summary line of each iteration names them.

Its scenario is of a task whose host is this machine, or that has no host.

#### Scenario: Open blocker

- **WHEN** `linear:DOT-120` has the open blocker `DOT-119`
- **THEN** the task loop keeps iterating, and the summary line of each iteration names `DOT-119`

### Requirement: The reason to end comes from the pass

The cases in which a task loop ends SHALL be read from the report of its iteration and the attempts it left. For each of those cases except a merge by hand, which only a task loop finishes, a run given the same task at the same moment SHALL report the same reason.

#### Scenario: Same reason in a run

- **WHEN** a task loop ended because `linear:DOT-120:implement:1` is retained, and nothing changed since
- **THEN** `/autonomous:run --task linear:DOT-120` reports `launch` as `wait` with that attempt as its reason

### Requirement: The stop line of a task loop that ends

When a task loop ends by itself, its stop line SHALL be `<time> ■ loop stopped: <source>:<id> <why>`. The why SHALL say, in one line, which case ended it, and name what a person must look at: the retained attempt, the stage that has no implementation, the subtasks, the missing groups or the stuck reason.

#### Scenario: Retained attempt

- **WHEN** the task loop of `linear:DOT-120` ends at 11:02 because `linear:DOT-120:implement:1` is retained
- **THEN** its last notice starts with `11:02 ■ loop stopped: linear:DOT-120` and names `linear:DOT-120:implement:1`

### Requirement: A held run lock

When an iteration of a task loop is `not-evaluable` because another process still holds the run lock once the iteration's wait for it has run out, the next iteration SHALL start one minute after it ended instead of the interval, and the summary line's next time SHALL say so.

#### Scenario: The loop's iteration in progress

- **WHEN** an iteration of a task loop starts at 9:55 and ends at 10:00, not evaluable because an iteration of the loop held the run lock all that time, and the interval is 10 minutes
- **THEN** its summary line carries `✖ not evaluable:` and ends with `· next 10:01`, and the next iteration starts at 10:01

#### Scenario: The loop's iteration ends during the wait

- **WHEN** an iteration of a task loop starts at 9:55 while an iteration of the loop holds the run lock, and that iteration ends at 9:57
- **THEN** the task loop's iteration runs its steps from 9:57, and its next iteration starts the interval after it ends

### Requirement: Questions before a task loop starts

Before it starts a task loop, `/autonomous:loop --apply --task <source>:<id>` SHALL run the step runner with `--triage-questions --task <source>:<id>` and ask only that task's questions, after the update check and in the way `/autonomous:loop --apply` asks its questions.

#### Scenario: Marked task among others

- **WHEN** the task carries `triage-me` and lacks its autonomy, and two other tasks are marked
- **THEN** the command asks one question, applies the answer and then starts the task loop

#### Scenario: Question left for later

- **WHEN** the user answers `Later` to the task's question
- **THEN** the task loop starts, and its first iteration ends it with a stop line that says the task waits for its triage questions

### Requirement: Stopping a task loop

`--stop-loop --task <source>:<id>` SHALL ask the live task loop of that task to stop, as `--stop-loop` asks the loop, with the same lines and exit codes. It SHALL NOT signal the loop or any other task loop.

#### Scenario: Task loop waiting between iterations

- **WHEN** `--stop-loop --task linear:DOT-120` is invoked while that task loop waits between two iterations
- **THEN** the task loop records its stop line and ends, the command prints `loop stopped` and exits with code 0, and the loop keeps running

#### Scenario: No task loop of that task

- **WHEN** `--stop-loop --task linear:DOT-120` is invoked and no task loop of that task is alive
- **THEN** the command prints `loop stopped: not running` and exits with code 2

### Requirement: Waiting for a task loop's notices

`--notices <n> --task <source>:<id>` SHALL wait for and print the notices of that task's task loop, as `--notices <n>` does for the loop.

#### Scenario: Notice of a task loop

- **WHEN** `--notices 0 --task linear:DOT-120` is waiting and that task loop records its first notice
- **THEN** the command prints that notice and `next: 1`, and exits with code 0

### Requirement: Restarting a task loop

`--restart-loop --task <source>:<id>` SHALL restart the live task loop of that task as `--restart-loop` restarts the loop, with the arguments that task loop recorded. With no live task loop of that task it SHALL print `loop stopped: not running` and `start one with /autonomous:loop --apply --task <source>:<id>`, and exit with code 2.

#### Scenario: Recorded task

- **WHEN** the task loop of `linear:DOT-120` recorded `--apply --task linear:DOT-120 --interval 5` and `--restart-loop --task linear:DOT-120` is invoked
- **THEN** it starts again with `--loop --apply --task linear:DOT-120 --interval 5`, and the loop receives no signal

#### Scenario: No task loop to restart

- **WHEN** `--restart-loop --task linear:DOT-120` is invoked and no task loop of that task is alive
- **THEN** it prints `loop stopped: not running` and `start one with /autonomous:loop --apply --task linear:DOT-120`, and exits with code 2

### Requirement: The relay of a task loop

`/autonomous:loop --apply --task <source>:<id>` SHALL relay the task loop's notices as `/autonomous:loop --apply` relays the loop's, waiting with `--notices <n> --task <source>:<id>`, and SHALL stop after the task loop's stop line.

#### Scenario: Task loop that ends

- **WHEN** the wait prints `11:02 ■ loop stopped: linear:DOT-120` followed by its reason
- **THEN** the agent shows that line and waits no more

### Requirement: Facts on a task loop's step lines

A task loop's `reconcile` step line SHALL count only the open attempts of its task. Its `launch` step line SHALL name its task as `<source>:<id>` without a stage, since a task loop runs no `select` and its next stage is read only by the `launch` step.

#### Scenario: Reconcile of a task loop

- **WHEN** the `reconcile` step of the task loop of `linear:DOT-120` starts at 10:37 while that task has one started attempt and three other tasks have open attempts
- **THEN** its step line is `10:37 ⋯ reconcile · 1 open attempt`

#### Scenario: Launch of a task loop

- **WHEN** the `launch` step of the task loop of `linear:DOT-120` starts at 10:43
- **THEN** its step line is `10:43 ⋯ launch linear:DOT-120`

### Requirement: A task loop of a Beads task pulls in each iteration

An iteration of a task loop with `--apply` whose task is a Beads task SHALL run the `beads-pull` step before `launch`. A failed pull SHALL NOT end the task loop nor make its task stuck: the iteration launches nothing, and the next one tries again.

#### Scenario: Pull fails and then works

- **WHEN** the Beads pull fails in one iteration of the task loop of `beads:X-12`, and works in the next, with the task ready for `implement`
- **THEN** the first iteration launches nothing, its summary line carries `✖ not evaluable: beads-pull:` and the reason, the task loop goes on, and the second launches `implement`

#### Scenario: Closed on another machine

- **WHEN** no attempt of `beads:X-12` is open and the pull brings the task as closed
- **THEN** the iteration launches nothing and the task loop ends with a stop line that says the task is not open

#### Scenario: Taken on another machine

- **WHEN** no attempt of `beads:X-12` is open and the pull brings the task with `taken`
- **THEN** the iteration launches nothing and the task loop ends with a stop line that says someone else holds the task

#### Scenario: Task loop of another source

- **WHEN** an iteration of the task loop of `linear:DOT-120` runs
- **THEN** no `bd` sync command runs
