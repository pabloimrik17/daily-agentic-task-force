# Tasks

## 1. Before any code

- [x] 1.1 Confirm `bun run test`, `bun run typecheck` and `bun run lint:fallow` pass before any code change, and that the branch holds the grill's documents: the glossary terms Wrap-up, Quiet round, Review round, Transition and Decision thread, ADR 0012, and the amended ADRs 0004 and 0008. Verify by running the three commands and `bun run lint:markdownlint`.
- [x] 1.2 Check whether pull request #127 (trusted authors of tracker comments) has merged. If it has, reuse its trust predicate in 3.1; if not, write the predicate so #127 can reuse it. Verify by naming, in the commit body of 3.1, which change owns the predicate.

- [x] 1.3 Before the apply, check whether another change that modifies the same requirements (for example the transitions of `label-contract`, renamed here to "The nine transitions", or `work-selection` and `stage-sessions`) reached `main` first; peer work on a cancelled stage and an exclusion tag is under way. If one did, merge `main` into the branch (no rebase: the branch is pushed) and copy again every MODIFIED and RENAMED block of this change from the main specs as they then stand. The task loop (#143) was reconciled before the first push. Verify with `openspec validate add-wrap-up-stage --strict` and a scratch archive whose `openspec validate --specs --strict` passes.

## 2. Archived changes are found

- [x] 2.1 Make everything that looks for the change of a `wrap-up` task or attempt read it as ready to merge's prerequisites do (name, archived, unchecked tasks): the stage's change check, publish's final diff and file-level anchor, and the leaving-wrap-up guard (design D5). The other stages keep requiring one active change. Verify with tests in temporary repositories: an active change, an archived one, none, and two, one test per scenario of the autonomous-run delta "Wrap-up reads the branch's change archived or not".

## 3. Trusted authors

- [x] 3.1 Read `authorAssociation` for every review thread comment and review in the pull-request port and its GitHub adapter, update the fixtures, and add the trust predicate: `OWNER`, `MEMBER` or `COLLABORATOR`, or a configured review bot by login (design D2). Verify with `github.test.ts` on a fake `Exec` and unit tests of the predicate, one per association.

## 4. The round machinery, keyed by stage

- [x] 4.1 Take the round's stage from the attempt id instead of `external-review` in the round marker of replies, the count of rounds that pushed, the quiet record's validation, the threads a round holds open, the stages publish accepts and the quiet-round guard; count rounds per stage, and only rounds that pushed (design D1). Verify that every external review test passes unchanged, plus one test per new scenario of the review-bots and finding-threads deltas on rounds.
- [x] 4.2 Build wrap-up's report: every open thread whose author is trusted, the failed checks, a review bot's request for changes, a trusted person's standing request for changes (read with the reviewer's association) and a conflict with the base, with the count and links of the threads left out; extend the settled rule and the waits to `wrap-up` (design D2). Verify with the review-bots tests, one per scenario of its delta.

## 5. Decision threads

- [x] 5.1 Accept a record entry that leaves a decision to the human, with its options, their reply words and the recommendation; publish it as a decision thread (a reply in the finding's thread, or a new thread), kept open, with the hidden marker kind `decision`, idempotent like every publish (design D3). Verify with `record.test.ts` and `publish.test.ts`, one test per scenario of the finding-threads delta on decision threads.
- [x] 5.2 Read the replies in the decision threads of a task's latest wrap-up round: a later comment without the runner's marker, by a trusted author who is not a review bot; exclude the task as `waiting for your replies in <n> decision threads` while one has none, and as `waiting for a new review from <login>` while nothing but a person's request for changes is open; make a task loop's `launch` wait for both as it waits for the review bots. Verify with the selection tests, one per scenario of the work-selection deltas "A task waiting for replies in its decision threads is excluded" and "A task waiting for a person's review is excluded", and the task loop tests, one per scenario of the task-loop delta on waits.

## 6. Transitions and guards

- [x] 6.1 Add the row `wrap-up → ready-to-merge` to the transition table, with its approval question, its `Approve` value, the answer `ready-to-merge` in `wrap-up` and `--from wrap-up`. Verify with `transition.test.ts`, one test per scenario of the autonomous-run deltas on transitions and of the label-contract delta, every other transition test unchanged.
- [x] 6.2 Report unchecked tasks apart from the other work guards: for an `HITL` task they no longer refuse leaving `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up`; the approval question lists them and answer mode reads them again on `Approve`; an `AFK` task is refused as today (design D7, ADR 0012). Verify with `guards.test.ts` and `answer.test.ts`, one test per scenario of "An unchecked task does not refuse an HITL task" and of the implementation-stage delta.
- [x] 6.3 Guard leaving `wrap-up`: a current, quiet publish receipt of the open wrap-up attempt, a current QA comment with no failed scenario when that attempt replayed, the merge guards called directly, and the change archived unless tasks remain unchecked (design D8). Verify with `guards.test.ts` on fakes, one test per scenario of "Leaving wrap-up needs a quiet round and the merge guards", and that `bun run lint:knip` reports no import cycle.

## 7. The QA replay

- [x] 7.1 Accept `wrap-up` attempts in QA comment mode, with the receipt in the attempt's directory; link a wrap-up attempt's QA comment from its logbook entry; accept a scenario on a wrap-up record's entry (design D4). Verify with the QA comment and logbook tests, one per scenario of the qa-evidence delta and of the autonomous-run delta "QA comment preconditions".

## 8. Persist and log modes

- [x] 8.1 Accept `wrap-up` attempts in persist mode, with the header `autonomous · wrap-up · <attempt-id> · stage summary saved`, and in log mode with the section `### Wrap-up`. Verify with `persist.test.ts` and the log mode tests, every existing test unchanged plus one per new scenario.

## 9. The wrap-up stage

- [x] 9.1 Implement the prerequisites in `stages/wrap-up/`: external review's, with exactly one change active or archived, and what they read for the prompt (the report, the untrusted count and links, each bot's state, the change and its unchecked tasks, the commit the last QA comment tested and the commits after it, the rounds and the limit, whether the report is quiet). Verify with tests in temporary repositories with a fake pull-request port, one per scenario of "Wrap-up prerequisites" and "What the prerequisites read reaches the prompt".
- [x] 9.2 Implement the prompt (the `handoff`, adversarial review and `qa` skill bodies; decision threads for `AFK`; the base merge; the archive; the round order), `agentArgs`, the completion checks, the emoji 🎁, and register the stage; support `wrap-up` in selection before `ready-to-merge` (design D6, D9, D10). Verify with one test per remaining scenario of the wrap-up-stage spec and of the work-selection, stage-sessions and task-loop deltas, and that `bun run lint:fallow` reports no new duplication against `stages/external-review/prompt.ts`.

