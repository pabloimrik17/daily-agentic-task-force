# Tasks

Paths are under `plugins/autonomous/` unless they start elsewhere. Tests that use Git take `gitSync` and `isolatedGit` from `src/stages/test-fixtures.ts`.

## 1. Baseline

- [x] 1.1 Merge `origin/main` into this branch in one merge commit, never a rebase, so that the code of #224 is here (design A8). Verify that `git merge-base --is-ancestor 82a07b3 HEAD` exits 0 and that `bun install --frozen-lockfile`, `bun run typecheck` and `bun run test` pass before any other change.
- [x] 1.2 Check whether #234 has merged. If it has, follow the last sentence on #234 in the design's risks: the fetch becomes one of its shared Git operations, and the requirement on failed reads tells a forge failure apart. Verify by naming in the stage summary which case applied.

## 2. Reading the branch

- [x] 2.1 Write the regression first: a bare origin and two real clones, the second with no local branch and an old `origin/main`, and a `verify` task whose pushed branch adds one OpenSpec change. Assert that `select` finds that change and that `launch` gets a workspace at the pull request's head, with only `wt` faked, by `git worktree add`. Verify that it fails now for the reason in proposal.md, then commit it as `it.fails`, because pre-push runs the whole suite; task 4.1 removes the marker. Mark any other test that lands before its code the same way.
- [ ] 2.2 Add `src/workspace/branch.ts` with the fetch, the listing and the name lookup (design D2, steps 1 and 2), sharing the id cleaning of `branchFor`. Verify with real clones, one test per scenario of "The name of the task's branch", "Several branches of one task", "The branch is read before a launch" (its first two) and "A failed read is never a missing branch".
- [ ] 2.3 Add the plan and the refusals (design D1, D2 steps 3 to 5, D5), moving the worktree parser out of `src/obsolescence/lagging.ts`. Verify with real clones: one test per row of the table in proposal.md, one for a renamed file whose new path an ignored file holds, and one per scenario of "A branch behind GitHub with uncommitted work is refused" and "A branch held by an unusable worktree is refused". Each refusal's test checks the branch, the problem and the remedy in its reason, and that branches and files are unchanged.

## 3. Prerequisites and readers

- [ ] 3.1 Add the shared function of design D1 and call it from `src/select/prerequisites.ts` and from `preconditions` in `src/attempts/launch.ts`; keep the plan in `Plan` and drop the second `branchOf`. Update the fake Git of the select, launch, host and loop fixtures to answer the listing. Verify with tests for each scenario of "A refusal excludes only its task", for "Task launched on another host" and "Branch deleted after a merge", and for an unreadable first reading that keeps today's rules.
- [ ] 3.2 Give `StageEnv` the commit, and read it in `changeCheck`, in the lagging check, which loses its own fetch, and in `src/sessions/advice-inputs.ts`, with the branch still named in every message (design D3). Verify with one test per scenario of "What a launch reads of the branch" and with the existing lagging, change and advice tests.
- [ ] 3.3 Update the README where it stops being true: "The check fetches nothing" in the implementation prerequisites, the fetch in the lagging stage label entry, the paragraph on `prerequisites(env)`, the test stage's lack of a network need, and the refusals in the list of what frees a stuck task. Verify with `bun run lint:markdownlint` and by checking each reason quoted there against the text the code gives.

## 4. Preparation

- [ ] 4.1 Change `prepare` in `src/workspace/manager.ts` and `worktrunk.ts` to take the plan, apply it and compare the commit (design D4), and pass the plan from `launch`. Verify with real Git and a fake `wt`: one test per plan, one per scenario of "Preparation ends at the expected commit", and one that `--create` is passed for the `create` plan only. The regression of 2.1 passes without its `it.fails` marker, and a second one does for `proposal`.
- [ ] 4.2 Add the line on how the branch is obtained to the `launch` step's reasons. Verify with a dry-run test on real clones that compares every local branch and the list of worktrees before and after, and with one applied launch per plan.
- [ ] 4.3 Update the README's `WorkspaceManager` and "The branch" paragraphs, with the table of proposal.md and the lookup by id. Verify with `bun run lint:markdownlint`.

## 5. External review and wrap-up on a second machine

- [ ] 5.1 Find the pull request of the waits through the repository and the branch (design D6) in `src/select/wait.ts` and `stageWaitChecks`. Verify with one test per scenario of the `review-bots` delta, one for a `wrap-up` task with no record that waits for replies, one showing that a task with a record costs no fetch, and one showing that two tasks of one repository with no record cost a single fetch in a `select` step, also when it fails. The test "No attempt record" in `src/select/candidates.test.ts` changes with the scenario.
- [ ] 5.2 Update the README's "The wait", the note that a task whose earlier stages ran on another machine waits, and the sentence on a `ready-to-merge` task with no record. Verify by searching the README for "machine that ran its earlier stages" and "ran on another machine".

## 6. Integration

- [ ] 6.1 With the real `wt` and two throwaway clones, run a dry run and then an applied `--stage test` launch for a task whose branch is only on GitHub, with its own state directory and a throwaway task. Verify that the worktree is at GitHub's commit and that no session or label is left behind. If no throwaway task can be used without a person, call `prepare` directly on the clones and record that.
- [ ] 6.2 Run `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:marketplace`, `bun run typecheck`, `bun run test` and `openspec validate continue-task-branch-from-github --strict`. Verify that all pass.

## Workflow follow-up

- Archive the change after the reviews of the pull request are settled, and check that `openspec/specs/task-branch/spec.md` has its purpose.
