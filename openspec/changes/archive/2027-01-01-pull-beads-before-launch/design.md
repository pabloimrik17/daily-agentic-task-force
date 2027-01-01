# Design

## Context

See proposal.md for the motivation. What constrains the approach:

- `runSteps` (`src/runner.ts`) stops at the first step that does not advance, except for a later step that names it in `runsDespite`. `label-triage` names `select`, `dispatch` and `launch`, so it runs whenever `quota-gate` advanced, also when `select` is not evaluable.
- `stepsFor` (`src/run.ts`) already drops steps by context: `dispatch` without hosts, and everything but `SUPPLIED_TASK_STEPS` with `--task`.
- The pull lives in `label-triage/step.ts`: `startTriagePhase` clears the record of unpushed answers and then calls `pullForTriage`, which `--triage-questions` shares. The primitives are in `label-triage/trackers/beads-sync.ts`.
- `select` fails closed: one source that cannot be read makes the step `not-evaluable`, for every source.
- `launch` reads its task again from local Beads, so a pull that comes first is enough.
- A task loop's end is read from the iteration's report (`loop/task-loop-end.ts`), and only a `launch` that ended in `wait` can end it, besides a retained attempt.
- A host asked to launch runs the launch step alone (`hosts/answer-launch.ts`), with no step before it. `dispatch/eligible.ts` keeps every Beads task on the loop's machine.

This design replaces A3 of the archived change `launch-before-label-triage` ("the Beads pull stays inside `label-triage`"). The archived file is not edited.

## Goals / Non-Goals

**Goals:**

- One pull per run by construction, before any Beads read that chooses or launches.
- One place where its result is, for the four parts that need it: `select`, `launch`, `label-triage` and the loop's notices.
- A failure that costs only the Beads tasks, and only until a pull works.

**Non-Goals:**

- Retrying a failed pull inside a run. The next run or iteration is the retry.
- A pull on a host that carries out a launch request. No Beads task is dispatched today; DOT-272 adds both.

## Decisions

### D1. The pull is a step of its own: `beads-pull`

`STEPS` gains `beads-pull` after `quota-gate`, and `SUPPLIED_TASK_STEPS` gains it too. `stepsFor` keeps it only when the run has `--apply`, Beads is enabled, a sync is wired (`io.beadsSync`), and `--task` is absent or names a Beads task. So the cases with no pull have no step, no line and no report entry, and a run stopped by an earlier step never reaches it.

The step's data is one of three results, read by the others through `ctx.results`:

```ts
type BeadsPullData =
    | { result: "pulled" }
    | { result: "no-remote" }
    | { result: "failed"; kind: "pull" | "conflict" | "unchecked"; error: string };
```

It lives in `src/beads-pull/step.ts`, with a helper that returns the failure in a list of results, or null. DOT-272 needs exactly this: a pull after `reconcile` that says whether it worked and whether there is a remote.

*Alternative: a part of `select` and of `launch`.* No new step to name in the reports, but two places make the pull, its result sits in two data shapes, and `select` would have to pull before it reads the machine scope, or a scope that cannot be read would leave `label-triage` without a result. A pull inside `launch` would also fire for another machine's launch request, which is DOT-272's to decide. Its time under the run lock would be hidden inside that of `select`; as a step, `loop.log` has its duration.

*Alternative: a pull memoised in the run context, made by whoever asks first.* Once by construction too, but the order would depend on who asks, and the report would not show it.

### D2. What a failure returns depends on whether the task was named

Without `--task` the step always returns `advance`, with the failure as its reason. Anything else would stop Linear and GitHub, or change the run's outcome and exit code after a launch that went well. `label-triage` already does the same with a failed judgement.

With `--task beads:<id>` a failure returns `not-evaluable`. `runSteps` then stops, so `launch` does not run and needs no change. It is `not-evaluable` and not `wait` because the runner could not find out, as with an unreachable tracker.

A task loop then goes on without a change in `task-loop-end.ts`: with no `launch` result, no row about the task's state matches, and a retained attempt still ends it, as it should. The summary line reads `✖ not evaluable: beads-pull: <reason>`.

### D3. `select` does not read Beads after a failure

`select` drops the Beads reader from the list it reads, before the first read, and keeps `skipped: [{ source: "beads", reason }]` in its data, the shape `--triage-questions` already uses. It sets it from the start, so a later failure of the step still carries it. The text report shows `skipped: beads: <reason>`.

Consequences:

- **Not a read error.** Linear and GitHub go on.
- **No task is stuck.** A Beads task has no exclusion in that iteration, so nothing goes to `loop.stuck` and no `⚠ stuck` line appears. Stuck tasks told before are not told again when Beads is back, because `loop.stuck` keeps them. The `need you` count leaves them out meanwhile.
- **Merges by hand.** A Beads task in `ready-to-merge` whose pull request a person merged is not finished in that run. The first run whose pull works finishes it. Closing a task on data known to be old, or in a database with a conflict, is what this change avoids.
- **The no-loop line.** `noLoopNotice` returns null while `skipped` names a source, so the loop keeps the line for the first iteration that read every enabled source. Otherwise the Beads tasks with `no-loop` would never be named in that loop.
- **The reason of a `wait`.** The counts per exclusion come first, then `beads skipped: <reason>`. With no excluded task, the skip is the only reason, in place of `no open task`, which could be false.

*Alternative: read the old data and exclude each Beads task with a reason of its own.* It would keep the counts and the no-loop line. It also means three `bd` reads for tasks that cannot be used, hundreds of report lines with one same reason, a new exclusion with its place in the order, and a failure of the whole step if a database in conflict cannot be read.

### D4. `label-triage` reads the result; the record keeps its own condition

`startTriagePhase` keeps only the clear of `triage-unpushed.json`, still with `--apply` and without `--no-handoff`, whatever the pull did. The Beads questions are skipped when the record could not be cleared or the step's result is a failure, with today's texts. The step still triages the Beads tasks it reads from the local copy, as today after a failed pull.

`pullForTriage` stays for `--triage-questions`. The sequence (remotes, pull, conflict) moves to one function that returns `BeadsPullData`, and `pullForTriage` turns it into its text, so the two cannot differ.

### D5. Two minutes at most under the run lock

The pull now runs while the run lock is held and before the launch. The step passes 55 s as the limit of the pull itself, a constant of its own module. The remote list and the conflict check have 30 s each, and `src/exec.ts` settles a call whose exit is never reported 5 s after its limit. Such a call has failed and ends the step, so those 5 s count once: the worst case is 30 + 55 + 30 + 5 = 120 s instead of 185 s. Measured: 0.2 to 0.7 s, 2.2 to 2.3 s and 0.25 s. The retry of the triage push keeps its 60 s for the same command. The two limits answer to different bounds, so they share no constant. `--triage-questions` keeps 120 s, since it holds no lock.

A run by hand that waited for the lock has a deadline of 9 minutes. It bounds model calls, not tracker reads, and the pull is of the second kind. `launch` still checks the time left before its first write.

### D6. The loop's lines

A module beside `loop/silent-hosts.ts` reads the step's data from the report and keeps one value in `LoopMemory`: nothing, `pull` or `conflict`. An iteration with no `beads-pull` result leaves the value as it was, because it says nothing about the pull.

| Before | This iteration | Line |
| --- | --- | --- |
| nothing | failed, `pull` | `⚠ Beads: the pull failed: <error> · no Beads task is launched until a pull works` |
| nothing or `pull` | failed, `conflict` | `⚠ Beads: a conflict is unresolved: <error> · no Beads task is launched until a person resolves it` |
| `pull` | failed, `pull` | none |
| `conflict` | failed, either | none |
| `pull` or `conflict` | pulled or no remote | `✔ Beads: the pull no longer fails · its tasks can be launched again` |

A failure of kind `unchecked`, a check for conflicts that could not be made, counts as `pull` here, in the line and in the memory.

The error is cut to 160 characters, as in the other lines, and `loop.log` has it whole. A task loop uses the same driver, so it records the same lines in its own notices.

The second row can add one more `⚠` in a stretch that began as a plain failure. A laptop that was offline and then pulls into a conflict is the case: the first line says that it ends by itself, and a conflict does not.

`✔` meant only "an attempt finalised", so the requirement on symbols changes. `⌂` belongs to the hosts, and a loop with none has this line too.

## Assumptions (AFK, no human asked)

