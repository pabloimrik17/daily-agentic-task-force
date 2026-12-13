# Design

## Context

See `proposal.md` for the motivation. Today an iteration of the loop is opaque until it ends: `iteration()` in `plugins/autonomous/src/loop/loop.ts` awaits `io.iterate()`, which runs `runSteps` (`plugins/autonomous/src/runner.ts`) under the run lock, and only then appends the report to `loop.log` and the summary and detail lines to `loop.notices`. The loop process's standard output is unused; only errors go to standard error. `--notices <n>` returns as soon as the notices file holds more than `n` lines, so each separate write reaches the relaying agent as its own batch, and costs it a turn.

The steps of an iteration are `reconcile`, `capacity`, `quota-gate`, `label-triage`, `select` and `launch` (`STEPS` in `plugins/autonomous/src/run.ts`); a task loop runs `SUPPLIED_TASK_STEPS`: `reconcile`, `capacity`, `quota-gate` and `launch`. `runSteps` stops at the first step that does not advance.

## Goals / Non-Goals

**Goals:**

- Write the new lines as they happen, from the loop's process only, without changing what a manual run, the dry iteration or any step reports.
- Keep the step lines cheap: a fact on a step line comes from what is already at hand when the step starts.

**Non-Goals:**

- Measuring or speeding up the steps (DOT-228).
- Per-step results outside the log.

## Decisions

### D1. Observe the steps by wrapping them, in the loop only

`runLoopMode` wraps each step of the iteration in an observed step with the same `id` and `render`: its `run(ctx)` reports the start to an observer, times the step's own `run`, and reports the end with the outcome, or `error` when the step throws (then rethrows). `iterate` takes that observer from the loop: `iterate(observer)`. `runSteps` and every step stay as they are; `runPipeline` (manual runs and the dry iteration, which `looping()` sends there without `--apply`) never sees an observer.

Alternatives: an observer parameter on `runSteps` works as well but changes the runner's contract for every caller; hooks inside each step spread the concern over six files.

### D2. The facts on a step line are computed at the step's start

A function of the step id and the `RunContext` the step receives gives its fact, once, for the notices, the standard output and the log:

- `reconcile`: the records in the state directory whose state is one of `OPEN_STATES` (`pending`, `created`, `started`, `retained`, the states that hold a task), read with `listRecords`; in a task loop (`ctx.args.task` set) only the records of that task, matching what its `reconcile` takes. `1 open attempt`, otherwise `<n> open attempts`. When the records cannot be read the line carries no count; `reconcile` itself then reports the failure as today.
- `launch`: the `selected` unit of `select`'s data in `ctx.results` (its stage and `<source>:<id>`), the stage preceded by its emoji as `launchedLine` does. In a task loop there is no `select`, and the stage is known only once `launch` re-reads the task from its tracker, so the line names the task alone. Reading the tracker early would cost a tracker call and change `launch`.
- Every other step: no fact.

Reading the records costs one directory read per iteration, which is small next to the steps themselves.

### D3. Who writes what

The loop holds the three outputs:

- The log: the start and end line of every step of every iteration, through `appendLog`, as they happen.
- The standard output: a new `LoopIo.stdout`, which `run.ts` writes to `process.stdout`. One `tell` helper records notices and then writes the same lines to standard output, so every notice reaches the console once. A step line goes through `tell` in the first iteration, and to standard output alone in later ones.
- The notices: as today, plus the start line and the first iteration's step lines, each step line in its own `appendNotices` write, so the relay can show it while the step runs.

`LoopMemory` gains a flag that is true until the first iteration of the process ends. The header comment of `loop.ts`, which says the standard output stays empty, is rewritten.

### D4. Line formats

Notices and standard output, times from `io.formatTime` taken when the loop or the step started, every line passed through `oneLine`:

- `<time> ▷ loop started · first iteration running`
- `<time> ⋯ <step>`, then ` · <fact>` for `reconcile` (`<time> ⋯ reconcile · 4 open attempts`) and ` <emoji> <stage> <source>:<id>` for `launch` (`<time> ⋯ launch 🔥 grill-me linear:DOT-227`).

Log, text form, times as ISO 8601 in UTC to the second (`toISOString()` without the milliseconds):

