# autonomous-loop Specification

## Purpose
The continuous mode of the runner: repeats iterations at a fixed interval under the slot limits, keeps going through waits and failed reads, and tells the agent that started it only what that agent needs to know.

## Requirements

### Requirement: The loop command

The plugin SHALL expose `/autonomous:loop`, which runs the step runner with `--loop` and the command's arguments unchanged. With `--apply` it SHALL start the loop; without `--apply` it SHALL run one dry iteration.

#### Scenario: Loop started

- **WHEN** the user runs `/autonomous:loop --apply`
- **THEN** the step runner is executed with `--loop --apply` and iterations start

#### Scenario: Loop from a shell

- **WHEN** the step runner is executed from a shell with `--loop --apply`
- **THEN** the loop runs without any agent session

### Requirement: An iteration

An iteration SHALL run the steps of a run without a supplied task, in the same order and under the same rules, with the slot limits enforced and with no handoff. With hosts listed, it SHALL also run the `dispatch` step between `select` and `launch`. It SHALL launch at most one session.

#### Scenario: One launch per iteration

- **WHEN** an iteration finds two free slots and three candidates
- **THEN** it launches one session and the next iteration may launch another

#### Scenario: Several hosts with free capacity

- **WHEN** an iteration finds two free slots, three candidates, and two hosts that can take any of them
- **THEN** it launches one session, on one host

#### Scenario: Steps with hosts listed

- **WHEN** an iteration of a loop with one host listed runs every step
- **THEN** `dispatch` runs after `select` and before `launch`, and the first iteration's notices hold its step line there

#### Scenario: Question left by triage

- **WHEN** `label-triage` cannot decide the scope of a task during an iteration
- **THEN** the iteration's report lists the group as left for the human and carries no handoff

#### Scenario: Launch before the triage

- **WHEN** an iteration launches a session and 20 tasks lack a label
- **THEN** the session is launched before `label-triage` judges any of them

### Requirement: The interval

The loop SHALL wait the interval between the end of one iteration and the start of the next. The interval SHALL be `runner.intervalMinutes`, an integer of 1 or more, and `--interval <minutes>` SHALL replace it for that loop.

#### Scenario: Shipped default

- **WHEN** the file has no `runner` block and `--interval` is not given
- **THEN** the next iteration starts 10 minutes after the previous one ended

#### Scenario: Interval flag

- **WHEN** the loop is started with `--interval 30`
- **THEN** the next iteration starts 30 minutes after the previous one ended

### Requirement: Dry iteration

`--loop` without `--apply` SHALL run exactly one iteration that writes nothing, print its report as a run does, and exit with the code of its outcome. It SHALL NOT take the loop lock, write the iteration log or write a notice.

#### Scenario: What the loop would do

- **WHEN** `/autonomous:loop` is invoked without `--apply` and a grill slot is free
- **THEN** the report shows the capacity, the unit the loop would launch, and nothing is written

### Requirement: The loop keeps going

An iteration whose outcome is `advance`, `wait` or `not-evaluable` SHALL NOT stop the loop. The loop SHALL stop only on a runner error or when its process is asked to stop. It SHALL exit with code 0 when a person stopped it and 1 on a runner error.

#### Scenario: Quota exhausted

- **WHEN** an iteration ends in `wait` because the Claude account has no quota
- **THEN** the loop waits the interval and runs the next iteration

#### Scenario: Tracker unreachable

- **WHEN** an iteration ends in `not-evaluable` because Linear cannot be read
- **THEN** the loop waits the interval and runs the next iteration

#### Scenario: Run lock held by a manual run

- **WHEN** an iteration starts while a manual run holds the run lock, and the run still holds it when the iteration's wait runs out
- **THEN** the iteration is `not-evaluable` and the loop continues

#### Scenario: Stopped by the person

- **WHEN** the loop's process receives an interrupt or a termination signal
- **THEN** the loop releases its lock, writes the stop notice and exits with code 0

### Requirement: Loop lock

A loop SHALL hold a loop lock in the state directory from its start to its end. A loop that finds the lock held by a live process SHALL NOT start: it SHALL name the other loop and exit with code 3. A lock left by a process that no longer exists SHALL be reclaimed. The loop lock SHALL NOT keep a run from running.

#### Scenario: Second loop

- **WHEN** a loop starts while another loop is alive on the same state directory
- **THEN** the second loop exits with code 3, names the first and runs no iteration

#### Scenario: Loop that died

- **WHEN** the loop lock names a process that no longer exists
- **THEN** the new loop reclaims the lock and starts

#### Scenario: Manual run while the loop waits

- **WHEN** `/autonomous:run --apply` is invoked while a loop waits between two iterations
- **THEN** the run executes as usual

### Requirement: Iteration log

The loop SHALL append the report of every iteration, unless a stop ended its wait for the run lock, to a log in the state directory, with the iteration's start time, in the form `--json` selects. The log SHALL be the only place where a full iteration report is written. The log SHALL also hold the start line and the step start and end lines that the requirement "Step log lines" describes.

#### Scenario: Iteration recorded

- **WHEN** an iteration ends in `wait` because every slot kind is full
- **THEN** the log gains that iteration's step start and end lines as each step runs, then that iteration's report, and the loop's standard output gains that iteration's step lines and summary line but not its report

### Requirement: Waiting for notices

The step runner SHALL accept `--notices <n>`, which prints the notices recorded after the first `n` of the current loop, one per line, followed by a line `next: <m>` with the new count, and exits with code 0. While there is none and the loop is alive it SHALL wait.

#### Scenario: Notice arrives

- **WHEN** `--notices 0` is waiting and the loop records its first notice
- **THEN** the command prints that notice and `next: 1`, and exits with code 0

### Requirement: Waiting when no loop is alive

When `--notices <n>` finds no live loop, it SHALL first wait up to 10 seconds for one to start. If none starts, it SHALL print the notices it has as usual or, when there is none, print `loop stopped: not running` and exit with code 2. Notices left by an earlier loop SHALL NOT be printed for a loop that has just started.

#### Scenario: Wait started before the loop

- **WHEN** `--notices 0` starts a moment before the loop takes its lock, and the notices of an earlier loop are still on disk
- **THEN** the command prints none of the earlier notices and waits for the new loop's first notice

#### Scenario: Loop killed

- **WHEN** `--notices 3` is waiting and the loop's process disappears without recording a stop notice
- **THEN** the command prints `loop stopped: not running` and exits with code 2

#### Scenario: Stop notice not yet read

- **WHEN** `--notices 3` starts after the loop stopped and recorded its stop notice as the fourth
- **THEN** the command prints the stop notice and `next: 4`, and exits with code 0

### Requirement: The command relays only notices

`/autonomous:loop --apply` SHALL start the loop in the background, wait for notices in the background, show each notice verbatim, the start line and the step lines included, and wait again from the new count. The update check, the rounds of questions and the triage push before the loop starts, and the restart that answers a restart line, are the only other things the command does. The restart runs the triage push after its own rounds of questions, unless it was given `--no-handoff`.

#### Scenario: Quiet day

- **WHEN** the loop runs for a day with no hosts listed, no iteration waits a minute for the run lock and no iteration launches, finalises, retains, marks or tells anything
- **THEN** the agent that started it receives the start line, the step lines of the first iteration, one summary line per iteration and nothing else

#### Scenario: Quiet day with hosts

- **WHEN** the loop runs for a day with hosts listed, no iteration waits a minute for the run lock and no iteration launches, finalises, retains, marks or tells anything
- **THEN** the agent that started it receives the start line, the inventory's lines that follow it, the step lines of the first iteration, one summary line per iteration, the inventory's lines after each update check and nothing else

#### Scenario: Notice relayed

- **WHEN** the wait prints the detail line `✔ linear:DOT-98 grill-me → proposal`, indented by two spaces, and `next: 4`
- **THEN** the agent shows that line, with its indentation, and waits again with `--notices 4`

#### Scenario: Restart after a release

- **WHEN** the wait prints a restart line
- **THEN** the agent shows it and runs `/autonomous:loop-restart --no-handoff` instead of waiting again

#### Scenario: Triage push before the loop starts

- **WHEN** the user answered triage questions before the loop started
- **THEN** the agent runs the triage push once, before it starts the loop

### Requirement: The command adds nothing to the notices

Once the loop has started, `/autonomous:loop --apply` SHALL NOT read the iteration log or add any text of its own, and SHALL stop waiting after a stop notice.

#### Scenario: Start and step lines relayed

- **WHEN** the wait prints `10:37 ▷ loop started · first iteration running` and `next: 1`, and the next wait prints `10:37 ⋯ reconcile · 4 open attempts` and `next: 2`
- **THEN** the agent shows each line verbatim, adds no text of its own, and waits again with `--notices 1`, then `--notices 2`

### Requirement: Loop flags

