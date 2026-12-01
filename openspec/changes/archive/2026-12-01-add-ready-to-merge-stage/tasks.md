# Tasks

## 1. Baseline

- [x] 1.1 Verify the starting point: `bun run test`, `bun run typecheck`, `bun run lint:fallow` and `bun run lint:markdownlint` pass before any code change, and the branch already holds the grill's documents (glossary terms Ready to merge, Merge slot, Work slot, Wrap-up and Stage label; the consequence added to ADR 0004). Verify by running the four commands and reading the two files.
- [x] 1.2 Confirm with the user that `add-external-review-stage` is archived, or will be before this change (design D13). Verify that `openspec/specs/` holds its requirements, or record the user's answer in the stage summary.

## 2. Configuration

- [x] 2.1 Add `runner.merges` and the optional `merge` block (`method`, `askAgainIterations`) to `config.ts`, `config.defaults.json` and `config.example.json`, and document both in the README's configuration section. Verify with `config.test.ts` and `runner-settings.test.ts`, one test per scenario of the label-contract deltas "Optional configuration blocks with shipped defaults" and "Runner settings" and of the ready-to-merge-stage requirement "Merge settings", every existing test unchanged.

## 3. Ports

- [x] 3.1 Add `findAny` and `merge` to the pull-request port and its GitHub adapter, and the pull request's state and `mergeStateStatus` to `state`, retrying `UNKNOWN` with the read-back delays (design D2, D3). Verify with `github.test.ts` on a fake `Exec`: the command or query of each operation, an open, a merged and a closed pull request, each merge state, `UNKNOWN` settling on a retry and staying unreadable, and a failed call reported with its label. Fixtures come from real responses with every machine and account detail removed.
- [x] 3.2 Add `closeTask` to the tracker port and its Linear, Beads and GitHub adapters (design D3). Verify with each adapter's test on a fake `Exec`: the command, the Linear completed state read from the team, an already closed task, and a failed call naming its command.

## 4. Merge guards

- [x] 4.1 Implement `merge/guards.ts` (design D2): the reading, the first failure with its reason, and `unreadable`. Verify with unit tests on a fake port, one per scenario of "Merge guards" and "Ready to merge prerequisites".

## 5. Slots and selection

- [x] 5.1 Add the merge kind to `capacity/step.ts` and its report, and document the three kinds in the README's slot section. Verify with `capacity/step.test.ts` and `render.test.ts`, one test per scenario of the slot-limits deltas "Kinds of slot", "Slot limits" and "Only the loop is bound", every existing test unchanged.
- [x] 5.2 Support `ready-to-merge` in `select/stage.ts`. Verify with `stage.test.ts`, `step-stage.test.ts` and `candidates.test.ts`, one test per changed or new scenario of the work-selection deltas "Next stage of a task" and "Most advanced stage first".

## 6. The stage

- [x] 6.1 Add `ready-to-merge` to `STAGE_IDS` and the attempt schema, and the optional `deferred` check to the stage contract. Verify with `attempts/record.test.ts` and `stages.test.ts`, one test per scenario of the stage-sessions delta "An attempt".
- [x] 6.2 Implement `stages/ready-to-merge/` (design D12): prerequisites, the change reading, the agent arguments, the completion checks and the prompt, and register it. Verify with `ready-to-merge.test.ts`, one test per scenario of "The ready to merge stage", "What the prerequisites read reaches the question", "The ready to merge prompt", "The stage never merges by hand and never changes the branch" and "Ready to merge completion".
- [x] 6.3 Accept the marker outcome `deferred` in `attempts/result.ts` and reconcile (design D6). Verify with `result.test.ts` and `reconcile.test.ts`, one test per scenario of the stage-sessions delta "Completion needs two proofs" and of "A deferred merge completes its attempt".

## 7. The merge