- `<utc> ▷ loop started`
- `<utc> ⋯ <step> started`, with the same fact as the step line (`· 4 open attempts`, `🔥 grill-me linear:DOT-227`)
- `<utc> ⋯ <step> ended: <outcome> in <seconds>s`, seconds to one decimal; `<outcome>` is `advance`, `wait`, `not-evaluable` or `error`.

Log, with `--json`, one object per line, so the log keeps one form: `{"at":"<utc>","event":"loop-started"}`, `{"at":"<utc>","event":"step-started","step":"reconcile","fact":"4 open attempts"}` (no `fact` when there is none), and `{"at":"<utc>","event":"step-ended","step":"reconcile","outcome":"advance","ms":7400}`.

### D5. The start line

`run()` records it right after `startFiles` and `writeLoopArgs` and before the first iteration: in the notices with the user's time, on standard output, and in the log. A process that does not get the loop lock, or that the start hold refuses, never reaches `run()`, so it records none. A task loop writes the same words; its notices are its own, so the relay knows which loop it follows.

### D6. "The first iteration after a start or restart" is the process's first iteration

A restart (`--restart-loop`) ends the loop's process and starts a new one, and `startFiles` empties the notices, so a per-process flag gives exactly the definition's rule. When the first iteration finds the run lock held, no step runs and it records no step line; the flag is still spent, so the second iteration records none in the notices either. Carrying it over would add a state for a rare case, and the summary line already tells that the iteration was not evaluable.

### D7. The relay

`plugins/autonomous/commands/loop.md` (step 5 and the Rules) and `plugins/autonomous/commands/loop-restart.md` (step 6) say that the first batches after a start hold the start line (`▷`) and the step lines (`⋯`), one or more per batch, which are shown verbatim, in a code block, like every notice, followed by a wait from the new count, with no text of the relay's own. The restart-line test is unchanged: neither new line starts with `↻ update`.

## Assumptions (AFK, decided in the proposal stage)

1. A task loop's `launch` step line names the task without the stage (D2), a deviation from the definition's "the launch step's stage, with its emoji, and task", which holds for the loop.
2. "Open attempts" are the records in `OPEN_STATES`, retained ones included, and in a task loop only its task's (D2).
3. With `--json`, the log's start and step lines are JSON objects (D4).
4. The step-line flag is spent by the first iteration even when the run lock kept every step from running (D6).
5. A task loop's start line uses the same words as the loop's (D5).
6. A step that throws gets an end line with outcome `error` in the log before the error goes on as today (D1, D4).
7. Step lines and the start line are not in the dry iteration's output, and a manual run prints nothing new (D1).

## Assumptions (AFK, decided in the implementation stage)

No deviation from the decisions above; these fill gaps they left open.

1. With `--json`, the standard output still gets the text form of the start and step lines; only the log is JSON (D4).
2. A step's log end line carries the time it ends, not the start time plus the duration (D4).
3. The first-iteration flag is cleared as soon as the iteration's steps return, before its report is logged, which also covers a held run lock (D6).
4. In loop mode only, the loop ignores an EPIPE error on the standard output, so a closed reader (for example `--loop --apply | head -1`) does not end it; any other error still throws. The record is `loop.notices`, and nothing reads the console output as data (D3).
5. The integration check (task 4.1) ran with every task source disabled, so no step could write to a tracker or launch a session; the iteration ended at `select`, and the `launch` step line is covered by unit tests only.
6. The README sentence that the loop records nothing between iterations now points to the start and step lines, which are written during an iteration.

## Risks / Trade-offs

- [About 7 more relay turns per start or restart: the start line and one per step.] → Accepted in the definition; later iterations add none.
- [A step line in its own write can be read by a `--notices` wait that then waits again during the same iteration.] → That is the goal; `--notices` already handles any number of writes.
- [The `reconcile` count reads the attempt records once more per iteration.] → One directory read; a failed read only drops the count.
- [Timing in tests depends on the clock.] → Durations come from `io.now()`, which tests already inject.

## Migration Plan

None. A relay running the previous command file shows the new lines verbatim too, since it shows every notice; only its description of the first iteration is out of date until `/reload-plugins`. Rolling back is reverting the release.
