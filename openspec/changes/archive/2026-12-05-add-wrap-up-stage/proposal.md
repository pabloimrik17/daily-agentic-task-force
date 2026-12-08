# Proposal

## Why

A task whose external review ends with a quiet round moves to `wrap-up`, a stage label with no stage behind it. A person then has to account for every thread still open on its pull request, archive its OpenSpec change and move it to `ready-to-merge` by hand. Ready to merge requires every thread resolved, and what reaches it open is the debt the earlier stages could not settle alone: follow-up tasks only proposed, blocked findings, doubts, findings a review bot still contests and human reviewers' threads. DOT-147 adds the stage that settles that debt and archives the change, as decided in the grill of ready to merge (2026-11-29) and in its own (2026-12-02).

## What Changes

- **A new stage, `wrap-up`**, registered and supported, between `external-review` and `ready-to-merge`, in a work slot.
- **Its report is what is still open on the pull request:** every unresolved review thread whose author is trusted (the repository's owner, a member, a collaborator or a configured review bot), the failed checks, a review bot's request for changes and a conflict with the default branch. A thread of anyone else never reaches the agent's report: an `HITL` session shows the human how many with their links, and an `AFK` one asks a trusted person in that thread whether to adopt or dismiss it.
- **It settles the report through an adversarial review with no later review:** each finding is fixed, dismissed with its reason or deferred to a follow-up task, after the refutation checks on the current head whether it still holds. Publish mode answers each thread with its outcome and resolves it.
- **What only the human can decide stays theirs:** doubts, human reviewers' threads, findings refuted twice, findings whose fix would change the change's artifacts, and follow-up tasks to create. An `HITL` session asks the human. An `AFK` one turns each into a **decision thread** on the pull request, with its options, the reply word of each and its recommendation, ends its round and frees its slot; selection, and a task loop, leave the task out until every decision thread has a trusted person's reply, and the next round takes the replies as decisions. Only the follow-up tasks the human confirms are created: in the session, or by a `defer` reply.
- **QA replay:** it replays the QA scenarios whose behaviour later commits changed and publishes a new QA comment, or skips the replay and says why. A failed replay is a finding.
- **The default branch is merged into the branch** when they conflict, with no rebase and no force push; a conflict it cannot resolve is a finding.
- **The archive:** the round that leaves nothing open archives the change (`openspec archive <change> --yes`) as its last commit, unless tasks of it remain unchecked, and pushes.
- **Rounds:** like the external review, one review round per attempt, with the same limit and waits (`review.external`), counted apart from the external review's. Only rounds that pushed fixes count toward the limit, as in the external review; the archive and a merge of the default branch happen once each and are not counted. A round that acted ends `round-ended`, and the next takes what its push brought. The quiet round ends with the transition.
- **The transition `wrap-up` → `ready-to-merge`** (the label contract's ninth, counting the merge): it needs a quiet round, the merge guards of ready to merge, and the change archived unless tasks remain unchecked. An `AFK` task moves on without a question; an `HITL` one on `Approve`.
- **Unchecked tasks at the earlier exit guards:** leaving `implement`, `verify`, `code-review`, `qa` or `external-review` no longer refuses an `HITL` task for an unchecked task; the approval question lists them and `Approve` vouches that they are for after the merge. An `AFK` task is still refused.
- **Archived changes are found:** every check that looks for the change of a `wrap-up` task or attempt (the merge guards, wrap-up's change check, publish's final diff and the guard on leaving `wrap-up`) accepts an archived one, so nothing fails after the archive. The other OpenSpec stages keep requiring one active change, since only wrap-up archives.
- **An update hold, `wrap-up-stage`:** wrap-up starts acting on the tasks already labelled `wrap-up` (merging the default branch into their branches, archiving their changes and resolving their threads), so a person accepts the release first.
- Documentation: the README, `commands/run.md`, the glossary (Wrap-up, Quiet round, Review round, Transition and the new Decision thread were updated in the grill) and the ADRs (0004 and 0008 amended and 0012 added in the grill).

Not in this change: an `AFK` stage that creates follow-up tasks without a person's reply; the trust filter of tracker comments (pull request #127); a transition back to an earlier stage; an `AFK` task that merges on its own; a configuration block of wrap-up's own.

## Capabilities

### New Capabilities

- `wrap-up-stage`: the stage itself: its prerequisites, its report and the trust of thread authors, the adversarial review with no later review, what only the human decides, the QA replay, the conflict with the default branch, the archive, its rounds and quiet round, its blocked path and its transition.

### Modified Capabilities

- `autonomous-run`: the transition `wrap-up` → `ready-to-merge` (table, expected stage, answers, approval question and options), the guard on leaving `wrap-up`, unchecked tasks no longer refusing an `HITL` task at any exit guard, persist, publish and QA comment modes accepting a `wrap-up` attempt, and the branch's change read archived or not.
- `label-contract`: the ninth transition and the autonomy rule for leaving `wrap-up`.
- `work-selection`: `wrap-up` supported and ordered before `ready-to-merge`, the wait for review bots extended to it, and the waits for replies in decision threads and for a person's review, which hold in a task loop too.
- `task-loop`: an iteration's `launch` waits for replies in decision threads and for a person's review as `select` would, and a task loop goes on from `external-review` into `wrap-up` instead of ending there.
- `stage-sessions`: scenarios that used `wrap-up` as the stage with no implementation, and a wrap-up round that ends `round-ended`.
- `implementation-stage`: an `HITL` transition no longer refused for a task left for after the merge.
- `adversarial-review`: a caller with no later review, whose report is the pull request's open threads, failed checks, requests for changes and conflict.
- `finding-threads`: wrap-up publishes, answers and resolves threads of any stage and review bot it accounts for, decision threads, the trust of thread authors, and the anchor after the archive.
- `review-bots`: wrap-up's report, the trust filter, its quiet report, the settled rule and waits for a task in `wrap-up`, and rounds counted per stage.
- `qa-evidence`: the QA comment of a wrap-up attempt's replay, a skipped replay, and a failed replayed scenario as a finding.

## Impact

- **New code:** `plugins/autonomous/src/stages/wrap-up/` (stage, prerequisites, read, prompt, completion), registered in the stage registry.
- **Round machinery generalised by stage:** `src/review-bots/` (`identify.ts`, `report.ts`, `settled.ts`) and `src/publish/` (`record.ts`, `plan.ts`, `prepare.ts`, `quiet.ts`, `publish.ts`, markers and format for decision threads).
- **Transitions:** `src/transition/` (`table.ts`, `guards.ts`, `receipt.ts`, answer and transition modes), calling `src/merge/guards.ts` directly.
- **Change lookup:** `src/stages/openspec-change.ts` and `src/stages/ready-to-merge/read.ts`, shared for wrap-up.
- **Selection:** `src/select/` (supported stages, order, the two waits, which a task loop's `launch` applies too).
- **Pull request reads:** `src/pull-request/port.ts`, `github.ts` and their fixtures gain `authorAssociation`.
- **QA replay:** `src/qa-comment/mode.ts`, `src/logbook/qa-link.ts`.
- **Release:** `update-holds.json` declares `wrap-up-stage`.
- **Docs:** README, `commands/run.md`, GLOSSARY, ADRs 0004, 0007, 0008 and 0012.
- **No new dependency and no new configuration:** wrap-up reads `review.external`.
- **Behaviour change for existing installs:** tasks already labelled `wrap-up` are launched once the hold is accepted.
- **Overlap:** pull request #127 (trusted authors of tracker comments) shares the trust predicate.
