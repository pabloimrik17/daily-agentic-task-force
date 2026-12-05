# Design

## Context

See proposal.md for why. What shapes the approach in the code today:

- `wrap-up` is a declared stage label with no implementation: selection excludes it as unsupported, and `launch` waits with `stage wrap-up has no implementation`.
- The review-round machinery (round counting, the round marker in replies, the quiet record, the threads publish holds open, the stages publish accepts, the quiet-round guard) is written for `external-review` alone.
- The lookup of a branch's OpenSpec change ignores archived changes, so the merge guards' unchecked-task check, the change check of the OpenSpec stages and publish's final diff all fail once a branch's change is archived. The ready to merge stage already has a reader that returns the change's name, whether it is archived and its unchecked tasks.
- Pull request thread reads fetch each comment's author login but not its association with the repository, so no code can tell a trusted author today. Pull request #127 defines the trusted author for tracker comments and holds no code.
- QA comment mode accepts only a `qa` attempt, though its marker and receipt name any attempt id.
- No code merges the default branch into a branch; every push is never forced.

## Goals / Non-Goals

**Goals:**

- One round machinery shared by external review and wrap-up, keyed by the attempt's stage.
- Decisions only the person can make wait in the pull request, never in a retained attempt.
- Every check that finds the branch's change works before and after the archive.

**Non-Goals:**

- Creating follow-up tasks in any `AFK` stage other than wrap-up, and in wrap-up without a person's `defer` reply.
- Filtering tracker comments by trust (pull request #127).
- A configuration block of wrap-up's own.

## Decisions

### D1. Wrap-up reuses external review's round machinery, keyed by stage

The round machinery takes the round's stage from the attempt id instead of the constant `external-review`: the round marker of a reply, the count of rounds that pushed, the quiet record's validation, the threads a round holds open, the stages publish accepts and the quiet-round guard. Rounds are counted per stage from the pull request's markers of fixed findings, so wrap-up starts at round 1 whatever the external review used, and a round that pushed only the archive or a merge of the default branch, or only opened decision threads, is not counted.

Alternative: a copy of the machinery for wrap-up. Rejected: two copies drift, and fallow's duplication gate would flag them.

### D2. The report is every open thread, filtered by trust

Wrap-up's report widens external review's: every unresolved review thread, whichever stage or reviewer opened it, plus the failed checks, a review bot's request for changes and a conflict with the base. A thread reaches it only when its first comment's author is the repository's owner, a member or a collaborator, or a configured review bot by login; the others are counted with their links and never quoted. Thread reads add `authorAssociation` to each comment and review. The predicate is the one #127 defines for tracker comments; whichever change lands second reuses the first's.

A trusted person's request for changes (their latest review that approves or requests changes is `CHANGES_REQUESTED`) is listed but is not a finding: the round answers that person's threads, which are then accounted for as answered while the request stands, and only that person's approval in a later review, or someone's dismissal, lifts it. A later review of theirs that only comments, or requests changes again, leaves it standing, as on GitHub. While nothing else is open, selection leaves the task out as waiting for that person's review, holding no slot, as it waits for the review bots. Reading reviews adds the reviewer's `authorAssociation`.

Alternative: only the review bots' threads and those passed on. Rejected in the grill: a human reviewer's thread blocks the merge just the same. For a person's request for changes, a decision thread asking the person to dismiss it, and an announced block, were rejected: lifting it belongs to whoever asked for the changes.

### D3. Decision threads instead of blocks

An `AFK` wrap-up records each decision only the person can make as a record entry with the outcome `asked`, its options, the reply word of each and the recommendation. Publish mode posts it as a reply in the finding's thread, or a new thread for a finding without one, keeps the thread open and marks it with the hidden marker kind `decision`. Selection reads the decision threads of the latest wrap-up round and leaves the task out while one has no reply, with a wait that counts them; a task loop's `launch` waits the same way, as it waits for the review bots. A reply is a later comment without the runner's marker whose author is trusted and is not a review bot: the runner posts with the person's own account, so the marker, not the author, tells its comments apart (ADR 0008). The next round reads each reply's first word.

Alternatives (ADR 0008): ending blocked with the attempt retained in its work slot, or in a merge slot. Rejected: a retained attempt holds its slot until someone discards it, wrap-up needs the person often, and the answer would have to be given on this machine.

### D4. The QA replay writes its own QA record

A wrap-up attempt that replays writes `qa.json` in its own directory with only the replayed scenarios, taken from the latest `qa` attempt's record, and runs QA comment mode for itself. QA comment mode accepts `qa` and `wrap-up` attempts; its receipt `qa-published.json` stays in the attempt's directory. The logbook links the QA comment of a wrap-up attempt as it links a QA's. The leaving-wrap-up guard requires that comment current when the attempt wrote one. A failed replayed scenario is a record entry of the wrap-up that names its scenario, which the record now allows for `wrap-up` as for `qa`.

Alternative: send the task back to `qa`. Rejected: there is no transition back, and a full QA reruns what nothing changed.

### D5. Archived changes are found

One reader of the branch's change, with its name, whether it is archived and its unchecked tasks (ready to merge's), serves everything that looks for the change of a `wrap-up` task or attempt: the stage's prerequisites, the leaving-wrap-up guard, and publish's final diff and file-level anchor. A branch in wrap-up must add exactly one change, active or archived. The other stages keep requiring one active change, since only wrap-up archives.

Alternative: archive at the transition, after the quiet round. Rejected in the ready to merge grill: the archive commit would reach the default branch without a check or a review on it.

### D6. The base is merged by the agent, in the session

The prompt tells the agent to merge the default branch with `git merge` when GitHub reports the pull request dirty or behind, resolve what it can, and commit the merge as one commit of the round. No runner code merges. The final diff and the QA record read the merge base as it is after the merge.

