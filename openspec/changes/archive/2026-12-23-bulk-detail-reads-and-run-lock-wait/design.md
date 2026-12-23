# Design

## Context

See `proposal.md` for the motivation. What shapes the approach:

- `judge` in `src/select/candidates.ts` reads a task's detail in the middle of judging it: the cheap checks (`BEFORE_DETAIL`), then `deps.detail(task)`, then `afterDetail`. `selectCandidates` does that for one task after another.
- `WorkReader.detail` has three callers: `readTasks` in `src/select/step.ts` for all tasks, and `readUnit` in `src/attempts/launch.ts` and `readTask` in `src/pull-request/mode.ts` for one.
- `withLock` in `src/run.ts` has four callers: `pipelineReport` (every iteration and every run by hand), `runDiscard`, `updateCheck` and `loopUpdateCheck`. Only the update check mode waits, through `lockWhenFree`.
- `pipelineReport` takes `startedAt` before the lock, and that time becomes `ctx.now`: the quota gate, reconcile, the stage waits and the attempt record read it.
- `run.lock` holds `pid` and `startedAt` only.

Measured on 2026-12-22, on an idle machine:

| Read | Time |
| --- | --- |
| `bd list --all --json --limit 0`, 2,528 tasks | 0.26 s |
| `linear issue view`, 1 issue | 0.3 to 0.4 s |
| `linear issue view`, 40 issues | 2.2 to 3.0 s |
| `linear issue view`, 100 issues | 4.9 to 7.4 s |
| `linear issue view`, all 222 open issues | 8.9 s |

For 30 parents, `bd list --parent <id> --all` returned exactly the tasks whose `parent` is that id in the full listing. In the logs of one machine, 95 launches took 10 s in the median and 37 s at most.

Checked on 2026-12-22 with the implementation: one dry iteration of this change and one of `main`, side by side against the real trackers, each with an empty state directory. Both gave the same 837 exclusions in the same order and the same selection, and neither wrote to a tracker. No comparison ran, because there was one candidate.

| `select` | `main` | This change |
| --- | --- | --- |
| Beads detail calls | 1,171 | 1 |
| Linear detail calls | 210 | 6 |
| GitHub detail calls | 31 | 31 (18 s) |
| Time | about 6 min | about 35 s |

Paths below are relative to `plugins/autonomous/`.

## Goals / Non-Goals

**Goals:**

- The number of tracker calls of a selection does not grow with the backlog for Beads, and grows by one per 40 tasks for Linear.
- One wait for the run lock, shared by every caller that waits.

**Non-Goals:** see `proposal.md`. Also: `list()` of the readers does not change, and neither does `label-triage`, which has its own reads.

## Decisions

### D1. The readers detail a list of tasks

`WorkReader.detail(task)` becomes `details(tasks)`, which returns the detailed tasks in the order given, or one error. An empty list makes no call. The launch and pull-request mode pass one task. There is no second method for one task: two paths would have to agree on what a detail is.

- **Beads:** one `bd list --all --json --limit 0`. Children come from each entry's `parent`; the parser reads only `id`, `status` and `parent`, so a malformed field of an unrelated closed task does not fail the read.
- **Linear:** batches of 40 (D2).
- **GitHub:** still one call per task, inside `details`, and the first failure ends it. GitHub was in neither the profile nor the definition.

Alternative for Beads: make `list()` itself read `--all` and derive the children there, which saves two calls of 0.2 s. Rejected: it changes the listing that decides which tasks are open, for a saving nobody would notice, and the definition asks for one detail read.

### D2. Linear batches of 40, matched by identifier

`linear issue view` takes about 40 to 70 ms per issue in a batch. Each call has the shared limit of 120 s, so the size is chosen for a loaded machine: 40 issues could run 40 times slower than measured and still end, while all 222 in one call would have a margin of 13. The price is a few seconds: 6 calls for 222 issues, 3 for the 86 that the profile saw.

The CLI prints an object for one issue and an array for several, so the parser takes both. Each entry is matched to its task by `identifier`, never by position, and a task with no entry fails the read. An issue moved to another team between the listing and the view therefore fails that iteration; the next one lists it under its new identifier.

One missing issue makes the CLI fail the whole batch (exit 3, no output). The definition accepts this.

### D3. Selection judges in two passes

`selectCandidates` first runs the checks on the listing alone for every task, collects the open tasks that need a detail, reads them in one `details` call, and then judges every task in listing order with the detail it got. `CandidateDeps.detail` becomes `details`, and `readTasks` splits the list by source.

