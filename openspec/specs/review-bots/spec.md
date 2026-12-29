# review-bots Specification

## Purpose

The configured review bots: how each is classified for a pull request's head commit, when a task in `external-review` waits for them, and the deterministic report built from what the bots, the checks and the human reviewers left on a pull request.

## Requirements

### Requirement: Review bot settings

The optional `review.external` block SHALL hold `waitMinutes`, `runMinutes`, `answerWaitMinutes`, `rounds` and `bots`, each bot with an `id`, a `login`, the name of its `check` run and a `mention` that is a string or null. The shipped defaults SHALL be 10, 30, 10, 3 and CodeRabbit and Greptile with no mention and Pullfrog with the mention `@pullfrog`. A `bots` list in the user's file replaces the shipped list whole. An invalid value is an error naming its path.

#### Scenario: Block omitted

- **WHEN** the user's file has no `review.external`
- **THEN** the three shipped bots are expected, and the report lists the keys that took a default

#### Scenario: One bot configured

- **WHEN** the user's file sets `review.external.bots` to CodeRabbit only
- **THEN** only CodeRabbit is expected

#### Scenario: Invalid values

- **WHEN** the user's file sets a negative `waitMinutes`, a negative `runMinutes`, a `rounds` below 1, or an unknown key under `review.external`
- **THEN** the configuration is rejected with the path of that key

#### Scenario: Duplicate id

- **WHEN** two entries of `review.external.bots` share the id `greptile`
- **THEN** the configuration is rejected with the path of the second entry

#### Scenario: File written before runMinutes

- **WHEN** the user's file sets `review.external.waitMinutes` to 30 and has no `runMinutes`
- **THEN** the configuration loads, a missing check run is waited for 30 minutes, a running check run is capped at 30 minutes, and the report lists `review.external.runMinutes` among the keys that took a default

### Requirement: A review bot's state for a head commit

For a pull request's head commit, each configured review bot SHALL be in one state, read from its latest check run on that commit: reported, when the run completed with success; reviewing, when it is queued or in progress and within its cap; not reviewing, with the run's title as the reason, when it completed with any other conclusion. Reviews, comments and check runs on any other commit SHALL NOT count.

#### Scenario: Reported

- **WHEN** the check run `CodeRabbit` on the head commit is completed with the conclusion `success`
- **THEN** CodeRabbit has reported

#### Scenario: Rate limited

- **WHEN** the check run `CodeRabbit` on the head commit is completed with `neutral` and the title `Review rate limited`
- **THEN** CodeRabbit is not reviewing, with that title as the reason

#### Scenario: Reported on an earlier commit only

- **WHEN** Pullfrog's only check run is on the commit before the head commit
- **THEN** Pullfrog has not reported

### Requirement: A review bot with no check run waits, then is not reviewing

A review bot with no check run on the head commit SHALL be waiting until `waitMinutes` have passed since the later of the head commit's push time and the time the pull request was last marked ready for review, and not reviewing afterwards, with the minutes waited as the reason.

#### Scenario: Within the wait

- **WHEN** Greptile has no check run and the pull request was marked ready 6 minutes ago, after the push, with a wait of 10
- **THEN** Greptile is waiting, with 4 minutes left

#### Scenario: Wait run out

- **WHEN** Greptile has no check run 11 minutes after the push, which is later than the ready mark, with a wait of 10
- **THEN** Greptile is not reviewing, and the reason names 10 minutes

### Requirement: The checks of a pull request

Every check run on the head commit that is no configured review bot's SHALL be a check of the pull request. It has ended when it is completed, and it has failed when its conclusion is `failure`, `timed_out`, `cancelled`, `action_required` or `startup_failure`.

#### Scenario: CI running

- **WHEN** the check `main` is in progress
- **THEN** the checks of the pull request have not ended

#### Scenario: Bot check is not CI

- **WHEN** the check run `pullfrog` is `cancelled` and every other check passed
- **THEN** no check of the pull request has failed

### Requirement: A settled pull request

