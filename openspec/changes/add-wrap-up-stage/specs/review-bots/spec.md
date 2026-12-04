## ADDED Requirements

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

## MODIFIED Requirements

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

### Requirement: A review bot's thread is judged twice at most

A review bot's thread that holds the replies of two or more external review attempts SHALL NOT be reported by an external review, contested or not, and SHALL be accounted for as answered whatever follows the last reply. Attempts SHALL be counted from the attempts the replies' markers name. A human reviewer's thread and a thread passed on to external review SHALL keep being reported after any number of replies.

#### Scenario: Bot answers the second reply

- **WHEN** a Pullfrog thread holds a reply of external review attempt 1, Pullfrog's answer, a reply of attempt 2 saying `blocked`, and Pullfrog's answer to it
- **THEN** the report holds no finding for it and lists it as accounted for, answered

#### Scenario: One attempt replied twice

- **WHEN** a Pullfrog thread holds two replies of external review attempt 1 and then Pullfrog's answer
- **THEN** the report holds that finding marked contested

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

## RENAMED Requirements

- FROM: `### Requirement: The pull request of a task in external-review`
- TO: `### Requirement: The pull request of a task in external-review or wrap-up`
