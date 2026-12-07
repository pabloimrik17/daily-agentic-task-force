# Tasks

## 1. Baseline

- [x] 1.1 Verify the starting point: `bun run test`, `bun run typecheck`, `bun run lint:fallow` and `bun run lint:markdownlint` pass before any code change. The branch must already hold the grill's documents: the glossary terms Obsolescence check, Quick look, Full judgement, Obsolete task, Drifted task, Cancellation, Last definition, Lagging stage label and Return to the grill, and ADR 0014. Verify by running the four commands and reading the two files.

## 2. Configuration

- [x] 2.1 Add the optional `obsolescence` block with `fullJudgementAfterDays` (an integer of at least 1, default 30) to `config.ts`, `config.defaults.json` and `config.example.json`, and document it in the README's configuration section (design D7). Verify with `config.test.ts`: one test per scenario of "The full judgement threshold" and of the label-contract delta "Optional configuration blocks with shipped defaults", with every existing test unchanged.

## 3. Trackers

- [x] 3.1 Add `cancelTask(id, reason)` to the tracker port and its Linear, GitHub and Beads adapters (design D5). Verify with each adapter's test on a fake `Exec`:
    - the command;
    - the Linear canceled state read from the team, and a team without one;
    - an already closed task;
    - a failed call naming its command;
    - one test per scenario of "Closing as done or by cancellation in each tracker".
- [x] 3.2 Keep `createdAt` on every comment the readers return, and read the task's own creation time in each tracker: Linear through the per-issue `linear api` query, GitHub through `gh issue view --json createdAt`, Beads through `bd show --json` (design D2). Verify with each reader's test on fixtures taken from real responses with every account detail removed.

## 4. The last definition and the threshold

- [x] 4.1 Implement `obsolescence/`: the last definition from the comments and the creation time, the age in whole days, whether the full judgement applies, and the return's reason for grill-me (design D2, D3). Verify with unit tests, one per scenario of "The last definition", "The full judgement" and "The grill opens with a return's reason".

## 5. The lagging stage label

- [x] 5.1 Implement the lagging check (design D6): the branch the run infers for the task, the diff from the default branch, the workspace's uncommitted and untracked changes, the allowlist, the pull request's state, and `unreadable` on a failed read. Verify with unit tests on a fake `Exec`, one per scenario of "A lagging stage label" and "A lagging stage label makes the task stuck".
- [x] 5.2 Add the check to the prerequisites of grill-me and proposal. Verify with `grill-me` and `proposal` stage tests for the scenarios "Lagging stage label", "Implementation already committed" and "Earlier proposal attempt", and with a `select` test showing such a task reported as stuck with the reason. Document the reason in the README's stuck-task section.

## 6. Return mode

- [x] 6.1 Add `--return <attempt-id>` to `args.ts` and `run.ts`, with its usage errors, and implement the return: the preconditions, add `grill-me`, read back, remove `proposal`, read back, finish a cut-short return, write `transition.json` with the answer `return`, and the `autonomous.return.v1` report (design D4). Verify with tests, one per scenario of "Return mode", "Return preconditions", "Return and close reports" and the label-contract delta "The return to the grill".
- [x] 6.2 Accept a task in `grill-me` with no `proposal` in proposal's completion check. Verify with the proposal stage test for "Returned to the grill" and a reconcile test finalising such an attempt.
- [x] 6.3 Document return mode in the README's run modes and in `commands/run.md`, with its exit codes. Verify the documented command against the usage message the code prints.

## 7. Close mode

- [x] 7.1 Add `--close <attempt-id> --as done|cancelled --reason <text> [--link <ref>]` to `args.ts` and `run.ts`, and implement it: the preconditions, the comment first, the close, both read back, no second comment, the other-outcome refusal and the `autonomous.close.v1` report (design D5). Verify with tests, one per scenario of "Close mode", "Close preconditions" and "Return and close reports".
- [x] 7.2 Document close mode in the README and `commands/run.md`, with its exit codes. Verify the documented command against the usage message.

## 8. The prompts

- [x] 8.1 Add the obsolescence check as the grill-me prompt's first section (design D1, D2). The section covers:
    - the quick look, and the full judgement when it applies, with the last definition, its source and the age;
    - the outcomes and their evidence;
    - the close proposal through close mode, after the human's confirmation, naming any open pull request of the task;
    - the drifted opening;
    - the return section when there is one.

    Rewrite "A closed task ends the grill" to use close mode. Verify with `grill-me` prompt tests, one per scenario of the obsolescence-check requirements that name the grill and of the grill-me-stage deltas.
- [x] 8.2 Add the obsolescence check as the proposal prompt's first section (design D1, D2). The section covers:
    - the quick look and the full judgement;
    - the return order: stage summary and persist mode, then return mode, then the logbook entry when the branch has a pull request, then the marker;
    - a failed persist or return mode run once more, then the blocked end without a marker;
    - for a holding task, the one sentence on the check in the stage summary and the logbook entry.

    Verify with proposal prompt tests, one per scenario of "An obsolete or drifted task in proposal preparation", "A failed return ends blocked", "A holding task in proposal preparation" and "Only the grill closes a task".
- [x] 8.3 Document the check in the README's grill-me and proposal stage sections, linking the glossary terms and ADR 0014. Verify that every README link resolves and that `bun run lint:markdownlint` passes.

## 9. Integration

- [x] 9.1 Run the whole toolchain: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run typecheck`, `bun run test` and `openspec validate add-obsolescence-check --strict`. Verify that all pass.
- [x] 9.2 With the person present and the loop stopped, run each mode once on a throwaway task in each tracker:
    - a dry `--task … --stage proposal` launch that shows the check in the prompt;
    - return mode on a task in `proposal`;
    - close mode as done and as cancelled on tasks in `grill-me`.

    Verify each tracker's state by reading it back. Record the evidence in `evidence/`.

## Workflow follow-up

- Close Linear DOT-179 as done by this change once it is merged, with a link to the pull request.
- Archive the change after review. Once this change is archived, fold the return into the main label-contract spec's transitions requirement ("The nine transitions", since `add-wrap-up-stage` is already archived), so it no longer reads as exhaustive.