- **A1.** The pull may be a step of its own, with its own entry in the report and its own step line (D1). The definition leaves the place open.
- **A2.** After a failed pull, a named launch is `not-evaluable` with exit code 3 (D2). The definition only says that nothing is launched and the report says why.
- **A3.** A Beads task merged by hand is not finished while the pull fails (D3).
- **A4.** The no-loop line waits until Beads is read (D3). While the pull keeps failing, no task's `no-loop` is named, Linear's included; the `⚠` line says that Beads is out.
- **A5.** A conflict that follows a plain failure is told once more (D6). The definition asks for one `⚠` line when the pull starts to fail. This keeps its purpose, no line per iteration, and tells the person the one thing they must act on.
- **A6.** The pull is cut at 55 s (D5). The definition keeps "the existing pull", and the grill's handoff suggested a shorter cap.
- **A7.** A host's launch request makes no pull, since no Beads task reaches a host today.
- **A8.** The line that says the pull no longer fails starts with `✔` (D6). The definition gives a symbol only to the failure. No command text or relay reads `✔` as "an attempt finalised".
- **A9.** While the pull fails, stuck Beads tasks leave the `need you` count (D3), since `select` does not see them.
- **A10.** (Implementation.) `bd` 1.3.4 can settle a same-field edit on both sides by itself: in the trial, on embedded databases with edits seconds apart, the title, the description, the priority and the status each went to the last write, with a notice, and the pull succeeded. Its help says that its resolver may still decline such a case, and other storage modes were not tried. A task deleted on one side and edited on the other was declined: exit 1, "merge conflicts in issues require operator resolution", working set restored. Task 4.1 tries that collision instead. The behaviour of the step does not change.
- **A11.** (Implementation.) `bd conflicts list` is empty after such an aborted pull, so the reason comes from the pull's own error, as the existing primitive already did. The next pull finds the same conflict again.
- **A12.** (Implementation.) After a conflict, a plain failure leaves the loop's memory at `conflict` (D6), so a conflict that returns before any pull worked is not told again.
- **A13.** (Implementation.) The helper that finds the failure in a list of results lives in `src/beads-pull/result.ts`, with the data's type, and not in the step's module (D1), so that its readers do not import the step.
- **A14.** (Implementation.) `select`'s text report puts each of its reasons on one line, whatever the source of the text, and not only the one about Beads, since the error of a pull can have several lines.
- **A15.** (Implementation.) The README still counts "six steps" and names `beads-pull` beside `dispatch`, as a step that only some runs have, which is how "Ordered steps stop at the first non-advance" words it.
- **A16.** (Verification.) A check for conflicts that fails, or whose output cannot be read, has its own kind, `unchecked`. The step's reason and the triage texts keep the conflict wording for it. The loop's line and memory take it as `pull` (D6): it found no conflict, so there is nothing to ask a person to resolve, and a real conflict found later is still told.
- **A17.** (Verification.) The change proposed 60 s for the pull, and it is 55 s (D5). With 60 s, a call whose exit is never reported could make the step end after about 125 s, past the 120 s of the spec.

## Risks / Trade-offs

- [Every iteration merges remote changes into the local database, so a conflict can appear at any time and not only at a loop's start] → the runner never resolves it; it stops launching Beads tasks and says so once. It stays until a person acts.
- [A database in conflict may not be readable, and `label-triage` still reads it and fails closed for every source] → as today after a failed pull. It runs after the launch, so it cannot stop one; a run then exits with 3 and shows the launch.
- [A pull that hangs holds the run lock up to 2 minutes in each iteration] → a run or iteration that starts meanwhile waits up to 5 minutes for the lock. The step's duration is in `loop.log`.
- [What the runner writes to Beads on this machine is still not pushed, so another machine can take the same task] → a non-goal. This change closes the other direction.
- [A task changes between the pull and the launch, about 90 s in the loop] → the window was the loop's whole life. `launch` reads the task again, but only from the local copy.
- [DOT-272 (#255) also changes "Notice symbols" in `autonomous-loop`, and pushes from the hosts before the pull] → it waits for this change. Whichever is archived second merges both texts of that requirement. The pull has its own requirement for its detail lines, so nothing else overlaps.
- [Tests and tools that list the steps by position] → the step exists only when a sync is wired, which most tests do not do. `run-nobody-to-ask`, a recorded eval, keeps its old report, as its graders do not read the steps.

## Trial with the real `bd` (task 4.1)

`bd` 1.3.4, two throwaway databases that share a local directory as their remote, and a state directory, configuration and workspace root of their own. The session, tracker and model commands were stand-ins that fail, so nothing could start. No run created an attempt.

| The other database | `--apply --no-handoff` | `--apply --task` |
| --- | --- | --- |
| no change (control) | excluded as repository | not tried |
| adds `taken` | excluded as taken | `launch` waits: taken |
| adds `no-loop` | excluded as no-loop | not tried |
| closes the task | not read as open | `launch` waits: not an open task |
| remote moved away | `beads skipped: the pull failed: …` | not evaluable, exit 3 |
| edits the title, edited here too | pulled, last write wins (A10) | not tried |
| deletes the task, edited here | `beads skipped: a conflict is unresolved: …` | not evaluable, exit 3 |
| adds `taken`, with unpushed writes here to other tasks | excluded as taken, local writes kept | not tried |

The last write also wins on the status: a task closed on the other side and then set to `in_progress` here, unpushed, stayed `in_progress` after a pull that succeeded. So a close that is older than a local, unpushed status change can be lost in the merge, and the step cannot tell. `taken` and `no-loop` are labels, which merge apart from the status.

## Migration Plan

None. The step takes effect with the release, when the loop restarts on it. Going back is reverting the change; no file or label is left behind.
