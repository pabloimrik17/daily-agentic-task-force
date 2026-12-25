# Adversarial review of the review team's report

The record of the adversarial review of the review team's report on `add-ready-to-merge-stage`,
asked by the user on 2026-11-30.

- **Subject:** the branch `feature/add-ready-to-merge-stage` against `main`, from the merge base
  `0aaa36b` to `10ff1bb`.
- **References:** the change's proposal, design, tasks and delta specs.
- **Report:** the review team's report of 2026-11-30 at `10ff1bb`, tier L. `walkthrough`,
  `code-review`, `coderabbit`, `tests-lens` and `security-review` ran; `codex` was skipped: "The
  'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account." 48 findings (7
  CRITICAL, 16 WARNING, 25 SUGGESTION) and 5 doubts. No reviewer reported again.
- **Severities:** CRITICAL, WARNING, SUGGESTION. **Floor:** CRITICAL (the user's answer).
- **Later reviews:** none.
- **A human follows the review:** yes. The user saw the triage and approved it unchanged ("ok")
  before the refutation. Four decisions were put to the user with the triage and were not answered:
  zero check runs (F33), a Later answered outside an attempt (doubt `walkthrough-10`), a merge
  answer for a pull request merged on another head (doubt `tests-lens-14`), and a narrower scope.
  The triage ran as shown.
- **Teammates:** seven refuters, each given a group of findings by area, and one fixer and one
  checker for each fix attempt, each started fresh. Fixes ran one at a time. The orchestrator made
  every commit.

Paths that start with `src/` or `commands/`, and `README.md`, are in `plugins/autonomous/`. Paths
that start with `specs/`, and `design.md` and `proposal.md`, are in
`openspec/changes/add-ready-to-merge-stage/`.

## Summary

| Id   | Severity                        | Destination | Refutation | Outcome                                                      |
| ---- | ------------------------------- | ----------- | ---------- | ------------------------------------------------------------ |
| F1   | CRITICAL, WARNING               | fix         | survives   | fixed in `d462366`, fix check accepted                       |
| F2   | CRITICAL                        | fix         | refuted    | left as it is                                                |
| F3   | CRITICAL, doubt                 | fix         | survives   | fixed in `101830c`, fix check accepted                       |
| F4   | CRITICAL, doubt                 | fix         | refuted    | left as it is                                                |
| F5   | CRITICAL, SUGGESTION            | fix         | survives   | fixed in `e1b91f2`, fix check accepted                       |
| F6   | CRITICAL                        | fix         | survives   | fixed in `b1aded8`, fix check accepted                       |
| F7   | CRITICAL, SUGGESTION            | fix         | refuted    | left as it is                                                |
| F8   | WARNING, SUGGESTION, SUGGESTION | fix         | survives   | fixed in `db74d10`, fix check accepted                       |
| F9   | WARNING, SUGGESTION, doubt      | fix         | survives   | fixed in `1a47b19`, fix check accepted                       |
| F10  | WARNING                         | fix         | survives   | fixed in `8036bc7`, fix check accepted                       |
| F11  | WARNING                         | fix         | survives   | fixed in `93e917f`, fix check accepted                       |
| F12  | WARNING                         | fix         | refuted    | left as it is                                                |
| F13  | WARNING                         | fix         | survives   | fixed in `37f53d7`, fix check accepted                       |
| F14  | WARNING                         | fix         | survives   | fixed in `7a13403`, fix check accepted                       |
| F15  | WARNING                         | fix         | survives   | fixed in `2450962`, fix check accepted                       |
| F16  | WARNING                         | fix         | survives   | fixed in `8d06501`, fix check accepted                       |
| F17  | WARNING                         | fix         | survives   | fixed in `83cebce`, fix check accepted                       |
| F18  | WARNING                         | fix         | survives   | fixed in `2d49f8e` on the second attempt, fix check accepted |
| F19  | WARNING                         | fix         | survives   | fixed in `064d726`, fix check accepted                       |
| F20  | WARNING                         | fix         | refuted    | left as it is                                                |
| F21  | SUGGESTION, SUGGESTION          | fix         | survives   | fixed in `d01fa8f` on the second attempt, fix check accepted |
| F22  | SUGGESTION, SUGGESTION          | fix         | refuted    | left as it is                                                |
| F23  | SUGGESTION                      | fix         | refuted    | left as it is                                                |
| F24  | SUGGESTION                      | fix         | refuted    | left as it is                                                |
| F25  | SUGGESTION                      | fix         | survives   | fixed in `8a5d1b8`, fix check accepted                       |
| F26  | SUGGESTION                      | fix         | survives   | fixed in `5caf804`, fix check accepted                       |
| F27  | SUGGESTION                      | fix         | refuted    | left as it is                                                |
| F28  | SUGGESTION                      | fix         | refuted    | left as it is                                                |
| F29  | SUGGESTION                      | fix         | survives   | fixed in `b238d63`, fix check accepted                       |
| F30  | SUGGESTION, SUGGESTION          | fix         | survives   | fixed in `ab5728d`, fix check accepted                       |
| F31  | SUGGESTION                      | fix         | survives   | fixed in `a1b1789`, fix check accepted                       |
| F32a | SUGGESTION                      | fix         | survives   | fixed in `5f3e201`, fix check accepted                       |
| F32b | SUGGESTION                      | fix         | refuted    | fixed in `7bf1c6a`, fix check accepted                       |
| F32c | SUGGESTION                      | fix         | refuted    | fixed in `3f022ab`, fix check accepted                       |
| F33  | SUGGESTION, doubt               | defer       | refuted    | no follow-up                                                 |
| F34  | SUGGESTION                      | defer       | survives   | follow-up created as DOT-189                                 |
| F35  | WARNING                         | dismiss     | not run    | dismissed                                                    |
| F36  | WARNING                         | dismiss     | not run    | dismissed                                                    |
| F37  | SUGGESTION                      | dismiss     | not run    | dismissed                                                    |

Each finding names, under **Reported**, the reported findings it comes from; a severity of "doubt"
is a doubt of the report merged into the finding. F32, "Small test hygiene", merged three reported
findings and was split into F32a, F32b and F32c after the refutation. F32b and F32c were refuted and
still fixed, by a mistake of the orchestrator, who read the outcome of F32 as one; the user was told
and chose to keep both commits. F2, F4 and F7 are at the floor
and leave the review unfixed, because the refutation shows they do not hold. Doubt `walkthrough-10`
is part of no finding.

## F1. Workspace cleanup can delete untracked files under status.showUntrackedFiles=no (CRITICAL, WARNING)

- **Reported:** `code-review-1` (CRITICAL), "Workspace cleanup can delete untracked files when
  status.showUntrackedFiles=no", and `coderabbit-13` (WARNING), "Override untracked-file suppression
  before removing a workspace.", both at `src/workspace/clean.ts:18`.
- **Destination:** fix. It is at the floor.
- **Refutation:** survives. Reproduction: the test now in `src/workspace/clean.test.ts`,
  "removeCleanWorkspace under status.showUntrackedFiles=no > Workspace with changes: an untracked
  file keeps the worktree". With `status.showUntrackedFiles no` set in the repository,
  `git status --porcelain` (`clean.ts:18`) prints nothing and `git worktree remove` without
  `--force` (`clean.ts:26`) deletes the untracked `notes.txt`, against
  `specs/ready-to-merge-stage/spec.md:255` and its scenario at `spec.md:262-265`. The sibling guard
  `src/transition/guards.ts:220` already passes `--untracked-files=normal`.
- **Fix:** `d462366`. Both git commands run with `-c status.showUntrackedFiles=all`. The
  reproduction moved into `clean.test.ts`, beside a case showing that a clean workspace is still
  removed under that setting. The README and design D10 say so.
- **Fix check:** accepted. The moved test fails on the old `clean.ts` and passes with the fix, its
  assertions unchanged. Both callers, reconcile and `src/merge/wait.ts`, go through
  `removeCleanWorkspace`.

## F2. Merge head read from commits(last: 1), not headRefOid (CRITICAL)

- **Reported:** `code-review-2`, "Merge head commit is read from commits(last: 1) instead of
  headRefOid", at `src/pull-request/github.ts:573`.
- **Destination:** fix. It is at the floor.
- **Refutation:** refuted, with no reproduction. The finding rests on GitHub listing a commit other
  than the head last. Checked read-only against GitHub on 2026-11-30: in 2,300 pull requests of ten
  large repositories, `commits(last: 1)` was `headRefOid` every time, including 77 whose author
  dates went backwards and 11 of 400 sampled whose last two commits shared a committer second. The
  query is not new on this branch: it is at line 549 of `0aaa36b`. Even if the premise held,
  `src/merge/apply.ts:113` refuses a head other than the one read and `github.ts:737` passes
  `--match-head-commit`, so the worst case is a refused merge, never a wrong commit merged.
- At the floor, it leaves the review unfixed: the refutation shows it does not hold.

## F3. Merge question's OpenSpec facts read from the local branch against an unfetched `origin/<base>` (CRITICAL, doubt)

- **Reported:** `code-review-3` (CRITICAL), "Merge question OpenSpec facts are read from the local
  branch against an unfetched `origin/<base>`", at `src/merge/question.ts:74`, and doubt
  `walkthrough-11`, "Is a stale `origin/<base>` acceptable for the change reading?", at
  `src/stages/ready-to-merge/read.ts:105-137`.
- **Destination:** fix. It is at the floor.
- **Refutation:** survives. Reproduction: two tests now in
  `src/stages/ready-to-merge/ready-to-merge.test.ts`, "The change is read on origin, fetched > a
  branch updated with the default branch (GitHub's Update branch), pulled alone, adds one change"
  and "... > the question's change facts come from the head commit the guards read, not from a local
  branch behind it". `read.ts:110` diffs `origin/${base}...${ref}` on the local branch and nothing
  fetches first. A stale `origin/main` made a branch that adds one change fail as adding two, and a
  local branch behind the pull request paired the head commit with an older commit's unchecked task.
  This contradicts `specs/ready-to-merge-stage/spec.md:52`, `:56-57` and `:76`, and
  `specs/autonomous-run/spec.md:5`. The doubt is answered: no fetch happens before the reading, and
  the result can be wrong.
- **Fix:** `101830c`. `readBranchChange` first fetches `origin <base> <branch>`, and is unreadable
  when the fetch fails; it then diffs `origin/<base>...origin/<branch>` and reads `tasks.md` on
  `origin/<branch>`. The README and design D12 say so.
- **Fix check:** accepted. The saved reproduction fails 2/2 at HEAD and passes with the fix. The
  moved tests keep their assertions; only their names changed.

## F4. One unreadable ready-to-merge task makes select not-evaluable for every task (CRITICAL, doubt)

- **Reported:** `code-review-4` (CRITICAL), "One unreadable ready-to-merge task makes the whole
  select step not-evaluable", and doubt `code-review-14`, "Should one unreadable ready-to-merge task
  block select for every task?", both at `src/select/candidates.ts:229`.
- **Destination:** fix. It is at the floor.
- **Refutation:** refuted, with no reproduction. The behaviour is real (`candidates.ts:220-230`,
  `:303-307`, `src/select/step.ts:205-221`) but deliberate and tested. `candidates.ts:219-220` and
  `step.ts:1` state it; `step.test.ts` "A lookup that fails makes the step not evaluable with the
  reason" and `candidates.test.ts` "A check that fails fails the selection with its error" pin it;
  the main spec makes the same choice for repository prerequisites
  (`openspec/specs/work-selection/spec.md:517`). The only failure text of the rule,
  `specs/ready-to-merge-stage/spec.md:231`, is met: the reason is reported and the next run tries
  again. On the doubt, the design is silent; whether whole-step failure is the wanted policy for a
  permanently moved repository is a design decision outside the references.
- At the floor, it leaves the review unfixed: the refutation shows it does not hold.

## F5. Merged worktree never removed when session removal fails in finalisation (CRITICAL, SUGGESTION)

- **Reported:** `code-review-5` (CRITICAL), "Merged task's worktree is never removed when session
  removal fails during finalisation", at `src/attempts/reconcile.ts:565`, and `coderabbit-4`
  (SUGGESTION), "Run workspace cleanup after recovered finalisation.", at `reconcile.ts:577`.
- **Destination:** fix. It is at the floor.
- **Refutation:** survives. Reproduction: the test now in `src/attempts/reconcile.test.ts`,
  "reconcile: the workspace after a merge > removes the clean worktree once the pending cleanup
  clears". When the session removal fails, finalisation returns at `reconcile.ts:565-573`, before
  `removeMergedWorkspace` (`:577`), and `reconcileCleanup` (`:626-656`) never calls it, so once the
  cleanup clears no run removes the worktree. This contradicts
  `specs/ready-to-merge-stage/spec.md:255` and `specs/stage-sessions/spec.md:58`.
- **Fix:** `e1b91f2`. `reconcileCleanup` calls a new `removeOwedWorkspace` after releasing `taken`;
  it re-reads the marker and removes the workspace only for a ready-to-merge attempt whose marker
  reports `completed`. One README sentence under "Pending cleanup".
- **Fix check:** accepted. The moved test fails at HEAD with no git call and passes with the fix.
  Its only change is the `-c status.showUntrackedFiles=all` prefix that `d462366` gave every git
  call. Deferred and other-stage attempts still get no git call.

## F6. Ready-to-merge prompt asks and answers a second time (CRITICAL)

- **Reported:** `code-review-6`, "Ready-to-merge prompt contradicts what /autonomous:run --apply
  --transition does", at `src/stages/ready-to-merge/prompt.ts:14`.
- **Destination:** fix. It is at the floor.
- **Refutation:** survives. Reproduction: the test now in
  `src/stages/ready-to-merge/ready-to-merge.test.ts`, "The ready to merge prompt > the prompt does
  not ask and answer a second time after /autonomous:run --apply --transition". Step 1 runs the
  command that already asks the merge question and applies the answer (`commands/run.md:147-175`);
  steps 2 and 3 (`prompt.ts:15-16`) ask and answer again. After an applied merge the second answer
  is skipped, and step 4 (`prompt.ts:17`) then writes no marker: the attempt stays open, its merge
  slot held, and `taken` is left on a closed task.
- **Fix:** `b1aded8`. Step 1 says the command asks the merge question and applies the answer, and
  forbids asking again. The separate ask and answer steps are gone; the marker step is based on what
  answer mode reported in step 1. The README's "What the session does" follows.
- **Fix check:** accepted. The saved test fails at HEAD and passes with the fix, its assertions
  unchanged. The prompt still states everything the spec's "The ready to merge prompt" asks for.

## F7. closingTrackers logs a fixed task id (CRITICAL, SUGGESTION)

- **Reported:** `tests-lens-1` (CRITICAL), "closingTrackers logs a fixed id, so the select tests
  cannot see a write to the wrong task", at `src/select/test-fixtures.ts:323-347`, and
  `coderabbit-9` (SUGGESTION), "Preserve requested task IDs in the tracker fixture.", at
  `test-fixtures.ts:335-336`.
- **Destination:** fix. It is at the floor.
- **Refutation:** refuted, with no reproduction. The fixture fact holds, but no production mutation
  on the paths an id travels escapes the suite. `id: task.id` changed to `"DOT-8"` at
  `src/merge/wait.ts:95` fails `wait.test.ts:230`; an extra close of another task fails the exact
  call list at `wait.test.ts:145`. `finish.test.ts` logs and asserts the ids it receives, and
  "Merged by hand: the check runs for a ready-to-merge task only" fails if another task is checked.
  The weak fixture hides no wrong behaviour.
- At the floor, it leaves the review unfixed: the refutation shows it does not hold.

## F8. Abbreviated sha accepted but can never merge; tests use a 7-character head (WARNING, SUGGESTION, SUGGESTION)

- **Reported:** `tests-lens-4` (WARNING), "The merge tests use a 7-character head, so the head
  comparison never sees GitHub's full sha", at `src/transition/merge.test.ts:35`; `walkthrough-3`
  (SUGGESTION), "Answer value accepts an abbreviated sha that can never match", at
  `src/merge/value.ts:8-16`; `code-review-7` (SUGGESTION), "Abbreviated head commit is accepted as
  an answer but can never merge", at `value.ts:9`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: the test now in `src/transition/merge.test.ts`,
  "transition answers: merging > merge@<7-digit abbreviation of the head> merges the pull request
  whose full head it abbreviates". `value.ts:8-9` accepts 7 to 64 hex digits, but
  `src/merge/apply.ts:113` compares with GitHub's full sha by `now !== head`, so an abbreviation of
  the very head is refused as if the head had moved. This contradicts the scenario "Merged" of the
  spec's "Merging", whose answer is `merge@4f2a9c1`. The test half holds: `merge.test.ts:35` uses
  `4f2a9c1` for both the fake's head and the answer.
- **Fix:** `db74d10`. `mergeAt` compares by prefix and passes GitHub's full sha to
  `--match-head-commit`. The test head is a 40-digit sha, and a new `src/merge/value.test.ts` tests
  `answeredHead` and `isMergeAnswer` at their bounds. The README says so.
- **Fix check:** accepted. The reproduction fails at HEAD and passes with the fix. Reverting
  `head: now` fails the new test that checks the full sha; a head that really moved is still
  refused, naming both commits.

## F9. Logbook entry claims the run's merge method for an already-merged pull request (WARNING, SUGGESTION, doubt)

- **Reported:** `walkthrough-2` (WARNING), "Logbook entry claims a merge method the run did not
  use", at `src/merge/entry.ts:66-70`; `coderabbit-5` (SUGGESTION), "Preserve the already-merged
  distinction in the logbook entry.", at `src/merge/apply.ts:153`; doubt `tests-lens-14`, "May a
  merge answer finish a pull request merged on another head?", at `apply.ts:94-96`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: the test now in `src/transition/merge.test.ts`, "The merge
  leaves a logbook entry > Entry for a pull request already merged: nothing merged by the run, and
  the entry does not claim the configured method merged it". When the pull request already reads
  MERGED, no merge runs, yet `entry.ts:68` writes "Merged by `rebase` on a human's answer ...". The
  spec's "The merge leaves a logbook entry" requires the merge method, and the one written is not
  the merge's. On the doubt, the spec's "A merge cut short is finished" and design D5 step 1 require
  no head comparison, so that part is intended; its question was put to the user and not answered.
- **Fix:** `1a47b19`. `MergeEntry` carries `already`, and such an entry reads "Already merged when a
  human answered at `<time>`, on the head commit `<head>`: nothing was merged on this answer." New
  spec scenario "Entry for a pull request already merged", and one sentence each in design D8 and
  the README.
- **Fix check:** accepted. Both moved tests fail at HEAD with the original error and pass with the
  fix, their assertions unchanged. An already-merged pull request is still finished without a head
  comparison.

## F10. run.md gives Later as the null-valued example (WARNING)

- **Reported:** `walkthrough-7`, "run.md still gives Later as the null-valued example", at
  `commands/run.md:153-161`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: `run.md:158-160`, "Drop a question left unanswered,
  answered with the null-valued option (such as `Later`) ...", in the step whose lines 153-156 say
  the merge question's `Later` has the value `later` and is kept, and against `design.md:73`,
  "`Later` has the value `later`, unlike the approval question's null".
- **Fix:** `8036bc7`. The example reads "(such as the approval question's `Later`)".
- **Fix check:** accepted. The example no longer says anything false about the merge question; the
  design and the README give the approval question's `Later` a null value.

## F11. Select step's header says it never writes (WARNING)

- **Reported:** `walkthrough-1`, "Select step's header still says it never writes", at
  `src/select/step.ts:1-3`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: `step.ts:3`, "It never writes and never contributes
  questions.", against `specs/work-selection/spec.md:5`, "The step SHALL write nothing to any
  tracker, except that with `--apply` it finishes a task in `ready-to-merge` whose pull request was
  merged by hand", and design D9 (`design.md:91`). The line was already there at `0aaa36b`, when
  `select` already marked drafts ready.
- **Fix:** `93e917f`. The header says the step writes only with `--apply`: it marks an
  external-review draft ready and finishes a ready-to-merge task whose pull request was merged. It
  contributes no questions.
- **Fix check:** accepted. The header matches the requirement, D9 and the README. One comment, no
  behaviour change.

## F12. Later reported applied when its record fails (WARNING)

- **Reported:** `tests-lens-3`, "Later is reported applied when its only effect, the record, fails",
  at `src/merge/apply.ts:52-63`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** refuted, with no reproduction. The references state the behaviour: the spec's
  "Answering Later" ("the answer SHALL be applied"), design D6, and the main spec
  `openspec/specs/autonomous-run/spec.md:725`, "a failure to write it SHALL NOT change the status of
  the answer". The consequence is specified too: the scenario "Deferred without a recorded answer"
  (`specs/stage-sessions/spec.md:86-88`), reported by `src/attempts/reconcile.ts:385-391`. A test
  asserting `failed` would assert against the spec.

## F13. No test reaches the read-back after the merge (WARNING)

- **Reported:** `tests-lens-2`, "No test reaches the read-back of the pull request after the merge",
  at `src/merge/apply.ts:122-134`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: a copy of `apply.ts` that returns ok right after the
  merge, skipping the read-back, passes all 30 tests of `src/transition/merge.test.ts`: its fake
  merge reads MERGED at once and its state read never fails. The two tests that see it are now in
  `merge.test.ts`, "transition answers: merging > the pull request still reads OPEN after the merge:
  failed, and the task is neither closed nor stripped of ready-to-merge" and "... > reading the pull
  request back fails: failed, and the task is not closed". The spec's "Merging" requires the
  read-back.
- **Fix:** `37f53d7`. `fakeGitHub` gains `mergeSetsTo` and `stateErrorAfterMerge`; the two tests
  assert `failed`, the exact detail and a task left open with `ready-to-merge`.
- **Fix check:** accepted. A fresh mutant built from the current `apply.ts` passes HEAD's
  `merge.test.ts` (35 of 35) and fails exactly the two new tests.

## F14. "Workspace is kept" test cannot see a removal (WARNING)

- **Reported:** `tests-lens-5`, "'A failure to finish ... the workspace is kept' cannot see a
  removal", at `src/merge/wait.test.ts:208-237`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: a mutation of `finish()` in `src/merge/wait.ts` whose
  failure branch also removes the workspace leaves every test under `src/merge` and `src/select`
  green (361 passed). The test's workspace path does not exist, so `removeWorkspace` returns before
  git is called.
- **Fix:** `7a13403`. `wait.test.ts`, "A failure to finish is reported with its reason and the
  workspace is kept", uses a real temporary path, records git calls, and asserts that no git call
  was made and the directory still exists.
- **Fix check:** accepted. With the mutation the test fails; without it, it passes.

## F15. "Nothing recorded" test does not check the record (WARNING)

- **Reported:** `tests-lens-6`, "'Later with no open attempt: applied and nothing recorded' does not
  check that nothing is recorded", at `src/transition/merge.test.ts:502-509`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: a copy of `apply.ts` whose `answerLater` writes the record
  into every attempt directory of the task passes all of `merge.test.ts`. The assertion that sees
  it, on the `transition.json` of the completed implement attempt, is now in `merge.test.ts`,
  "transition answers: Later > Later with no open attempt: applied and nothing recorded". The
  scenario "Later with no open attempt" says "nothing is recorded".
- **Fix:** `2450962`. The test asserts that `readTransitioned` on `linear:DOT-121:implement:1`
  returns `{ ok: true, value: null }`.
- **Fix check:** accepted. Under the saved mutant the test now fails; without it, `merge.test.ts`
  passes 37 of 37.

## F16. Supplied-task test cannot fail on the check it names (WARNING)

- **Reported:** `tests-lens-7`, "The supplied-task test cannot fail on the check it names", at
  `src/select/candidates.test.ts:1272-1276`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: a mutation of `src/attempts/launch.ts` that passes the
  real merge check to `selectCandidates` leaves 771 tests green. The candidates test passes no
  `merge` dependency, so `candidates.ts:225` returns before any check. The spec says the wait "SHALL
  NOT apply to a task supplied with `--task`" (`specs/ready-to-merge-stage/spec.md:207`,
  `design.md:81`).
- **Fix:** `8d06501`. A new test in `src/attempts/launch.test.ts`, "launch: a supplied
  ready-to-merge task > is not excluded as asked later: a launch runs no merge check", with a
  `later` record 30 minutes old.
- **Fix check:** accepted. The mutation fails the new test; with the merged-by-hand lookup stubbed
  out, it fails on the asked-later exclusion itself.

## F17. Ready-to-merge reading errors have no test (WARNING)

- **Reported:** `tests-lens-8`, "The ready-to-merge reading errors have no test", at
  `src/stages/ready-to-merge/read.ts:83-167`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: removing `unreadable: true` from the two failure returns
  of `read.ts`, for the default branch and for `tasks.md`, leaves the whole suite green (4192
  tests). A transient failure then reads as a prerequisite not met, against
  `specs/ready-to-merge-stage/spec.md:23`, "A guard that cannot be read SHALL be reported as
  unreadable, not as failed".
- **Fix:** `83cebce`. Two cases in `src/stages/ready-to-merge/ready-to-merge.test.ts`, "Ready to
  merge prerequisites > is unreadable when the default branch cannot be read" and "... > is
  unreadable when the change's tasks.md cannot be shown".
- **Fix check:** accepted. The mutation fails both new tests.

## F18. Rollback: does the older runner load a ready-to-merge attempt? (WARNING)

- **Reported:** `coderabbit-1`, "Question: After this release creates a `ready-to-merge` attempt,
  does reverting the release prevent the older runner from loading attempts? Line 9 states that the
  previous schema rejects this stage.", at `design.md:131`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: `design.md:131`, "Rollback: revert the release. Tasks keep
  `ready-to-merge` and are merged by hand, as today.", against `0aaa36b`, whose `parseRecord`
  accepts only its own stages (`src/attempts/state.ts:270`) and whose `listRecords` lets a malformed
  record propagate. A script wrote a ready-to-merge attempt record with the current tree and read it
  with both loaders; the old one throws "`$.stage` must be one of ...". Attempt records are never
  deleted, so after the rollback reconcile, select, launch, discard and the transition receipts all
  fail on that machine.
- **Fix:** `2d49f8e`, on the second attempt. Design Migration Plan 5 and the README's rollback
  paragraph say to move every `<state>/attempts/<source>/<task>/ready-to-merge/` directory out of
  the state directory before running the reverted release.
- **Fix check:** the first attempt changed only `design.md` and was rejected: the README's rollback
  paragraph (`README.md:6184-6187`) still said "finish or discard every ready-to-merge attempt
  first", which does not help, because discard and finalisation both keep `record.json`, and it now
  disagreed with the design. The second attempt also replaced that README text, and was accepted:
  the design and the README agree, and the wording matches the README's other rollback paragraphs.

## F19. gh pr merge may queue or auto-merge on a queue-required branch (WARNING)

- **Reported:** `coderabbit-7`, "Question: Can a pull request that targets a queue-required branch
  reach this call? Omitting `--auto` does not prevent queueing. ...", at
  `src/pull-request/github.ts:731-739`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: the test now in `src/merge/guards.test.ts`, "the merge
  guards do not hold for a pull request whose base branch requires a merge queue". The guards never
  read `isMergeQueueEnabled`; GitHub reports such a pull request as `CLEAN` (Homebrew/brew#24561,
  read on 2026-11-30); and gh 2.100.0 sets `auto` by itself on such a branch, queueing the pull
  request or enabling auto-merge. This contradicts `design.md:117` and `design.md:50` ("no `--auto`
  or `--admin`") and the spec's "Merging".
- **Fix:** `064d726`. `STATE_QUERY` reads `isMergeQueueEnabled` into `PullRequestState.mergeQueue`,
  and a new guard, `noMergeQueue`, right after `notDraft`, fails with "the base branch of pull
  request #N requires a merge queue". The spec's "Merge guards" gains the scenario "Base branch
  requires a merge queue"; design D2 and D3, the proposal, the README and `commands/run.md` follow.
- **Fix check:** accepted. The saved test fails at HEAD and passes with the fix; removing the new
  guard fails both new tests.

## F20. Merged but closure failed, session stops with no marker: is closure retried? (WARNING)

- **Reported:** `coderabbit-10`, "Question: If GitHub merges the pull request but task closure
  fails, can the run retry task closure after this instruction stops the session without a result
  marker? ...", at `src/stages/ready-to-merge/prompt.ts:17`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** refuted, with no reproduction. Closure is retried in two ways, both specified and
  tested. Answering again: the spec's "A merge cut short is finished", the detail at
  `src/merge/apply.ts:76` that tells the human so, and the test in `src/transition/merge.test.ts`.
  And the merged-by-hand rule of `select`, which runs before any launch, so no new session has to
  accept an already-merged pull request. Stopping with no marker after a failed merge is specified
  in "The ready to merge prompt".

## F21. Label removal failing after the close is never retried, though README promises it (SUGGESTION, SUGGESTION)

- **Reported:** `coderabbit-3`, "Document recovery when label removal fails after the task closes.",
  at `README.md:6125`, and `coderabbit-8`, "Keep failed cleanup discoverable after task closure.",
  at `src/select/step.ts:219`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: the test now in `src/merge/wait.test.ts`, "a label removal
  that fails after the close > is tried again by the next run, as the detail and the spec promise".
  `src/merge/finish.ts` closes the task before it removes the label, and the select readers list
  only open tasks, so a closed task that still carries `ready-to-merge` is never checked again. This
  contradicts `specs/ready-to-merge-stage/spec.md:231` and `README.md:6124-6125`: "A failure is
  reported with its reason and tried again by the next run."
- **Fix:** `d01fa8f`, on the second attempt. A new `leftToFinish` marks a closed task that still
  carries `ready-to-merge`. The Linear, Beads and GitHub select readers list such a task, and
  `selectCandidates` sends it only to the merged-by-hand rule; launch and pull-request mode still
  refuse a closed task. The work-selection delta spec, design D5 and D9 and the README follow.
- **Fix check:** the first attempt was rejected on scope alone. Its code made the reproduction pass,
  but it left three statements it had made false: `README.md:3539-3540`, "A completed or canceled
  issue never reaches selection, so its relations are not checked.", the comment at
  `src/select/readers/linear.ts:68`, and `openspec/specs/work-selection/spec.md:48`. The second
  attempt rewrote the README sentence and the comment, and added a MODIFIED "Linear reads that reach
  the limit" to the change's work-selection delta, keeping its scenario names. It was accepted.

## F22. later literal defined three times (SUGGESTION, SUGGESTION)

- **Reported:** `walkthrough-9`, "The literal `later` is defined three times", and `tests-lens-13`,
  "The value later is defined three times, and no test connects the writer to its readers", both at
  `src/merge/deferred.ts:8`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** refuted, with no reproduction. Each copy, changed alone, fails the suite:
  `value.ts` with 6 failures, `deferred.ts` with 2, `wait.ts` with 4, because the writer and both
  readers are each pinned to `"later"` by tests. No reference requires a single constant, and the
  three agree.

## F23. Deferred attempts get a spurious missing-logbook note (SUGGESTION)

- **Reported:** `code-review-10`, "Deferred ready-to-merge attempts get a spurious missing-logbook
  note", at `src/attempts/reconcile.ts:561`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** refuted, with no reproduction. The note is required:
  `openspec/specs/stage-sessions/spec.md:551-553`, "A completed attempt without a logbook entry is
  noted", which the change's delta neither modifies nor exempts. Its scenario "Task closed in the
  grill" gives the note to an attempt that publishes no entry by design, as a deferred merge does.

## F24. later/merge@ for a task in another stage reported as skipped, not invalid (SUGGESTION)

- **Reported:** `code-review-11`, "later and merge@ answers for a task in another stage are reported
  as skipped instead of invalid", at `src/transition/answer.ts:169`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** refuted, with no reproduction. `specs/autonomous-run/spec.md:129`, "Transition
  answers": "A task that carries none of these stages, or no longer the one the value answers, is
  skipped." `src/transition/merge.test.ts:454-464` pins it.

## F25. Unchecked tasks missed when tasks.md is already on the base (SUGGESTION)

- **Reported:** `coderabbit-11`, "Read existing task files for detected changes.", at
  `src/stages/ready-to-merge/read.ts:89-90`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: the test now in
  `src/stages/ready-to-merge/ready-to-merge.test.ts`, "What the prerequisites read reaches the
  question > a branch that adds design.md to a change whose tasks.md is on main still lists its
  unchecked tasks". `changeOf` returned `unchecked: []` whenever the branch did not add `tasks.md`,
  against `specs/ready-to-merge-stage/spec.md:76` and design D12.
- **Fix:** `8a5d1b8`. `changeOf` asks `git ls-tree` whether `<dir>/tasks.md` exists at the ref and
  reads it whenever it does; a failed `ls-tree` is unreadable.
- **Fix check:** accepted. The moved test fails at HEAD with the reported difference and passes with
  the fix, its assertion unchanged. Its setup gained one line, `git push -u origin BRANCH`, because
  the reading now fetches the branch.

## F26. Successful spec scenarios omit the change-count prerequisite (SUGGESTION)

- **Reported:** `coderabbit-2`, "Include the change-count prerequisite in the successful
  scenarios.", at `specs/ready-to-merge-stage/spec.md:56`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: `specs/ready-to-merge-stage/spec.md:54-57`, "Guards hold"
  ("WHEN the merge guards hold for a task in `ready-to-merge` THEN the stage can be launched"),
  beside `spec.md:69-72`, "Branch adding more than one change", whose input meets the same WHEN and
  whose outcome is the opposite. Likewise `specs/autonomous-run/spec.md:112-115` and `:117-120`
  against its requirement at `:5`. The code follows the requirement; the scenarios are at fault.
- **Fix:** `5caf804`. The WHEN of the three scenarios adds that the branch adds at most one OpenSpec
  change. No scenario was renamed or dropped.
- **Fix check:** accepted. Only the three WHEN lines changed, and no other text contradicts them.

## F27. Asked-later line: no date, ignores the env locale (SUGGESTION)

- **Reported:** `code-review-9`, "Asked-later line shows a short time without date and ignores the
  env locale", at `src/select/render.ts:105`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** refuted, with no reproduction. The references ask only for the time the wait ends,
  in the machine's time zone (`specs/ready-to-merge-stage/spec.md:207`, `design.md:81`, the README).
  The loop's notices carry no date either, and the rule on the environment's locale is scoped to the
  loop's notices (`openspec/specs/autonomous-loop/spec.md:478`).

## F28. Reconcile reports a kept workspace for a worktree already gone (SUGGESTION)

- **Reported:** `code-review-8`, "Reconcile reports a kept workspace for a worktree that no longer
  exists", at `src/attempts/reconcile.ts:599`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** refuted, with no reproduction. A missing worktree makes the removal fail, and
  `specs/ready-to-merge-stage/spec.md:255` requires a workspace whose removal fails to be kept and
  reported as a note. `src/workspace/clean.test.ts`, "A worktree that is not there is a note, not an
  error", and design D10 say the same. The note carries git's reason.

## F29. Any access() error treated as workspace gone (SUGGESTION)

- **Reported:** `tests-lens-10`, "Any access error is treated as a workspace already gone", at
  `src/merge/wait.ts:105-114`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: the test now in `src/merge/wait.test.ts`, "mergeCheck: a
  pull request merged by hand finishes the task > A workspace access() cannot read is kept and
  reported as a note, not passed over in silence". With the parent directory at mode 000, `access()`
  fails with EACCES: the task is closed and the workspace stays, with no note. This contradicts
  `specs/ready-to-merge-stage/spec.md:231` and `:255`.
- **Fix:** `b238d63`. `removeWorkspace` returns the empty note only for ENOENT; any other error
  gives "`; workspace <path> kept: <message>`".
- **Fix check:** accepted. The moved test fails at HEAD and passes with the fix, its assertions
  unchanged. ENOENT stays covered by the existing test "Merged by hand: with --apply ...".

## F30. Comments and README example not updated for merge slots (SUGGESTION, SUGGESTION)

- **Reported:** `walkthrough-5`, "Work slot comments still say 'any other stage'", at
  `src/capacity/step.ts:21-22`, and `walkthrough-6`, "README loop example lists two kinds as 'every
  kind' of slot", at `README.md:759`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: `src/capacity/step.ts:21` and `src/config.ts:111`, "open
  attempts at any other stage", each beside a line that names merge slots as a separate kind, and
  the filter at `step.ts:82-85`. `README.md:759`, "every kind of slot is full: grill slots 1/1, work
  slots 2/2", which `step.ts:95` can no longer print. Against `specs/slot-limits/spec.md:10` and
  `:52`.
- **Fix:** `ab5728d`. Both comments say "any stage other than grill-me and ready-to-merge"; the
  README example adds ", merge slots 2/2".
- **Fix check:** accepted. The example matches `step.ts:95` and `src/capacity/step.test.ts:163`. No
  behaviour changed.

## F31. "Merged by hand" also names a merge the run made (SUGGESTION)

- **Reported:** `walkthrough-4`, "'Merged by hand' also names a merge the run made", at
  `src/merge/wait.ts:80`.
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: `wait.ts:80`,
  `pull request #${found.value.number} was merged by hand`, and the comment at
  `src/select/types.ts:49`, beside design D5 (`design.md:69`) and `src/merge/finish.ts:2-3`, which
  hand a task the run merged, and whose close failed, to the same rule. The spec requires only that
  "the report lists it as merged".
- **Fix:** `a1b1789`. The detail reads "pull request #N is merged", and the comment in
  `select/types.ts` likewise. The tests that quote it follow.
- **Fix check:** accepted. Only the string, the comment and the tests quoting it changed.

## F32a. merge.test.ts never removes its temp state and workspace directories (SUGGESTION)

- **Reported:** `code-review-13`, "merge.test.ts never removes its temp state and workspace
  directories", at `src/transition/merge.test.ts:155`. Part a of F32, "Small test hygiene".
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** survives. Reproduction: a command, not a test.
  `TMPDIR=<empty dir> bunx vitest run src/transition/merge.test.ts src/transition/guards.test.ts`
  leaves 29 `autonomous-state-*` and 29 `autonomous-workspace-*` directories; `guards.test.ts` alone
  leaves none. No test fails.
- **Fix:** `5f3e201`. `merge.test.ts` records the directories `stateWithWorkspace` creates and
  removes them in `afterEach`, as `guards.test.ts` does.
- **Fix check:** accepted. The same command leaves no `autonomous-*` directory.

## F32b. The "only ready-to-merge declares deferred" test passes when no stage declares it (SUGGESTION)

- **Reported:** `tests-lens-12`, "The 'only ready-to-merge declares deferred' test passes when no
  stage declares it", at `src/stages/stages.test.ts:104-107`. Part b of F32, "Small test hygiene".
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** refuted, with no reproduction. Deleting `deferred` from
  `src/stages/ready-to-merge/stage.ts:27` fails `ready-to-merge.test.ts:405`, and the registry
  registers that same object, so the declaration is covered. The test checks what its name says,
  that only ready-to-merge may declare the check. No mutation escapes the suite.
- **Fix:** `7bf1c6a`. The registry test asserts that the stages declaring `deferred` are exactly
  `["ready-to-merge"]`.
- **Fix check:** accepted. With `deferred` deleted, `stages.test.ts` passes at HEAD and fails with
  the fix.

## F32c. Reconcile tests replace the real ready-to-merge stage with a copy of its checks (SUGGESTION)

- **Reported:** `tests-lens-11`, "Reconcile tests replace the real ready-to-merge stage with a copy
  of its checks", at `src/attempts/reconcile.test.ts:555-580`. Part c of F32, "Small test hygiene".
- **Destination:** fix. Below the floor; the orchestrator judged it worth fixing now.
- **Refutation:** refuted, with no reproduction. Replacing the real stage's `deferred` with
  `() => false` leaves `src/attempts` green, but the full suite catches it at
  `ready-to-merge.test.ts:405-409`. The override's comment is conditional and its condition is met
  (`src/stages/registry.ts:23`), so the override is redundant rather than wrong; it saves and
  restores the registered stage.
- **Fix:** `3f022ab`. The `useMergeStage` override and its two calls are gone; the tests use the
  registered stage.
- **Fix check:** accepted. The same mutation now fails `reconcile.test.ts`, which passed at HEAD.

## F33. Merge guards pass with zero check runs, and the question says checks passed (SUGGESTION, doubt)

- **Reported:** `code-review-12` (SUGGESTION), "Merge guards pass when the head commit has no check
  runs, and the question says checks passed", and doubt `code-review-15`, "Should a head commit with
  zero check runs pass the merge guards?", both at `src/merge/guards.ts:65`.
- **Destination:** defer. The behaviour wanted is a design decision. It was put to the user with the
  triage and not answered.
- **Refutation:** refuted, with no reproduction. `checksEnded` (`guards.ts:52-67`) fails only on a
  failed or unfinished check run, and the spec words the guard that way:
  `specs/ready-to-merge-stage/spec.md:23`, "no check of its head commit has failed or is still
  running"; `proposal.md:11` and `design.md:42` say the same. The question's "its checks passed" is
  required text (`spec.md:90`). The doubt is answered by the spec.
- No follow-up is proposed: a refuted finding gets none. The refuter noted that only GitHub's
  `CLEAN` merge state (`guards.ts:95-100`) covers a head whose check runs have not registered yet,
  and only in a repository that requires checks: GitHub does not report `CLEAN` while a required
  check of the head has not reported. Where no check is required, merging a head with no check run
  is what `spec.md:23` allows. Changing this would be a change to the spec, which the user has not
  asked for.

## F34. Logbook entry's read and receipt failures have no test (SUGGESTION)

- **Reported:** `tests-lens-9`, "The logbook entry's read and receipt failures have no test", at
  `src/merge/entry.ts:87-131`.
- **Destination:** defer. Coverage of failure paths that only produce notes; no defect is claimed.
- **Refutation:** survives. See "Proposed follow-up tasks" for the reproduction.

## F35. Does the merge atomically require `reading.head`? (WARNING)

- **Reported:** `coderabbit-6`, "Question: Does the merge mutation atomically require
  `reading.head`? ...", at `src/merge/guards.ts:111`.
- **Destination:** dismiss. The merge passes `--match-head-commit`; code-review and security-review
  both read it so. Not refuted; the orchestrator did not verify it beyond those statements.

## F36. Transport error after GitHub merged: can a repeat answer finish? (WARNING)

- **Reported:** `coderabbit-12`, "Question: If GitHub applies the merge but the client receives a
  transport error, can a repeated answer finish the task without merging again? ...", at
  `src/transition/answer.ts:105`.
- **Destination:** dismiss. `apply.ts` treats an already-merged pull request as `already` and
  finishes without merging again. Not refuted; the orchestrator did not verify it beyond the
  reviewers' statements.

## F37. Guard type Open also carries merged and closed pull requests (SUGGESTION)

- **Reported:** `walkthrough-8`, "Guard state type named Open also carries merged and closed pull
  requests", at `src/merge/guards.ts:39-44`.
- **Destination:** dismiss. Naming of a private type; no behaviour is at stake. Not refuted.

## Doubts

- `walkthrough-10`, "Should a Later answered outside an attempt be retried at once?", at
  `src/merge/apply.ts:49-63`: put to the user and not answered; left open.
- `walkthrough-11`: merged into F3, whose refutation answers it.
- `code-review-14`: merged into F4, whose refutation answers it.
- `code-review-15`: merged into F33, whose refutation answers it.
- `tests-lens-14`: merged into F9. Its question, whether the heads must match, was put to the user
  and not answered.

## Proposed follow-up tasks

The user asked for it to be created. It is DOT-189,
<https://linear.app/monolab/issue/DOT-189>, with the labels `personal` and `grill-me` (the user's
answer for its autonomy).

### Test the failures of the merge's logbook entry that only produce notes

- **From:** F34 (`tests-lens-9`, SUGGESTION).
- **Reason:** `specs/ready-to-merge-stage/spec.md:160` says "A failure to publish it SHALL be
  reported as a note and SHALL NOT change the status of the answer." `publishMergeEntry`
  (`src/merge/entry.ts:39-49`) turns four failures into notes, and `src/transition/merge.test.ts`
  covers only the failing comment call, so three of them can lose their note with no test failing.
- **Reproduction:** three mutations of `entry.ts`, each applied alone in a scratch copy of the
  plugin; with each, the whole plugin suite passes (166 files, 4192 tests):
    1. `entry.ts:92`, `return comments.ok ? { ok: true, value: undefined } : comments;` becomes
       `return { ok: true, value: undefined };`: a failed read of the pull request's comments is
       swallowed, with no entry and no note.
    2. `entry.ts:129`, the receipt note becomes `return null;`: a receipt that could not be written
       is reported as success.
    3. `entry.ts:43`, `return note(open.error);` becomes `return null;`: attempts that cannot be
       listed give no entry and no note.
- **Suggested tests:** in `merge.test.ts`, answers where the pull request's comments cannot be read,
  where the attempt directory is read-only so the receipt write fails, and where the state cannot be
  listed, each asserting its note.

## Observed outside the findings

None of these was triaged.

- The refuter of F12 noted that no test writes a Later record that fails, so a change dropping the
  note from the detail at `src/merge/apply.ts:62` would pass `src/transition/merge.test.ts`.
- The refuter of F27 noted that the fact behind the finding holds: under bun, `Intl` ignores `LANG`,
  so the asked-later line is in en-US while the loop's notices use the environment's locale.
- The fixer and the checker of F3 noted that a push between the guards' read and the fetch could
  make the change reading and the head the guards read differ. The checker found it safe:
  `--match-head-commit` refuses the merge on any other head.
- The fixer and the checker of F5 noted a gap the fix leaves: when the retry finds the session
  already gone, for instance removed by hand between runs after a removal that reported failure, the
  workspace is still not removed. Closing it would mean recording on the attempt that the workspace
  is still owed.
- The fixer of F16 left the vacuous test `candidates.test.ts` "Supplied task: a launch runs no
  check, so a task asked later is a candidate" in place; the refuter had made removing it optional.
- The checker of F10 noted that the edited line of `commands/run.md` is longer than its neighbours;
  markdownlint reports no issue.
- The checker of F18's second attempt noted that the README's other rollback paragraphs say "finish
  or discard ... and move", while this one says only "move"; the procedure it gives is still correct
  and sufficient.
- The checker of F25 noted that the saved reproduction never pushed its branch, so after the F3 fix
  it failed as unreadable, both at HEAD and with the fix; the moved test adds the push.
- The checker of F31 noted that requirement, scenario and test titles still say "merged by hand",
  and that `src/select/render.test.ts` and `src/select/candidates.test.ts` still pass "was merged by
  hand" as stubbed input; the code under test does not produce those strings.
- The fixers of F9, F19, F21 and F26 noted that
  `bunx openspec validate add-ready-to-merge-stage --strict` exits 1 on three warnings that
  requirement text is longer than 500 characters, all there before their fixes: autonomous-run
  "Transition mode" and "Transition answers", and label-contract "A transition replaces the stage".
  The fixer of F9 left the requirement "The merge leaves a logbook entry" unchanged and added a
  scenario instead, because the added sentence would have passed that limit.
