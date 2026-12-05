# Design

## Context

See proposal.md for the motivation. The decisions below were settled with the person in a grill, recorded in the Inbox thread "Comando de una tarea, todos los stages", in `GLOSSARY.md` (task loop) and in ADR 0011. What exists today:

- `runLoop` (`src/loop/loop.ts`) is the loop's driver: the loop lock, the wait, the update check between iterations, the notices, and the stop before removal. Every file it touches comes from `io.state` through `src/loop/files.ts`. `iterate` is an injected function.
- `runLoopMode` (`src/run.ts`) builds the loop's `iterate` from `pipelineReport`, the same function a run uses. So an iteration of the loop already *is* a run's pass, with no copy.
- `--task` keeps only the `reconcile`, `capacity`, `quota-gate` and `launch` steps (`SUPPLIED_TASK_STEPS`). `launch` reads the task again and passes it through `selectCandidates`, so it reports a supplied task's exclusion (classification, open attempt, taken, `triage-me`, split, repository, …) as `wait` with its name. The stage's prerequisites, a closed task and a stage with no implementation are reported the same way.
- `reconcile` takes every attempt in the state directory, whoever launched it, and its report lists them all (`ReconcileData.attempts`).
- `launch` checks `taken` before an open attempt (`preconditions`), and `readUnit` passes no `records`, so a supplied task whose own attempt is running is reported as taken. A `completed` attempt with a pending cleanup is open (`holdingAttempt`).
- `readTask` reports "is not an open task" for a closed task, a task no enabled source lists, and a disabled source alike.
- A run that finds the run lock held returns a `not-evaluable` report that carries `lock: { error }`.
- `capacity` binds only when `args.loop` is set, and so does `slots(ctx)` in `select`.
- `select` passes `selectCandidates` two checks that `launch` does not. `merge` covers a `ready-to-merge` task merged by hand or answered `Later`. `wait` covers the review bots. So a supplied task is asked again at once, and is launched into `external-review` while the bots still review.
- `loopFlags` records `apply`, `force`, `json`, `grills`, `parallel` and `interval`. `--restart-loop`, `--stop-loop` and `--notices` read `loop.lock` and the loop's files in the state directory.
- The functions are held to a cyclomatic complexity of 9 in `src` and 4 in module entry points by the fallow audit.

## Goals / Non-Goals

**Goals:**

- A task loop that is `runLoop` driving the supplied-task pass, with no second driver and no second pass.
- One place, a pure function of the iteration's report, that decides whether a task loop ends.
- The loop and every task loop share the state directory's attempts and run lock, and keep their own loop files.

**Non-Goals:**

- No change to what a run, a supplied-task run or an iteration of the loop does today, except that they skip a followed task in `select` and leave its attempts to its task loop in `reconcile`.
- No pruning of the directories of ended task loops (see Risks).
- No listing of the live task loops. `--stop-loop --task` and `--notices --task` need the task's id.

## Decisions

### D1. A task loop is `runLoop` with the supplied-task pass

`runLoopMode` gains a task branch with the same `LoopIo` and three differences:

- `state` is the task loop's directory (D2) instead of the state directory;
- `iterate` is `pipelineReport` with `args.task` set, so the steps are `SUPPLIED_TASK_STEPS`, against the shared state directory;
- two new optional members, `ended(report)` (D3) and `waitAfter(report)` (D6);
- its pass carries the task loop's checks: `reconcile` takes only the task's attempts (D10), and `launch` gets the `merge` and `wait` checks (D7).

`runLoop` calls `ended` after each iteration. A reason ends the loop as a stop request does: the iteration's lines are recorded, then the stop line with that reason, and the exit code is 0. The loop passes neither member and behaves as today.

Alternative: a separate driver for task loops. Rejected. It would copy the lock, the wait, the update memory, the notices and the stop before removal, which are exactly what must not diverge.

Alternative: run the loop's iteration with a filter of one task. Rejected. It would run `label-triage` and `select` over every tracker for one task, and their judgement calls cost up to 300 s each.

### D2. Each task loop has its own directory under the state directory

A task loop keeps its files in `<state>/task-loops/<key>/`, where `<key>` is `<source>-` followed by the task id with `encodeURIComponent` applied. GitHub ids hold `/` and `#`. The directory holds the same files the loop keeps in the state directory: `loop.lock`, `loop.log`, `loop.notices`, `loop.stuck` and `loop.args.json`. So `files.ts`, the loop lock, `--notices`, `--stop-loop` and `--restart-loop` work on it unchanged once they are given that directory. `args.task` chooses the directory in each of those modes, and without it they use the state directory as today.

The attempts, the run lock and the configuration stay in the state directory. A task loop is a second writer of attempts only through the run lock, like a manual run.

Alternative: one directory for every task loop, with the task in each file name. Rejected. Every file function would need a task parameter, and the lock would no longer be "one file, one owner".

### D3. The end is decided from the report, by one function