`--loop` SHALL combine only with `--apply`, `--force`, `--json`, `--grills`, `--parallel`, `--interval`, `--session-manager` and `--task`, as the task loop's flags allow. `--grills`, `--parallel` and `--interval` SHALL require `--loop` or `--restart-loop`. `--notices` SHALL combine only with `--task`. `--stop-loop` SHALL combine only with `--task`. A broken combination or a value that is not an integer in range SHALL be a usage error with exit code 1.

#### Scenario: Limit flag on a run

- **WHEN** `/autonomous:run --parallel 3` is invoked
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Loop with a supplied task

- **WHEN** the step runner is invoked with `--loop --task linear:DOT-120`
- **THEN** it runs the dry iteration of a task loop of `linear:DOT-120`

#### Scenario: Interval of zero

- **WHEN** the loop is started with `--interval 0`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Stop with another flag

- **WHEN** the step runner is invoked with `--stop-loop --apply`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Limit flag on a restart

- **WHEN** the step runner is invoked with `--restart-loop --parallel 1`
- **THEN** the flag is accepted and replaces the recorded `--parallel`

#### Scenario: Stop of a task loop

- **WHEN** the step runner is invoked with `--stop-loop --task linear:DOT-120`
- **THEN** the flags are accepted and only the task loop of `linear:DOT-120` is asked to stop

#### Scenario: Notices with another flag

- **WHEN** the step runner is invoked with `--notices 0 --json`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Session manager of a loop

- **WHEN** the loop is started with `--loop --apply --session-manager aoe`
- **THEN** the flag is recorded with the loop's arguments, and every iteration launches its session in Agent of Empires

#### Scenario: Session manager on a restart

- **WHEN** the step runner is invoked with `--restart-loop --session-manager rex` and the loop recorded `--session-manager aoe`
- **THEN** the flag is accepted and replaces the recorded `--session-manager`

### Requirement: Questions before the loop starts

Before it starts the loop, `/autonomous:loop --apply` SHALL run the step runner once with `--triage-questions` and ask every question the report lists, in the report's order, in rounds of at most 4, as `/autonomous:run` asks a run's handoff, applying each round's answers through answer mode after it. It SHALL start the loop when no question is left, or once every question of a round is answered `Later`, or as "Questions not read in time" defines.

#### Scenario: Marked tasks when the loop starts

- **WHEN** the user runs `/autonomous:loop --apply` and three marked tasks each lack one group
- **THEN** the command asks three questions in one round, applies the answers, and then starts the loop

#### Scenario: More than one round waiting

- **WHEN** `--triage-questions` lists 9 questions
- **THEN** the command asks rounds of 4, 4 and 1, applies the answers after each, and then starts the loop

#### Scenario: A round left for later

- **WHEN** 9 questions are listed and the user chooses `Later` for the four questions of the first round
- **THEN** nothing is written, the other 5 questions are not asked, and the loop starts

#### Scenario: One question left for later

- **WHEN** the user answers three questions of a round and chooses `Later` for the fourth
- **THEN** the three answers are applied, the fourth is not asked again in this start, and the next round is asked

#### Scenario: Nothing marked

- **WHEN** `--triage-questions` reports no marked task
- **THEN** the command starts the loop without asking anything

### Requirement: Questions not read in time

When `--triage-questions` does not finish within the time limit of `/autonomous:loop --apply`, the command SHALL say so and start the loop without asking.

#### Scenario: The questions are not read in time

- **WHEN** `--triage-questions` is still running when the command's time limit ends
- **THEN** the command says the questions could not be read in time, does not run the mode again, and starts the loop without asking anything

### Requirement: The loop's process never asks

The loop's process SHALL never ask a question, and a loop started from a shell SHALL start without the rounds of questions. A dry iteration SHALL NOT execute `--triage-questions`. When `--triage-questions` exits with code 3, the command SHALL show the reason and start the loop without asking.

#### Scenario: Dry iteration

- **WHEN** the user runs `/autonomous:loop` without `--apply`
- **THEN** `--triage-questions` is not executed and no question is asked

#### Scenario: Loop from a shell

- **WHEN** the step runner is executed from a shell with `--loop --apply`
- **THEN** the loop starts and no question is asked

#### Scenario: Trackers unreachable before the start

- **WHEN** `--triage-questions` exits with code 3 because Linear cannot be read
- **THEN** the command shows the reason and starts the loop

### Requirement: Stopping the loop

The step runner SHALL accept `--stop-loop`, which asks the live loop of the state directory to stop by sending its process one termination signal. It SHALL then wait up to 10 seconds for the loop to end. When the loop ends within that time it SHALL print `loop stopped`; otherwise it SHALL print `loop stopping: the iteration in progress ends first`. In both cases it SHALL exit with code 0. It SHALL need no `--apply` and no configuration, and SHALL take no lock.

#### Scenario: Loop waiting between iterations

- **WHEN** `--stop-loop` is invoked while the loop waits between two iterations
- **THEN** the loop records its stop notice, releases its lock and exits with code 0, and the command prints `loop stopped` and exits with code 0

#### Scenario: Iteration in progress

- **WHEN** `--stop-loop` is invoked during an iteration that lasts longer than 10 seconds
- **THEN** the command prints `loop stopping: the iteration in progress ends first` and exits with code 0, and the loop stops when that iteration ends

#### Scenario: Launch in progress

- **WHEN** `--stop-loop` is invoked while an iteration is launching a session
- **THEN** the launch completes before the loop stops

#### Scenario: Agent waiting for notices

- **WHEN** `--stop-loop` stops a loop while `--notices 3` is waiting in another session
- **THEN** that wait prints the stop notice `loop stopped: received SIGTERM` and `next: 4`

### Requirement: Stopping when no loop is alive

When `--stop-loop` finds no live loop it SHALL print `loop stopped: not running` and exit with code 2, without sending a signal. A loop lock left by a process that no longer exists SHALL count as no live loop and SHALL NOT be removed. When the stop request cannot be sent to a live loop, the command SHALL report the error on standard error and exit with code 1.

#### Scenario: No loop

- **WHEN** `--stop-loop` is invoked and the state directory has no loop lock
- **THEN** the command prints `loop stopped: not running` and exits with code 2

#### Scenario: Lock of a dead loop

- **WHEN** `--stop-loop` is invoked and the loop lock names a process that no longer exists
- **THEN** the command prints `loop stopped: not running`, exits with code 2 and leaves the lock in place

#### Scenario: Loop of another user

- **WHEN** `--stop-loop` is invoked and the loop's process cannot be signalled for lack of permission
- **THEN** the command reports the error on standard error and exits with code 1

### Requirement: Stopping leaves the launched sessions

`--stop-loop` SHALL NOT stop, discard or change any session or attempt. An attempt that was open when the loop stopped SHALL stay open and keep its slot, when it occupies one.

#### Scenario: Open attempts

- **WHEN** `--stop-loop` stops a loop that has two open attempts
- **THEN** both sessions keep running, both attempts stay open, and the next run or loop brings them up to date

### Requirement: The stop command

The plugin SHALL expose `/autonomous:loop-stop`, which takes no argument other than an optional `--task <source>:<id>`, asks nothing, executes the step runner once with `--stop-loop` and that argument, and shows its standard output and standard error verbatim followed by its exit code. It SHALL add no text of its own.

#### Scenario: Loop stopped from a new session

- **WHEN** the user closed the session that started the loop and runs `/autonomous:loop-stop` in a new one
- **THEN** the step runner is executed with `--stop-loop` and the session shows `loop stopped` and exit code 0

#### Scenario: Nothing to stop

- **WHEN** the user runs `/autonomous:loop-stop` and no loop is alive
- **THEN** the session shows `loop stopped: not running` and exit code 2, and nothing else

#### Scenario: Task loop stopped

- **WHEN** the user runs `/autonomous:loop-stop --task linear:DOT-120` while that task loop and the loop are alive
- **THEN** the step runner is executed with `--stop-loop --task linear:DOT-120`, the session shows `loop stopped` and exit code 0, and the loop keeps running

### Requirement: The active account is read in every iteration

The loop SHALL read the active account again in every iteration. It SHALL NOT keep the account of an earlier iteration.

#### Scenario: Login switched between two iterations

- **WHEN** an iteration evaluates `ana@example.com`, and Claude Code is logged in as `luis@example.com` when the next iteration runs
- **THEN** the next iteration evaluates `luis@example.com`

### Requirement: Stuck task notices

An iteration SHALL record, as detail lines, one notice per stuck task of an accepted scope that the loop has not yet told with that reason, as `⚠ stuck <source>:<id>: <reason>`. When more than five are new in one iteration, it SHALL record the first five and one more line with the count of the rest and where the full list is. A stuck task of a scope the machine does not accept SHALL NOT produce a notice. A `work` machine accepts `work` and `personal`, a `personal` machine only `personal`.

#### Scenario: First time

- **WHEN** an iteration excludes `beads:X-12`, of an accepted scope, as repository
- **THEN** one detail line says `⚠ stuck beads:X-12:` followed by the reason

#### Scenario: Same task and reason in the next iteration

- **WHEN** the next iteration excludes `beads:X-12` for the same reason
- **THEN** no detail line is recorded for it

