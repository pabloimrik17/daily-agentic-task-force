# Design

## Context

See proposal.md for the motivation. The grill of DOT-186 fixed the behaviour; this document fixes how it fits the code.

What exists today:

- `ready-to-merge` is a stage label with no stage id: `STAGE_IDS` (`stages/stage.ts`) leaves it out, `select/stage.ts` does not support it, and the attempt schema rejects a record that names it.
- The transition table (`transition/table.ts`) maps a stage to the next stage label. Its last row is `external-review → wrap-up`. Transition mode (`transition/mode.ts`) asks or applies by the autonomy; answer mode (`transition/answer.ts`, `apply.ts`) applies and reads back.
- The result marker accepts `completed`, and `round-ended` for a stage that declares `roundEnded` (`attempts/result.ts`, `stages/stage.ts`). An ended round also needs a persistence receipt and a publish receipt.
- `capacity/step.ts` counts two kinds of slot, grill and work.
- The pull-request port (`pull-request/port.ts`) finds only an open pull request, reads its draft flag, head, check runs, threads and reviews, and cannot merge. A tracker (`label-triage/trackers/tracker.ts`) cannot close a task.
- `select` already reads a pull request for one exclusion, waiting for review bots, through the task's latest attempt record (`select/wait.ts`, `select/candidates.ts`), and with `--apply` marks a draft ready.
- Reconcile's finalisation keeps the workspace; only discard with `--release-workspace` removes one (`attempts/discard.ts`, `workspace/`).
- `add-external-review-stage` is merged and not archived: the main specs do not hold its deltas yet.

## Goals / Non-Goals

**Goals:**

- Reuse the transition and answer modes for the merge, so the session has one way to ask and one way to apply.
- Keep every decision of the merge in code: the session relays a question and an answer.
- Leave every other stage's behaviour unchanged: its `Later`, its guards, its marker.

**Non-Goals:**

- Anything wrap-up owns (DOT-147): the archive, the unchecked tasks after the merge, dismissing a review that requests changes.
- Deleting branches, local or remote. GitHub deletes the remote one where the repository says so.
- A loop flag for the merge slot limit.

## Decisions

### D1. The merge is a row of the transition table with no target

`TransitionTarget.to` becomes `StageLabel | null`, and `asks` gains `"merge"`. The row `ready-to-merge` has `to: null`, `asks: "merge"`, `guarded: true` and persists nothing. `accepts` takes `merge@<sha>` or `later` for that row. `APPROVAL_VALUES` keeps reading only the approval rows.

Alternative: a mode of its own, `--merge`. Rejected: it would repeat the id shape, the handoff, `--from`, the read-back and the record of the answer, and the grill chose the transition.

### D2. Merge guards, one function, three callers