Alternatives: a rebase, rejected because it needs a force push and moves every thread's anchor; GitHub's update-branch, rejected because it cannot resolve a conflict.

### D7. Unchecked tasks at the guards follow the autonomy

The work guards report unchecked tasks apart from their other reasons. For an `HITL` task they no longer refuse: transition mode adds the unchecked tasks to the approval question, and answer mode reads them again when it applies `Approve`. For an `AFK` task they refuse as today. This applies to leaving `implement`, `verify`, `code-review`, `qa` and `external-review` (ADR 0012).

### D8. Leaving wrap-up

The guard needs a quiet-round receipt of a wrap-up attempt, the merge guards of ready to merge, and the change archived or with an unchecked task. It calls the merge guards directly; it does not reuse the merge question's module, which imports the transition guards and would make an import cycle.

### D9. Session and autonomy

The stage runs `claude` with `--model opus --effort high` in a work slot, as external review does, and its prompt inlines the `handoff`, adversarial review and `qa` skills. `HITL` asks in the session and asks the approval only in the quiet round; `AFK` uses decision threads.

### D10. Scenarios that named wrap-up as unimplemented

With wrap-up registered, every declared stage has an implementation. The requirements that handle a stage with no implementation stay, since a build may read records of a stage it does not register; their scenarios become generic and keep their names, which are renamed in the main specs after the archive.

### D11. An update hold

The release declares the hold `wrap-up-stage`: once it is installed, the loop starts wrap-up on the tasks already labelled `wrap-up`, merging the default branch into their branches, archiving their changes and resolving their threads.

## Risks / Trade-offs

- [GitHub does not notify the person of a decision thread, since the runner posts with their account] → the stage summary and the logbook entry link every decision thread, and the loop's wait line counts them.
- [A reply is misread] → only the first word counts, it must be one of the listed options, and anything else is asked again.
- [Someone untrusted answers a decision thread] → only a trusted author's reply is a decision; a review bot's never is.
- [The archive push brings new review rounds] → the archive happens once; the rounds that fix what it brings count toward the limit, and past the limit a surviving finding blocks.
- [Merging the default branch breaks the build] → the checks run on the pushed head, and a failed check is the next round's finding.
- [Tasks already in `wrap-up` start moving when the release is installed] → the update hold.
- [A pull request whose base requires a merge queue can never pass the merge guards, so it never leaves wrap-up] → the same limit as ready to merge today; the quiet round's refused transition blocks the attempt, announced, and its reason names the merge queue.
- [GitHub may still report the merge state as `UNKNOWN` or `BLOCKED` just after the quiet round dismisses a review bot's request for changes] → the leaving-wrap-up guard reads the merge state again, a bounded number of times, while it is `UNKNOWN`; a refusal after that blocks the attempt, and a new attempt is a quiet round again.

## Migration Plan

1. Release with the hold `wrap-up-stage`; a person accepts it before loops move to it.
2. Tasks already in `wrap-up` are launched on their next iteration. A change a person already archived by hand passes, since an archived change is accepted.
3. Rollback: an earlier version excludes `wrap-up` as unsupported again. Its decision threads stay open and keep blocking the merge until a person resolves them.

## Deviations found during implementation

- **Publish mode reads the trackers (task 14.1).** The end-to-end run 13.1 showed that `--publish` on a wrap-up attempt whose record holds a decision made in the session ended `not-evaluable`: publish needs the task's autonomy to accept such a decision, and publish mode was given no tracker to read it from. Publish mode now receives the trackers as the other modes do. No requirement changes; the person decided in the Inbox on 2026-12-04 to fix it on the branch as a hardening task and to let the run continue on the fixed commit.
- **The AFK follow-up text names the labelling skill (task 14.2).** The end-to-end run 13.2 showed that the AFK prompt told the agent when to create a follow-up task but not where or how: unlike the HITL text, it named neither the `labelling-new-tasks` skill nor the relation to the task. The agent found the skill on its own in that run; nothing made it. The AFK text now shares the HITL text's tracker, labelling and relation instructions. No requirement changes; the person decided in the Inbox on 2026-12-04.
- **A wrap-up record accepts the reporter `qa` (task 14.3).** The end-to-end run 13.3a showed that a failed scenario of the QA replay could not be published: the prompt has it recorded with the reporter `qa`, as the qa-evidence delta requires, but publish mode offered `qa` only to a QA record, so the round ended blocked. Publish mode now offers `qa` to a wrap-up record too; every other stage is unchanged. The person decided in the Inbox on 2026-12-04 to fix it on the branch and let the run continue on the fixed commit.
- **A person's thread a wrap-up round answered waits with their request (verification finding F4).** Verification showed the change contradicting itself: review-bots reported a human reviewer's thread while unresolved, whoever replied, so a report never held nothing open but a person's request once a round had answered that person's threads, while work-selection's scenario "Threads answered, request standing" excluded such a task as waiting for that person's review. Selection used its own provisional predicate that agreed with the scenario and not with the report. Such a thread is now accounted for as answered while that person's request stands, and selection reads the wrap-up report's own predicate, so the round and selection agree. The person decided on 2026-12-04 that the scenario wins.
- **A review that only comments leaves a person's request standing (verification finding F10).** The change had a person's request for changes lifted by any later review of theirs, so a review that only commented ended it. On GitHub only that person's approval or a dismissal lifts it: the pull request's review decision stays `CHANGES_REQUESTED`, and the merge guards then refuse the transition after a wrap-up round reported quiet. The report now skips such reviews when it reads each person's latest decision, as GitHub's `latestOpinionatedReviews` does. The person decided the rule's wording on 2026-12-04; the work-selection scenario "New review" is unchanged, since the new thread is open work.
