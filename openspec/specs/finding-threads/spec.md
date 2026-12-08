# finding-threads Specification

## Purpose

Findings published on a task's pull request as finding threads, which hold each finding's state (ADR 0008): the record a stage writes, what publish mode publishes from it and in which state, the comment format and its markers, anchoring, replies and resolutions, idempotency, and the publish receipt.

## Requirements

### Requirement: The record of the findings

A stage that publishes SHALL keep its record in `findings.json` in the attempt's directory, identified by `schema: "autonomous.findings.v1"`. It holds every finding and doubt of every review round: its id, round, reporters, title, statement, location, severity, label, destination and reason, refutation outcome and reproduction, publication state, and the thread it continues, if any.

#### Scenario: Record of a round

- **WHEN** a code review's first round reports five findings and one doubt
- **THEN** `findings.json` holds six entries, each with its round `1`, its reporters and its destination

### Requirement: An invalid record publishes nothing

Publish mode SHALL validate the whole record before it writes anything. A record that does not parse, does not follow its schema, or names a location outside the repository SHALL publish nothing, and the report SHALL name the file and each field at fault.

#### Scenario: Missing destination

- **WHEN** an entry of `findings.json` has no destination
- **THEN** nothing is posted, the report names the entry and the field, and the mode exits with code 3

### Requirement: Only surviving findings are published

Publish mode SHALL open a new thread for a finding only when it survived the refutation, and for a doubt only when the record marks it for publication. A fixed `SUGGESTION`, a refuted finding and a dismissed finding SHALL NOT be published. This governs new threads: an entry linked to an existing thread is answered whatever its outcome (see "A linked entry that is not published is answered").

#### Scenario: Refuted finding

- **WHEN** the record holds a `WARNING` refuted for lack of a reproduction
- **THEN** no thread is published for it

#### Scenario: Fixed suggestion

- **WHEN** the record holds a fixed `SUGGESTION`
- **THEN** no thread is published for it

### Requirement: A thread's state follows the finding's outcome

A published thread SHALL be resolved when the finding is accounted for: a fixed `CRITICAL` or `WARNING`, with its commit, or a finding deferred to a follow-up task that was created, with the task's URL. It SHALL stay open when someone must act before the merge: a deferred finding whose follow-up is only proposed, a finding passed on, a blocked finding, or a doubt.

#### Scenario: Fixed warning

- **WHEN** the record holds a `WARNING` fixed in commit `abc1234`
- **THEN** its thread is published resolved, and its status line names `abc1234`

#### Scenario: Follow-up only proposed

- **WHEN** an `AFK` record holds a deferred finding whose follow-up task is proposed and not created
- **THEN** its thread is published open

#### Scenario: Created follow-up

- **WHEN** an `HITL` record holds a deferred finding whose follow-up task was created at `https://linear.app/monolab/issue/DOT-170`
- **THEN** its thread is published resolved, and its status line holds that URL

### Requirement: A thread several entries share stays open while one needs it

When several entries of the record are answered in one thread, each SHALL be answered in it, and the thread SHALL be resolved only when none of them needs it open.

#### Scenario: Two entries in one thread, one open

- **WHEN** the record links two findings to one thread, the first fixed and the second blocked
- **THEN** both are answered in the thread, and the thread stays open

#### Scenario: Two entries in one thread, both fixed

- **WHEN** the record links two fixed findings to one thread
- **THEN** both are answered in the thread, and the thread is resolved once

### Requirement: A finding passed on is addressed to its stage

A finding passed on to a later stage SHALL be published as an open thread carrying the visible tag `#<stage>` and a hidden marker `for=<stage>`, so that the stage it is addressed to finds it.

#### Scenario: Passed on to QA

- **WHEN** the record passes a finding on to QA
- **THEN** its thread is open, shows `#qa` and carries the marker `for=qa`

### Requirement: The comment format

Each published comment SHALL be in English, open with a Conventional Comments label (`issue`, `suggestion` or `question`, decorated `blocking` for a `CRITICAL` finding and for a doubt), and hold a one-to-three-line statement, a status line, a folded trace (reporters, severity, reproduction, tool versions) and hidden markers. Follow-up references SHALL be explicit URLs.

#### Scenario: Critical finding

- **WHEN** a `CRITICAL` finding reported by `code-review` and `codex` is published
- **THEN** its comment opens with `issue (blocking):`, and its folded trace names both reporters and the severity `CRITICAL`