`taskLoopEnd(report, memory): string | null` reads the iteration's report, the task's attempts as its `reconcile` left them (`ReconcileData.attempts`), and the memory of D4. It looks at the facts below, in this order, and the first that holds gives the reason.

| What the report shows (step, fact) | Why in the stop line |
| --- | --- |
| `reconcile`: an attempt of the task newly retained, or `launch`: waits with `attempt <id> is retained` (`waited` is `open-attempt`, no `excluded`) | `needs you: <attempt> retained: <reason>` |
| `launch`: the task is not an open task, and no attempt of the task is open | `is not an open task` |
| `launch`: excluded as merged, and finishing the task did not fail | `merged by hand` |
| `launch`: excluded as unsupported stage, or the stage has no implementation | `reached <stage>, which has no stage yet` |
| `launch`: excluded under classification, and no attempt of the task is open | `needs you: <the groups it lacks>` |
| `launch`: excluded as `triage-me` | `needs you: marked triage-me` |
| `launch`: excluded as split | `split into <subtask>, …`; `split; every subtask closed, ready to close` when none is open |
| `launch`: excluded as taken, and no attempt of the task is open | `taken by someone else` |
| `launch`: excluded as repository or repository prerequisites, or prerequisites that failed | `needs you: <reason>` |
| `launch`: prerequisites unreadable for the second iteration in a row | `needs you: <reason>` |

Anything else is a wait: the quota, an unreachable tracker (a merge by hand whose finish failed included, so the next iteration tries the finish again), a held run lock, an open attempt that is not retained (a pending cleanup included, even though `launch` reports it as taken), the review bots, an open blocker, and asked later. "Not an open task" stays the report's own reason instead of "closed", because the same text covers a task that was never found and a disabled source. The detail line `→ closed` already tells a merge. The reasons are the report's own text, so a run given the same task shows the same reason, except `merged by hand`, which only a task loop finishes (D7). The function is pure and is tested with report fixtures, one per row. To keep each function within the complexity budget, every row is one small predicate in a list.

When the split exclusion does not carry the open subtasks, the step adds their ids to its data, so the stop line can name them without a second tracker read. Likewise, the blocked exclusion carries the task's open blockers as its detail, and `launch` names them in its wait reason: `linear:DOT-120 is excluded: blocked by DOT-119`. Each summary line of a waiting task loop then says what it waits for, and a manual `run --task` shows the same reason. The selection report stays as it is.

`launch` reports a retained attempt of a supplied task before every exclusion, so `run --task` names the attempt, as the task loop's stop line does, instead of `excluded: taken`. A running attempt still gives `taken`.

A task that is not open ends the task loop only when no attempt of it is open in the state directory (an open state, or completed with a pending cleanup). The merge closes the task while its `ready-to-merge` session still runs for seconds or a minute. Ending in that window lost the `✔ … ready-to-merge → closed` detail line and left the attempt to other runs. The cost: a task a person closes by hand while a HITL session waits keeps its task loop waiting until that session ends (finalised or retained) or the person stops the task loop.

Alternative: end only on the cases `launch` names, and treat a retained attempt as a wait. Rejected. A retained attempt holds the task until a person discards it, so the task loop would wait forever.

### D4. The task loop remembers unreadable prerequisites for one iteration

The loop's `select` remembers prerequisites that could not be read and sets the task aside the second time. A supplied pass has no such memory. The task loop keeps one flag in its process: whether the last iteration's `launch` waited on unreadable prerequisites. The second such iteration in a row ends it. A restart starts from nothing, as the loop's memories do.

### D5. `select` skips the tasks of live task loops

`select` lists `<state>/task-loops/*/loop.lock`, keeps the locks whose owner is alive (its pid lives, as `loopIsAlive` checks, and `ps` does not show that pid's process starting after the lock's `startedAt`, so a reused pid does not count), and reads each one's task from its `loop.args.json`, or from its directory's name while that file does not exist yet, since a task loop writes it after it takes its lock. It then excludes those tasks as `task loop`, after classification and before every other exclusion. The exclusion is a `selectCandidates` dependency that only `select` passes, so `launch` and a supplied task are never excluded for it. It is not a stuck kind. A lock whose owner is gone excludes nothing, so a task loop that died gives its task back without any clean-up. An unreadable lock or arguments file excludes nothing either, and is logged in the report's selection data.

Alternative: keep `taken` on the task between stages while its task loop lives. Rejected in ADR 0011.

### D6. Capacity and the wait after a held run lock

`capacity` and `slots(ctx)` bind only when `args.loop` is set and `args.task` is not.

`waitAfter(report)` returns 60 000 ms when the report carries `lock`, and the interval otherwise. The summary line's next time is read from the same value, as it is today from `intervalMs()`. Only task loops pass it. The loop keeps the interval after a held run lock, because a manual run, its usual holder, ends within minutes and the loop is not urgent.

### D7. The review-bots and merge checks in a task loop

A task loop's pass gives `launch` the same `wait` and `merge` checks that `select` uses, the merge one computed with the task loop's interval. So the task loop:

- waits for the review bots before it launches `external-review`, as ADR 0009 requires of the loop;
- asks a merge answered `Later` again `merge.askAgainIterations` iterations later;
- finishes a task merged by hand and then ends (D3).

A manual `run --task` keeps today's behaviour, because a person asked for that launch. The two waits are not reasons to end. Finishing a merge by hand is one, and only a task loop does it, so a run given the same task never reports `merged by hand` (D3).

### D8. Flags, recorded arguments and the restart

- `args.ts`: `--task` combines with `--loop`, `--restart-loop`, `--stop-loop`, `--notices` and `--triage-questions`. `--grills` and `--parallel` with `--task`, and `--stage` with `--loop` or `--restart-loop`, are usage errors. The usage text gains the task loop's lines.
- `loopFlags` records `--task <source>:<id>` right after `--json`, so a restart of a task loop keeps its task.
- `--restart-loop --task` reads the recorded arguments from the task loop's directory, and its "nothing to restart" lines name `/autonomous:loop --apply --task <source>:<id>`. The start line it prints carries `--task`, so the relaying session starts the right process.

### D9. The commands

- `commands/loop.md`: with `--task` in `$ARGUMENTS`, step 2 runs `--triage-questions --task <task> --json`, step 4 waits with `--notices 0 --task <task>`, and a restart line is answered with `/autonomous:loop-restart --no-handoff --next <m> --task <task>`. The command reads the task from `$ARGUMENTS` as typed and passes it verbatim, in single quotes, because GitHub ids hold `#`. Every other step is unchanged.
- `commands/loop-stop.md`: accepts an optional `--task <source>:<id>` and passes it on. Its argument hint changes.
- `commands/loop-restart.md`: passes `--task` to `--restart-loop`, to `--triage-questions` and to `--notices`.

These texts are a contract between versions (ADR 0010). The lines a session reads keep their form: `next: <m>`, the stop line, the restart line. A session that loaded an older `loop.md` does not fail safely when given `--task`. It starts the process from the update check's root, a newer copy that accepts `--task`, and then waits with `--notices 0` from its own copy, without `--task`. So it either relays the loop's notices or prints "not running" and stops relaying while the task loop runs unseen. See Risks.

### D10. Each attempt is reconciled by one runner

An iteration of a task loop gives `reconcile` a filter that keeps only its task's attempts. Every other run gives it a filter that drops the attempts of the tasks of live task loops, the same set D5 reads. Without the filters, a task loop would finalise and retain the backlog's attempts every interval and tell them in its own notices. The loop, which the person watches for the backlog, would then never tell them. The reverse would happen to the task's own stage completions. `capacity` still counts every open attempt, so the loop's slot count includes the task loop's attempts, as ADR 0005 requires.

Alternative: every run takes every attempt, as today, and each loop tells only its own. Rejected: whichever run reconciles first consumes "newly finalised", so the other would never tell it.

### D11. Stop line reasons

The why of D3 follows the task's ref in the stop line: `<time> ■ loop stopped: linear:DOT-120 needs you: linear:DOT-120:implement:1 retained: session exited`. It is cut to one line like every notice. The relay stops on it as it stops on any stop line, so `loop.md` needs no new rule for it.

## Risks / Trade-offs

- [The loop and task loops take turns with the run lock; an iteration of the loop that meets a task loop's pass is not evaluable and waits its whole interval.] → A task loop's pass is short (no triage, no comparison). The loop's waiting is the price of the urgent task's speed. The summary line says why.
- [Several task loops each run an update check with `--apply`.] → The install is idempotent, and a check that finds the run lock held is skipped and retried by that loop. At most one install per release happens.
- [Directories of ended task loops accumulate under `task-loops/`.] → They are a few kilobytes each and keep the notices a person may read later. Pruning is left to a follow-up task if it ever matters.
- [A blocked task keeps its task loop waiting until the blocker closes.] → The summary line names the blocker every iteration (D3), and `/autonomous:loop-stop --task` ends it. The person chose to keep waiting after the proposal: the task loop goes on by itself once the blocker closes.
- [Until the `wrap-up` stage exists, every task loop ends after the external review.] → The stop line names `wrap-up`. A person moves the task on by hand and starts the task loop again for `ready-to-merge`.
- [A session that loaded an older `loop.md` relays the wrong notices for `--task` (D9).] → The README tells a person to run `/reload-plugins` after updating before the first `/autonomous:loop --task`. The task loop's process still runs and ends correctly. `/autonomous:loop-stop --task` and `--notices --task` from a reloaded session reach it.
- [The loop's reconcile now leaves a followed task's attempts to its task loop, so a task loop that hangs, rather than dies, holds them.] → A hung process still answers `--stop-loop --task`. Once it is stopped, its lock no longer counts and the loop takes the attempts back.

## Migration Plan

Nothing to migrate: no configuration key, no new file in the state directory until a task loop starts. Rolling back the release removes `--task` from the loop modes. An orphaned `task-loops/` directory is then ignored, and `select` of the older version does not read it.