#### Scenario: Reason changed

- **WHEN** `beads:X-12` gains a repository label and is then excluded as repository prerequisites
- **THEN** one detail line names it with the new reason

#### Scenario: Many stuck tasks

- **WHEN** the first iteration finds 56 stuck tasks of an accepted scope
- **THEN** five detail lines name one task each, and one says that 51 more are stuck and names the iteration log

#### Scenario: Personal task on a work machine

- **WHEN** the machine scope is `work` and a `personal` task is excluded as repository
- **THEN** one detail line names it

#### Scenario: Other scope

- **WHEN** the machine scope is `personal` and a `work` task is excluded as repository
- **THEN** no detail line is recorded for it, and the iteration's report still lists it as stuck

#### Scenario: Scope changed

- **WHEN** the machine scope is `personal` and `beads:X-12`, a `work` task excluded as repository, gains `personal` with the same reason
- **THEN** one detail line names it

#### Scenario: New loop

- **WHEN** the loop is stopped and started again, and `beads:X-12` is still stuck for the same reason
- **THEN** the first iteration of the new loop records its detail line again

### Requirement: Order of the stuck task notices

The stuck task notices of an iteration SHALL be ordered before the first five are taken: tasks stuck for a retained attempt, for prerequisites or for unreadable prerequisites, then for repository prerequisites, then for repository. Inside each group the order SHALL be the order of the report.

#### Scenario: Most actionable first

- **WHEN** an iteration finds, new and of an accepted scope, six tasks stuck as repository and then one stuck as prerequisites
- **THEN** the first notice names the task stuck as prerequisites, four name tasks stuck as repository, and one says that 2 more are stuck

### Requirement: Unreadable prerequisites are remembered

When an iteration's selection is `not-evaluable` and names a task whose prerequisites could not be read, the loop SHALL remember that task and reason for the rest of the loop and SHALL record no notice for it. A new loop SHALL start with nothing remembered.

#### Scenario: Remembered without a notice

- **WHEN** an iteration's selection is `not-evaluable` because the prerequisites of `linear:DOT-1` cannot be read
- **THEN** no notice is recorded for it, and the next iteration's selection is given that the task was named

#### Scenario: Told when set aside

- **WHEN** the next iteration excludes `linear:DOT-1` as unreadable prerequisites and the task is of an accepted scope
- **THEN** one notice says `stuck linear:DOT-1:` followed by the read error

### Requirement: Iteration summary line

Every iteration SHALL record exactly one summary line, whatever its outcome, unless a stop ended its wait for the run lock, in the form `<time> <symbol> <what happened> · next <time>`. The loop SHALL record nothing between iterations.

#### Scenario: Launch

- **WHEN** an iteration that ends at 10:40 launches `beads:X-12`, which carries `AFK`, for `proposal` and the interval is 10 minutes
- **THEN** its summary line is `10:40 ▶ launched 🌴📝 proposal beads:X-12 · next 10:50`, with the emoji the `proposal` stage declares

#### Scenario: Between iterations

- **WHEN** the loop waits out its interval
- **THEN** no line is recorded

### Requirement: What the summary line says happened

What happened, in an iteration's summary line, SHALL be the launch, naming the stage and the task, and the host when it is another one, with the task's autonomy emoji right before the stage's and no 🦾 or 📡 mark; or that slots are full, as the requirement "Full slots in the summary line" says; or that nothing was launched, naming the step that waited and its first reason; or that the iteration was not evaluable, naming the step and its first reason.

#### Scenario: Slots full

- **WHEN** an iteration waits at `capacity` because every slot kind is full
- **THEN** its summary line carries `⏸ nothing to launch: capacity:` and that step's first reason

#### Scenario: Not evaluable

- **WHEN** an iteration finds the run lock still held by another process once its wait has run out
- **THEN** its summary line carries `✖ not evaluable:` and the reason

#### Scenario: Triage after a launch

- **WHEN** an iteration launches `beads:X-12`, which carries `AFK`, for `proposal` and its `label-triage` step is then not evaluable
- **THEN** its summary line carries `▶ launched 🌴📝 proposal beads:X-12`, and the log holds the outcome of `label-triage`

#### Scenario: Triage after nothing to launch

- **WHEN** an iteration waits at `select` and its `label-triage` step then runs
- **THEN** its summary line names `select` and its first reason, or the full slots, and not `label-triage`

#### Scenario: Launch on another host

- **WHEN** an iteration that ends at 10:40 launches `linear:DOT-9`, which carries `HITL`, for `implement` on `studio` and the interval is 10 minutes
- **THEN** its summary line is `10:40 ▶ launched`, 🙋 and the emoji the `implement` stage declares, `implement linear:DOT-9 on studio · next 10:50`

#### Scenario: Launch of a task with no autonomy label

- **WHEN** an iteration launches `beads:X-12`, which has no autonomy label, for `grill-me`
- **THEN** its summary line carries `▶ launched ❔🔥 grill-me beads:X-12`

### Requirement: Stuck count in the summary line

When the iteration's selection found stuck tasks of an accepted scope, the summary line SHALL carry `· <n> need you` before the next iteration's time, counting all of them, told or not. With none, or when selection did not run, it SHALL carry no count.

#### Scenario: Three stuck tasks already told

- **WHEN** an iteration launches a session and its selection excluded three stuck tasks of an accepted scope, all told by an earlier iteration
- **THEN** the summary line carries `· 3 need you` and no detail line names them

#### Scenario: Both scopes on a work machine

- **WHEN** an iteration on a `work` machine excluded two stuck `work` tasks and one stuck `personal` task
- **THEN** the summary line carries `· 3 need you`

#### Scenario: Selection did not run

- **WHEN** an iteration waits at the quota gate
- **THEN** the summary line carries no count

### Requirement: Detail lines

After its summary line, an iteration SHALL record one detail line, indented by two spaces, for each of: an attempt it finalised, with the task, the stage it completed and the stage label the task now carries, or `closed`; an attempt it newly retained, with the reason; the tasks it newly marked `triage-me`, as a count and at most five names; each stuck task notice; the no-loop line; what "Detail lines about a host" and "Detail lines about the Beads pull" name.

#### Scenario: Stage completed

- **WHEN** an iteration finalises `linear:DOT-98:grill-me:1` and the task now carries `proposal`
- **THEN** a detail line says `✔ linear:DOT-98 grill-me → proposal`

#### Scenario: Attempt retained

- **WHEN** an iteration retains `linear:DOT-77:grill-me:1` because its session exited
- **THEN** a detail line starts with `⚠ retained linear:DOT-77:grill-me:1:` and gives the reason

#### Scenario: Tasks newly marked

- **WHEN** an iteration adds `triage-me` to `linear:DOT-130` and `beads:X-12`
- **THEN** a detail line says `⚠ triage-me +2: linear:DOT-130, beads:X-12`

#### Scenario: Many tasks newly marked

- **WHEN** an iteration adds `triage-me` to eight tasks
- **THEN** the detail line says `⚠ triage-me +8:`, names five of them and ends with `…`

#### Scenario: Stuck task

- **WHEN** an iteration tells `beads:X-12` as stuck for the first time
- **THEN** a detail line says `⚠ stuck beads:X-12:` followed by the reason

#### Scenario: Nothing beyond the summary

- **WHEN** an iteration launches a session and finalises, retains, marks and newly tells nothing, and records no no-loop line
- **THEN** it records its summary line and no detail line

### Requirement: Detail lines about a host

After its summary line, an iteration SHALL record one detail line, indented by two spaces, for each of: a host with open dispatched attempts that stopped answering, or that answers again; a dispatched attempt that its host failed to settle in two iterations in a row, because it could not reconcile it or finish its cleanup, told again only after the host has settled it. A line about a dispatched attempt SHALL name its host.

#### Scenario: Stage completed on another host

- **WHEN** an iteration finalises `linear:DOT-9:implement:1`, which is on `studio`, and the task now carries `verify`
- **THEN** a detail line says `✔ linear:DOT-9 implement → verify on studio`

#### Scenario: Host that stops answering

- **WHEN** `studio`, which holds two open dispatched attempts, does not answer for the first time
- **THEN** a detail line starts with `⌂ studio unreachable:` and says that its 2 attempts keep their slots

#### Scenario: Host that keeps failing to settle an attempt

- **WHEN** `studio` answers in three iterations in a row that it cannot reconcile `linear:DOT-9:implement:1`, with the reason `rex: no server`
- **THEN** the second iteration records the detail line `⚠ cannot reconcile linear:DOT-9:implement:1 on studio: rex: no server · it keeps its slot`, and the first and the third record none about it

#### Scenario: Run lock held between two failures

- **WHEN** `studio` fails to settle an attempt in one iteration, answers the next while another run there holds its run lock, and fails again in the one after
- **THEN** that third iteration records the detail line

### Requirement: What gets no detail line

A session that waits for the person and a task that already carried `triage-me` SHALL produce no line.

#### Scenario: Session waiting for the person