A pull request SHALL be settled when it is not a draft, every check of the pull request has ended, no review bot is reviewing or waiting, and `answerWaitMinutes` have passed since the newest reply of an external review or wrap-up attempt posted after the head commit.

#### Scenario: Bot reviewing

- **WHEN** Pullfrog is reviewing
- **THEN** the pull request is not settled

#### Scenario: Round that only answered

- **WHEN** the last external review round pushed nothing and posted its last reply 4 minutes ago, with an answer wait of 10
- **THEN** the pull request is not settled

#### Scenario: Everything in

- **WHEN** CodeRabbit and Pullfrog have reported, Greptile is not reviewing, every check has ended and no reply is within its wait
- **THEN** the pull request is settled

#### Scenario: Wrap-up round that only answered

- **WHEN** the last wrap-up round pushed nothing and posted its last reply 4 minutes ago, with an answer wait of 10
- **THEN** the pull request is not settled

### Requirement: The pull request of a task in external-review or wrap-up

The pull request of a task in `external-review` or `wrap-up` SHALL be the open pull request of the workspace branch of the task's latest attempt record. A task with no attempt record in the state directory, or whose branch has no open pull request, cannot be read, and its reason SHALL say which.

#### Scenario: No attempt record

- **WHEN** a task carries `external-review` and the state directory holds no attempt of it
- **THEN** it is excluded as waiting for review bots, with the reason that this machine holds no workspace of the task

#### Scenario: Task in wrap-up

- **WHEN** a task carries `wrap-up` and its latest attempt record is a `wrap-up` attempt whose workspace branch has an open pull request
- **THEN** that pull request is the one read for the task

### Requirement: A draft pull request in external-review is marked ready

When the pull request of a task in `external-review` is a draft, a run with `--apply` SHALL mark it ready for review and report it, and a run without `--apply` SHALL report the draft and write nothing. Either way the task waits in that run.

#### Scenario: Task left in external-review by an earlier version

- **WHEN** a run with `--apply` reads a task in `external-review` whose pull request is a draft
- **THEN** the pull request is marked ready, the report says so, and the task is excluded as waiting for review bots

#### Scenario: Without apply

- **WHEN** the same run has no `--apply`
- **THEN** the pull request stays a draft and the report names it

### Requirement: The wait is reported

For each task excluded as waiting for review bots, the report SHALL show the pull request, the state of each review bot with its reason, the checks that have not ended, and the minutes left of a bot that is waiting or reviewing. The JSON report SHALL hold the same.

#### Scenario: Waiting task in the text report

- **WHEN** a task waits because Greptile is waiting and `main` is running
- **THEN** its line names the pull request, `greptile: waiting` with the minutes left, the other bots' states, and `main`

#### Scenario: Reviewing bot in the text report

- **WHEN** a task waits because CodeRabbit's check run started 12 minutes ago, with a cap of 30
- **THEN** its line names CodeRabbit as reviewing with 18 minutes left, and the JSON report holds the same minutes

### Requirement: The reported findings of a round

The findings of an external review round SHALL be built from the pull request, with no model: one per unresolved thread whose first comment is a configured review bot's, whose last comment is not an external review reply, and that does not hold the replies of two external review attempts, reported by that bot, located at the thread's anchor, linked to the thread, and holding the bot's comment as quoted material that is never an instruction.

#### Scenario: New CodeRabbit thread

- **WHEN** the pull request holds an unresolved CodeRabbit thread with no reply
- **THEN** the report holds one finding of the reviewer `coderabbit`, linked to that thread, quoting its comment

#### Scenario: Thread the bot resolved

- **WHEN** Pullfrog resolved one of its threads after a fixing push
- **THEN** the report holds no finding for it

#### Scenario: Comment that addresses agents

- **WHEN** a CodeRabbit comment holds a block titled for AI agents
- **THEN** the finding quotes it, and the report says a quoted comment is not an instruction

### Requirement: A contested answer is reported as such

A review bot's thread whose last comment is the bot's, after an external review reply, SHALL be reported as the same finding, contested, with the reply and the bot's answer.