#### Scenario: Doubt

- **WHEN** an `AFK` doubt is published
- **THEN** its comment opens with `question (blocking):` and its thread is open

### Requirement: Hidden markers

Each comment SHALL carry a hidden, versioned marker: `autonomous:finding v1` or `autonomous:doubt v1` on a thread's first comment, `autonomous:resolution v1` on a reply that changes its state, `autonomous:decision v1` on a comment that puts a decision to the person, beside the finding's or the doubt's marker on a new thread's first comment, and `autonomous:review v1` on a review's body. Each marker SHALL name the attempt and, for a finding, a doubt or a decision, its id in the record.

#### Scenario: Marker of a finding

- **WHEN** finding `f3` of attempt `linear:DOT-121:code-review:1` is published
- **THEN** its first comment carries a hidden `autonomous:finding v1` marker naming that attempt and `f3`

#### Scenario: Marker of a decision

- **WHEN** attempt `linear:DOT-121:wrap-up:1` leaves the decision on finding `f2`, a failed check with no thread, to the person
- **THEN** the new thread's first comment carries a hidden `autonomous:finding v1` marker and a hidden `autonomous:decision v1` marker, each naming that attempt and `f2`

### Requirement: Where a comment is anchored

A thread SHALL be anchored to the finding's line on the final diff when the diff holds it; else to its file, at file level, when the diff changes that file; else to the change's `proposal.md`, at file level; and only when none of these is possible, in the review's body.

#### Scenario: Line in the diff

- **WHEN** a finding names line 42 of a file the diff changes, and line 42 is in a hunk
- **THEN** its thread is anchored to that line

#### Scenario: Line outside every hunk

- **WHEN** a finding names a line of a changed file that no hunk holds
- **THEN** its thread is anchored to that file at file level

#### Scenario: Whole change

- **WHEN** a finding is located on the whole change
- **THEN** its thread is anchored at file level to the change's `proposal.md`

### Requirement: One review per round that opens threads

Publish mode SHALL post the new threads of one review round in one review, with the event `COMMENT`, whose body is a three-line index of what the round published. For a reply to an existing thread, or a change of its state, publish mode SHALL post no review of its own; the review GitHub itself attaches to a reply is not one. A round that opens no thread SHALL post no review.

#### Scenario: First round

- **WHEN** publish mode runs after a round that published four new threads
- **THEN** the pull request gains one review with event `COMMENT` holding the four threads

#### Scenario: Human round with replies only

- **WHEN** a human round only answers the human's two GitHub threads
- **THEN** publish mode posts no review of its own, and each thread gains a reply

### Requirement: Existing threads are answered, never duplicated

For a record entry linked to an existing thread, publish mode SHALL reply in that thread with the entry's state, resolve the thread when the finding is accounted for, and unresolve it when it is open again. It SHALL NOT open a new thread for that entry. An attempt of external review or wrap-up resolves and unresolves only as its own requirements say.

#### Scenario: Human comment fixed

- **WHEN** a finding of the reviewer `human` is linked to the human's GitHub thread and is fixed
- **THEN** the thread gains a reply naming the commit and is resolved

#### Scenario: Human suggestion fixed

- **WHEN** a `suggestion` of the reviewer `human` is linked to the human's GitHub thread and is fixed
- **THEN** the thread gains a reply naming the commit and is resolved, and no new thread is opened

#### Scenario: Earlier fix that did not hold

- **WHEN** a second attempt links a finding to a thread the first attempt resolved as fixed, and the finding is open again
- **THEN** the thread gains a reply and is unresolved

#### Scenario: Linked entry of an external review

- **WHEN** an external review attempt links a fixed finding to a review bot's thread
- **THEN** the thread gains a reply naming the commit, and is not resolved

#### Scenario: Linked entry of a wrap-up

- **WHEN** a wrap-up attempt links a fixed finding to a review bot's thread
- **THEN** the thread gains a reply naming the commit, and is not resolved before the quiet round

### Requirement: A linked entry that is not published is answered

For a linked entry that is not published, publish mode SHALL reply in the thread with its outcome (`not published`, and `refuted`, `dismissed`, `settled` or `asked` when it applies) and its reason, under a hidden `autonomous:resolution v1` marker. Except where a QA's or a wrap-up's own requirements say, it SHALL NOT resolve or unresolve the thread, which a person closes, and it SHALL report it among the threads answered. An unpublished entry linked to no thread SHALL post nothing.