- **WHEN** an iteration observes a session that needs a person
- **THEN** no detail line is recorded for it

### Requirement: An iteration's lines are recorded together

The summary line of an iteration and its detail lines SHALL be recorded in one write, the summary line first. A step line SHALL be recorded in its own write, as its step starts, before that iteration's summary line.

#### Scenario: Recorded together

- **WHEN** an iteration has a summary line and three detail lines
- **THEN** a wait for notices that ends because of this iteration prints all four lines

#### Scenario: Step lines before the summary

- **WHEN** the first iteration of a loop runs `reconcile` and `capacity`, and waits at `capacity`
- **THEN** the notices hold the start line, the `reconcile` step line, the `capacity` step line and then the summary line, and a wait for notices that starts after the `reconcile` step line prints the `capacity` step line before the summary line is recorded

### Requirement: Stop line

When the loop stops, it SHALL record one line `<time> ■ loop stopped: <reason>`, with no next iteration's time.

#### Scenario: Stopped by the person

- **WHEN** the loop receives a stop request at 11:02
- **THEN** the last line of its notices is `11:02 ■ loop stopped:` followed by the reason

### Requirement: Notice symbols

Each line SHALL start, after its time when it has one, with the symbol of its kind: `▶` a launch, `⏸` nothing to launch, `✖` not evaluable, `✔` an attempt finalised or a Beads pull working again, `⚠` something that needs the person, `■` the loop stopped, `↻` an update check the person need not act on, `⏭` the tasks that carry `no-loop`, `⌂` the host inventory, a host in it, one that stops answering or answers again. A stage named in a launch SHALL be preceded by the emoji that stage declares.

#### Scenario: One symbol per kind

- **WHEN** an iteration retains an attempt and tells a stuck task
- **THEN** both detail lines start with `⚠`

#### Scenario: Update lines

- **WHEN** an update check records a restart line, and a later one fails
- **THEN** the restart line starts with `↻` after its time, and the failure's detail line starts with `⚠`

#### Scenario: No-loop line

- **WHEN** the first iteration of a loop names the tasks that carry `no-loop`
- **THEN** its detail line starts with `⏭`

#### Scenario: Inventory lines

- **WHEN** an inventory finds one host in and one out
- **THEN** its line and the in host's detail line start with `⌂`, and the out host's detail line starts with `⚠`

#### Scenario: Host that stops answering and answers again

- **WHEN** a host with open dispatched attempts stops answering in one iteration and answers again in a later one
- **THEN** both detail lines start with `⌂`

#### Scenario: Beads pull that fails and then works

- **WHEN** the Beads pull fails in one iteration and works in the next
- **THEN** the first one's detail line starts with `⚠` and the second one's with `✔`

### Requirement: No control sequences in the lines

Notice lines SHALL carry no colour or other terminal control sequence.

#### Scenario: No control sequences

- **WHEN** any notice is recorded
- **THEN** it holds no escape character

### Requirement: Notice times

Every time in a notice SHALL be the hour and minute in the time zone and the locale of the user who runs the loop, in that locale's short time format. The time of a summary line SHALL be when the iteration ended, and its next time SHALL be when the following iteration is due. The time of the start line SHALL be when the loop started, and the time of a step line when its step started.

#### Scenario: Spanish locale in Madrid

- **WHEN** the loop runs with locale `es-ES` and time zone `Europe/Madrid`, and an iteration ends at 09:40 UTC in winter
- **THEN** its summary line starts with `10:40`

#### Scenario: Twelve-hour locale

- **WHEN** the loop runs with locale `en-US` and the same iteration ends at 15:40 local time
- **THEN** its summary line starts with `3:40 PM`

#### Scenario: Interval changed

- **WHEN** the configured interval is 5 minutes and an iteration ends at 10:40
- **THEN** its summary line ends with `next 10:45`

#### Scenario: Step line time

- **WHEN** the loop runs with locale `es-ES` and time zone `Europe/Madrid`, and the `select` step of its first iteration starts at 09:41 UTC in winter
- **THEN** its step line starts with `10:41 ⋯ select`

### Requirement: Update check before the loop starts

Before the questions, `/autonomous:loop --apply` SHALL execute the step runner with `--update-check --apply` once, show its outcome line, and start the loop's process from the directory it printed after `root:`. The questions and the waits for notices SHALL run from the session's own copy. When the mode does not finish within the command's time limit, the command SHALL say so and start the loop from the session's own copy, protected by the loop's own hold check.

#### Scenario: Release published before the start

- **WHEN** the session runs 2.7.0, 2.8.0 is released, and the user runs `/autonomous:loop --apply`
- **THEN** the command shows the line of the install, asks the questions with 2.7.0, and starts the loop's process from the directory of 2.8.0

#### Scenario: Check failed at the start

- **WHEN** the session runs 2.7.0, the user-scope install holds 2.8.0, and `--update-check --apply` reports that the marketplace cannot be refreshed
- **THEN** the command shows that line and starts the loop's process from the directory of 2.8.0

#### Scenario: Dry iteration

- **WHEN** the user runs `/autonomous:loop` without `--apply`
- **THEN** `--update-check` is not executed, and the dry iteration's report shows `update available` when the marketplace offers another version

### Requirement: A hold at the start

When the start's update check carries a hold question, `/autonomous:loop --apply` SHALL ask it before the questions of the tasks marked `triage-me`, verbatim, as a handoff's question is asked. On `Use`, it SHALL run `--update-check --apply --accept-hold <value>` and start from the root it prints. On `Later`, any other answer, or no way to ask, it SHALL end without starting the loop.

#### Scenario: Start after a reboot

- **WHEN** the session loaded 2.8.0, which declares the pending hold `qa-stage`, and the user runs `/autonomous:loop --apply`
- **THEN** the command shows the hold's reason and asks whether to use 2.8.0 before anything else

#### Scenario: Hold accepted at the start

- **WHEN** the user answers `Use 2.8.0`
- **THEN** `qa-stage` is recorded as accepted, the triage questions are asked, and the loop starts from 2.8.0

#### Scenario: Hold left for later at the start

- **WHEN** the user answers `Later`
- **THEN** nothing is recorded, no triage question is asked, and no loop starts

### Requirement: A loop started from a held copy

Before its first iteration, `--loop --apply` SHALL read the holds the copy it runs from declares and compare them with this machine's acceptances, a file read as for an off check. When one is pending, it SHALL print `autonomous <version> waits for you: <reasons>` and `loop not started: run /autonomous:loop --apply to answer its hold` to standard error, run no iteration, write none of the loop's files, and exit with code 3.

#### Scenario: Start after a check that timed out

- **WHEN** the session loaded 2.8.0, which declares the pending hold `qa-stage`, the start's update check does not finish within the command's time limit, and the command starts the loop's process from the session's own copy
- **THEN** the process prints `autonomous 2.8.0 waits for you:` with that hold's reason and `loop not started: run /autonomous:loop --apply to answer its hold`, runs no iteration, and exits with code 3, and the command shows that standard error and ends

### Requirement: Update check between iterations

After an iteration and before its wait, the loop SHALL run an update check with `--apply` when none has run since the loop started, or when `runner.updateCheckMinutes` minutes have passed since the last one. It SHALL never run one during an iteration, and SHALL record the check's lines in the same record as that iteration's lines, after them. A check or an inventory during which a stop is requested SHALL record none of its lines.

#### Scenario: First iteration

- **WHEN** the first iteration of a loop ends
- **THEN** the loop runs an update check before it waits

#### Scenario: Not due

- **WHEN** an iteration ends 30 minutes after the last update check and `runner.updateCheckMinutes` is 60
- **THEN** the loop waits without running an update check

#### Scenario: One record per iteration

- **WHEN** an iteration launches a session and the update check after it finds a new version
- **THEN** a wait for notices receives the iteration's lines and the check's lines together

#### Scenario: Stop during the check

- **WHEN** `/autonomous:loop-stop` signals the loop while its update check installs a new version
- **THEN** the loop records the iteration's lines and its stop line, and no restart line

### Requirement: Host inventory after the update check

When hosts are listed, the loop SHALL make the host inventory after the update check that follows an iteration, and record its lines in the same record as that iteration's lines, after the check's lines.

#### Scenario: Inventory after the check

- **WHEN** two hosts are listed, an iteration ends and the update check after it is due
- **THEN** a wait for notices receives the iteration's lines, the check's lines and the inventory's lines together, in that order

### Requirement: The restart line

When an update check finds an installed version other than the one the loop runs, and no hold, the loop SHALL record `<time> ↻ update <running> → <installed>: restarting the loop · /reload-plugins to load it here` and keep iterating on its own version. It SHALL record that line again only when the installed version changes, or 24 hours after it last recorded it.

#### Scenario: New release

- **WHEN** the loop runs 2.7.0 and its update check at 11:00 installs 2.8.0
- **THEN** the loop records `11:00 ↻ update 2.7.0 → 2.8.0: restarting the loop · /reload-plugins to load it here` and its next iteration runs on 2.7.0

