# Proposal

Task: linear:DOT-227

## Why

From the moment `/autonomous:loop --apply` starts the loop until its first iteration ends, close to 8 minutes go by with no sign of life: the loop's process prints nothing, `loop.log` is written only once each iteration ends, and the first notice is that iteration's summary line. Every later iteration also runs 6 to 7 minutes in silence, so nobody can tell what the loop is doing or whether it is stuck.

## What Changes

The loop, and every task loop, reports its activity at three levels, each with less detail than the one before:

- **Log** (`loop.log`): a start line when the loop starts, and for every step of every iteration a line when the step starts and a line when it ends, with its outcome and duration, written as they happen, in UTC with seconds. The full report of each iteration is still written when it ends.
- **Console** (the loop process's standard output, which Claude Code keeps as the background task's output): every notice as it is recorded, plus a step line as each step of every iteration starts. Today the loop's standard output stays empty.
- **Notices** (what `/autonomous:loop` and `/autonomous:loop-restart` relay): a start line as soon as the loop starts, then a step line as each step of the loop process's first iteration starts. Later iterations record only their summary and detail lines, as today.

New lines, in the user's time and locale like every notice:

```text
10:37 ▷ loop started · first iteration running
10:37 ⋯ reconcile · 4 open attempts
10:37 ⋯ capacity
10:38 ⋯ quota-gate
10:38 ⋯ label-triage
10:41 ⋯ select
10:43 ⋯ launch 🔥 grill-me linear:DOT-227
10:44 ▶ launched 🔥 grill-me linear:DOT-227 · 150 need you · next 10:50
```

- Two new notice symbols: `▷` the start line, `⋯` a step line. A step line names the step by its id; the reconcile line adds the count of open attempts, and the launch line the stage, with its emoji, and the task selection chose. Only steps that run get a line.
- `commands/loop.md` and `commands/loop-restart.md` tell the relaying agent that the first iteration starts with a start line and step lines, shown verbatim like every other notice, with no text of its own.
- The plugin README shows the new lines, symbols and log contents.

Unchanged: the dry iteration (`/autonomous:loop` without `--apply`), manual runs of `/autonomous:run`, the summary and detail lines, flags, exit codes and configuration. No breaking change: a minor release of the `autonomous` plugin.

**Non-goals:** why the first launch takes about 8 minutes (DOT-228, which the log's step durations feed); per-step results in the console or the notices; a Claude Code mod that shows progress without a turn; the command's own steps before the loop starts; the glossary.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `autonomous-loop`: the start line, the step lines in the notices (first iteration only) and on the loop's standard output (every iteration), the step start and end lines in the log, the facts on the reconcile and launch step lines, the two new symbols, the times of the new lines, and the relay of the new lines.
- `task-loop`: a task loop reports the same way, and its launch step line names its task.

## Impact

- Code: `plugins/autonomous/src/run.ts` (wiring the observer and standard output into the loop only), `plugins/autonomous/src/loop/loop.ts`, `plugins/autonomous/src/loop/notices.ts` and `plugins/autonomous/src/loop/step-observer.ts` (the loop-only step wrapper and the facts of the step lines), with their tests.
- Command files: `plugins/autonomous/commands/loop.md`, `plugins/autonomous/commands/loop-restart.md`.
- Docs: `plugins/autonomous/README.md` (notices, symbols, files).
- Relaying agents: about 7 more turns per loop start or restart, one per step line of the first iteration; none afterwards.
