# Spec Delta

## ADDED Requirements

### Requirement: Whose hidden markers count

A hidden marker of the runner on a pull request SHALL count only in a comment whose author's association with the repository is `OWNER`, `MEMBER` or `COLLABORATOR`, or whose author is the `gh` account the runner reads with, and never in a configured review bot's. This SHALL hold wherever the runner reads a marker on a pull request. A comment whose marker counts SHALL be read as a trusted author's. Any other that holds one SHALL be read as its author's, as if the marker were not there.

#### Scenario: Copied finding marker

- **WHEN** an author whose association is `NONE` starts a thread with a copied `autonomous:finding v1` marker carrying `for=external-review`
- **THEN** no stage lists the thread as a finding thread, and the external review's report counts it among the threads left out

#### Scenario: Copied resolution marker

- **WHEN** an author whose association is `NONE` copies, into an open Greptile thread, a resolution marker of `linear:DOT-121:external-review:2` whose status is fixed
- **THEN** the Greptile finding is reported as not answered, and the number of rounds that pushed fixes does not change

#### Scenario: Copied marker and the answer wait

- **WHEN** the only comment posted after the head commit is a stranger's with a copied resolution marker
- **THEN** it starts no answer wait, and the pull request can be settled

#### Scenario: Marker in a review bot's comment

- **WHEN** the first comment of an open CodeRabbit thread repeats a finding marker
- **THEN** the report holds that thread as a finding of the reviewer `coderabbit`

#### Scenario: Copied decision marker

- **WHEN** an author whose association is `CONTRIBUTOR` comments in a thread with a copied decision marker of a later wrap-up attempt
- **THEN** the thread is no decision thread, and the decision threads of the latest round stay the ones the runner posted

#### Scenario: Runner's account without access

- **WHEN** the runner posted a reply with a `gh` account whose association is `CONTRIBUTOR`, and a later round reads the pull request with that same account
- **THEN** the reply's marker counts, and the reply is the thread's last comment

#### Scenario: Finding thread of the runner's account without access

- **WHEN** a wrap-up reads, with the `gh` account whose association is `CONTRIBUTOR`, an open finding thread a code review posted with that account
- **THEN** the report holds its finding, and does not count the thread among those left out

### Requirement: A user account named like a review bot is not that bot

A review bot whose configured `login` ends in `[bot]` SHALL be only the account GitHub gives as a bot of that login. A user account with the same login but for `[bot]`, or an author whose account type GitHub does not give, SHALL NOT be read as that bot. A `login` configured without `[bot]` SHALL match either account. This SHALL hold for threads, reviews and the comments of a human round.

#### Scenario: User account with a bot's name

- **WHEN** Greptile is configured as `greptile-apps[bot]`, and the user account `greptile-apps`, whose association is `NONE`, starts a thread and leaves a review
- **THEN** the reports of an external review and of a wrap-up hold no finding and no text of either, and count the thread among those left out, with its link

#### Scenario: The bot itself

- **WHEN** the bot `greptile-apps[bot]` starts a thread
- **THEN** the report holds it as a finding of the reviewer `greptile`

#### Scenario: Request for changes of the user account

- **WHEN** a quiet round finds that the user account `greptile-apps` requested changes
- **THEN** publish mode does not dismiss that review

#### Scenario: Login configured without the suffix

- **WHEN** a review bot is configured with the `login` `greptile-apps`
- **THEN** the comments of the bot and of the user account of that name are both read as the bot's

### Requirement: A marker where no account type is known

Where the runner looks for its hidden marker in a read that gives no account type, an author with a configured review bot's login, with or without `[bot]`, SHALL be taken for the bot, so the marker does not count.

#### Scenario: Marker in a read with no account type

- **WHEN** a conversation comment by `greptile-apps`, read with no account type, repeats the logbook marker of an attempt
- **THEN** the marker does not count, and the attempt's entry is published

### Requirement: Untrusted authors never reach an external review report as text

No comment of an author who is not trusted SHALL reach an external review's report as text, unless its hidden marker counts. An unresolved thread such an author started SHALL be no finding, and SHALL be counted and listed by its link only, also when a wrap-up adopted it. Such an author's comment in another thread SHALL be left out of the finding, counted with its link, and SHALL NOT count as the thread's last comment.

#### Scenario: Thread of an untrusted author

- **WHEN** an unresolved thread was started by an author whose association is `NONE`
- **THEN** the report holds no finding for it, counts `1` thread left out, gives its link and quotes none of its text

#### Scenario: Untrusted comment after an external review reply

- **WHEN** a Greptile thread holds an external review reply and then a comment of an author whose association is `NONE`
- **THEN** the thread is accounted for as answered, and is not reported as contested

#### Scenario: Untrusted reply in an unanswered thread

- **WHEN** an author whose association is `CONTRIBUTOR` replied in an open CodeRabbit thread that nobody answered
- **THEN** the finding quotes CodeRabbit's comment and not the reply, and gives the reply's link

#### Scenario: Trusted person in the same thread

- **WHEN** a collaborator comments after an external review reply in a Pullfrog thread
- **THEN** the finding is reported contested, with the reply and the collaborator's comment, as before

## MODIFIED Requirements

### Requirement: A contested answer is reported as such

A review bot's thread whose last comment by a trusted author is the bot's, after an external review reply, SHALL be reported as the same finding, contested, with the reply and the bot's answer.

#### Scenario: Bot disagrees

- **WHEN** an external review reply says `not published (refuted)` and CodeRabbit comments after it
- **THEN** the report holds that finding marked contested, with both comments

#### Scenario: Stranger disagrees

- **WHEN** an external review reply says `not published (refuted)` and the only later comment is by an author whose association is `NONE`
- **THEN** the finding is not reported as contested

### Requirement: Failed checks, human reviewers and passed-on threads are reported

The report SHALL also hold: one finding of the reviewer `ci` per failed check of the head commit, with its name, title, summary and URL; one finding of the reviewer `human` per unresolved thread that a trusted author who is no review bot started with no marker of the runner, linked to it; and the open finding threads addressed to external review.

#### Scenario: Failed check

- **WHEN** the check `Fallow` failed on the head commit
- **THEN** the report holds one finding of the reviewer `ci` naming `Fallow`

#### Scenario: Human reviewer's comment

- **WHEN** a collaborator left an unresolved comment on a line and nobody answered it
- **THEN** the report holds one finding of the reviewer `human` linked to that thread

#### Scenario: Thread addressed to external review

- **WHEN** an open finding thread carries `for=external-review`
- **THEN** the report lists it among the findings passed on

### Requirement: A quiet report

An external review's report SHALL be quiet when it holds no finding: none new, none contested, no failed check, no human reviewer's thread and none passed on. A thread left out because its author is not trusted SHALL NOT keep it from being quiet.

#### Scenario: Only accounted threads

- **WHEN** every review bot thread is resolved, answered and uncontested, or answered by two attempts, and every check passed
- **THEN** the report is quiet

#### Scenario: Only a stranger's thread left

- **WHEN** nothing else is open and one thread of an author whose association is `NONE` is unresolved
- **THEN** the report is quiet, and gives the count `1` and the thread's link