## 10. The update hold

- [x] 10.1 Declare the hold `wrap-up-stage` in `update-holds.json` with its reason (design D11). Verify with the update-holds tests that the file validates and the hold is pending on a fresh state directory.

## 11. Documentation

- [x] 11.1 Document in the README and `commands/run.md`: the wrap-up stage (prerequisites, report and trusted authors, rounds and limit, decision threads and how to reply, the QA replay, the base merge, the archive, the blocked attempt), the transition to `ready-to-merge` and its guard, the unchecked-task rule for `HITL` at every exit guard, and the upgrade notes (design Migration Plan). Update the glossary's current-state wording (Wrap-up's "It does not exist yet", the opening paragraph, Stage label's transitions) and ADR 0007's consequence on the replay. Verify with `bun run lint:markdownlint`.

## 12. Integration checks

- [x] 12.1 Run the full toolchain and the strict validation: `bun run test`, `bun run typecheck`, `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:marketplace`, and `openspec validate add-wrap-up-stage --strict` with the local CLI and with the CI pin. Verify that every command passes and that `bun.lock` is not modified.

## 13. End-to-end verification

Results go to `openspec/changes/add-wrap-up-stage/evidence/wrap-up-verification.md`. Every tracker, pull request or repository write here needs the user's go-ahead first.

- [ ] 13.1 Sandbox `HITL` task: take it from `external-review` to `ready-to-merge` through wrap-up, with an open thread the code review passed on, a human reviewer's thread and a thread of an untrusted author. Record the report, the decisions asked in the session, the archive commit, the round after the archive push, the quiet round and the approval question.
- [ ] 13.2 Sandbox `AFK` task: a round that opens two decision threads and frees its slot, the wait in the loop's line, replies `fix` and `defer`, and the round that acts on them and creates the follow-up task. Record the threads, the wait and the selection.
- [ ] 13.3 Sandbox cases: a conflict with the default branch merged in one commit; a replay of a scenario a later commit changed, and a skipped replay; a change with a task for after the merge, which is not archived and reaches `ready-to-merge`. Record each with its pull request state.

## 14. Hardening found by the end-to-end verification

- [x] 14.1 Pass the trackers to publish mode, so a wrap-up record with a decision made in the session publishes instead of ending `not-evaluable` (found by 13.1). Verify with a test that fails before the fix and drives publish mode with a session-decided entry and a tracker that reports the task's autonomy.
- [x] 14.2 Make the AFK wrap-up prompt create a confirmed follow-up task in the task's tracker, labelled at creation through the `labelling-new-tasks` skill and related to the task, sharing that text with the HITL follow-up text (found by 13.2). Verify with a wrap-up prompt test that fails before the change, every other stage's prompt test unchanged.
- [x] 14.3 Accept the reporter `qa` on a wrap-up record in publish mode, so a failed scenario of the replay is published as a finding of the wrap-up (found by 13.3a). Verify with a publish test that fails before the change, and one that external review still refuses `qa`.