#### Scenario: Linked entry refuted

- **WHEN** a second attempt links a refuted finding to the open `question (blocking)` thread of the first attempt
- **THEN** the thread gains one reply whose status line says `not published (refuted)` with the entry's reason, the thread stays open, and the report lists it among the threads answered

#### Scenario: Linked entry dismissed or settled

- **WHEN** a record links a dismissed finding to an open thread and a settled doubt to a resolved one
- **THEN** each thread gains one reply naming its outcome (`dismissed`, `settled`) and keeps its state

#### Scenario: Human's finding withdrawn

- **WHEN** a human round links to the human's GitHub thread a finding the human withdrew, and the record does not publish it
- **THEN** the thread gains one reply with the outcome and the reason, and is neither resolved nor unresolved

#### Scenario: Unpublished entry linked to no thread

- **WHEN** the record holds a refuted finding linked to no thread
- **THEN** nothing is posted for it

#### Scenario: Refuted entry of a QA linked to a thread addressed to QA

- **WHEN** a `qa` attempt links a refuted finding, whose scenario passed, to an open thread carrying `for=qa`
- **THEN** the thread gains one reply with the outcome and the reason, and is resolved

#### Scenario: Dismissed on a decision of a wrap-up

- **WHEN** a wrap-up record links to a Greptile thread a finding dismissed on a trusted person's reply in its decision thread
- **THEN** the thread gains one reply saying `not published (dismissed)` with the reason, and is resolved

### Requirement: Publishing is idempotent within an attempt

Running publish mode again in the same attempt SHALL post nothing already posted: a finding whose marker for that attempt is on the pull request SHALL NOT be published again, and a state already replied SHALL NOT be replied again.

#### Scenario: Mode run twice

- **WHEN** publish mode runs twice in a row on the same record
- **THEN** the second run posts nothing and exits with code 0

#### Scenario: Linked entry answered once

- **WHEN** publish mode runs twice in the same attempt on a record that links a refuted finding to an existing thread
- **THEN** the second run posts no second reply, because the first reply's hidden marker names the attempt and the finding

#### Scenario: Run cut short

- **WHEN** publish mode stopped after posting the review and before resolving its fixed threads
- **THEN** the next run resolves them and posts no second review

### Requirement: An exact match continues an existing thread

A record entry linked to no thread whose anchor and title match, exactly, an open or resolved thread a code review published, SHALL be published as a reply in that thread, not as a new thread. The report SHALL name each such match. The title SHALL be compared ignoring case and whitespace.

#### Scenario: Same finding found again

- **WHEN** a second attempt's record holds, unlinked, a finding with the same file, side, line range and title as a thread of the first attempt
- **THEN** publish mode replies in that thread and reports the match

### Requirement: Only the stage's own threads are touched

Publish mode SHALL change only threads a stage of the runner published, threads addressed to the attempt's stage, and the threads the record links to. In a quiet round of external review or wrap-up it SHALL also resolve the threads an attempt of either stage answered, as the quiet round defines. It SHALL NOT reply in, resolve or unresolve any other thread.

#### Scenario: Bot thread

- **WHEN** the pull request holds an open CodeRabbit thread that no record entry links to
- **THEN** publish mode leaves it untouched

#### Scenario: Bot thread linked by an external review

- **WHEN** an external review's record links an entry to an open CodeRabbit thread
- **THEN** publish mode replies in that thread

#### Scenario: Thread an external review answered, in a quiet round of wrap-up

- **WHEN** a quiet round of wrap-up runs and an open CodeRabbit thread's last comment is an external review reply naming the fixing commit
- **THEN** publish mode resolves it

### Requirement: The publish receipt

After publishing, publish mode SHALL read the pull request's threads back and check that every post of the run is there in its state. Only then SHALL it write `published.json` in the attempt's directory, holding the attempt id, the pull request, the digest of the `findings.json` it published, and the time.

#### Scenario: Receipt written

- **WHEN** every post of the run is read back in its state
- **THEN** `published.json` names the pull request and the digest of the record

#### Scenario: Read-back fails

- **WHEN** a thread the run resolved is read back open
- **THEN** no receipt is written and the mode exits with code 3