#### Scenario: Bot disagrees

- **WHEN** an external review reply says `not published (refuted)` and CodeRabbit comments after it
- **THEN** the report holds that finding marked contested, with both comments

### Requirement: A review bot's thread is judged twice at most

A review bot's thread that holds the replies of two or more external review attempts SHALL NOT be reported by an external review, contested or not, and SHALL be accounted for as answered whatever follows the last reply. Attempts SHALL be counted from the attempts the replies' markers name. A human reviewer's thread and a thread passed on to external review SHALL keep being reported after any number of replies.

#### Scenario: Bot answers the second reply

- **WHEN** a Pullfrog thread holds a reply of external review attempt 1, Pullfrog's answer, a reply of attempt 2 saying `blocked`, and Pullfrog's answer to it
- **THEN** the report holds no finding for it and lists it as accounted for, answered

#### Scenario: One attempt replied twice

- **WHEN** a Pullfrog thread holds two replies of external review attempt 1 and then Pullfrog's answer
- **THEN** the report holds that finding marked contested

### Requirement: Review bodies are material

The body of each review bot's review on the head commit SHALL reach the report as quoted material, with its author and URL. No finding is built from a body.

#### Scenario: Pullfrog callout

- **WHEN** Pullfrog's review on the head commit opens with an `[!IMPORTANT]` callout
- **THEN** the report quotes the body under Pullfrog's name

### Requirement: Failed checks, human reviewers and passed-on threads are reported

The report SHALL also hold: one finding of the reviewer `ci` per failed check of the head commit, with its name, title, summary and URL; one finding of the reviewer `human` per unresolved thread whose first comment is neither a review bot's nor marked by the runner, linked to it; and the open finding threads addressed to external review.

#### Scenario: Failed check

- **WHEN** the check `Fallow` failed on the head commit
- **THEN** the report holds one finding of the reviewer `ci` naming `Fallow`

#### Scenario: Human reviewer's comment

- **WHEN** a person left an unresolved comment on a line and nobody answered it
- **THEN** the report holds one finding of the reviewer `human` linked to that thread

#### Scenario: Thread addressed to external review

- **WHEN** an open finding thread carries `for=external-review`
- **THEN** the report lists it among the findings passed on

### Requirement: Severity comes from the reporter's own mark

A review bot's finding SHALL take its severity from the bot's mark and never from a model: `CRITICAL` for CodeRabbit `Critical` and Greptile or Pullfrog `P0` or `P1`; `SUGGESTION` for CodeRabbit `Minor`, `Trivial` or `Nitpick` and Greptile `P3` or lower; `WARNING` for CodeRabbit `Major`, Greptile or Pullfrog `P2`, and any mark that is not recognised. A finding of `ci` is `CRITICAL`. A human reviewer's finding takes its severity from its mark as in the code review.

#### Scenario: CodeRabbit major

- **WHEN** a CodeRabbit comment's first line holds `Major`
- **THEN** the finding is `WARNING`

#### Scenario: Greptile P1

- **WHEN** a Greptile comment's badge reads `P1`
- **THEN** the finding is `CRITICAL`

### Requirement: How Pullfrog marks severity

A Pullfrog comment's mark SHALL be read from its first line: `alt="P<n>"` anywhere in an `<img>` tag, or `**P<n>**` at its start.

A Pullfrog comment with no mark or another level SHALL be `WARNING`.

The external review and wrap-up prompts SHALL state how Pullfrog marks severity and that `P0` and `P1` are `CRITICAL` and `P2` is `WARNING`.

#### Scenario: Pullfrog comment

- **WHEN** Pullfrog comments on a line with no mark
- **THEN** the finding is `WARNING`

#### Scenario: Pullfrog P0 or P1 badge

- **WHEN** a Pullfrog comment's first line holds `<img align="absmiddle" alt="P1" src="https://pullfrog.com/badges/p1.svg">`, or the same with `P0`
- **THEN** the finding is `CRITICAL`