`merge/guards.ts` reads, through the port: the pull request of the branch in any state, its draft flag, whether its base branch requires a merge queue (`isMergeQueueEnabled`), its head, the check runs of the head (failed or unfinished, as `review-bots` classifies them for the external review's exit guard), the unresolved threads, and `mergeStateStatus`. It returns the reading or the first failure, with `unreadable` set when a read failed. The stage's prerequisites, transition mode and the merge answer call it. The first two pass the reading on to the question; the third compares the head with the answer's.

`mergeStateStatus` is read last and required to be `CLEAN`: it covers what the other guards do not name (a required review, a review that requests changes, a branch behind where the ruleset requires it). The named guards run first so the reason is specific when they can give it. GitHub computes the state lazily and may answer `UNKNOWN`: the read retries with the existing read-back delays (`read-back.ts`) and then reports unreadable.

A base branch that requires a merge queue fails the guards. GitHub reports such a pull request `CLEAN`, and there `gh pr merge` queues it or enables auto-merge by itself instead of merging it, whatever the method and without `--auto`.

### D3. The port grows by three operations

- `findAny(branch)`: the pull request of a branch in any state, the newest first, with its state (`OPEN`, `MERGED`, `CLOSED`). `find` stays as it is.
- `state(number)` also returns the pull request's state, `mergeStateStatus` and `isMergeQueueEnabled`.
- `merge(number, { method, head })`: `gh pr merge <n> --<method> --match-head-commit <head>`, with no `--delete-branch` and no `--auto` or `--admin`.

A tracker gains `closeTask(id)`: `linear issue update <id> --state <completed state>`, `bd close <id>`, `gh issue close <n> --reason completed`. The Linear state is the team's first state of type `completed`, read with the read-only API query the adapter already uses for a viewed task's state type.

### D4. The question carries the head, and the answer brings it back

`Merge` has the value `merge@<full head sha>`. Answer mode is a separate invocation and holds no memory of the question, so the value is how it learns which commit the human saw. It refuses a different head before it merges, and `--match-head-commit` closes the gap between that check and the merge.

Alternative: store the head in the attempt's directory. Rejected: a task answered with no open attempt would have nothing to compare, and the value is already the channel.

### D5. What applying the merge does, in order

1. Guards (D2). If the pull request already reads `MERGED`, skip to 4: this is the retry of a merge cut short.
2. Compare the head with the answer's.
3. `merge`, then read the pull request back as `MERGED` with the read-back delays.
4. `closeTask`, then remove `ready-to-merge`, then read the task back as closed and without the label.
5. Write the record of the transition in the open attempt, as every transition does.
6. Publish the logbook entry (D8).

A failure in 1 to 4 makes the answer `failed` and stops. 5 and 6 never change the status. The task is closed before the label is removed: a failed close leaves an open task that still carries `ready-to-merge`, which the next answer, or the merged-by-hand rule (D9), finds and finishes. A failed removal leaves a closed task with the label, which selection still lists for the merged-by-hand rule (D9) alone, so the next run finishes it once no attempt holds the task: while the ready-to-merge session is open, its repeated answer does.

### D6. `Later` and the marker `deferred`

`Later` has the value `later`, unlike the approval question's null, because it must reach answer mode to be recorded: the record's time starts the wait. Answer mode writes `transition.json` in the open ready-to-merge attempt with the answer `["later"]`, the time and `by: human`, and reports `applied`. The requirement "An applied transition leaves a record" is not modified: its scenario "Later" describes the null value, which never reaches answer mode.

`MarkerOutcome` gains `deferred`. `Stage` gains the optional check `deferred(task)`, declared only by this stage. Reconcile accepts the outcome for a stage that declares the check, and completes the attempt when the check holds and the attempt's `transition.json` holds `later`. It needs no persistence or publish receipt.

Alternative: reuse `round-ended`. Rejected: its completion needs two receipts this stage never writes, and a merge question is not a review round.

### D7. The asked-later wait

`merge/wait.ts` reads the task's latest ready-to-merge attempt record, as `select/wait.ts` does for the external review. When its `transition.json` holds `later` at time `t`, the task is excluded as `asked-later` while `now < t + askAgainIterations × interval`. The interval is the loop's effective one in an iteration (`--interval` over the file) and `runner.intervalMinutes` otherwise. The exclusion sits where waiting for review bots sits, is skipped for a supplied task, and is not stuck. The report gives the end of the wait in the machine's time zone, as the loop's notices do.

The record is local, so another machine does not know the answer and may ask again. Accepted: the machine scope already keeps a task's work on one machine.

### D8. The logbook entry of a merge

Log mode publishes on an open pull request and takes its body from the agent. After the merge the pull request is closed, and the grill wants the entry composed by the run. So applying the merge posts the comment itself: the header from `logbook/header.ts`, built from the attempt's record when there is an open attempt, then a fixed body with the answer's time, the head and the method. When the pull request already read `MERGED` (D5 step 1), the run merged nothing and does not know how it was merged, so the body names no method and says nothing was merged on that answer. It carries the logbook marker, so a repeated answer does not post it twice. With no open attempt the header is left out.

### D9. A pull request merged by hand

In `select/candidates.ts`, before the asked-later check, a task in `ready-to-merge` with an attempt record has its branch looked up with `findAny`. `MERGED` excludes it as `merged`. With `--apply`, `select` runs step 4 of D5 and removes the workspace as D10 does. This is the second write `select` makes, after marking a draft ready, and the first to a tracker, which is why the select step's requirement is modified.

Alternative: a session that finds the merge and finishes. Rejected in the grill: nothing is left to ask.

The select readers also list a closed task that still carries `ready-to-merge`, and only this rule looks at it: a finish whose label removal failed after the close is tried again by the next run, and a closed task the rule does not find merged is left out. A closed task an attempt still holds is left out before the rule runs, as an open one is excluded as `open-attempt`: the session's repeated answer finishes it, and reconcile removes the workspace the session runs in, which the rule would otherwise remove under it. Launch and pull-request mode take no closed task.

A task with no attempt record on this machine is not looked up: nothing names its branch. It reaches launch, where the prerequisites report a merged or missing pull request as failed, and the person closes it.

### D10. Removing the workspace

`workspace/` gains a removal that runs `git worktree remove <path>` with no `--force`, after checking `git status --porcelain` is empty, both with `-c status.showUntrackedFiles=all` so a configuration that hides untracked files cannot hide them from either check, and never touches the branch. Reconcile calls it after finalising a ready-to-merge attempt whose marker is `completed`; a refusal or failure is a note. It cannot run inside the session, whose working directory is the workspace.

### D11. Slots and selection

`capacity/step.ts` gains the kind `merge` (stage `ready-to-merge`), with `runner.merges` from the file or the default, and `wait` only when the three kinds are full. `select`'s no-free-slot exclusion already works per kind. `ready-to-merge` joins `SUPPORTED_STAGES` and is already last in `STAGE_ORDER`.

The most-advanced-stage rule keeps only `ready-to-merge` candidates when one exists. With every merge slot full they are excluded as no free slot first, so work goes on. With a free merge slot, one iteration launches the merge question before any work: one iteration's delay per task, accepted.

### D12. The stage and its prompt

`stages/ready-to-merge/`: `stage.ts` (prerequisites from D2 plus the change reading, `agentArgs` `--model sonnet --effort low` for claude and none for codex, `completed: task.closed`, `deferred`), `read.ts` (the branch's change, read from git after `git fetch origin <base> <branch>`: the files `origin/<branch>`, the pull request's head, adds under `openspec/changes/` since its merge base with `origin/<base>`, archived ones included, so an archived change is found under `changes/archive/`; its unchecked tasks come from its `tasks.md` as `git show` reads it on `origin/<branch>`; a repository with no OpenSpec root adds none, so gives none, and a branch that adds more than one change is not met) and `prompt.ts`. The prompt is short and closed: request the transition with `--from ready-to-merge`, ask the handed-off question with the question tool, pass the choice to answer mode, write the marker by the outcome, stop. It forbids `gh pr merge`, edits, commits and pushes.

### D13. Order of archives

The MODIFIED requirements of `autonomous-run` (Transition mode, Transition answers), `label-contract` (A transition replaces the stage), `work-selection` (Next stage of a task, Most advanced stage first) and `stage-sessions` (Completion needs two proofs) were written from the deltas of `add-external-review-stage`, not from the main specs. That change must be archived before this one; archived after, it would overwrite these requirements with its own older text.

## Risks / Trade-offs

- [The runner merges to the default branch] → Only on a human's answer naming the head commit, after guards that include GitHub's own verdict, with `--match-head-commit`, never with `--admin` or `--auto`.
- [A task closed by mistake] → The task is closed only after the pull request reads back as merged. Reopening it is a tracker action.
- [A merge slot held for days by an unanswered question] → It holds no work slot, the limit is 2, and `Later` frees it. No timeout, as the grill decided.
- [`mergeStateStatus` `UNKNOWN` or `UNSTABLE`] → `UNKNOWN` is retried and then unreadable, so the task comes back by itself. `UNSTABLE` (a non-required check failing) fails the guards: the named check guard reports it first.
- [The workspace of a hand session removed] → Git refuses to remove a dirty worktree and nothing is forced; a clean worktree with a session open in it is removed, and that session loses its directory. Accepted: after the merge nothing is left to do there.
- [Until wrap-up exists nothing guarantees the guards] → They are checked here, at launch and at the merge, whoever set the label.
- [The strict validation warns about three long requirement texts] → They are the existing texts of `add-external-review-stage`, kept whole under MODIFIED.

## Migration Plan

1. Archive `add-external-review-stage` before this change (D13).
2. `ready-to-merge` exists on the trackers since the declared stages; no bootstrap is needed.
3. Additive configuration: a file with no `merge` block and no `runner.merges` takes the shipped defaults. A minor release.
4. A loop on an older version keeps excluding `ready-to-merge` as an unsupported stage. It does not read a `ready-to-merge` attempt record: stop it, or let the update check restart it, before the first attempt of this stage is launched on the machine.
5. Rollback: revert the release. Tasks keep `ready-to-merge` and are merged by hand, as today. The older runner's loader rejects a `ready-to-merge` attempt record and every run then fails to list attempts, so before running the reverted release move aside every `<state>/attempts/<source>/<task>/ready-to-merge/` directory (out of `<state>/attempts`; never leave one in place).