#### Scenario: Next check, same version

- **WHEN** the loop was not restarted and its next update check finds 2.8.0 installed again
- **THEN** no restart line is recorded

#### Scenario: A day without a restart

- **WHEN** the loop still runs 2.7.0 24 hours after it recorded the restart line for 2.8.0
- **THEN** its next update check records the restart line again

#### Scenario: Second release

- **WHEN** the loop still runs 2.7.0 and an update check installs 2.9.0
- **THEN** the loop records the restart line `↻ update 2.7.0 → 2.9.0`

### Requirement: A held update

When the update check reports a pending hold, the loop SHALL record `<time> ⚠ update <running> → <installed> waits for you: <reason> · /autonomous:loop-restart when ready` (or, when the version it runs is the installed one, `<time> ⚠ autonomous <installed> waits for you: <reason> · /autonomous:loop-restart when ready`) instead of the restart line, with the reasons of the pending holds joined by a semicolon, under the same repetition rule, and keep iterating on its own version.

#### Scenario: Release that waits for a person

- **WHEN** the loop runs 2.7.0 and its update check installs 2.8.0, which declares the hold `qa-stage` that nobody accepted
- **THEN** the loop records the `⚠ update 2.7.0 → 2.8.0 waits for you:` line with that hold's reason, records no restart line, and keeps iterating on 2.7.0

#### Scenario: Hold on the version the loop already runs

- **WHEN** the loop runs 2.8.0, which is also the installed version, and its update check finds a pending hold
- **THEN** the loop records `⚠ autonomous 2.8.0 waits for you: <reason> · /autonomous:loop-restart when ready` instead of the `update <running> → <installed>` form

### Requirement: A hold on a skipped or failed check in the loop

When an update check that is skipped or failed carries a pending hold, the loop SHALL record `<time> ⚠ autonomous <version> waits for you: <reasons> · /autonomous:loop-restart when ready`, with the version of the copy at its root, after the check's detail line, under the held update's repetition rule.

#### Scenario: Hold on a failed check

- **WHEN** Claude Code's auto-update installed 2.8.0, which declares the pending hold `qa-stage`, and the loop's update check fails
- **THEN** the loop records the failure's detail line, then `⚠ autonomous 2.8.0 waits for you:` with that hold's reason, and keeps iterating on its own version

### Requirement: Failed update checks in the loop

Every failed update check SHALL be recorded in the iteration log. Only a failure that is the loop's first update check, or that follows a check that did not fail, SHALL record the detail line `⚠ update check failed: <reason>`. The loop SHALL keep iterating on its version.

#### Scenario: Outage across five checks

- **WHEN** five update checks in a row cannot refresh the marketplace
- **THEN** the first records the detail line `⚠ update check failed:` followed by the reason, the other four record none, and all five are in the iteration log

#### Scenario: Failure after a recovery

- **WHEN** a check succeeds after an outage and a later check fails
- **THEN** the later check records the detail line again

### Requirement: A loop that does not run from an installed copy

At its first update check, a loop that does not run from an installed copy SHALL record the detail line `↻ update check skipped: <reason>` once. It SHALL never install a version or record a restart line.

#### Scenario: Loop from a checkout

- **WHEN** the loop is started from a shell with the step runner of a repository checkout
- **THEN** its first update check records `↻ update check skipped: not an installed copy (` followed by the checkout's plugin directory and `)`, and later checks record nothing

### Requirement: Stopping before the loop's files are removed

A loop whose own directory was replaced 13 days ago SHALL stop when its iteration ends, as a stop request does, naming the running version and telling the person to run `/autonomous:loop --apply`. The replacement time SHALL be the mark Claude Code left on the directory, or without it the first update check that found another version, unless a later check found the running version installed. Without the mark the stop line SHALL hedge the date and the removal. No wait SHALL outlast those 13 days.

#### Scenario: Thirteen days without a restart

- **WHEN** Claude Code marked the loop's directory as replaced 13 days ago and nobody restarted the loop
- **THEN** the loop stops after its next iteration, recording `<time> ■ loop stopped: autonomous <running> was replaced 13 days ago and its files are removed tomorrow; run /autonomous:loop --apply`

#### Scenario: No mark on the directory

- **WHEN** the loop's directory carries no replacement mark and the loop's first update check that found another version ran 13 days ago
- **THEN** the loop stops after its next iteration, hedging the date and the removal instead of stating them as fact, recording `<time> ■ loop stopped: autonomous <running> may have been replaced 13 days ago, so its files may be removed soon; run /autonomous:loop --apply`

#### Scenario: The install returns to the running version

- **WHEN** the loop's directory carries no replacement mark, a check found another version 13 days ago, and a later check found the installed version equal to the loop's
- **THEN** the loop keeps iterating

#### Scenario: Update checks turned off

- **WHEN** `runner.updateCheckMinutes` is `0` and Claude Code marked the loop's directory as replaced 13 days ago
- **THEN** the loop stops after its next iteration with the marked stop line

#### Scenario: An interval longer than the time left

- **WHEN** Claude Code marked the loop's directory as replaced 12 days ago and the loop's interval is two days
- **THEN** the iteration's summary line names the moment 13 days after the mark as its next time, the loop's wait ends then, and the loop stops after that iteration with the marked stop line

### Requirement: Recorded loop arguments

When the loop takes its lock, it SHALL record in the state directory the arguments it was started with and the plugin directory of the copy it runs from, replacing those of an earlier loop.

#### Scenario: Arguments of the live loop

- **WHEN** the loop is started with `--loop --apply --parallel 3`
- **THEN** the state directory records `--apply --parallel 3` as the arguments of the live loop, and the directory of the copy it runs from

### Requirement: Restart when no loop is alive

When no loop is alive, `--restart-loop` SHALL print `loop stopped: not running` and then `start one with /autonomous:loop --apply`, exit with code 2, without installing, signalling or starting anything.

#### Scenario: Nothing to restart

- **WHEN** `--restart-loop` is invoked and the state directory has no live loop
- **THEN** it prints `loop stopped: not running` and `start one with /autonomous:loop --apply`, exits with code 2, and runs no update check

### Requirement: Restart arguments

A restart SHALL use the arguments the live loop recorded, with each flag given to `--restart-loop` replacing that flag's recorded value. A restarted loop SHALL always run with `--apply`.

#### Scenario: Recorded arguments

- **WHEN** the live loop recorded `--apply --parallel 3` and `--restart-loop` is invoked with no flag
- **THEN** the loop starts again with `--loop --apply --parallel 3`

#### Scenario: A flag replaced

- **WHEN** the live loop recorded `--apply --parallel 3` and `--restart-loop --parallel 1` is invoked
- **THEN** the loop starts again with `--loop --apply --parallel 1`

### Requirement: A restart that meets a hold

When its update check reports a pending hold, whatever its outcome, `--restart-loop` SHALL print the held update's line and `loop restart: waiting for you; nothing stopped`, and exit with code 2, without signalling the loop. A check that is off, skipped or failed and carries a pending hold SHALL first print `autonomous <version> waits for you: <reasons>`, then its own line.

#### Scenario: Hold not accepted

- **WHEN** `--restart-loop` runs and the installed 2.8.0 declares the pending hold `qa-stage`
- **THEN** it prints the held line and `loop restart: waiting for you; nothing stopped`, exits with code 2, and the loop keeps running

#### Scenario: Hold while an iteration holds the run lock

- **WHEN** `--restart-loop` runs from the installed 2.7.0, which declares the pending hold `qa-stage`, while the loop's iteration holds the run lock
- **THEN** its check is skipped and still reports `qa-stage`, it prints `autonomous 2.7.0 waits for you:` with that hold's reason, then the skipped line and `loop restart: waiting for you; nothing stopped`, exits with code 2, and sends no signal

### Requirement: Restarting the loop

`--restart-loop` SHALL run an update check with `--apply` and print its outcome line, then send the live loop one termination signal, never a second, and wait for it to end until 9 minutes after the restart began, the update check's time included. When the loop does not end within that time, it SHALL print `loop restart: the loop did not stop within 9 minutes; nothing started` and exit with code 1.

#### Scenario: Loop waiting between iterations

- **WHEN** `--restart-loop` is invoked while the loop waits between two iterations
- **THEN** the loop records its stop line and ends, and the restart goes on to its start line

#### Scenario: Iteration in progress

- **WHEN** `--restart-loop` is invoked during an iteration that launches a session
- **THEN** the launch completes, the loop ends after that iteration, and the restart sends no second signal

#### Scenario: Loop that does not end

- **WHEN** the loop is still alive 9 minutes after `--restart-loop` began
- **THEN** `--restart-loop` prints `loop restart: the loop did not stop within 9 minutes; nothing started` and exits with code 1

### Requirement: The restart's start line

Once the loop has ended, `--restart-loop` SHALL print `start: <command>`, the command line that runs the step runner with `--loop` and the restart arguments from the installed copy's directory, or from the copy the next requirement names when the check read no installed version, and exit with code 0. It SHALL start nothing itself.

