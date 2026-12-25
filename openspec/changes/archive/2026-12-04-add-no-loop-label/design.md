# Design

## Context

See proposal.md for the motivation. The select step judges each open task through `selectCandidates` (`select/candidates.ts`): a list of checks that need no read (`BEFORE_DETAIL`: classification, task loop, open attempt, taken, triage-me, labelled this run, unsupported stage, blocked), then the detail read and the checks after it (split, repository, repository prerequisites, waiting for review bots, merged, asked later, no free slot). The first that applies is the task's exclusion. `launch` calls the same function on the one task it is about to launch, whether `select` chose it or the run was given `--task`, without the attempt records, the workspace, the review-bot wait or the merge check, so a supplied task is still refused for classification, taken, triage-me, blocked and split, and for an unsupported stage when `--stage` is absent (`<id> is excluded: <name>`).

The finish of a `ready-to-merge` task whose pull request a person merged is the `merged` exclusion, reached after the detail read for an open task, and directly for a closed task that still carries `ready-to-merge` (`judgeClosed`). The loop's notices come from `loop/notices.ts`: one summary line per iteration and detail lines for finalised and retained attempts, newly marked tasks and stuck tasks; the stuck notices are remembered for the life of the loop's process.

The contract's labels live in `label-contract/contract.ts` (`LABELS`, `UNGROUPED_LABELS`, `COLOURS`, `MEANINGS`; the last two are exhaustive records). Repository inference on Beads treats every label outside `LABELS` as a repository signal.

`add-task-loop` (merged and archived) added `/autonomous:loop --task`, whose passes run as `run --task` does, and its own exclusion (`task-loop`, second in `BEFORE_DETAIL`) for tasks a live task loop follows.

## Goals / Non-Goals

**Goals:**

- One more ungrouped label and one more exclusion, with the smallest change to selection: no new step, no configuration.
- A no-loop task costs selection nothing beyond reading its labels, except one in `ready-to-merge`, which pays the reads that find a merge by hand (D4).
- A named launch stays exactly as it is today for a task without the label.

**Non-Goals:**

- A per-repository rule, inheritance from a parent, or stopping a running session (proposal).
- Any change to label triage's criteria, the `labelling-new-tasks` skill or the stuck notices.

## Decisions

### D1. An ungrouped contract label

`no-loop` joins `taken` and `triage-me` in `UNGROUPED_LABELS`, with an entry in `COLOURS` (`#374151`) and `MEANINGS`. Being in `LABELS` keeps it out of Beads' repository signals and lets the bootstrap create it; configuration aliases for it are rejected like those for the other two. Label triage needs no change: it never derives or asks about an ungrouped label, and `criteria.test.ts` already checks that no ungrouped label is named in `criteria.md`. A configuration rule per repository was rejected in the grill (ADR 0013).

### D2. The exclusion comes before the detail read

The check goes into `BEFORE_DETAIL` after `triage-me` and before `labelled-this-run`, so it follows `task-loop` too. Placed after the detail read, a no-loop task would pay the detail, repository and pull request reads for nothing, and a task whose repository cannot be inferred would be reported as stuck, a notice and a "need you" for a task a person left out on purpose. Placed before `taken` or `triage-me`, it would hide the reason that also blocks a named launch. The report and `EXCLUSION_NAMES` gain `no-loop` in that position. Since its children are never read, a no-loop parent whose children are all closed is not listed as ready to close; the person who left it out handles it.

### D3. A named launch is told, not inferred

`CandidateDeps` gains `named?: boolean`, set by `launch` only when the run was given `--task`; with it, the no-loop check does not apply. The flag is explicit because the other "only from select" checks are switched off by the absence of what select passes (`records`, `wait`, `merge`), and `launch` also checks a unit select chose: a label added between the two must still refuse it. The task loop's passes reach `launch` with `--task` set, so they are named launches with no change of theirs; `run.ts` gives every iteration of a task loop the run's arguments with `task` set, so `launch` takes the supplied task (`unitOf`, `launch.ts`).

### D4. A merged no-loop task is still finished

When the verdict before the detail read is `no-loop` and the task's next stage is `ready-to-merge`, `judge` judges the task again as if it did not carry the label: the remaining checks before the detail read, the detail read and the checks after it. A `merged` verdict is kept, and the select step finishes the task with `--apply` as it does today; any other verdict gives `no-loop`. So a no-loop task is finished exactly when a task without the label would be, a blocked one included, and only a no-loop task in `ready-to-merge` pays the reads. Moving the whole no-loop check after the merge check was rejected (D2).

### D5. The tasks that carry the label, in the data and once per loop

`SelectData` gains `noLoop`: every open task the step read that carries the label, of every scope, with source, id and title, whatever its exclusion, so a task held for another reason (an open attempt launched by name, `taken`) is still named. The step fills it as soon as the tasks are read, so a later failure that makes the step not evaluable still carries it. The loop keeps, beside the stuck tasks it has told, whether it has recorded the no-loop line; the first iteration whose select step read the tasks records `⏭ no-loop <n>: <names>` after its other detail lines (the first five in the order of the report, then `…`, as `triage-me +n` does) and sets it. Every scope is named, unlike the stuck notices, because a task of the other scope can still be selected as an exception. A new process starts with it unset, so each start of the loop names them again. `⏭` is a new kind in the notice symbols, because `⚠` is for what needs the person. Listing them in every iteration was rejected in the grill as noise.

### D6. Documentation and release

The README's label contract section stops advising `taken` for work by hand and advises `no-loop`, describing `taken` as the runner's mark that a person adds only to block every launch, their own included. The colour table, the `select` step's exclusion list, the supplied task section, the loop's notices the JSON data, and the upgrade notes (run `/autonomous:run --bootstrap-labels`) follow; so does the external review upgrade note that says to mark a task `taken` to keep it out. The release is a minor with no update hold: nothing changes until a person adds the label.

## Risks / Trade-offs

- [A label forgotten on a task keeps it out for good] → the loop names every task that carries it each time it starts, and every selection report lists the ones it left out.
- [The label cannot be added on Linear or GitHub before the bootstrap creates it] → the upgrade notes say to run the bootstrap; the bootstrap itself is a real tracker write the person runs.
- [`add-task-loop` changes the same exclusion list and docs] → this change is rebased on it before any code, and every MODIFIED block is copied again from the main specs as they then stand.
- [ADR numbers collide across open branches: 0011 is on `main` (QA), and the open `add-task-loop` and `add-wrap-up-stage` branches claim 0011 and 0012] → this change uses 0013; whichever branch merges later renumbers, links included.
- [A no-loop task in `external-review` keeps an open pull request with no rounds] → accepted in the grill: it waits for a named launch or the label's removal, and nothing is lost.