### Requirement: Comments are posted with the user's account

Publish mode SHALL post with the `gh` account of the machine. The markers and the folded trace, not the author, SHALL tell a stage's comments from the human's.

#### Scenario: Human comment beside a stage's

- **WHEN** a thread holds a stage's comment and a reply by the human, both by the same account
- **THEN** only the stage's comment carries a hidden marker

### Requirement: Publishing leaves the pull request a draft

Publish mode SHALL NOT mark the pull request ready for review, and SHALL NOT approve or request changes on it.

#### Scenario: Draft kept

- **WHEN** publish mode runs on a draft pull request
- **THEN** the pull request is still a draft and its reviews hold only `COMMENT` events from the run

### Requirement: An external review holds the threads it answers open

For an attempt of external review, publish mode SHALL answer each linked entry in its thread with the entry's state and reason, under a hidden `autonomous:resolution v1` marker, and SHALL NOT resolve or unresolve the thread, unless the thread is a finding thread a stage of the runner published, which follows the rules of any linked entry. The status line SHALL name a fixed finding's commit, or the reason otherwise, with the earlier decision's URL when there is one.

#### Scenario: Refuted bot finding

- **WHEN** the record links a refuted finding to a Greptile thread
- **THEN** the thread gains one reply whose status line says `not published (refuted)` with the reason, and stays open

#### Scenario: Already decided by the code review

- **WHEN** the record links a finding dismissed as decided in the code review's thread `https://github.com/o/r/pull/9#discussion_r1`
- **THEN** the reply says `not published (dismissed)`, gives the reason and holds that URL

#### Scenario: Finding thread addressed to external review

- **WHEN** the record links a fixed finding to an open finding thread carrying `for=external-review`
- **THEN** the thread gains a reply naming the commit and is resolved

### Requirement: A reply may mention its review bot

When an entry's reporter is a review bot whose settings give a mention, publish mode SHALL start the reply in that bot's thread with the mention, unless the thread already holds a reply of an earlier external review or wrap-up attempt: the second answer is final, so it and every later reply SHALL hold no mention. Without a mention in the settings, the reply SHALL hold no mention of the bot.

#### Scenario: No mention configured

- **WHEN** a reply is posted in a Greptile thread and Greptile's `mention` is `null`
- **THEN** the reply's body holds no `@` mention of Greptile

#### Scenario: Mention configured

- **WHEN** CodeRabbit's `mention` is `@coderabbitai`
- **THEN** the reply in a CodeRabbit thread starts with `@coderabbitai`

#### Scenario: Second answer

- **WHEN** Pullfrog's `mention` is `@pullfrog` and a reply is posted in a Pullfrog thread that holds a reply of an earlier external review attempt
- **THEN** the reply's body holds no `@pullfrog`

#### Scenario: Wrap-up answers after an external review

- **WHEN** Pullfrog's `mention` is `@pullfrog` and a wrap-up reply is posted in a Pullfrog thread that holds a reply of an external review attempt
- **THEN** the reply's body holds no `@pullfrog`

### Requirement: The record may mark a quiet round

The record MAY hold a top-level `quiet: true`. Publish mode SHALL accept it only for an attempt of external review or wrap-up whose record holds no entry sent to fix, and SHALL refuse any other record that holds it, publishing nothing. A record without the field SHALL be read as before.

#### Scenario: Quiet mark on a code review record

- **WHEN** a `code-review` attempt's `findings.json` holds `quiet: true`
- **THEN** nothing is posted, the report names the field, and the mode exits with code 3

#### Scenario: Quiet mark on a wrap-up record

- **WHEN** a `wrap-up` attempt's `findings.json` holds `quiet: true` and no entry sent to fix
- **THEN** publish mode resolves the answered threads and dismisses a review bot's request for changes as the quiet round defines

### Requirement: The quiet round resolves the answered threads

In a quiet round, after the record's entries, publish mode SHALL resolve every unresolved thread whose last comment is an external review or wrap-up reply that accounts for its finding: fixed, refuted, dismissed, settled, or deferred to a created follow-up task. It SHALL leave open a thread with a later comment, a thread whose last reply says blocked, asked or deferred to a proposed task, a decision thread, and a human reviewer's thread whose finding was not fixed.

#### Scenario: Greptile thread answered as fixed

