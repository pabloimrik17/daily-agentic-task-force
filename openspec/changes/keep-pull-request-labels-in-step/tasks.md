# Tasks

Paths are relative to `plugins/autonomous/` unless they start with `openspec/`. "Tests" are Vitest files beside the code; run them with `bun run test`.

## 1. Before the code

- [x] 1.1 Merge `main`. Copy again, from the main specs as they then stand, every requirement this change modifies or removes, keeping this change's edits. Check whether #234, #239 and #254 have landed and, for #234, whether its change `choose-forge-per-repository` is archived, since both change the same logbook requirement. Correct design D6, D7 and D9 where their code differs from what the design says. Verify with `openspec validate keep-pull-request-labels-in-step --strict`, and with `bun run test` and `bun run typecheck` passing before any code change.

## 2. What a pull request should show (design D1, D2, D3)

- [x] 2.1 Make the trackers' read of one task return `bug` (Beads `issue_type`, GitHub `issueType` in the view only, Linear's label), with the listings unchanged. Verify in the three trackers' tests with recorded answers: a bug task and another one on each; a Beads task labelled `bug` of another type and a GitHub issue labelled `bug` with no type are not bug tasks.
- [x] 2.2 Write the pure function of `src/pull-request/labels.ts` from a task and its source's aliases to the wanted labels. Verify in `labels.test.ts` with one test per row of the table of D2, `bug` both ways, the task after a merge, and one that carries every other contract label, none of which is wanted.

## 3. Bringing a pull request in line (design D4, D5, D6, D8)

- [x] 3.1 Replace `addLabels` in `src/pull-request/port.ts` and `github.ts` with the four operations of D4. Verify in `github.test.ts` the exact `gh` arguments, that no command has `--force` or `--description`, the parsing of recorded answers, a listing over the cap, and the error of each command. If #234 has landed, add them to its operations only GitHub has, and verify that each one fails as unsupported on Bitbucket.
- [x] 3.2 Write the operation: read, compare, create the missing labels, change once. Verify in `labels.test.ts` with one test per scenario of "The pull request labels", "Labels are created on demand" and "One label that fails does not hold back the others", and that nothing but the first read runs when nothing differs.
- [x] 3.3 Write the lookup by branch, the limit of 60 s and the warnings. Verify: no open pull request gives no label command and no warning; a failed lookup, a thrown error and an operation that never ends each give one warning and no rejection. Verify the Bitbucket scenario too: with #234 on `main`, through its trait, once a pull request is found; without it, through a recorded refusal of `gh` in such a repository. Both run no label command and say why.

## 4. Pull-request mode (design D7, D8)

- [x] 4.1 Replace `labelBug` with the operation as the last step of the opening and reuse paths, and give `labels` of the report its new meaning, in text and JSON. Verify in `pull-request.test.ts` with one test per scenario of "Pull-request mode sets the pull request labels" and of the modified report requirement, the opening scenario of "A label failure is only a warning", and the split parent, which still opens and labels nothing.
- [ ] 4.2 Update the README: "What it does" and "The pull-request report" of pull-request mode. Verify by reading them against the specs, and with `bun run lint:markdownlint` and `bun run lint:oxfmt`.

## 5. Stage changes (design D3, D6, D7)

- [x] 5.1 Share one helper that gives a task's latest attempt record between `src/transition/guards.ts`, `src/merge/wait.ts` and this change. Verify that their existing tests pass unchanged.
- [x] 5.2 Call the operation from the applied transition, for transition mode and answer mode. Verify in the transition tests with one test per scenario of "A stage change updates the pull request labels" but the return's, the grill's scenario of "Task without an open pull request", and the two transition scenarios of "A label failure is only a warning"; and that a removed worktree gives no warning.
- [x] 5.3 Call it from return mode, with the pull requests wired in `run.ts`. Verify the return's scenario, the second run after a cut-short return, and that a failure leaves the outcome `advance` with the warning among the reasons.
- [ ] 5.4 Update the README: the transition report, the transition answer and return mode. Verify by reading them against the specs, and with the two linters.

## 6. Launch (design D7)

- [ ] 6.1 Call the operation after `markTask`. Verify in `launch.test.ts` with one test per scenario of "A launch corrects the pull request labels" and the launch scenarios of "Task without an open pull request" and "A label failure is only a warning"; that the first reason stays the launch line when both warnings are present; and, in the reconcile tests, that an attempt it starts touches no pull request label. Verify the other host's warning in the dispatch tests.
- [ ] 6.2 Update the README: the launch sequence, and the warning beside that of the `by-autonomous` label. Verify by reading them against the specs, and with the two linters.

## 7. Merges (design D3, D7)

- [x] 7.1 Make `finishMergedTask` return the task it read back, and call the operation from the merge answer and from the merge by hand, with the aliases wired in `transition/answer.ts` and `select/step.ts`. Verify with one test per scenario of "A merged pull request keeps no stage label" and the merge scenario of "A label failure is only a warning"; that a failed label sets no `retry`; and that a dry run writes nothing.
- [ ] 7.2 Update the README: "Merging" and "A pull request merged by hand". Verify by reading them against the specs, and with the two linters.

## 8. The contract's documentation

- [ ] 8.1 Update "The label contract" in the README: the pull request labels, that they follow the task, creation on demand and its colour, the case rule, and that nothing reads them. Correct the sentences that say `bug` is added only to a pull request the runner opens, and the meaning of `bug` in `contract.ts` if it no longer holds. Add an "Upgrading to the pull request labels" note: nothing to run, each pull request catches up at its next launch or stage change, and labels appear in repositories the bootstrap does not cover. Correct "Upgrading to the bug label" where it says such repositories stay without the label. Verify by reading every hit of `grep -n "relabel\|labels added\|add-label bug" README.md commands/run.md`, and with the two linters.
- [ ] 8.2 Cover "Nothing reads the labels of a pull request" with a test that fails when a file outside `src/pull-request/` calls the port's read of a pull request's labels. Verify that it fails with a made-up offender and passes without it.

## 9. Whole change

- [ ] 9.1 Run `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:marketplace`, `bun run typecheck`, `bun run test` and `openspec validate keep-pull-request-labels-in-step --strict`. All pass.
- [ ] 9.2 From this branch's code, run pull-request mode for the open attempt of this task, against its own pull request, twice. Verify that the pull request carries exactly its task's pull request labels beside any other it had, that the second run changes nothing, and that no label of the repository was created or recoloured. Record both reports, with no absolute path, in `openspec/changes/keep-pull-request-labels-in-step/evidence/own-pull-request.md`.
