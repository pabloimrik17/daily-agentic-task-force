# Spec Delta

## ADDED Requirements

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

After an iteration and before its wait, the loop SHALL run an update check with `--apply` when none has run since the loop started, or when `runner.updateCheckMinutes` minutes have passed since the last one. It SHALL never run one during an iteration, and SHALL record the check's lines in the same record as that iteration's lines, after them. A check during which a stop is requested SHALL record none of its lines.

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

Unless given `--no-handoff`, `/autonomous:loop-restart` SHALL ask the questions of the tasks marked `triage-me` after the loop has ended and before it starts the loop again, as `/autonomous:loop --apply` does before it starts the loop. With `--no-handoff` it SHALL ask nothing.

#### Scenario: Questions waiting at a restart

- **WHEN** the user runs `/autonomous:loop-restart` and three marked tasks each lack one group
- **THEN** the command asks three questions in one round after the loop has ended, applies the answers, and then starts the loop

#### Scenario: Restart answering a restart line

- **WHEN** the relay runs `/autonomous:loop-restart --no-handoff` and two tasks are marked `triage-me`
- **THEN** no question is asked

### Requirement: Restart and update check flags

`--restart-loop` SHALL combine only with `--apply`, `--force`, `--json`, `--grills`, `--parallel` and `--interval`. `--update-check` SHALL combine only with `--apply`, `--json` and `--accept-hold`, and `--accept-hold` SHALL require `--update-check` and `--apply`. A broken combination SHALL be a usage error with exit code 1.

#### Scenario: Restart with a supplied task

- **WHEN** the step runner is invoked with `--restart-loop --task linear:DOT-120`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Update check with a loop flag

- **WHEN** the step runner is invoked with `--update-check --parallel 2`
- **THEN** it prints a usage message and exits with code 1

### Requirement: The relay answers a restart line

While it relays notices, `/autonomous:loop --apply` and `/autonomous:loop-restart` SHALL, after showing a batch that holds a restart line, run `/autonomous:loop-restart --no-handoff --next <m>` once, with the count that batch printed, instead of waiting again. A held update's line SHALL NOT start a restart.

#### Scenario: Restart line relayed

- **WHEN** the wait prints `11:00 ↻ update 2.7.0 → 2.8.0: restarting the loop · /reload-plugins to load it here` and `next: 7`
- **THEN** the agent shows that line, does not wait again with `--notices 7`, and runs `/autonomous:loop-restart --no-handoff --next 7`

#### Scenario: Held update relayed

- **WHEN** the wait prints a `⚠ update 2.7.0 → 2.8.0 waits for you:` line and `next: 7`
- **THEN** the agent shows that line and waits again with `--notices 7`

### Requirement: A new version that does not start

When the loop's process that `/autonomous:loop` or `/autonomous:loop-restart` started exits at once with code 1 or 3, the command SHALL show its standard error in a code block and end, without starting another version.

#### Scenario: New version fails at its start

- **WHEN** a restart starts the loop's process of 2.8.0 and it exits at once with code 1
- **THEN** the command shows its standard error and ends, and no loop is alive

## MODIFIED Requirements

### Requirement: The command relays only notices

`/autonomous:loop --apply` SHALL start the loop in the background, wait for notices in the background, show each notice verbatim and wait again from the new count. Once the loop has started it SHALL NOT read the iteration log or add any text of its own, and SHALL stop waiting after a stop notice. The update check and the rounds of questions before the loop starts, and the restart that answers a restart line, are the only other things the command does.

#### Scenario: Quiet day

- **WHEN** the loop runs for a day and no iteration launches, finalises, retains, marks or tells anything
- **THEN** the agent that started it receives one summary line per iteration and nothing else

#### Scenario: Notice relayed

- **WHEN** the wait prints the detail line `✔ linear:DOT-98 grill-me → proposal`, indented by two spaces, and `next: 4`
- **THEN** the agent shows that line, with its indentation, and waits again with `--notices 4`

#### Scenario: Restart after a release

- **WHEN** the wait prints a restart line
- **THEN** the agent shows it and runs `/autonomous:loop-restart --no-handoff` instead of waiting again

### Requirement: Loop flags

`--loop` SHALL combine only with `--apply`, `--force`, `--json`, `--grills`, `--parallel` and `--interval`. `--grills`, `--parallel` and `--interval` SHALL require `--loop` or `--restart-loop`. `--notices` SHALL combine with nothing. `--stop-loop` SHALL combine with nothing. A broken combination or a value that is not an integer in range SHALL be a usage error with exit code 1.

#### Scenario: Limit flag on a run

- **WHEN** `/autonomous:run --parallel 3` is invoked
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Loop with a supplied task

- **WHEN** the step runner is invoked with `--loop --task linear:DOT-120`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Interval of zero

- **WHEN** the loop is started with `--interval 0`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Stop with another flag

- **WHEN** the step runner is invoked with `--stop-loop --apply`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Limit flag on a restart

- **WHEN** the step runner is invoked with `--restart-loop --parallel 1`
- **THEN** the flag is accepted and replaces the recorded `--parallel`

### Requirement: Notice symbols

Each line SHALL start, after its time when it has one, with the symbol of its kind: `▶` a launch, `⏸` nothing to launch, `✖` not evaluable, `✔` an attempt finalised, `⚠` something that needs the person, `■` the loop stopped, `↻` an update check that the person need not act on. A stage named in a launch SHALL be preceded by the emoji that stage declares. Lines SHALL carry no colour or other terminal control sequence.

#### Scenario: No control sequences

- **WHEN** any notice is recorded
- **THEN** it holds no escape character

#### Scenario: One symbol per kind

- **WHEN** an iteration retains an attempt and tells a stuck task
- **THEN** both detail lines start with `⚠`

#### Scenario: Update lines

- **WHEN** an update check records a restart line, and a later one fails
- **THEN** the restart line starts with `↻` after its time, and the failure's detail line starts with `⚠`