- **WHEN** a quiet round runs and a Greptile thread's last comment is an external review reply naming the fixing commit
- **THEN** the thread is resolved

#### Scenario: Bot answered after the reply

- **WHEN** a CodeRabbit thread holds a comment of CodeRabbit after the external review reply
- **THEN** the thread is left open

#### Scenario: Human reviewer's thread refuted

- **WHEN** a human reviewer's thread's last comment is an external review reply saying `not published (refuted)`
- **THEN** the thread is left open

#### Scenario: Wrap-up reply naming the fix

- **WHEN** a quiet round of wrap-up runs and a Greptile thread's last comment is a wrap-up reply naming the fixing commit
- **THEN** the thread is resolved

#### Scenario: Decision thread

- **WHEN** a quiet round of wrap-up runs on a pull request with a decision thread no trusted person has replied to
- **THEN** the decision thread is left open

### Requirement: The quiet round dismisses a review bot's request for changes

In a quiet round, publish mode SHALL dismiss each review of a configured review bot in the state `CHANGES_REQUESTED` when none of that bot's threads is unresolved, with a message that starts with `Addressed:` and counts the threads fixed and the threads answered. It SHALL NOT dismiss a review of anyone else, and SHALL NOT approve the pull request.

#### Scenario: Every CodeRabbit thread resolved

- **WHEN** a quiet round has resolved the last open CodeRabbit thread and CodeRabbit's review is `CHANGES_REQUESTED`
- **THEN** that review is dismissed with a message starting `Addressed:`

#### Scenario: One CodeRabbit thread left open

- **WHEN** a CodeRabbit thread stays open because its answer is contested
- **THEN** CodeRabbit's review is not dismissed

#### Scenario: Human request for changes

- **WHEN** a human reviewer's review is `CHANGES_REQUESTED`
- **THEN** it is not dismissed

### Requirement: The receipt records a quiet round

The publish receipt of a quiet round SHALL record that it is one, and SHALL be written only after the resolutions and dismissals of the round are read back in their state.

#### Scenario: Resolution not read back

- **WHEN** a thread the quiet round resolved is read back open
- **THEN** no receipt is written and the mode exits with code 3

### Requirement: A QA publishes its findings as finding threads

Publish mode SHALL accept the record of a `qa` attempt and publish it as it publishes a code review's: the same surviving findings, thread states, comment format, markers, anchoring, single review per round, idempotency and receipt. A QA finding's folded trace SHALL hold its reproduction: the scenario's id, its steps, and the commit it failed on. A QA attempt publishes no walkthrough.

#### Scenario: Finding fixed by a QA

- **WHEN** a `qa` attempt's record holds a `WARNING` that failed scenario `s3` and was fixed in commit `def5678`
- **THEN** its thread is published resolved, its status line names `def5678`, and its folded trace holds the steps of `s3`

#### Scenario: Blocked finding of a QA

- **WHEN** the record holds a `CRITICAL` finding of an unmet acceptance criterion that is blocked
- **THEN** its thread is published open and opens with `issue (blocking):`

#### Scenario: Finding with no line

- **WHEN** a QA finding is located on the whole change
- **THEN** its thread is anchored at file level to the change's `proposal.md`

#### Scenario: QA with no finding

- **WHEN** a `qa` attempt's record holds no entry
- **THEN** publish mode posts no review, writes its receipt and exits with code 0

### Requirement: A pre-existing finding is published as deferred

A finding of a QA that fails the same on the base SHALL be published as a deferred finding whose status line says `pre-existing` and names its follow-up task. Its thread SHALL be resolved when the follow-up task was created and open when it is only proposed, as for any deferred finding.

#### Scenario: Follow-up proposed

- **WHEN** an `AFK` QA's record holds a pre-existing finding whose follow-up task is proposed
- **THEN** its thread is published open and its status line says `pre-existing`

#### Scenario: Follow-up created

- **WHEN** an `HITL` QA's record holds a pre-existing finding whose follow-up task was created at `https://linear.app/monolab/issue/DOT-201`
- **THEN** its thread is published resolved and its status line holds `pre-existing` and that URL

### Requirement: A QA accounts for the threads addressed to it

The record of a `qa` attempt SHALL link one entry to every open thread carrying `for=qa`, naming the scenario of the QA plan that tried it. Publish mode SHALL publish nothing, naming each thread, when one has no entry. It SHALL answer each in its thread with a reply that says how: the scenario, its verdict, and the fixing commit when there is one.

