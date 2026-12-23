# Spec Delta

## MODIFIED Requirements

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

### Requirement: Iteration log

The loop SHALL append the report of every iteration, unless a stop ended its wait for the run lock, to a log in the state directory, with the iteration's start time, in the form `--json` selects. The log SHALL be the only place where a full iteration report is written. The log SHALL also hold the start line and the step start and end lines that the requirement "Step log lines" describes.

#### Scenario: Iteration recorded

- **WHEN** an iteration ends in `wait` because every slot kind is full
- **THEN** the log gains that iteration's step start and end lines as each step runs, then that iteration's report, and the loop's standard output gains that iteration's step lines and summary line but not its report

### Requirement: The command relays only notices

`/autonomous:loop --apply` SHALL start the loop in the background, wait for notices in the background, show each notice verbatim, the start line and the step lines included, and wait again from the new count. Once the loop has started it SHALL NOT read the iteration log or add any text of its own, and SHALL stop waiting after a stop notice. The update check, the rounds of questions and the triage push before the loop starts, and the restart that answers a restart line, are the only other things the command does. The restart runs the triage push after its own rounds of questions, unless it was given `--no-handoff`.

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

#### Scenario: Start and step lines relayed

- **WHEN** the wait prints `10:37 ▷ loop started · first iteration running` and `next: 1`, and the next wait prints `10:37 ⋯ reconcile · 4 open attempts` and `next: 2`
- **THEN** the agent shows each line verbatim, adds no text of its own, and waits again with `--notices 1`, then `--notices 2`

#### Scenario: Triage push before the loop starts

- **WHEN** the user answered triage questions before the loop started
- **THEN** the agent runs the triage push once, before it starts the loop

### Requirement: Iteration summary line

Every iteration SHALL record exactly one summary line, whatever its outcome, unless a stop ended its wait for the run lock, in the form `<time> <symbol> <what happened> · next <time>`. What happened SHALL be the launch, naming the stage and the task; or that slots are full, as the requirement "Full slots in the summary line" says; or that nothing was launched, naming the step that waited and its first reason; or that the iteration was not evaluable, naming the step and its first reason. The loop SHALL record nothing between iterations.

#### Scenario: Launch

- **WHEN** an iteration that ends at 10:40 launches `beads:X-12` for `proposal` and the interval is 10 minutes
- **THEN** its summary line is `10:40 ▶ launched 📝 proposal beads:X-12 · next 10:50`, with the emoji the `proposal` stage declares

#### Scenario: Slots full

- **WHEN** an iteration waits at `capacity` because every slot kind is full
- **THEN** its summary line carries `⏸ nothing to launch: capacity:` and that step's first reason

#### Scenario: Not evaluable

- **WHEN** an iteration finds the run lock still held by another process once its wait has run out
- **THEN** its summary line carries `✖ not evaluable:` and the reason

#### Scenario: Between iterations

- **WHEN** the loop waits out its interval
- **THEN** no line is recorded

### Requirement: Step lines in the notices

In the first iteration of the loop's process, the loop SHALL record a step line `<time> ⋯ <step>` in its notices as each step that runs starts, in step order. Later iterations of the same process SHALL record no step line in the notices. A restarted loop is a new process, so its first iteration records step lines again.

#### Scenario: First iteration that launches

- **WHEN** the first iteration of a loop runs every step and launches a session
- **THEN** after the start line its notices hold, in order, the step lines of `reconcile`, `capacity`, `quota-gate`, `label-triage`, `select` and `launch`, then the summary line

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

## ADDED Requirements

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
