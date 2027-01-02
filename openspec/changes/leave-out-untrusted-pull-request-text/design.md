# Design

## Context

See proposal.md for the motivation. What shapes the approach:

- `src/trust.ts` holds the rule (`isTrustedAuthor`), and only wrap-up applies it: `wrap-up-report.ts`, `decisions.ts`, `publish/decided.ts`, and `publish/quiet.ts` behind `trustedOnly`.
- Markers are parsed from a body alone (`parseMarkers(body)`, `threadMarker(body)`, `roundReply(body)`, `parseQaMarker(body)`, `hasEntry(bodies)`), so no reader can tell who wrote one.
- Thread comments already carry `association`. Conversation comments do not: `comments()` returns bodies, and `commentRecords()` a URL and a body. `gh pr view --json comments` gives `authorAssociation` and `viewerDidAuthor`, and the GraphQL review comments have both fields too (checked on this repository).
- **The runner does not always post as a trusted author.** A scan of this repository's latest 90 pull requests found 115 comments with the runner's markers by a second account whose association is `CONTRIBUTOR`, on merged pull requests up to 2027-01-01 (for example #251), and none on an open one. The parent task decided that such an account needs collaborator access to be trusted.

## Goals / Non-Goals

**Goals:**

- One function decides whether a marker counts, and the compiler points at every reader that does not use it.
- A run that uses an account without access still recognises what it posted.

**Non-Goals:**

- An allowlist of logins, or trusting the unmarked comments of the runner's account.
- Showing a person the left-out threads before wrap-up.

## Decisions

### D1. The marker readers take the comment, not its body

`parseMarkers`, `threadMarker`, `roundReply`, `externalReviewReply`, `parseQaMarker` and `hasEntry` take the comment (`author`, `association`, `isOwn`, `body`) and `isBot`, and return nothing when the marker does not count. Changing the signature makes every caller fail to compile until it passes the author, so none is missed. The body-only parser stays private to its module.

The readers to change, all of them:

| Where                                     | What reads a marker                                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `review-bots/decisions.ts`                | the decision marker, the latest round, `isReply`, `decidedIn`, `adoptedIn`                               |
| `review-bots/identify.ts`, `settled.ts`   | round replies; `settledOf` gains the review bots                                                       |
| `review-bots/report.ts`                   | last reply, judged twice, passed on, human or runner, `fixedRounds`                                    |
| `review-bots/wrap-up-report.ts`           | starter, reporters, answered, mark                                                                     |
| `publish/plan.ts`, `qa.ts`, `publish.ts`  | posted in, exact match, held, last posted, addressed to QA, opened by, answered before                 |
| `publish/quiet.ts`, `decided.ts`          | last answer, human thread, starter, the words a decision asked                                         |
| `stages/code-review/threads.ts`           | the group of a thread and the markers it prints                                                        |
| `qa-comment/mode.ts`, `wrap-up/qa-tested.ts` | the attempt's comment, its read-back, the last QA comment                                           |
| `logbook/logbook.ts`, `merge/entry.ts`, `attempts/discard.ts` | the attempt's entry; the last two gain the review bots                              |

*Rejected:* removing the markers from untrusted bodies where the port reads them. It is a smaller diff, but it changes text silently, and a test that builds its threads by hand would pass with the gap open.

### D2. A marker also counts in a comment of the account the runner reads with

A marker counts when the author is no configured review bot and either their association is trusted or the comment is the reader's own (`isOwn`, from `viewerDidAuthor`). Such a comment is then read as a trusted author's everywhere. **This widens the definition**, which names the three associations only and says that wrap-up changes only for copied markers: a wrap-up run with that account now also reads the finding threads it posted, which today it leaves out. Without it, a run that uses the account described in the context would not find what it posted: publish, QA comment and log mode would fail their read-back and post again on each run, and external review would never count its own rounds, so its round limit would never be reached. No one else can write a comment as that account, so a copied marker gains nothing.

*Rejected:* refusing to post from such an account. It is strict, but it ends a session blocked after its work is done. *Rejected:* the exception only for an attempt's own comments. It fixes the read-back and leaves the rounds uncounted.

### D3. A comment is read when its author is trusted or its marker counts

One predicate, beside `isTrustedComment`, filters a thread's comments before anything asks for the last comment, a contested answer or the quoted material. `report.ts` and `wrap-up-report.ts` share it, with the helper that lists the links left out. An unmarked comment of the runner's own untrusted account stays out: trust in what a person writes does not change.

`trustedOnly` goes away in `publish/quiet.ts`: both stages read the same way.

### D4. The external review's report gains `leftOut`

`ExternalReviewReport.leftOut` lists the unresolved threads left out, and each finding its left-out comments, rendered with the sentences wrap-up already uses. It does not enter `quiet`. An adopted thread stays left out there: adoption is wrap-up's. The report gives URLs and no node id, because no entry may link to such a thread.

### D5. Code review and QA list what they left out

The value under `findingThreads` becomes an object: the listed threads, each with the links of its left-out comments; the left-out threads' links; and the review bots' logins, which the human rounds name. Only unresolved threads are counted, as in wrap-up. External review reads the same value for the code review's threads, and takes the left-out threads from its own report, so they appear once.

### D6. The human rounds choose by author first

Step 1 of the human rounds tells the agent to ask GitHub for the comments with `authorAssociation` and to print the text of trusted authors only, so a stranger's text never enters the session; the others are printed as links. The stages' own comments are those of a trusted author, or of the session's own `gh` account, that carry a marker. An adopted comment becomes an entry with the human's words and `thread: null`, which publish mode already publishes as a new thread reported by `human`, as it does for a Plannotator comment. So does a trusted person's reply inside a thread a stranger started: step 2 of the human rounds links an entry to its thread, which D7 would refuse, so it makes an exception for such a thread.

### D7. Publish mode refuses a link to an untrusted author's thread in every stage

`decidedFaults` returns early for any stage but wrap-up. It gains the one check that applies to the others: an entry whose thread an untrusted author started, with no marker that counts, is a fault. A prompt alone would leave the rule to the agent.

### D8. `comments()` is replaced by `commentRecords()`

Every caller of `comments()` looks for a logbook marker, so it needs the author. One read remains, with `author`, `association` and `isOwn`.

### D9. A review bot is told by its account type, not by its name alone

GraphQL names the bot `greptile-apps[bot]` and the user account `greptile-apps` the same, and both exist. The port reads `__typename` for the authors of threads and reviews and gives a bot its REST name, with `[bot]`, as the configuration does. Two questions are then asked, and they fail in opposite directions:

- **May this author's text be read as the bot's?** `botOf` and `botPredicate` say so only for the configured login itself, so a user account and an author of unknown type are not the bot. A login configured without `[bot]` matches either account, as before: the owner named it so.
- **Is this a bot, so that its marker does not count?** `gh pr view --json comments` gives a bare login and no type, so the readers of `commentRecords()` use `botNamePredicate`, which takes any account of that name for the bot.

The commands of the human round and of the earlier QA comments ask for `__typename` too, and apply the first rule in jq. The reports now show a bot's name with `[bot]`.

*Rejected:* one predicate for both questions. The strict one would count a marker a real bot repeats in a conversation comment, and the broad one is the gap itself.

## Assumptions

Decided without a human, since the task is `AFK`:

- The own-account rule of D2, a deviation from the definition.
- Logbook markers follow the rule too: the definition says "wherever the runner reads one on a pull request", though its acceptance criteria do not name them.
- The links of strangers' comments inside a listed thread are given too, not only those of their threads.
- An adopted comment is recorded with no thread, and publish mode enforces it (D6, D7).
- In the human rounds a review bot's comment is trusted, so it is not counted as left out, but it is not the human's either: external review reads it.
- "Trusted author" enters the glossary with pull request #247, so this change adds no term. ADR 0008 is corrected here instead of writing a new ADR.

Decided while implementing:

- **The stage prompts say that wrap-up asks about what was left out only when a thread was** (a deviation: the deltas asked for that sentence when only a comment was). Wrap-up asks about the threads strangers started, never about their comments in other threads, so the sentence would be false there. The three stage deltas now say so.
- The code review and QA prerequisites fail when they are given no `review.external` settings: without the review bots' logins, each bot's thread would pass for a stranger's. Launch always gives them.
- Passed-on threads and threads accounted for carry the links of their left-out comments too, and a resolved thread a stranger started is in no list, as in wrap-up.
- In a human round a review's own text is a comment, and the comments left out are those of that round's time window. When the human only says that a stranger is right, the agent asks them to state the finding, so that its words are theirs.
- The prompts give the agent `gh api graphql` commands that choose by author before printing (`stages/comment-reads.ts`), for the human rounds and for the QA comments of earlier attempts. The tests hold the commands' text; running them stays a manual check.
- **A user account with a review bot's bare name is a stranger in wrap-up too** (a deviation: the definition says that wrap-up changes only for copied markers). Wrap-up shares the rule of D9 with external review, and a second rule for it would keep reading that account's text as the bot's.
- In a quiet round, a stranger's thread that an earlier release answered is resolved only when its finding was fixed, as a person's.

## Risks / Trade-offs

- [Two accounts on one pull request: what the one without access posted is a stranger's to the other, so its findings are left out and wrap-up asks about its threads] → give that account collaborator access; the README says so. GitHub gives the association at each read, so older comments should count from then on.
- [GitHub shows a private organisation membership only to those who may see it] → the runner's own comments count anyway through D2, and wrap-up already depends on the same field.
- [Many test fixtures build the runner's replies with no association] → the fixtures give them `OWNER`, and the tests of this change set the association they are about.
- [A pull request in flight when this is released] → no open pull request of this repository holds a marker by an account that is not trusted; other repositories were not scanned, and there the first risk applies. No data to migrate, and reverting the change restores the old reading.
- [Open changes `release-blocked-attempt-slots` and `compare-with-base-branch` touch the same capabilities] → they modify other requirements; only the code may conflict.