#### Scenario: Restart on a new version

- **WHEN** `--restart-loop` runs from 2.7.0, installs 2.8.0 and the loop ends
- **THEN** it prints `start:` and a command that runs the step runner of 2.8.0 with `--loop` and the restart arguments, and exits with code 0

### Requirement: A restart whose check read no installed version

When the check that gives the start line is off, skipped, or failed before it read the install, `--restart-loop` SHALL start the loop again on its previous version: it SHALL print the start line of the directory the loop recorded, or of its own directory when none is recorded, and exit with code 0. When that copy declares a pending hold, it SHALL print `loop restart: waiting for you; the loop stopped and nothing started` instead of a start line and exit with code 2.

#### Scenario: Restart with checks off

- **WHEN** `runner.updateCheckMinutes` is 0, the loop recorded that it runs from 2.8.0, and `--restart-loop` runs from 2.7.0 and the loop ends
- **THEN** it prints `update check off`, `loop stopped` and `start:` with a command that runs the step runner of 2.8.0, and exits with code 0

### Requirement: A restart after an iteration

When its first update check did not run because the run lock was held, `--restart-loop` SHALL run the update check with `--apply` again once the loop has ended, print its outcome line and take the start line's directory from that check.

#### Scenario: Restart during an iteration

- **WHEN** `--restart-loop` runs from 2.7.0 while the loop's iteration holds the run lock, 2.8.0 is installed, and the loop ends
- **THEN** its first check is skipped, it checks again once the loop has ended, and it prints `start:` and a command that runs the step runner of 2.8.0

### Requirement: No time left for the check after an iteration

`--restart-loop` SHALL run its check after an iteration only when at least 8 minutes remain of the 9 minutes after the restart began, the longest an update check with `--apply` takes. Otherwise it SHALL print `loop restart: no time left to check again; starting the previous version` and start the loop again on its previous version as for a hold found after an iteration.

#### Scenario: Iteration that ends late in the restart

- **WHEN** `--restart-loop` ran its first check while the run lock was held, the loop recorded that it runs from 2.7.0, and the loop ends less than 8 minutes before 9 minutes after the restart began
- **THEN** it runs no second check, prints `loop restart: no time left to check again; starting the previous version` and `start:` with a command that runs the step runner of 2.7.0, and exits with code 0

### Requirement: A hold found after an iteration

When the check `--restart-loop` runs once the loop has ended reports a pending hold, it SHALL start the loop again on its previous version: it SHALL print the start line of the directory the loop recorded, or of its own directory when none is recorded, and exit with code 0. When that copy declares a pending hold too, it SHALL print `loop restart: waiting for you; the loop stopped and nothing started` instead of a start line and exit with code 2.

#### Scenario: Hold found after an iteration

- **WHEN** `--restart-loop` ran its first check while the run lock was held, the loop recorded that it runs from 2.7.0, and its check once the loop has ended reports a pending hold of 2.8.0
- **THEN** it prints the held line and `start:` with a command that runs the step runner of 2.7.0, and exits with code 0

#### Scenario: Hold found after an iteration on the previous copy too

- **WHEN** `--restart-loop` ran its first check while the run lock was held, its check once the loop has ended reports a pending hold, and the copy the loop recorded declares a pending hold too
- **THEN** it prints the held line and `loop restart: waiting for you; the loop stopped and nothing started`, prints no start line, and exits with code 2

### Requirement: The restart command

The plugin SHALL expose `/autonomous:loop-restart`, taking the flags of `--restart-loop`, `--no-handoff` and `--next <m>`. After the hold at a restart, it SHALL execute the step runner once with `--restart-loop` and the other flags, and show its output except the start line. On any exit code other than 0 it SHALL end there, or with `--next <m>` keep relaying the loop. Otherwise it SHALL start the start line's command in the background and relay its notices as `/autonomous:loop --apply` does.

#### Scenario: Restart by the person

- **WHEN** the user runs `/autonomous:loop-restart` while a loop is alive and two tasks are marked `triage-me`
- **THEN** the command stops the loop, asks the two questions, then starts the loop again in the background and relays its notices

#### Scenario: Unattended restart

- **WHEN** `/autonomous:loop-restart --no-handoff` is run while a loop is alive
- **THEN** the command asks nothing, starts the loop again in the background and relays its notices

#### Scenario: No loop to restart

- **WHEN** the user runs `/autonomous:loop-restart` and no loop is alive
- **THEN** after the update check of the first step (its line, and its hold question when one is pending), the session shows `loop stopped: not running`, then `start one with /autonomous:loop --apply`, and exit code 2, and no loop starts

### Requirement: A hold at a restart

`/autonomous:loop-restart` SHALL first execute the step runner with `--update-check --apply --json` and show its outcome line. When it carries a hold question and the command was not given `--no-handoff`, it SHALL ask it as `/autonomous:loop --apply` does; on `Use` it SHALL accept the hold and go on. On `Later`, any other answer, no way to ask, or `--no-handoff`, it SHALL end, leaving the loop running, or with `--next <m>` keep relaying it.

#### Scenario: Restart of a held loop

- **WHEN** the loop recorded a held line for 2.8.0 and the user runs `/autonomous:loop-restart` and answers `Use 2.8.0`
- **THEN** the hold is recorded as accepted and the loop restarts on 2.8.0

#### Scenario: Held restart left for later

- **WHEN** the user runs `/autonomous:loop-restart`, the hold question is asked, and the user answers `Later`
- **THEN** nothing is recorded, `--restart-loop` is not run, and the loop keeps running

#### Scenario: Unattended restart meets a hold

- **WHEN** the relay runs `/autonomous:loop-restart --no-handoff --next 7` and the update check carries a hold question
- **THEN** nothing is asked or accepted, `--restart-loop` is not run, the loop keeps running, and the command waits for its notices with `--notices 7`

### Requirement: Relaying a loop a restart left running

`--next <m>` SHALL be the count of notices the relay that runs `/autonomous:loop-restart` has shown. Given it, where the command would end before starting a loop, it SHALL wait for the loop's notices with `--notices <m>` and relay them as `/autonomous:loop --apply` does, accepting no hold and stopping nothing.

#### Scenario: Unattended restart that stops nothing

- **WHEN** the relay runs `/autonomous:loop-restart --no-handoff --next 7` and `--restart-loop` prints `loop restart: waiting for you; nothing stopped` and exits with code 2
- **THEN** the command starts no loop and waits for the live loop's notices with `--notices 7`

#### Scenario: Unattended restart whose loop does not stop

- **WHEN** the relay runs `/autonomous:loop-restart --no-handoff --next 7` and `--restart-loop` prints `loop restart: the loop did not stop within 9 minutes; nothing started` and exits with code 1
- **THEN** the command starts no loop and waits for the loop's notices with `--notices 7`

### Requirement: Questions before a restart

Unless given `--no-handoff`, `/autonomous:loop-restart` SHALL ask the questions of the tasks marked `triage-me` after the loop has ended and before it starts the loop again, as `/autonomous:loop --apply` does before it starts the loop. For a task loop it SHALL ask only that task's questions. With `--no-handoff` it SHALL ask nothing.

#### Scenario: Questions waiting at a restart

- **WHEN** the user runs `/autonomous:loop-restart` and three marked tasks each lack one group
- **THEN** the command asks three questions in one round after the loop has ended, applies the answers, and then starts the loop

#### Scenario: Restart answering a restart line

- **WHEN** the relay runs `/autonomous:loop-restart --no-handoff` and two tasks are marked `triage-me`
- **THEN** no question is asked

#### Scenario: Questions at a task loop's restart

- **WHEN** the user runs `/autonomous:loop-restart --task linear:DOT-120`, that task is marked `triage-me` and two other tasks are marked
- **THEN** the command asks only the question of `linear:DOT-120` after the task loop has ended, and then starts it again

### Requirement: Restart and update check flags

`--restart-loop` SHALL combine only with `--apply`, `--force`, `--json`, `--grills`, `--parallel`, `--interval`, `--session-manager` and `--task`, as the task loop's flags allow. `--update-check` SHALL combine only with `--apply`, `--json` and `--accept-hold`, and `--accept-hold` SHALL require `--update-check` and `--apply`. A broken combination SHALL be a usage error with exit code 1.

#### Scenario: Restart with a supplied task

- **WHEN** the step runner is invoked with `--restart-loop --task linear:DOT-120`
- **THEN** the flags are accepted and only the task loop of `linear:DOT-120` is restarted

#### Scenario: Update check with a loop flag

- **WHEN** the step runner is invoked with `--update-check --parallel 2`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Restart keeps the recorded session manager

- **WHEN** the loop recorded `--apply --session-manager aoe` and `--restart-loop` is invoked without `--session-manager`
- **THEN** the loop starts again with `--session-manager aoe`

#### Scenario: Update check with a session manager

- **WHEN** the step runner is invoked with `--update-check --session-manager rex`
- **THEN** it prints a usage message and exits with code 1

### Requirement: The relay answers a restart line

