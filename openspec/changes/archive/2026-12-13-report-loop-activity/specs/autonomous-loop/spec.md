## MODIFIED Requirements

### Requirement: Iteration log

The loop SHALL append the report of every iteration to a log in the state directory, with the iteration's start time, in the form `--json` selects. The log SHALL be the only place where a full iteration report is written. The log SHALL also hold the start line and the step start and end lines that the requirement "Step log lines" describes.

#### Scenario: Iteration recorded

- **WHEN** an iteration ends in `wait` because every slot kind is full
- **THEN** the log gains that iteration's step start and end lines as each step runs, then that iteration's report, and the loop's standard output gains that iteration's step lines and summary line but not its report

### Requirement: The command relays only notices

`/autonomous:loop --apply` SHALL start the loop in the background, wait for notices in the background, show each notice verbatim, the start line and the step lines included, and wait again from the new count. Once the loop has started it SHALL NOT read the iteration log or add any text of its own, and SHALL stop waiting after a stop notice. The update check and the rounds of questions before the loop starts, and the restart that answers a restart line, are the only other things the command does.

#### Scenario: Quiet day

- **WHEN** the loop runs for a day and no iteration launches, finalises, retains, marks or tells anything
- **THEN** the agent that started it receives the start line, the step lines of the first iteration, one summary line per iteration and nothing else

#### Scenario: Notice relayed

- **WHEN** the wait prints the detail line `✔ linear:DOT-98 grill-me → proposal`, indented by two spaces, and `next: 4`
- **THEN** the agent shows that line, with its indentation, and waits again with `--notices 4`

#### Scenario: Restart after a release

- **WHEN** the wait prints a restart line
- **THEN** the agent shows it and runs `/autonomous:loop-restart --no-handoff` instead of waiting again

#### Scenario: Start and step lines relayed

- **WHEN** the wait prints `10:37 ▷ loop started · first iteration running` and `next: 1`, and the next wait prints `10:37 ⋯ reconcile · 4 open attempts` and `next: 2`
- **THEN** the agent shows each line verbatim, adds no text of its own, and waits again with `--notices 1`, then `--notices 2`

### Requirement: An iteration's lines are recorded together

The summary line of an iteration and its detail lines SHALL be recorded in one write, the summary line first. A step line SHALL be recorded in its own write, as its step starts, before that iteration's summary line.

#### Scenario: Recorded together

- **WHEN** an iteration has a summary line and three detail lines
- **THEN** a wait for notices that ends because of this iteration prints all four lines

#### Scenario: Step lines before the summary

- **WHEN** the first iteration of a loop runs `reconcile` and `capacity`, and waits at `capacity`
- **THEN** the notices hold the start line, the `reconcile` step line, the `capacity` step line and then the summary line, and a wait for notices that starts after the `reconcile` step line prints the `capacity` step line before the summary line is recorded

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

## ADDED Requirements

### Requirement: Start line

Once the loop holds its lock and has emptied its notices, and before the first step of its first iteration runs, it SHALL record one line `<time> ▷ loop started · first iteration running`. A loop that does not start SHALL record no start line.

#### Scenario: First notice

- **WHEN** `/autonomous:loop --apply` starts the loop at 10:37
- **THEN** the first line of its notices is `10:37 ▷ loop started · first iteration running`, recorded before the `reconcile` step of the first iteration runs

#### Scenario: Another loop alive

- **WHEN** the loop's process exits at once because another loop holds the loop lock
- **THEN** it records no start line, and the live loop's notices are unchanged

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

- **WHEN** the first iteration of a loop finds the run lock held by another process, so no step runs
- **THEN** its notices hold the start line and its summary line, and the second iteration records no step line

### Requirement: Facts on the step lines

The `reconcile` step line SHALL end with `· <n> open attempts` (`· 1 open attempt` for one), counting the attempts that hold their task when the step starts. The `launch` step line SHALL add the emoji of the stage selection chose, that stage, and the task as `<source>:<id>`. Every other step line SHALL name only its step.

#### Scenario: Reconcile

- **WHEN** the `reconcile` step starts at 10:37 with three started attempts, one retained attempt and two completed ones in the state directory
- **THEN** its step line is `10:37 ⋯ reconcile · 4 open attempts`

#### Scenario: Launch

- **WHEN** `select` chose `linear:DOT-227` for `grill-me` and the `launch` step starts at 10:43
- **THEN** its step line is `10:43 ⋯ launch`, the emoji the `grill-me` stage declares, and `grill-me linear:DOT-227`

#### Scenario: Other steps

- **WHEN** the `label-triage` step starts at 10:38
- **THEN** its step line is `10:38 ⋯ label-triage`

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
