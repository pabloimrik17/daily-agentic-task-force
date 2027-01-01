# Tasks

## 1. The base branch (design D1, D2)

- [x] 1.1 Add `pull-request/base.ts` with `readBase`, `fetchBranches` and `fetchedBase`. Test `readBase`: an open pull request into `develop`; none; only a closed or a merged one; one closed between the two reads; `find`, `state` and `defaultBranch` each failing, where the first two never lead to `defaultBranch`. Test the fetch on a real bare `origin`: `origin/develop` missing, outdated, outside a single-branch clone's refspec, and a branch that does not exist. Verify: `base.test.ts` passes.
- [x] 1.2 Make `ahead` and `commitsSince` of the GitHub port fetch the base they are given through the helper. Test: `commitsSince` leaves out commits that `origin/<base>` lacked until the fetch, and a failed fetch is its error. Verify: `github.test.ts` passes.
- [ ] 1.3 Document the rule in the README, in a section "The base branch" the other sections link to: how it is found, the fetch, and that a failure is reported and never replaced by the default branch. Correct the prerequisites list that says both read the default branch. Verify: `bun run lint:markdownlint` and `bun run lint:oxfmt` pass.

## 2. Transitions, prerequisites and the merge question (design D3, D5)

- [x] 2.1 Before changing a caller, add the shared fixture of design D5 (a bare `origin` with `main`, a `develop` ahead by code, an active change and an archived one, and a task branch cut from `develop`), and write its tests for leaving `implement`, leaving `wrap-up`, the change check of the OpenSpec stages, the prerequisites of `wrap-up` and `ready-to-merge`, and the merge question, each with a pull request into `develop`. Verify: every one fails, for the reason the task reports.
- [x] 2.2 Use `fetchedBase` in `transition/guards.ts` (`readChange` and `uncheckedTasks`), and remove `defaultBase`. Test: an unreadable pull request and a failed fetch are each a reason, and nothing is written. Verify: the tests of 2.1 for the guards and `src/transition` pass.
- [x] 2.3 Use it in `stages/openspec-stage.ts`, `stages/wrap-up/read.ts`, `stages/ready-to-merge/read.ts` and `merge/question.ts`. Let `readBranchChange` fetch only the task's branch, through the helper. Correct the comments that call the base the default branch, `openspec-change.ts` included. Test: an unreadable pull request and a failed fetch are unreadable at each stage. Verify: the tests of 2.1 and `src/stages` and `src/merge` pass.
- [ ] 2.4 Update the README: the table of the guards and the paragraph after it, "Implementation prerequisites" (the error's text, and that the check now fetches), and the fetch in ready to merge's prerequisites. Verify: both lints pass.

## 3. The lagging label, the modes and the advice (design D3)

- [ ] 3.1 Use `fetchedBase` in `obsolescence/lagging.ts`. Test on the shared fixture: a task in `proposal` with a draft pull request into `develop` and one ADR commit does not lag; the same branch with a code commit does; an unreadable pull request is unreadable. Verify: the first test fails before the change, and `src/obsolescence` passes after it.
- [ ] 3.2 Use it in `publish/prepare.ts` for the final diff and the change. Test: with a pull request into `develop` the diff holds only the branch's files, for a code review and for a wrap-up that archived its change; an unreadable base posts nothing. Verify: `publish.test.ts` passes.
- [ ] 3.3 Use `readBase` in `logbook/logbook.ts`. Test: with a pull request into `develop` the header leaves out the commits of `develop` merged since the start; an unreadable base publishes no entry. Verify: `logbook.test.ts` passes.
- [ ] 3.4 In `pull-request/mode.ts`, replace the steps `readBase` and `findOpen` with the shared `readBase`. Test: a reused pull request into `develop` is reported with the base `develop`, and the default branch is not read; a new one is opened against the default branch; an unreadable base stops the mode before it writes. Verify: `pull-request.test.ts` passes.
- [ ] 3.5 In `sessions/advice-inputs.ts`, take the port instead of `defaultBranch` and use `fetchedBase`; pass it from `attempts/launch.ts`. Test: the diff is measured from `develop`; an unreadable pull request and a failed fetch leave the figure unknown, record the error and do not stop the launch; the 15-second limit still holds. Verify: `advice-inputs.test.ts`, `launch.test.ts` and `launch.advice-deadline.test.ts` pass.
- [ ] 3.6 Update the README: the lagging label's fetch, the `base` row of pull-request mode's report, what publish mode reads, and the advice's inputs. Verify: both lints pass.

## 4. The review team (design D4)

- [ ] 4.1 In `review-team/subject.ts`, tell "no pull request" from a failed read, use the default branch for a detached `HEAD`, and fetch the base it finds. Test: an open pull request into `develop`; none; a closed one; a login error, a network error and unparseable output each stop the plan with an error that names `--base`; a given base runs neither `gh` nor a fetch; a failed fetch stops the plan. Verify: `subject.test.ts`, `plan.test.ts` and `cli.test.ts` pass, and `/security-review` is still skipped on `develop` with its reason.
- [ ] 4.2 Run `gh pr view --json baseRefName,state` on a real branch without a pull request, and check that its message is the one the code expects. Verify: the logbook entry names the `gh` version and the message.
- [ ] 4.3 Say in `skills/review-team/SKILL.md` and in the README's subject section what the plan does when the base cannot be read. Verify: both lints pass.

## 5. The wording, and everything together

- [ ] 5.1 In the README's wrap-up sections (the merge state, the quiet report, the count of rounds, "The base merge" and the paragraph on the update hold), say "base branch" for the branch a wrap-up merges or conflicts with. Leave the hold's own reason as published. Verify: `rg -n "default branch" plugins/autonomous/README.md` lists only the rule itself, the creation of a branch, the opening of a pull request, a branch with nothing to show, and the hold's reason.
- [x] 5.2 Rename the scenario "Conflict with the default branch" to "Conflict with the base branch" straight in `openspec/specs/` (`autonomous-run`, `ready-to-merge-stage`, `review-bots`) and in this change's `review-bots` delta: OpenSpec refuses a delta that renames a scenario. Verify: `openspec validate --all --strict` passes.
- [ ] 5.3 Search the code, the skills and every spec again for `defaultBranch`, `origin/HEAD` and "default branch". Verify: outside tests and the port, `defaultBranch()` has one caller, `readBase`; the logbook entry lists the mentions left and why each is right.
- [ ] 5.4 Run every check: `bun run lint:oxfmt`, `lint:eslint`, `lint:markdownlint`, `lint:knip`, `lint:fallow`, `lint:marketplace`, `typecheck` and `test`, and `openspec validate compare-with-base-branch --strict`. Verify: all pass.
