# Proposal

## Why

The loop advances the backlog in the order it chooses, which suits the hundreds of tasks waiting there. It cannot be told to advance one task now. A person who needs one task done, whether an urgent task at work or one they have just written, has two options today. They can run `/autonomous:run --task` once per stage and come back after each one. Or they can stop the loop and hope it picks that task. The process designed for the loop should also be available for one chosen task, without stopping the backlog.

## What Changes

- `/autonomous:loop --apply --task <source>:<id>` starts a **task loop**. Each of its iterations is the pass `/autonomous:run --task` makes once: it brings the task's attempts up to date, checks the quota and launches the task's next stage. It repeats at the loop's interval until the task can no longer advance.
- Three things a supplied task skips today apply in a task loop, as they do in the loop: the wait for the review bots, the wait on a merge answered `Later`, and finishing a task whose pull request a person merged by hand.
- A task loop **ends by itself** and records why in its stop line, in any of these cases:
    - the task is not open (closed, not found, or its source disabled), or was merged by hand;
    - the task reaches a stage that has no implementation (today `wrap-up`);
    - an attempt of the task is retained;
    - the task is stuck;
    - the task is marked `triage-me` or lacks a label group;
    - the task has been split into subtasks, which the stop line names;
    - the task carries `taken` while no attempt of it is open on this machine.

    Otherwise it keeps waiting: for the quota, for a person's answer in a stage session, for the review bots, for a merge answered `Later`, and for an open blocker, which the summary line of each iteration names.
- A supplied task with a `retained` attempt, in `run --task` and in a task loop, makes `launch` wait first, before every exclusion, with `attempt <id> is retained`. It used to wait with `<ref> is excluded: taken`; a running attempt still does.
- The reason to end comes from the report of that same pass, so `run --task` and `loop --task` never disagree about a task.
- Task loops **run beside the loop**, one per task and any number at once. Each has its own lock, log and notices under the state directory, and a second task loop for the same task is refused.
- Each attempt is brought up to date by one runner. A task loop's `reconcile` takes only its task's attempts, and every other run's `reconcile` leaves them alone, so each completion or retention is told once, in the notices of whoever follows the task.
- The `select` step never chooses a task that a live task loop follows, so the loop leaves that task alone between its stages. A task loop that dies stops counting, and its task and attempts return to the backlog.
- A task loop is a launch a person asked for: the **slot limits never refuse it**, although each of its attempts still occupies a slot. `--grills` and `--parallel` are refused with `--task`.
- When an iteration of a task loop finds the run lock held, the next one starts a minute later instead of a whole interval later.
- Everything else works as in the loop:
    - the interval;
    - the dry iteration without `--apply`;
    - the summary and detail lines;
    - the update check before the start and between iterations;
    - the restart and held lines;
    - the stop before the loop's files are removed;
    - the relay of notices by the session that started it.
- `--stop-loop`, `--restart-loop` and `--notices` accept `--task` to reach that task loop, and so do `/autonomous:loop-stop` and `/autonomous:loop-restart`. Without `--task` they reach the loop, as today. The relay of a task loop answers a restart line with its task.
- `--triage-questions` accepts `--task` and then lists only that task's questions. `/autonomous:loop --apply --task` asks only those before it starts.

Not breaking: every invocation that works today behaves the same, with one difference in text: the reason and JSON of that wait. Its outcome and exit code are unchanged. `--loop --task` and `--restart-loop --task`, today usage errors, become valid.

Out of scope:

- One session relaying several task loops: each is relayed by the session that started it.
- A task loop following the subtasks of a split task.
- Running a task loop on another machine's task, or taking over a task a person holds.
- The `wrap-up` stage itself.
- Refactoring `/autonomous:run` beyond what the task loop reuses. Duplication found on the way is filed as a follow-up task.

## Capabilities

### New Capabilities

- `task-loop`: the task loop. Its start and flags, its iterations, the cases in which it ends and its stop line, its lock and files, how it shares the run lock with the loop, the questions before it starts, and how it is stopped, restarted and relayed.

### Modified Capabilities

- `autonomous-loop`: `--loop`, `--notices`, `--stop-loop` and `--restart-loop` accept `--task`. The stop command takes `--task`, and the relay answers a task loop's restart line with its task.
- `slot-limits`: only an iteration of the loop is bound, not one of a task loop.
- `stage-sessions`: which attempts `reconcile` takes, in a task loop and in every other run.
- `ready-to-merge-stage`: the asked-later wait and the merged-by-hand rule apply in a task loop.
- `work-selection`: a new exclusion for a task a live task loop follows. It applies in `select`, never to a supplied task. The wait for the review bots applies in a task loop.
- `autonomous-run`: `--triage-questions` accepts `--task`.

## Impact

- `plugins/autonomous/src/args.ts`: the new combinations of `--task` and the usage text.
- `plugins/autonomous/src/run.ts`: the task loop mode, built on `runLoop` with the supplied-task steps; the task loop's directory; `--stop-loop`, `--restart-loop` and `--notices` with `--task`.
- `plugins/autonomous/src/loop/`:
    - `loop.ts`: the end of a task loop and the shorter wait after a held run lock;
    - `notices.ts`: the end reasons;
    - `loop-args.ts`: `--task` in the recorded arguments;
    - `restart.ts`, `stop.ts` and `wait-notices.ts`: the task loop's directory.
- `plugins/autonomous/src/select/`: the task loop exclusion, read from the live task loops' locks.
- `plugins/autonomous/src/capacity/step.ts`: no limit for a task loop's iteration.
- `plugins/autonomous/src/attempts/reconcile.ts`: the attempts each run takes.
- `plugins/autonomous/src/attempts/launch.ts`: the review-bots and merge checks for a task loop.
- `plugins/autonomous/src/label-triage/questions-mode.ts`: the `--task` filter.
- Commands and docs:
    - `commands/loop.md`, `commands/loop-stop.md` and `commands/loop-restart.md`: `--task`;
    - the README's loop section, and its command and flag tables;
    - `GLOSSARY.md` and ADR 0011, already written during the grill.
- Release: `feat(autonomous)`, a minor version.