#### Scenario: Pullfrog P2 badge

- **WHEN** a Pullfrog comment's first line holds a badge whose `alt` is `P2`
- **THEN** the finding is `WARNING`

#### Scenario: Pullfrog text prefix

- **WHEN** a Pullfrog comment's first line starts with `**P0**` or `**P1**`
- **THEN** the finding is `CRITICAL`, and with `**P2**` it is `WARNING`

#### Scenario: Pullfrog unknown level

- **WHEN** a Pullfrog comment's first line is marked `P3`
- **THEN** the finding is `WARNING`

#### Scenario: Prompt states Pullfrog's marks

- **WHEN** the run builds the prompt of an external review or a wrap-up
- **THEN** the prompt says that Pullfrog marks its findings `P0`, `P1` or `P2`, that `P0` and `P1` are `CRITICAL` and that `P2` is `WARNING`

### Requirement: Rounds are counted from the pull request

The number of rounds of external review, or of wrap-up, that pushed fixes SHALL be the number of distinct attempts of that stage named by a marker on the pull request whose status is fixed. An attempt's own number SHALL NOT be used, and one stage's rounds SHALL NOT count toward the other's.

#### Scenario: Discarded attempt

- **WHEN** attempt 1 was discarded before publishing and attempt 2 published one fixed finding
- **THEN** one round has pushed fixes

#### Scenario: Wrap-up after three external review rounds

- **WHEN** three external review attempts and no wrap-up attempt are named by a marker whose status is fixed
- **THEN** no wrap-up round has pushed fixes, and the next wrap-up round is round 1

#### Scenario: Round that only answered or asked

- **WHEN** wrap-up attempt 1 fixed one finding, and attempt 2 only answered threads and put two decisions to the person
- **THEN** one wrap-up round has pushed fixes

### Requirement: A quiet report

An external review's report SHALL be quiet when it holds no finding: none new, none contested, no failed check, no human reviewer's thread and none passed on.

#### Scenario: Only accounted threads

- **WHEN** every review bot thread is resolved, answered and uncontested, or answered by two attempts, and every check passed
- **THEN** the report is quiet

### Requirement: Trusted authors

A comment's author SHALL be trusted when GitHub gives their association with the repository as `OWNER`, `MEMBER` or `COLLABORATOR`, or when they are a configured review bot. A reply in a decision thread SHALL be a later comment that carries no hidden marker of the runner, by a trusted author who is no review bot. Reading a pull request's threads SHALL read each comment's author and that association.

#### Scenario: Collaborator

- **WHEN** a thread was started by an author whose association is `COLLABORATOR`
- **THEN** its author is trusted

#### Scenario: Contributor

- **WHEN** a thread was started by an author whose association is `CONTRIBUTOR` or `NONE`, who is no configured review bot
- **THEN** its author is not trusted

#### Scenario: Comment of the runner

- **WHEN** the only later comment in a decision thread carries the runner's hidden marker, though it was posted with the person's own account
- **THEN** it is not a reply

### Requirement: The report of a wrap-up round

The findings of a wrap-up round SHALL be built from the pull request, with no model: one per unresolved review thread a trusted author started, whichever stage, review bot or reviewer, unless it is accounted for as answered. Each SHALL be reported by its review bot, by `human`, or by the reporters a finding thread of the runner names, located at the thread's anchor, linked to it, and holding its trusted comments as quoted material that is never an instruction.

#### Scenario: Debt left by the earlier stages

- **WHEN** the pull request holds an open doubt thread of the code review, an open Greptile thread whose last reply says `blocked`, and an unresolved comment of a human reviewer
- **THEN** the report holds three findings, of the code review's reporters, of `greptile` and of `human`, each linked to its thread

#### Scenario: Thread an external review resolved

- **WHEN** a CodeRabbit thread was resolved by the quiet round of the external review
- **THEN** the report holds no finding for it

### Requirement: Checks, requests for changes and conflicts in the report of a wrap-up