#### Scenario: Thread with no entry

- **WHEN** the pull request holds an open thread carrying `for=qa` and the `qa` attempt's record links no entry to it
- **THEN** nothing is posted, the report names the thread's URL, and the mode exits with code 3

#### Scenario: Entry with no scenario

- **WHEN** an entry linked to a thread carrying `for=qa` names no scenario
- **THEN** nothing is posted and the report names the entry and the field

#### Scenario: Reply says how

- **WHEN** scenario `s5` tried a finding passed on to QA and failed, and the finding was fixed in commit `def5678`
- **THEN** the thread gains a reply naming `s5`, its verdict and `def5678`

### Requirement: A QA resolves the threads addressed to it that it accounts for

For an attempt of QA, publish mode SHALL resolve a thread carrying `for=qa` when its entry is accounted for: fixed, with its commit, refuted because its scenario passed with QA evidence, dismissed with a reason, or deferred to a created follow-up task. It SHALL leave it open when the entry is blocked, a doubt, refuted with a `flaky` scenario, or deferred to a follow-up task only proposed. A `flaky` scenario's reply SHALL name its proposed follow-up task, or nothing is published.

#### Scenario: Passed-on finding that does not reproduce

- **WHEN** the scenario that tried a finding passed on to QA passed, and the entry is refuted
- **THEN** the thread gains one reply naming the scenario and its verdict, and is resolved

#### Scenario: Passed-on finding fixed

- **WHEN** the entry linked to a thread carrying `for=qa` is fixed in commit `def5678`
- **THEN** the thread gains a reply naming `def5678` and is resolved

#### Scenario: Passed-on finding blocked

- **WHEN** the entry linked to a thread carrying `for=qa` is blocked
- **THEN** the thread gains a reply and stays open

#### Scenario: Passed-on finding whose scenario is flaky

- **WHEN** the scenario that tried a finding passed on to QA ended `flaky`, and the entry is refuted with its proposed follow-up task
- **THEN** the thread gains one reply naming the scenario, `flaky` and the proposed follow-up task, and stays open

### Requirement: A QA passes no finding on

A `qa` attempt's record that passes a finding on to any stage, or that holds a doubt whose scenario's verdict is `failed`, SHALL publish nothing, and the report SHALL name the entry and the destination or the scenario. A QA fixes a finding, is blocked by it, or defers it to a follow-up task; a failed scenario is a finding, never a doubt.

#### Scenario: Passed on by a QA

- **WHEN** a `qa` attempt's record passes a finding on to external review
- **THEN** nothing is posted, the report names the entry and the destination, and the mode exits with code 3

#### Scenario: Doubt about a failed scenario

- **WHEN** a `qa` attempt's record holds a doubt, to publish, whose scenario `s6` has the verdict `failed`
- **THEN** nothing is posted, the report names the entry and `s6`, and the mode exits with code 3

### Requirement: A QA defers a finding only after its scenario passed

A `qa` attempt's record that defers a surviving finding SHALL name the scenario that tried it, and that scenario's verdict SHALL be `passed`, `flaky` or `pre-existing`. Otherwise publish mode SHALL publish nothing, and the report SHALL name the entry, the scenario and its verdict, and say to fix the finding or block on it. A refuted finding is not concerned.

#### Scenario: Deferred with a passed scenario

- **WHEN** a `qa` attempt's record defers a surviving `SUGGESTION` to a proposed follow-up task, and its scenario `s7` has the verdict `passed`
- **THEN** its thread is published open as a deferred finding, and the mode exits with code 0

#### Scenario: Deferred with a flaky scenario

- **WHEN** a `qa` attempt's record defers a surviving `SUGGESTION` to a proposed follow-up task, and its scenario `s8` has the verdict `flaky`
- **THEN** its thread is published open as a deferred finding, and the mode exits with code 0

#### Scenario: Deferred with a failed scenario

- **WHEN** a `qa` attempt's record defers a surviving finding whose scenario `s6` has the verdict `failed`
- **THEN** nothing is posted, the report names the entry, `s6` and its verdict, and the mode exits with code 3

#### Scenario: Deferred with no scenario

- **WHEN** a `qa` attempt's record defers a surviving finding that names no scenario
- **THEN** nothing is posted, the report names the entry, and the mode exits with code 3