- [x] 7.1 Add the row `ready-to-merge` to the transition table (design D1), the merge question (design D4) and `--from ready-to-merge` to transition mode. Verify with `transition.test.ts`, one test per new scenario of the autonomous-run delta "Transition mode", of the label-contract "Leaving ready-to-merge always needs an answer" and of "The merge question", every existing transition test unchanged.
- [x] 7.2 Apply the answers `merge@<head>` and `later` in answer mode (design D5, D6). Verify with `transition.test.ts` on fakes, one test per scenario of the autonomous-run delta "Transition answers", the label-contract delta "A transition replaces the stage", and of "Merging", "A merge cut short is finished" and "Answering Later".
- [x] 7.3 Publish the logbook entry of a merge (design D8). Verify with `logbook.test.ts` or a test beside the merge, one per scenario of "The merge leaves a logbook entry", including that a repeated answer posts nothing twice.

## 8. After the answer

- [x] 8.1 Remove a clean workspace when a merged attempt is finalised (design D10). Verify with `reconcile.test.ts` and a test on a temporary repository that drops the `GIT_*` environment, one per scenario of the stage-sessions delta "Finalisation" and of "The workspace is removed after a merge".
- [x] 8.2 Add the exclusion `asked-later` and its report line (design D7). Verify with `candidates.test.ts`, `step.test.ts` and `render.test.ts`, one test per scenario of "A task asked later waits".
- [x] 8.3 Add the exclusion `merged` and, with `--apply`, finish the task (design D9). Verify with `candidates.test.ts` and `step.test.ts` on fakes, one test per scenario of "A pull request merged by hand finishes the task" and of the work-selection delta "The select step".

## 9. Documentation

- [x] 9.1 Write the README's ready to merge stage section and update its tables and lists: transition mode and its exit codes, the transitions, the stage labels, the supported stages, the exclusions, the result marker, finalisation and the upgrade notes. Update `commands/run.md` for the merge question and the answer values. Verify with `bun run lint:markdownlint` and `bun run lint:oxfmt`, and by reading each statement against its spec.
- [x] 9.2 Update the glossary: the intro's list of stages, Stage (its example), Result marker (`deferred`), Transition (the merge always asks), Stage contract (the deferred check), Workspace (removed after a merge) and Ready to merge ("It does not exist yet" removed). Verify with `bun run lint:markdownlint` and that no entry contradicts the specs.

## 10. Integration

- [x] 10.1 Run the whole toolchain: `bun run lint:oxfmt`, `lint:eslint`, `lint:markdownlint`, `lint:knip`, `lint:fallow`, `lint:marketplace`, `typecheck` and `test`, and `openspec validate add-ready-to-merge-stage`. Verify that each exits 0.
- [x] 10.2 Dry check on a real task, with the loop stopped and the user's go-ahead: run `--apply --transition` for a task whose label was set to `ready-to-merge` by hand and record the merge question in `evidence/ready-to-merge-verification.md`; answer `later` and record the attempt's record and the next run's asked-later line. Verify that nothing was merged and no label changed.
- [x] 10.3 Real merge, with the user's explicit go-ahead for that task: launch the stage for it, answer `Merge`, and record in the same file the merged pull request, the logbook entry, the closed task and its labels, the finalised attempt and the removed workspace. Verify each against its requirement.

## Workflow follow-up

- Archive `add-external-review-stage` before this change (design D13). Its archive travels in pull request #129 (branch `chore/archive-external-review-stage`), which also corrects main spec text the review bots flagged: after it merges, rebase on main and check that every MODIFIED block of this change still copies the text in force.
- `add-qa-stage` (DOT-187) modifies the same requirements as this change: Transition mode and Transition answers (`autonomous-run`), A transition replaces the stage (`label-contract`), and parts of `work-selection` and `stage-sessions`. The archive replaces a requirement's whole text and git shows no conflict, so the change whose pull request merges second rebases on main and rewrites its MODIFIED blocks on the text the first one left, before it archives.
- After the archive, correct the Purpose of `openspec/specs/slot-limits/spec.md`, which still says "two kinds".
- Bring DOT-147 (wrap-up) up to date if anything here changed what wrap-up must guarantee.
