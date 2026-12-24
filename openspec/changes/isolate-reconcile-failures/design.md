# Design

## Context

See `proposal.md` for the motivation. The code was read on `main` at `1dd96d9`, which is ahead of this branch.

- `reconcile.ts` handles the attempts one by one, and a failure on one already leaves the others to be handled. The stall comes from `summarise`, which turns any entry of `data.errors` into `not-evaluable`; `runSteps` stops there.
- Every per-attempt failure goes through `failed()`: the session search and the abort of a pending attempt, the start of a created one, `observeRecorded` (started attempts and pending cleanups), and the tracker read in `reconcileStarted`.
- The loop's notices show `reconcile`'s reasons only when the iteration stopped at it. The step line `⋯ reconcile` is written before the step runs, so it cannot carry a result.
- `finalised` in `loop/notices.ts` and `reachedStage` in `loop/task-loop-end.ts` recognise a finalised attempt only when it was `started` before the step.

## Goals / Non-Goals

**Goals:**

- One rule for every per-attempt failure, in one place.
- One path for a gone session, whether the attempt was `created` or `started`.

**Non-Goals:**

- Any change to the `launch` step. The task's definition calls it the iteration's last step; since #222 `label-triage` runs after it. The non-goal stands: the next `reconcile` still retries the start.
- Any change to `select`, `capacity` or the attempt record. An attempt that failed keeps an open state, or its pending cleanup, and both steps already count that.

## Decisions

### D1. `summarise` is `advance` whatever the attempts did

`summarise` returns `advance` with the errors first in the reasons, then the usual counts. The two `not-evaluable` returns of `reconcileStep.run` (configuration and `listRecords`) stay as they are. `data.errors` keeps its content, `<attempt>: <error>`.

Alternative: a new outcome such as "advance with errors". Rejected: every consumer of an outcome would need it, and the reasons already carry the failure.

### D2. A failed attempt has its own action

`failed()` reports the action `reconcile-failed` instead of `none`, with the error as the detail. The text report then says what happened, and the loop's notice finds these attempts by their action. "Failed attempt" is a term the glossary avoids for a retained attempt, so the name says that `reconcile` failed.

Alternative: build the notice from `data.errors`. Rejected: that list has no attempt structure, and #224 adds failures to it that belong to no attempt.

### D3. Observe a created attempt only after its start failed

An Agent of Empires session that is created but not started can read as `exited`, so an observation before the start proves nothing (decided in the grill). After a failed start, only `gone` is conclusive.

### D4. Created and gone reuses the started path

The part of `reconcileStarted` after the observation (save the observation, `checkProofs`, `decideFor`, `finalise` or `retain`) becomes one function that both paths call. For a created attempt it runs only when the session is `gone`:

- **finalise:** `gone` already skips the capture and the removal, and the state goes from `created` to `completed`.
- **retain:** the reason is the one a started attempt gets.
- **observe** (a stage this build does not implement): the attempt stays `created` and is reported as failed with the start's error, so the build that implements the stage can still finish it.
- **the tracker read fails:** the attempt stays `created` and is reported as failed.

When a second command fails after the start, the detail holds both errors, the start's first. An attempt that stays `created` after an observation still reports the session that was seen.

### D5. The loop adds one detail line per failure

`iterationNotices` records `⚠ reconcile failed <attempt>: <error>` among the attempts' lines, on every iteration. `⚠` is already the symbol of a failed update check, so the notice symbols do not change.

Alternative: put the failures in the summary line. Rejected: that line says what the iteration launched or why it did not.

### D6. A finalised attempt is told from `created` too

`finalised` and `reachedStage` accept `created` as well as `started` as the state before. They still leave out `completed`, which is a cleared cleanup.

## Assumptions

Made without a person, for the reviewer to check:

- **A1.** "The reconcile line names each failed attempt on every iteration" means the step's reasons in the report and the log, plus a detail line in the loop's notices (D5). Without that line, a person following the loop would no longer see the failure.
- **A2.** A pending cleanup whose session cannot be observed is a per-attempt failure too. The acceptance criteria do not list it, but the definition covers every failure that belongs to one attempt.
- **A3.** A created attempt with a gone session stays `created` when the tracker cannot be read, or when this build does not implement its stage. The definition does not say; a started attempt keeps its state in both cases.
- **A4.** An error of the state directory itself, such as a record that cannot be written, still ends the run as a runner error. It is not a session manager or tracker failure, and later steps write to the same directory.
- **A5.** "Attempt records that cannot be listed" includes records that cannot be read, as today. agentic-task-18kh changes that part.
- **A6.** In a task loop, only the ends that ask whether an attempt of the task is still open wait for one `reconcile` failed on: a task that is not open, lacks a label group or is taken. The other ends, such as `triage-me` or a split, keep the rule they have for any open attempt. They can end the loop only when the task lacks `taken`, and they need a person anyway. Task 3.2 first said that no end applies while `reconcile` fails; it was narrowed to these three during the implementation, because the `task-loop` spec defines the others without that condition.
- **A7.** The verification narrowed the requirement "A failure of one attempt fails only that attempt", because as written it contradicted three cases: a failed capture ("Captures are never fatal"), a failed start with a gone session ("Created attempts are started") and a failed removal after both proofs ("Pending cleanup"). "Pending cleanup" names only the session, so the requirement itself now also covers `taken`. The behaviour did not change.

## Risks / Trade-offs

- [A start that fails forever keeps its slot and calls the manager on every run] → Accepted in the grill. Every iteration names it, and a person can discard the attempt.
- [A run by hand exits 0 although an attempt failed] → The report's reasons name the attempt first.
- [#224 (open) also modifies "Detail lines", `summarise` and the loop's notices] → The change that merges second must rebase its delta on the merged text; archiving a stale copy would drop the other's sentence. In #224, a pointer that cannot be read or saved still makes the step `not-evaluable`, so "Failures that make reconcile not evaluable" would need that case as well.
- [#185 (agentic-task-18kh, open) will also change when `reconcile` is `not-evaluable`] → The two are independent, and the overlap is confined to `reconcileStep.run` and the requirement named above.
- [This branch is behind `main`] → The modified requirements read the same on both. The implementation starts by merging `main`.