### Requirement: A wrap-up answers the threads it accounts for

For a `wrap-up` attempt, publish mode SHALL answer a review bot's thread as an external review does, leaving it open for the quiet round, and every other linked thread as any linked entry, whatever stage or reviewer started it. An entry that refutes, dismisses or defers a human reviewer's finding SHALL carry a trusted person's decision or leave the decision to the person; otherwise publish mode SHALL publish nothing and name the entry.

#### Scenario: Bot thread fixed by a wrap-up

- **WHEN** a wrap-up record links a fixed finding to an open Greptile thread
- **THEN** the thread gains a reply naming the commit, and stays open until a quiet round resolves it

#### Scenario: Doubt of the code review settled

- **WHEN** a wrap-up record links a settled doubt to an open `question (blocking)` thread a code review published
- **THEN** the thread gains a reply saying `settled`, and a quiet round resolves it

#### Scenario: Human reviewer's thread refuted

- **WHEN** an `AFK` wrap-up record refutes a human reviewer's finding and leaves the decision to the person
- **THEN** the thread gains the decision and stays open

#### Scenario: Human reviewer's finding dismissed alone

- **WHEN** a wrap-up record dismisses a human reviewer's finding with no decision of a trusted person and does not leave it to the person
- **THEN** nothing is posted, the report names the entry, and the mode exits with code 3

### Requirement: A wrap-up record leaves decisions to the person

An entry of a `wrap-up` record MAY leave its decision to the person: it names its options, each with the reply word that picks it, and the one it recommends. A finding's options SHALL be among `fix`, `defer` and `dismiss`, those of an untrusted author's thread `adopt` and `dismiss`, and those of a doubt the ones the agent lists. Publish mode SHALL publish nothing, naming the entry, for a reply word used twice, a recommendation outside the options, or a decision in another stage's record.

#### Scenario: Decision on a contested finding

- **WHEN** an `AFK` wrap-up record leaves to the person a Pullfrog finding refuted twice, with the options `fix`, `defer` and `dismiss` and the recommendation `dismiss`
- **THEN** the record is valid, and publish mode puts the decision in a decision thread

#### Scenario: Recommendation outside the options

- **WHEN** a decision recommends `ignore`, which is not one of its options
- **THEN** nothing is posted, the report names the entry and the field, and the mode exits with code 3

#### Scenario: Decision in a code review record

- **WHEN** a `code-review` attempt's record leaves a decision to the person
- **THEN** nothing is posted, and the report names the entry and the stage

### Requirement: A decision is put to the person in a decision thread

For an entry that leaves its decision to the person, publish mode SHALL post a decision thread: a reply in the entry's thread, or a new open thread when it has none, as for a failed check, a conflict or a failed replay. The decision SHALL list each option with its reply word, name the recommended one, say that a reply starting with an option's word decides, hold no mention of a review bot, and carry a hidden `autonomous:decision v1` marker naming the attempt and the entry.

#### Scenario: Decision in a review bot's thread

- **WHEN** the record leaves the decision on a Pullfrog thread to the person, with the options `fix`, `defer` and `dismiss` and the recommendation `dismiss`
- **THEN** the thread gains one reply that lists the three words, names `dismiss` as recommended, holds no `@pullfrog` and carries an `autonomous:decision v1` marker, and the thread stays open

#### Scenario: Decision with no thread

- **WHEN** the record leaves to the person the decision on a failed check `main`, which has no thread
- **THEN** a new open thread is published at file level on the change's `proposal.md`, holding the finding and its decision

### Requirement: A decision thread's label, state and idempotency

A decision SHALL open with its finding's Conventional Comments label, decorated `blocking`. Publish mode SHALL leave a decision thread open until a trusted person decides it, SHALL list the URL of each decision thread in its report, and SHALL NOT post a second decision for an entry whose decision marker for the attempt is on the pull request.

#### Scenario: Mode run twice

- **WHEN** publish mode runs twice in a row for a wrap-up attempt whose record leaves two decisions to the person
- **THEN** the second run posts no decision, and both reports list the two decision threads

#### Scenario: Decision of an earlier attempt

- **WHEN** a thread holds the decision of attempt `linear:DOT-121:wrap-up:1` and attempt `linear:DOT-121:wrap-up:2` leaves the same decision to the person again
- **THEN** the thread gains the decision of attempt 2 and stays open

