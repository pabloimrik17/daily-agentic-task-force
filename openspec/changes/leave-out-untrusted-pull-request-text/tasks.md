# Tasks

## 1. Trust and the comment reads

- [x] 1.1 In `src/trust.ts`, add the rule for whose marker counts (design D2) beside `isTrustedAuthor`; verify with `trust.test.ts`: each trusted association, `CONTRIBUTOR`, `NONE` and an absent one, the reader's own account, and a configured review bot with every association
- [x] 1.2 In `src/pull-request/`, read `viewerDidAuthor` into `isOwn` for thread comments, give `PullRequestComment` its `author`, `association` and `isOwn`, and remove `comments()` (design D8); verify with `github.test.ts`, a comment whose account is gone included, and that `bun run lint:knip` reports nothing unused
- [x] 1.3 Make the marker readers of `publish/markers.ts`, `review-bots/identify.ts`, `qa-comment/marker.ts` and `logbook/marker.ts` take the comment and `isBot` (design D1), and give the runner's comments in the shared fixtures the association `OWNER`; verify with one test per marker kind for a stranger, a review bot and the reader's own account. `bun run typecheck` now names every caller left for groups 2 to 5
- [x] 1.4 Correct the last consequence of `docs/adr/0008-findings-live-in-pull-request-threads.md` if it does not match the code yet, and "The hidden markers" in `README.md`: whose markers count, and that an account without collaborator access is a stranger to runs that use another; verify with `bun run lint:markdownlint`

## 2. The reports and the wait

- [x] 2.1 Add the shared predicate and the left-out links (design D3), and use them in `wrap-up-report.ts` and `decisions.ts`; verify that the existing wrap-up tests pass unchanged but for fixtures, and add the copied resolution and decision marker scenarios of `review-bots`
- [x] 2.2 In `report.ts` and `render.ts`, leave untrusted authors out and add `leftOut` (design D4); verify with one test per scenario of "Untrusted authors never reach an external review report as text", "A contested answer is reported as such" and "A quiet report", and the CodeRabbit thread that repeats a marker
- [x] 2.3 Pass the review bots to `settledOf` and `fixedRounds`; verify with the copied marker scenarios for the answer wait and for the rounds
- [x] 2.4 Update "The reported findings" and "Trusted authors" in `README.md`; verify them against the `review-bots` delta

## 3. Publish mode

- [x] 3.1 Move `plan.ts`, `qa.ts`, `publish.ts` and `decided.ts` to the new readers; verify in `publish.test.ts` that a copied finding marker does not stop a publication, a copied `for=qa` thread needs no entry, and a run by an account without access posts nothing twice
- [x] 3.2 Remove `trustedOnly` from `quiet.ts`; verify the external review and the copied reply scenarios of "Comments of untrusted authors do not hold an answered thread open"
- [x] 3.3 Refuse a link to an untrusted author's thread in the record of a code review, a QA and an external review (design D7); verify one test per stage: nothing posted, the entry and the thread named, exit code 3; and that a link to a thread the runner posted with its own account without access is published
- [x] 3.4 Update the publish mode sections of `README.md`; verify them against the `finding-threads` delta

## 4. QA comment and logbook

- [x] 4.1 Move `qa-comment/mode.ts` and `stages/wrap-up/qa-tested.ts` to the new reader; verify the scenarios of the `qa-evidence` delta, the read-back included
- [x] 4.2 Move log mode, `merge/entry.ts` and `attempts/discard.ts` to `commentRecords()` and the new reader, passing the last two the review bots; verify the scenarios of the `stage-logbook` delta, and a copied marker for a discard and for a merge entry
- [x] 4.3 Update the QA comment and logbook sections of `README.md`, which say that the marker and not the author tells the comment; verify with `rg -n "not the author" plugins/autonomous` that every remaining hit is right

## 5. Stage prompts

- [x] 5.1 In `stages/code-review/threads.ts`, carry and render the left-out threads and comments (design D5); verify in `code-review.test.ts` and `qa.test.ts` that the prompt holds the count and the links and none of the stranger's text, lists no thread with a copied marker, and says nothing when there is none
- [x] 5.2 Rewrite step 1 of the human rounds in `stages/code-review/prompt.ts`, and step 2's rule that links an entry to its thread: none for an adopted comment or for a reply in a stranger's thread (design D6); verify in `code-review.test.ts` that the `HITL` prompt names the three associations, each configured login, the count and the links to tell, `thread` `null` in both cases and what a review bot's comment is, and that the `AFK` prompt holds no human round
- [x] 5.3 In `stages/qa/prompt.ts`, say which QA comments of earlier attempts count; verify in `qa.test.ts`
- [x] 5.4 In `stages/external-review/prompt.ts`, render what was left out and say that no entry and no question comes from it; verify in `external-review.test.ts` both scenarios of the `external-review-stage` delta
- [x] 5.5 Have the code review, QA and external review summaries name the count and the links; verify in each stage's prompt test
- [x] 5.6 Update the code review, QA and external review sections of `README.md`, "The human round" included; verify them against the three stage deltas

## 6. Integration

- [x] 6.1 Run `bun run typecheck`, `bun run lint:eslint`, `bun run lint:oxfmt`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run test` and `openspec validate leave-out-untrusted-pull-request-text --strict`; all pass
- [x] 6.2 With read-only calls, build the code review, QA, external review and wrap-up reads of one real pull request with CodeRabbit threads before and after the change; verify that the reports are equal

## 7. Found while verifying

- [x] 7.1 Read the account type of thread and review authors, and tell a review bot by it in the reports, publish mode, the wait and the commands of `stages/comment-reads.ts` (design D9); verify with `bot-named-user.test.ts`, with a bot, a user account of its name and a missing type in `identify.test.ts`, `github.test.ts` and `comment-reads.test.ts`, and with a read-only run on two real pull requests whose review bots are still read as bots, the reports equal but for the `[bot]` in a bot's name