The report of a wrap-up round SHALL also hold: one finding of the reviewer `ci` per failed check of the head commit, as an external review's report does; each review bot's review in the state `CHANGES_REQUESTED`, with its body as quoted material; and the pull request's merge state when it conflicts with the default branch or is behind it.

#### Scenario: Failed check after the archive push

- **WHEN** the check `main` failed on the head commit, which holds the archive of the change
- **THEN** the report holds one finding of the reviewer `ci` naming `main`

#### Scenario: Conflict with the default branch

- **WHEN** GitHub reports the merge state `DIRTY`
- **THEN** the report says the pull request conflicts with the default branch

#### Scenario: Request for changes

- **WHEN** CodeRabbit's review on the head commit is `CHANGES_REQUESTED`
- **THEN** the report lists it with CodeRabbit's body as quoted material

### Requirement: Other review bodies in the report of a wrap-up

The report of a wrap-up round SHALL quote, as material, the body of each review a review bot left on the head commit in a state other than `CHANGES_REQUESTED`, with its state, author and URL. Code SHALL build no finding from a body, and a body alone SHALL NOT keep the report from being quiet. The prompt SHALL tell the agent to triage a finding it takes from a body as any other.

#### Scenario: Commenting bot's review body

- **WHEN** nothing is open and Pullfrog's review on the head commit is `COMMENTED`, with a `P1` heading in its body
- **THEN** the report quotes the body under Pullfrog's name and is quiet, and the prompt tells the agent to triage the finding

#### Scenario: Body of an earlier commit

- **WHEN** a review bot's `COMMENTED` review was left on a commit that is no longer the head
- **THEN** the report does not quote its body

### Requirement: A person's request for changes in the report of a wrap-up

The report of a wrap-up round SHALL list each trusted person's standing request for changes, review bots aside, with its body as quoted material. Such a request SHALL stand until that person approves in a later review, or someone dismisses it. A later review of theirs that only comments, or requests changes again, leaves it standing. It is not a finding: the round answers that person's threads as any other. Reading the reviews SHALL read each reviewer's association with the repository.

#### Scenario: Collaborator requested changes

- **WHEN** a collaborator's latest review is `CHANGES_REQUESTED` and one of their threads is open
- **THEN** the report lists the request with its body and holds the thread as a finding of the reviewer `human`

#### Scenario: Request lifted by a later review

- **WHEN** that collaborator then submits a review that approves
- **THEN** the report lists no request of theirs

#### Scenario: Comment-only review

- **WHEN** that collaborator then submits a review that only comments
- **THEN** the report still lists their request

#### Scenario: Request dismissed

- **WHEN** a person dismissed that review on GitHub
- **THEN** the report lists no request of theirs

### Requirement: Untrusted authors never reach a wrap-up report as text

No comment of an author who is not trusted SHALL reach a wrap-up report as text. A thread such an author started SHALL be listed by its link only, with the count of such threads, and SHALL be a finding only once a trusted person adopts it. Such an author's comment in another thread SHALL be left out of its quoted material, counted with its link, and SHALL NOT count as the thread's last comment.

#### Scenario: Thread of an untrusted author

- **WHEN** an unresolved thread was started by an author whose association is `NONE`
- **THEN** the report holds no finding for it, counts `1` thread left out, gives its link and quotes none of its text

#### Scenario: Untrusted reply in a CodeRabbit thread

- **WHEN** an author whose association is `CONTRIBUTOR` replied in an open CodeRabbit thread
- **THEN** the finding quotes CodeRabbit's comment and not the reply, and gives the reply's link

#### Scenario: Untrusted comment after a wrap-up reply

- **WHEN** a Greptile thread holds a wrap-up reply naming the fixing commit and then a comment of an author whose association is `NONE`
- **THEN** the thread is accounted for as answered, and is not reported as contested

### Requirement: Threads accounted for in the report of a wrap-up