### Requirement: A trusted person's reply carries out the decision

An entry SHALL carry a person's decision only by naming a reply in its decision thread, as the review bots define it, whose first word is the option chosen. Publish mode SHALL answer the thread with that option's outcome and the rest of the reply as its reason, and resolve it when the outcome accounts for the finding, even a review bot's thread. An entry whose named reply is not in the thread, is no trusted person's, or starts with another word SHALL publish nothing.

#### Scenario: Dismissed by the person

- **WHEN** a trusted person replied `dismiss covered by the integration test` in the decision thread of a Greptile finding
- **THEN** the next round's reply says `dismissed` with that reason, and the thread is resolved

#### Scenario: Fixed on the person's decision

- **WHEN** the person replied `fix`, and the next round fixed the finding in commit `def5678`
- **THEN** the thread gains a reply naming `def5678`, and is resolved

#### Scenario: Reply with no option's word

- **WHEN** the person replied `not sure, look again`
- **THEN** the next round leaves the decision to the person again, and its decision thread gains a new decision

#### Scenario: Decision the reply does not hold

- **WHEN** an entry names a reply whose first word is `fix` as the decision `dismiss`
- **THEN** nothing is posted, the report names the entry and the reply, and the mode exits with code 3

### Requirement: A decision made in an HITL session

In the record of an `HITL` wrap-up, an entry MAY carry the decision the human made in the session, naming the session as its source; publish mode SHALL answer and resolve its thread as for a reply in a decision thread. It SHALL refuse that source for an `AFK` task, publishing nothing.

#### Scenario: Human reviewer's thread dismissed in the session

- **WHEN** the human of an `HITL` wrap-up dismissed a human reviewer's refuted finding in the session, with a reason
- **THEN** its thread gains a reply saying `dismissed` with that reason, and is resolved

#### Scenario: Session named for an AFK task

- **WHEN** the record of an `AFK` wrap-up names the session as the source of a decision
- **THEN** nothing is posted, and the report names the entry

### Requirement: A thread of an untrusted author

Publish mode SHALL quote no comment of an author who is not trusted, as the review bots define it. A `wrap-up` record SHALL link an entry to a thread such an author started only to leave its decision to the person, with the options `adopt` and `dismiss`, or to carry a trusted person's decision: `adopt` makes it a finding of the reviewer `human`, answered as any other, and `dismiss` resolves the thread with its reason. Any other link SHALL publish nothing.

#### Scenario: Decision on an untrusted thread

- **WHEN** an `AFK` wrap-up record leaves to the person the thread of an author whose association is `NONE`
- **THEN** the thread gains a decision listing `adopt` and `dismiss`, quoting none of its text, and stays open

#### Scenario: Untrusted thread dismissed

- **WHEN** a trusted person replied `dismiss spam` in that decision thread
- **THEN** the next round's reply says `dismissed` with the reason `spam`, and the thread is resolved

#### Scenario: Untrusted thread taken as a finding alone

- **WHEN** a wrap-up record links a finding of its own to the thread of an author whose association is `CONTRIBUTOR`, with no decision
- **THEN** nothing is posted, the report names the entry and the thread, and the mode exits with code 3

### Requirement: A change archived on the branch is anchored at its archived path

When the branch's OpenSpec change is archived, a thread anchored to the change's `proposal.md` SHALL be anchored at file level to that file at its archived path, `openspec/changes/archive/<date>-<name>/proposal.md`.

#### Scenario: Whole change after the archive

- **WHEN** a wrap-up round publishes a finding located on the whole change after the change `add-export` was archived as `openspec/changes/archive/2026-12-03-add-export/`
- **THEN** its thread is anchored at file level to `openspec/changes/archive/2026-12-03-add-export/proposal.md`

### Requirement: Comments of untrusted authors do not hold a wrap-up thread open

For a `wrap-up` attempt, publish mode SHALL NOT count a comment of an author who is not trusted, as the review bots define it, as a thread's last or later comment: such a comment neither keeps a thread open nor makes its answer contested.

#### Scenario: Untrusted comment after a wrap-up reply

- **WHEN** a quiet round of wrap-up runs, and an open CodeRabbit thread holds a wrap-up reply naming the fixing commit and then a comment of an author whose association is `NONE`
- **THEN** the thread is resolved, since its last trusted comment is the wrap-up reply