While it relays notices, `/autonomous:loop --apply` and `/autonomous:loop-restart` SHALL, after showing a batch that holds a restart line, run `/autonomous:loop-restart --no-handoff --next <m>` once, with the count that batch printed and, when they relay a task loop, `--task <source>:<id>`, instead of waiting again. A held update's line SHALL NOT start a restart.

#### Scenario: Restart line relayed

- **WHEN** the wait prints `11:00 ↻ update 2.7.0 → 2.8.0: restarting the loop · /reload-plugins to load it here` and `next: 7`
- **THEN** the agent shows that line, does not wait again with `--notices 7`, and runs `/autonomous:loop-restart --no-handoff --next 7`

#### Scenario: Held update relayed

- **WHEN** the wait prints a `⚠ update 2.7.0 → 2.8.0 waits for you:` line and `next: 7`
- **THEN** the agent shows that line and waits again with `--notices 7`

#### Scenario: Restart line of a task loop

- **WHEN** the agent relays the task loop of `linear:DOT-120` and the wait prints a restart line and `next: 7`
- **THEN** the agent shows that line and runs `/autonomous:loop-restart --no-handoff --next 7 --task linear:DOT-120`

### Requirement: A new version that does not start

When the loop's process that `/autonomous:loop` or `/autonomous:loop-restart` started exits at once with code 1 or 3, the command SHALL show its standard error in a code block and end, without starting another version.

#### Scenario: New version fails at its start

- **WHEN** a restart starts the loop's process of 2.8.0 and it exits at once with code 1
- **THEN** the command shows its standard error and ends, and no loop is alive

### Requirement: No-loop tasks are named once per loop

The first iteration of a loop whose select step read the tasks of every enabled source SHALL record the no-loop line after its other detail lines: `⏭ no-loop <n>: <names>`, naming the open tasks of every scope that carry `no-loop`, the first five in the order of the report and `…` after them when there are more. No later iteration of that loop SHALL record it, and a new loop SHALL record it again. With no such task, no line SHALL be recorded.

#### Scenario: First iteration

- **WHEN** the first iteration's selection finds `linear:DOT-142` and `beads:X-3` carrying `no-loop`
- **THEN** a detail line says `⏭ no-loop 2: linear:DOT-142, beads:X-3`

#### Scenario: Later iteration

- **WHEN** the next iteration of the same loop finds the same two tasks carrying `no-loop`
- **THEN** no detail line names them

#### Scenario: First selection in a later iteration

- **WHEN** the first iteration waits at `capacity` and the second iteration's selection finds `linear:DOT-142` carrying `no-loop`
- **THEN** the second iteration records `⏭ no-loop 1: linear:DOT-142`

#### Scenario: Selection not evaluable in the first iteration

- **WHEN** the first iteration's select step cannot read the tasks, and the second iteration's reads them and finds `linear:DOT-142` carrying `no-loop`
- **THEN** the second iteration records `⏭ no-loop 1: linear:DOT-142`

#### Scenario: Other scope

- **WHEN** the machine scope is `personal` and the first iteration's select step finds a `work` task carrying `no-loop`
- **THEN** the no-loop line names it

#### Scenario: Many tasks that carry no-loop

- **WHEN** the first iteration's selection finds eight tasks carrying `no-loop`
- **THEN** the detail line says `⏭ no-loop 8:`, names five of them and ends with `…`

#### Scenario: No task carries no-loop

- **WHEN** the first iteration's selection finds no task carrying `no-loop`
- **THEN** no no-loop line is recorded in that loop

#### Scenario: New loop with no-loop tasks

- **WHEN** the loop is stopped and started again, and `linear:DOT-142` still carries `no-loop`
- **THEN** the first iteration of the new loop whose selection runs names it again

#### Scenario: Not counted as needing the person

- **WHEN** an iteration's selection excludes three tasks as no-loop and finds no stuck task
- **THEN** its summary line carries no `need you` count

#### Scenario: Beads left out of the first iteration

- **WHEN** the Beads pull fails in the first iteration and works in the second, and `linear:DOT-142` and `beads:X-3` carry `no-loop`
- **THEN** the first iteration records no no-loop line, and the second records `⏭ no-loop 2:` with both tasks

### Requirement: Full slots in the summary line

When an iteration's `select` waits and has excluded at least one task as no free slot, what happened in its summary line SHALL be `⏸ nothing to launch: slots full:`, then each full kind as `<kind> <occupied>/<limit>`, in the order grill, work, merge, separated by commas, then `· <n> wait for a slot`, where `<n>` counts the tasks excluded as no free slot. A `select` that waits with no task excluded as no free slot SHALL keep the line of a step that waited.

#### Scenario: Work and grill slots full

- **WHEN** an iteration that ends at 10:40 finds 1 of 1 grill slots, 2 of 2 work slots and 0 of 2 merge slots occupied, its `select` waits having excluded 242 tasks as no free slot and 368 as classification, no stuck task is of an accepted scope, and the interval is 10 minutes
- **THEN** its summary line is `10:40 ⏸ nothing to launch: slots full: grill 1/1, work 2/2 · 242 wait for a slot · next 10:50`

#### Scenario: Stuck tasks as well

- **WHEN** the same iteration's selection also excluded 3 stuck tasks of an accepted scope
- **THEN** its summary line is `10:40 ⏸ nothing to launch: slots full: grill 1/1, work 2/2 · 242 wait for a slot · 3 need you · next 10:50`

#### Scenario: No task held back by a slot

- **WHEN** an iteration's `select` waits having excluded 368 tasks as classification and none as no free slot
- **THEN** its summary line carries `⏸ nothing to launch: select: 368 classification`

### Requirement: Start line

Once the loop holds its lock and has emptied its notices, and before the first step of its first iteration runs, it SHALL record one line `<time> ▷ loop started · first iteration running`, or, when hosts are listed, `<time> ▷ loop started · host inventory running`, since the inventory runs before the first iteration. A loop that does not start SHALL record no start line.

#### Scenario: First notice

- **WHEN** `/autonomous:loop --apply` starts the loop at 10:37
- **THEN** the first line of its notices is `10:37 ▷ loop started · first iteration running`, recorded before the `reconcile` step of the first iteration runs

#### Scenario: Another loop alive

- **WHEN** the loop's process exits at once because another loop holds the loop lock
- **THEN** it records no start line, and the live loop's notices are unchanged

#### Scenario: Hosts listed

- **WHEN** `/autonomous:loop --apply` starts at 10:37 a loop with one host listed
- **THEN** the first line of its notices is `10:37 ▷ loop started · host inventory running`, and the inventory's lines follow it before the `reconcile` step line

### Requirement: Step lines in the notices

In the first iteration of the loop's process, the loop SHALL record a step line `<time> ⋯ <step>` in its notices as each step that runs starts, in step order. Later iterations of the same process SHALL record no step line in the notices. A restarted loop is a new process, so its first iteration records step lines again.

#### Scenario: First iteration that launches

- **WHEN** the first iteration of a loop with Beads not enabled runs every step and launches a session
- **THEN** after the start line its notices hold, in order, the step lines of `reconcile`, `capacity`, `quota-gate`, `select`, `launch` and `label-triage`, then the summary line

#### Scenario: Only the steps that run

- **WHEN** the first iteration of a loop waits at `quota-gate`
- **THEN** its notices hold the step lines of `reconcile`, `capacity` and `quota-gate` and no other step line

#### Scenario: Later iteration

- **WHEN** the second iteration of the same loop process runs
- **THEN** its notices gain its summary and detail lines and no step line

#### Scenario: After a restart

- **WHEN** `/autonomous:loop-restart` starts the loop again
- **THEN** the new loop's notices start with its start line, followed by the step lines of its first iteration

#### Scenario: First iteration finds the run lock held

- **WHEN** the first iteration of a loop finds the run lock held by another process until its wait runs out, so no step runs
- **THEN** its notices hold the start line, its waiting line and its summary line and no step line, and the second iteration records no step line

#### Scenario: First iteration with nothing to launch

- **WHEN** the first iteration of a loop with Beads not enabled waits at `select`
- **THEN** its notices hold the step lines of `reconcile`, `capacity`, `quota-gate`, `select` and `label-triage`, in that order, and none of `launch`

#### Scenario: First iteration with hosts listed

- **WHEN** the first iteration of a loop with hosts listed launches a session
- **THEN** its notices hold the step line of `dispatch` between those of `select` and `launch`

#### Scenario: First iteration with Beads enabled

- **WHEN** the first iteration of a loop with Beads enabled launches a session
- **THEN** its notices hold the step line of `beads-pull` between those of `quota-gate` and `select`

### Requirement: Facts on the step lines

The `reconcile` step line SHALL end with `· <n> open attempts` (`· 1 open attempt` for one), counting the attempts that hold their task when the step starts, the open dispatched attempts included. The `launch` step line SHALL add the emoji of the stage selection chose, that stage, and the task as `<source>:<id>`, followed by `on <label>` when dispatch chose another host. Every other step line SHALL name only its step.

