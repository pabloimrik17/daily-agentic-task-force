## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Hidden markers

Each comment SHALL carry a hidden, versioned marker: `autonomous:finding v1` or `autonomous:doubt v1` on a thread's first comment, `autonomous:resolution v1` on a reply that changes its state, `autonomous:decision v1` on a comment that puts a decision to the person, beside the finding's or the doubt's marker on a new thread's first comment, and `autonomous:review v1` on a review's body. Each marker SHALL name the attempt and, for a finding, a doubt or a decision, its id in the record.

#### Scenario: Marker of a finding

- **WHEN** finding `f3` of attempt `linear:DOT-121:code-review:1` is published
- **THEN** its first comment carries a hidden `autonomous:finding v1` marker naming that attempt and `f3`

#### Scenario: Marker of a decision

- **WHEN** attempt `linear:DOT-121:wrap-up:1` leaves the decision on finding `f2`, a failed check with no thread, to the person
- **THEN** the new thread's first comment carries a hidden `autonomous:finding v1` marker and a hidden `autonomous:decision v1` marker, each naming that attempt and `f2`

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