A `no-loop` task in `ready-to-merge` is judged a second time as if it were named (`judgeNoLoop`), and that pass reads a detail. The first pass must collect it under the same condition: `deps.merge` is set and no check other than `no-loop` excludes it. Missing it would bring back a call per task, so a test counts the calls.

A consequence: every read is done before the first merge by hand is finished, so a failed read leaves selection without any write.

### D4. One wait, in `attempts/lock.ts`'s terms

`lockWhenFree` becomes the one wait, with its limit, an optional stop signal and an optional callback for the first minute. The update check mode keeps using it with its 8 minutes. It polls every 250 ms, as today, and its last try is at the full wait.

A refusal of the lock says whether the lock is **held** (a live owner, or an ownerless file within its 10 s grace) and by whom, apart from the error text. Only a held lock is waited for. Today `lockWhenFree` also polls on `cannot take <file>`, which no wait fixes; the update check mode then reports that at once too.

| Caller | Wait |
| --- | --- |
| `pipelineReport`: iterations, runs and dry runs by hand | 5 minutes |
| `runDiscard` | 5 minutes |
| `--update-check --apply` | 8 minutes, as today |
| `loopUpdateCheck`, the checks of `--restart-loop` | none, as today |

After a refusal nothing changes: the report's `lock.error` keeps its text, a task loop tries again a minute later, the loop after its interval.

### D5. The lock file names its holder

`run.lock` gains an optional `holder` string: `the loop`, `the task loop of linear:DOT-120`, `a run started by hand`, `a discard`, `an update check`. The loop's own update check is `the loop`. `parseOwner` reads only `pid` and `startedAt` today, so an earlier copy ignores the field; a lock without it, or with something other than a string, reads as `another run (pid <n>)`, and an ownerless one as `another run`, without a since time.

Alternative: match the pid against `loop.lock` and the locks under `task-loops/`. Rejected: it reads a file per task loop, races with loops that end, and cannot tell a discard from a run.

### D6. The waiting line

`16:07 ⋯ busy: run lock held by the loop since 16:05 · waiting until 16:11`

It keeps the shape the human chose and changes the words of the draft (`the loop is running since`): the time is when the lock was taken, not when the loop started. `⋯` already marks activity in progress. The line goes to the notices and the standard output through `tell`, and to the log as `⋯ busy: …` in UTC, or `{"event": "lock-wait", "holder", "since", "until"}` with `--json`. The wait calls back once, at the first failed try from 60 s on, with the holder that try saw.

Runs by hand and discards wait in silence, as the update check mode does: their output is one report, and `/autonomous:run` relays standard error too.

### D7. A stopped wait is an iteration that never started

`LoopIo.iterate` gets the stop signal, and returns null when a stop ended its wait. `iteration` then returns without a report, a summary line, a log report or an update check, and `repeat` leaves on `stop.aborted`. The signal reaches the wait only: once the lock is taken, a stop is seen when the iteration ends, as today. The order in the wait is stop, try, sleep, so a lock is never taken after a stop was seen.

### D8. The steps' clock starts when the lock is taken

`pipelineReport` keeps `startedAt` for the report and passes the time after the lock as `ctx.now`. Otherwise the quota gate would judge the age of readings newer than its own present, and attempts would be recorded up to 5 minutes early.

### D9. The deadline of a run by hand binds only after a wait

Only `runPipeline` asks for a deadline (it also serves the dry iteration of `--loop`), and only a run whose first try for the lock failed gets one: 9 minutes after its start, the update check mode's figure. It does three things:

1. The model calls of `label-triage` and `select` get the time left, at most their usual 300 s, and none starts after the deadline. `MainDeps` gains `judgementWithin` and `selectionWithin` beside `claudeWithin`. A bounded judgement leaves its tasks not judged, and a bounded comparison makes `select` not evaluable: both are today's answers to a failed call.
2. The run's own update check gets the bounds of `deadlineBounds`, the 30 s left for an install included.
3. `launch` checks the time once, after its plan and before the workspace is prepared, which is its first write. With less than 2 minutes left it stops with `wait` and `waited: "no-time-left"`: exit code 2, and the reason `too little time left to launch: the run waited 4 min 50 s for the run lock; run it again`.

2 minutes is three times the slowest launch seen (37 s, planning included), and the ninth minute's end leaves another one. The launch sequence is never cut by the deadline: a half-made launch is what the rule avoids.

Without a wait nothing is bounded, because `commands/run.md` sends long runs to a shell, where there is no limit, and the runner cannot tell a shell from the Bash tool. Alternative: read `CLAUDECODE` from the environment. Rejected: it ties the runner to one host for a rare case.