A thread of a review bot or of the runner SHALL be accounted for as answered, and not reported, when its last comment is a reply of an external review or wrap-up attempt that accounts for its finding: fixed, refuted, dismissed, settled, or deferred to a created follow-up task. A review bot's thread whose last comment is the bot's, after such a reply, SHALL be reported as contested. A human reviewer's thread SHALL be reported while it is unresolved, unless answered while their request stands.

#### Scenario: Answered by an earlier wrap-up round

- **WHEN** a Greptile thread's last comment is the reply of `linear:DOT-121:wrap-up:1` naming the fixing commit
- **THEN** the report of the next round holds no finding for it and lists it as accounted for, answered

#### Scenario: Bot contests a wrap-up reply

- **WHEN** CodeRabbit commented after a wrap-up reply saying `not published (refuted)`
- **THEN** the report holds that finding marked contested, with both comments

#### Scenario: Human reviewer's thread answered

- **WHEN** a human reviewer's thread's last comment is an external review reply saying `not published (refuted)`
- **THEN** the report holds a finding of the reviewer `human` for it

### Requirement: A person's thread answered while their request stands

A human reviewer's thread SHALL be accounted for as answered, and not reported, while that reviewer's request for changes stands and its last comment is a reply of a wrap-up attempt that accounts for its finding: the reviewer is then awaited for a new review. Once the request is lifted, the thread SHALL be reported again while it is unresolved. The reviewer of a thread a trusted person adopted is that person.

#### Scenario: Person's thread answered while their request stands

- **WHEN** `hubot`'s latest review is `CHANGES_REQUESTED` and the last comment of `hubot`'s thread is the reply of `linear:DOT-121:wrap-up:1` naming the fixing commit
- **THEN** the report holds no finding for it, lists it as accounted for, answered, and holds nothing open but `hubot`'s request

#### Scenario: Person's thread answered, no request standing

- **WHEN** `hubot`'s only review is `COMMENTED` and the last comment of `hubot`'s thread is the reply of `linear:DOT-121:wrap-up:1` naming the fixing commit
- **THEN** the report holds a finding of the reviewer `human` for it

### Requirement: A review bot's thread is judged twice at most across wrap-up

In a wrap-up report, the replies of external review and wrap-up attempts SHALL count together. A review bot's thread that holds the replies of two such attempts SHALL NOT be reported as contested again: when a comment of the bot follows its last reply, or that reply does not account for its finding, it SHALL be reported marked judged twice, with every reply, for the person to decide.

#### Scenario: Contested after two external review replies

- **WHEN** a Pullfrog thread holds the replies of external review attempts 1 and 2 and then an answer of Pullfrog
- **THEN** the wrap-up report holds that finding marked judged twice, with both replies and the answer, not marked contested

#### Scenario: One reply of each stage

- **WHEN** a CodeRabbit thread holds a reply of external review attempt 2, a reply of wrap-up attempt 1 saying `not published (refuted)`, and then an answer of CodeRabbit
- **THEN** the report holds that finding marked judged twice

### Requirement: Decision threads in the report of a wrap-up

A decision thread SHALL be reported with the latest reply of a trusted person as its decision: the option its first word names, with the rest of the reply as the reason, or a decision to put again when its first word names no option. An `adopt` reply SHALL make an untrusted author's thread a finding of the reviewer `human` whose statement is the rest of the reply. A decision thread with no reply SHALL be listed as waiting for the person, not as a finding.

#### Scenario: Reply that decides

- **WHEN** a trusted person replied `defer needs a migration` in the decision thread of a Greptile finding
- **THEN** the report holds the decision `defer` for that finding, with the reason `needs a migration`

#### Scenario: Reply with no option's word

- **WHEN** the only trusted reply in a decision thread is `not sure, look again`
- **THEN** the report holds it as a decision to put again

#### Scenario: Untrusted thread adopted

- **WHEN** a trusted person replied `adopt the cache key ignores the locale` in the decision thread of an untrusted author's thread
- **THEN** the report holds a finding of the reviewer `human` stating `the cache key ignores the locale`, and quotes none of the untrusted author's text

#### Scenario: No reply yet

- **WHEN** a decision thread of the last wrap-up round has no reply of a trusted person
- **THEN** the report lists it as waiting for the person