#### Scenario: Reconcile

- **WHEN** the `reconcile` step starts at 10:37 with three started attempts, one retained attempt and two completed ones in the state directory
- **THEN** its step line is `10:37 ⋯ reconcile · 4 open attempts`

#### Scenario: Launch

- **WHEN** `select` chose `linear:DOT-227` for `grill-me` and the `launch` step starts at 10:43
- **THEN** its step line is `10:43 ⋯ launch`, the emoji the `grill-me` stage declares, and `grill-me linear:DOT-227`

#### Scenario: Other steps

- **WHEN** the `label-triage` step starts at 10:38
- **THEN** its step line is `10:38 ⋯ label-triage`

#### Scenario: Launch on another host

- **WHEN** dispatch sent `linear:DOT-227` for `grill-me` to `studio` and the `launch` step starts at 10:43
- **THEN** its step line is `10:43 ⋯ launch`, the emoji the `grill-me` stage declares, and `grill-me linear:DOT-227 on studio`

### Requirement: The loop's standard output

The loop SHALL write to its standard output every notice as it records it, and a step line as each step of every iteration starts, in the same form as in the notices, each line once. It SHALL write no full iteration report there.

#### Scenario: Later iteration on the console

- **WHEN** the third iteration of a loop runs `reconcile`, `capacity` and `quota-gate` and waits at `quota-gate`
- **THEN** the loop's standard output gains those three step lines as each step starts, then the iteration's summary line, while its notices gain only the summary line

#### Scenario: First iteration on the console

- **WHEN** the first iteration of a loop records the step line of `reconcile` in its notices
- **THEN** the loop's standard output gains that line once

### Requirement: Step log lines

For every step of every iteration the loop SHALL append to its log, as they happen, a line when the step starts and a line when it ends, each starting with the time in UTC to the second. The end line SHALL give the step's outcome, or `error` when the step threw, and its duration. With `--json` each line SHALL be one JSON object with the same facts.

#### Scenario: Step that advances

- **WHEN** `reconcile` starts at 09:37:05 UTC, with 4 open attempts, and advances 7.4 seconds later, with the loop run without `--json`
- **THEN** the log gains `2026-12-12T09:37:05Z ⋯ reconcile started · 4 open attempts` when the step starts, and `2026-12-12T09:37:12Z ⋯ reconcile ended: advance in 7.4s` when it ends

#### Scenario: Every iteration

- **WHEN** the second iteration of a loop runs four steps
- **THEN** the log gains a start and an end line for each of them before that iteration's report, though the notices gain no step line

#### Scenario: Start of the loop

- **WHEN** the loop starts at 09:37:01 UTC, without `--json`
- **THEN** the log gains `2026-12-12T09:37:01Z ▷ loop started` before any step line

### Requirement: Start and step symbols

The start line SHALL start, after its time, with `▷`, and a step line with `⋯`. The stage named in a `launch` step line SHALL be preceded by the emoji that stage declares. Like every notice, these lines SHALL carry no colour or other terminal control sequence.

#### Scenario: Start and step lines

- **WHEN** a loop starts and its first iteration runs `reconcile`
- **THEN** the start line starts with `▷` after its time, the step line starts with `⋯` after its time, and neither holds an escape character

### Requirement: The dry iteration's relay

`/autonomous:loop` without `--apply` SHALL show the dry iteration's report as the requirement The relay of `autonomous-run` says: the runner's output as-is in one code block, the exit-code line after it, and at most one short sentence outside them. The relay of notices with `--apply` keeps its own rules.

#### Scenario: Dry iteration relayed

- **WHEN** `/autonomous:loop` runs without `--apply` and the dry iteration exits with code 2
- **THEN** the reply holds the report as-is in a code block, then a line that gives exit code 2, and at most one short sentence besides

#### Scenario: Notices unchanged

- **WHEN** `/autonomous:loop --apply` relays a batch of notices
- **THEN** the batch is shown with no text of the command's own, as before

### Requirement: Scope counts in the summary line

When the iteration's selection excluded tasks as scope not accepted on this machine, the summary line SHALL carry `· <n> scope not accepted`, and when it set candidates aside as lower scope tier, `· <n> lower scope tier`, in that order, before `need you`. A count of 0 SHALL be left out. These counts SHALL NOT raise a `⚠` notice or a detail line, and SHALL NOT count among the tasks that need the person.

#### Scenario: Work tasks on a personal machine

- **WHEN** an iteration on a `personal` machine launches a session and its selection excluded 12 tasks as scope not accepted on this machine
- **THEN** the summary line carries `· 12 scope not accepted` and no detail line names them

#### Scenario: Personal task behind a work task

- **WHEN** an iteration on a `work` machine launches a `work` task and its selection set 2 candidates aside as lower scope tier
- **THEN** the summary line carries `· 2 lower scope tier`

#### Scenario: Nothing excluded for scope

- **WHEN** an iteration's selection excluded no task for its scope and set none aside as lower scope tier
- **THEN** the summary line carries neither count

### Requirement: The waiting line

When an iteration of the loop has waited one minute for the run lock, the loop SHALL record one line `<time> ⋯ busy: run lock held by <holder> since <time> · waiting until <time>`, in its own write. The holder SHALL be the one at that moment, the first time when the line is recorded, the second when that holder took the lock, and the third when the wait runs out. An iteration SHALL record at most one waiting line, and a shorter wait SHALL record none.

#### Scenario: Wait of over one minute

- **WHEN** an iteration of the task loop of `linear:DOT-120` starts to wait at 16:06 for the lock that the loop took at 16:05, and gets it at 16:10
- **THEN** its notices gain `16:07 ⋯ busy: run lock held by the loop since 16:05 · waiting until 16:11` at 16:07, no other line about the wait, and then the lines of the iteration

#### Scenario: Short wait

- **WHEN** an iteration gets the run lock after 40 seconds
- **THEN** its notices gain no line about the wait

#### Scenario: Holder changes

- **WHEN** the lock passes from the loop to the task loop of `linear:DOT-98` after an iteration's waiting line was recorded, and the iteration goes on waiting
- **THEN** no second waiting line is recorded

#### Scenario: Holder without a name

- **WHEN** the lock names no holder, only the process id 1234
- **THEN** the waiting line says `held by another run (pid 1234)`

#### Scenario: Waiting line in the log

- **WHEN** an iteration records a waiting line
- **THEN** the loop's log gains the same facts with the time in UTC, as one JSON object with `--json`

### Requirement: A stop during the wait for the run lock

A stop request SHALL end an iteration's wait for the run lock at once. The loop SHALL then run no step, record its stop line and no summary line for that iteration, release its loop lock and exit with code 0. This SHALL hold for a task loop too.

#### Scenario: Stopped while waiting

- **WHEN** `--stop-loop` is invoked while the loop has waited two minutes for the run lock
- **THEN** the loop's last notice is its stop line, no summary line follows the waiting line, and the command prints `loop stopped`

#### Scenario: Stopped after the lock is taken

- **WHEN** the stop request arrives just after the waiting iteration got the run lock
- **THEN** the iteration ends as usual before the loop stops

### Requirement: Detail lines about the Beads pull

After its other detail lines, an iteration SHALL record one line when the Beads pull starts to fail, with the reason, and one when it no longer fails, none in between. When a conflict is unresolved, the line SHALL say that it lasts until a person resolves it; a conflict that follows another failure SHALL be told once more. An iteration without a `beads-pull` step SHALL record no such line and change nothing about the next one.

#### Scenario: Three failures in a row

- **WHEN** the Beads pull fails in three iterations in a row because the remote cannot be reached, and works in the fourth
- **THEN** the first records a detail line that starts with `⚠ Beads: the pull failed:`, the second and the third none about it, and the fourth one that starts with `✔ Beads:`

#### Scenario: Conflict

- **WHEN** the Beads pull leaves an unresolved conflict in one iteration, and the next one finds it still unresolved
- **THEN** the first records a detail line that starts with `⚠ Beads: a conflict is unresolved:` and says that no Beads task is launched until a person resolves it, and the second records none about it

#### Scenario: Conflict after a failed pull

- **WHEN** the Beads pull fails in one iteration because the remote cannot be reached, and leaves an unresolved conflict in the next two
- **THEN** the first and the second record one `⚠ Beads:` line each, and the third none

#### Scenario: Conflict after a check that cannot run

- **WHEN** the Beads pull works but the check for conflicts cannot run in one iteration, and the next one finds an unresolved conflict
- **THEN** the first records a detail line that starts with `⚠ Beads: the pull failed:`, and the second one that starts with `⚠ Beads: a conflict is unresolved:`

#### Scenario: Iteration that does not reach the pull

- **WHEN** the Beads pull fails in one iteration, the next waits at `quota-gate`, and the pull fails again in the one after
- **THEN** only the first records a detail line about the pull

#### Scenario: New loop while the pull still fails

- **WHEN** the loop is stopped and started again while the Beads pull still fails
- **THEN** the first iteration of the new loop that reaches the pull records its `⚠` line again