A discard gets no deadline: after its 5 minutes of wait it has 5 more for a handful of short calls.

## Assumptions (AFK, no human asked)

- A1. GitHub keeps one call per task (D1): the definition names Beads and Linear.
- A2. A run by hand that got the lock at once keeps today's limits, and can still pass the 10 minutes (D9). The definition speaks of the time left after the wait.
- A3. The restart's update checks do not wait. The definition lists neither them nor their exclusion; their second check already covers a held lock.
- A4. A wait stopped by a person leaves no summary line (D7).
- A5. Runs by hand and discards say nothing while they wait (D6): the definition asks for the line in loops only.
- A6. The figures the definition leaves open: batches of 40, a deadline of 9 minutes, 2 minutes for a launch, polls every 250 ms.
- A7. The wording of the waiting line differs from the definition's example, which left it to the proposal (D6).
- A8. An issue that changed identifier since the listing fails the read (D2).

Added by the implementation:

- A9. A task loop's own update check holds the run lock as `the task loop of <source>:<id>`, and the restart's checks as `an update check`; D5 names only the loop's check.
- A10. The configuration is read before the wait, as the report of a refused run needs it, so it can be 5 minutes old when the steps start.
- A11. A Beads task that is missing from the full listing fails the read, as a missing Linear issue does (D1, D2).
- A12. Sources are detailed one after another, and the first failure ends the read (D3). A failed detail read is therefore reported before a repository or merge lookup of an earlier task that would also have failed.
- A13. The lock's `startedAt` and the 10 s grace of an ownerless lock keep the machine's clock, because the grace is compared with the file's time.
- A14. The model calls of the launch itself (the session's name, the advice) are not bounded by the deadline, because a launch sequence is never cut (D9).
- A15. The update check mode's own deadline says `claude not run: the run's 9 minutes ran out`, the text it shares with a run by hand (D9); it said `the update check's 9 minutes` before.
- A16. When the 5 minutes run out in the same try in which a stop arrives, the wait counts as refused and leaves a summary line (D7).
- A17. The refusals of the loop, logbook and publication locks carry the holder too, because they share the lock's code (D4). Their texts and files do not change.
- A18. Closed tasks are judged in the second pass, because finishing a merge by hand can write (D3).
- A19. The waited time in the launch's reason leaves out a part that is zero: `5 min`, `40 s` (D9).
- A20. The verification added the requirements "Iteration log" and "The command relays only notices" to the change's delta, because a stopped wait logs no report and the waiting line is relayed, which their text in the main spec did not allow; no behaviour changes.

## Risks / Trade-offs

- [Waiting runs have no queue: whoever polls first after a release wins, so a run can be passed over for 5 minutes] → Holds are short once the reads are in bulk, and a refused task loop comes back in a minute. The live hour after the release checks it.
- [With DOT-228 the label triage runs after the launch, still under the lock; 32 s in the median, 44 s at most] → It counts towards the hold and stays well inside the wait.
- [A tracker call that hangs for its 120 s limit can take a run by hand past the deadline, and past 10 minutes] → Only model calls and the launch are bounded; the tool then stops a run that is not launching.
- [A shell run that waited a moment and needs more than 9 minutes launches nothing] → The reason says so, and the next run most likely gets the lock at once.
- [All details are read before any is used, so the last task judged has a detail some seconds older than today] → The launch reads the chosen task again.
- [The bulk Beads read is 7 MB] → It is 0.26 s and under the 64 MB limit of a call's output.

**Open pull requests on the same ground:**

- **#222 (DOT-228)** modifies "Iteration summary line" and "Step lines in the notices" of `autonomous-loop`, as this change does, and renames "Read the tasks again" and "Exclusions from taken to split" of `work-selection`, which this change leaves alone for that reason. A modified requirement replaces the whole block, so whichever change is archived second must carry the other's text. #222 is already implemented and will most likely be first: task 1.1 brings its text here. It also moves `labelTriageStep` and removes `labelledThisRun`; both are textual overlaps. Its `runsDespite` lets the triage run after a launch that stopped for lack of time, with its judgement bounded by D9.
- **#224 (DOT-271)** modifies the same two requirements. Its own launches and its "host's run lock" need to decide whether they wait.
- **#218 (DOT-129)** edits `select/candidates.ts` and adds a check on the listing alone; it belongs in the first pass of D3.
- **#219 (DOT-140)** edits `run.ts` and `runner.ts`; the overlap is textual.

## Migration Plan

None. A loop runs the new code after its restart. Copies of both versions can share a state directory: the lock file stays readable both ways (D5). Going back is reverting the change.