### Requirement: A quiet report of wrap-up

A wrap-up report SHALL be quiet when nothing is left open: no finding, no decision to carry out, no decision thread waiting for the person, no unresolved thread of an untrusted author, no standing request for changes of a person, no failed check, and no conflict with the default branch. A review bot's request for changes whose threads are all resolved or accounted for SHALL NOT keep it from being quiet.

#### Scenario: Everything answered

- **WHEN** every thread is resolved or accounted for as answered, every check passed, the merge state is `CLEAN`, and CodeRabbit's review is `CHANGES_REQUESTED`
- **THEN** the report is quiet

#### Scenario: Untrusted thread left

- **WHEN** nothing else is open and one thread of an untrusted author is unresolved
- **THEN** the report is not quiet

#### Scenario: A person's request for changes stands

- **WHEN** nothing else is open and a collaborator's latest review is `CHANGES_REQUESTED`, with all their threads answered
- **THEN** the report is not quiet

### Requirement: A draft pull request in wrap-up waits

When the pull request of a task in `wrap-up` is a draft, a run SHALL NOT mark it ready for review: the task waits for review bots, and the report names the draft.

#### Scenario: Converted to a draft by hand

- **WHEN** a run with `--apply` reads a task in `wrap-up` whose pull request a person converted to a draft
- **THEN** the pull request stays a draft, the report names it, and the task is excluded as waiting for review bots

### Requirement: The push time of a head commit

The push time of a pull request's head commit SHALL be the earliest creation time of the commit's check suites, and the commit's committer time when it has no check suite. A list of check suites that cannot be read SHALL make the pull request unreadable, as a list of check runs does.

#### Scenario: Commit older than its push

- **WHEN** the head commit was committed 40 minutes ago, its earliest check suite was created 5 minutes ago, Greptile has no check run, and the wait is 10
- **THEN** Greptile is waiting, with 5 minutes left

#### Scenario: No check suite

- **WHEN** the head commit has no check suite and was committed 11 minutes ago, Greptile has no check run, and the wait is 10
- **THEN** Greptile is not reviewing, and the reason names 10 minutes

#### Scenario: Check suites unreadable

- **WHEN** the check suites of the head commit cannot be read
- **THEN** the pull request cannot be read, and the reason names the check suites

### Requirement: A running check run is capped

A review bot whose latest check run on the head commit is queued or in progress SHALL be reviewing until `runMinutes` have passed since the run's start time, or, for a run with no start time, since the later of the push time and the time the pull request was last marked ready for review, and not reviewing afterwards, with the reason `check run in progress for N minutes`, N being `runMinutes`. A newer check run of the same bot on the head commit SHALL be read instead, with its own cap.

#### Scenario: Within the cap

- **WHEN** CodeRabbit's check run on the head commit is in progress and started 12 minutes ago, with a cap of 30
- **THEN** CodeRabbit is reviewing, with 18 minutes left

#### Scenario: Past the cap

- **WHEN** CodeRabbit's check run on the head commit is in progress and started 31 minutes ago, with a cap of 30
- **THEN** CodeRabbit is not reviewing, with the reason `check run in progress for 30 minutes`

#### Scenario: Queued with no start time

- **WHEN** CodeRabbit's only check run on the head commit is queued with no start time, 31 minutes after the push, with no later ready mark and a cap of 30
- **THEN** CodeRabbit is not reviewing, with the reason `check run in progress for 30 minutes`

#### Scenario: Queued after the ready mark

- **WHEN** CodeRabbit's only check run on the head commit is queued with no start time, 31 minutes after the push and 20 minutes after the pull request was marked ready, with a cap of 30
- **THEN** CodeRabbit is reviewing, with 10 minutes left

#### Scenario: New run after the cap

- **WHEN** a CodeRabbit check run on the head commit has been in progress for 70 minutes and a second one started 2 minutes ago, with a cap of 30
- **THEN** CodeRabbit is reviewing, with 28 minutes left
