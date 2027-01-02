# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Comments of untrusted authors do not hold a wrap-up thread open`
- TO: `### Requirement: Comments of untrusted authors do not hold an answered thread open`

## MODIFIED Requirements

### Requirement: Comments are posted with the user's account

Publish mode SHALL post with the `gh` account of the machine. Between comments of that account, the markers and the folded trace, not the author, SHALL tell a stage's comments from the human's. A marker SHALL tell a stage's comment only when it counts, as the review bots define it.

#### Scenario: Human comment beside a stage's

- **WHEN** a thread holds a stage's comment and a reply by the human, both by the same account
- **THEN** only the stage's comment carries a hidden marker

#### Scenario: Marker copied by a stranger

- **WHEN** an author whose association is `NONE` posts a comment holding the finding marker of `f3` of the attempt being published
- **THEN** publish mode does not take it as `f3` already published, and publishes `f3`

### Requirement: A QA accounts for the threads addressed to it

The record of a `qa` attempt SHALL link one entry to every open thread carrying a `for=qa` marker that counts, naming the scenario of the QA plan that tried it. Publish mode SHALL publish nothing, naming each thread, when one has no entry. It SHALL answer each in its thread with a reply that says how: the scenario, its verdict, and the fixing commit when there is one.

#### Scenario: Thread with no entry

- **WHEN** the pull request holds an open thread carrying `for=qa` and the `qa` attempt's record links no entry to it
- **THEN** nothing is posted, the report names the thread's URL, and the mode exits with code 3

#### Scenario: Entry with no scenario

- **WHEN** an entry linked to a thread carrying `for=qa` names no scenario
- **THEN** nothing is posted and the report names the entry and the field

#### Scenario: Reply says how

- **WHEN** scenario `s5` tried a finding passed on to QA and failed, and the finding was fixed in commit `def5678`
- **THEN** the thread gains a reply naming `s5`, its verdict and `def5678`

#### Scenario: Copied for=qa marker

- **WHEN** an author whose association is `NONE` starts a thread with a copied marker carrying `for=qa`, and no entry links to it
- **THEN** publish mode publishes the record and leaves that thread untouched

### Requirement: A thread of an untrusted author

Publish mode SHALL quote no comment of an author who is not trusted, as the review bots define it. A `wrap-up` record SHALL link an entry to a thread such an author started only to leave its decision to the person, with the options `adopt` and `dismiss`, or to carry a trusted person's decision: `adopt` makes it a finding of the reviewer `human`, answered as any other, and `dismiss` resolves the thread with its reason. Any other link, and any link in another stage's record, SHALL publish nothing.

#### Scenario: Decision on an untrusted thread

- **WHEN** an `AFK` wrap-up record leaves to the person the thread of an author whose association is `NONE`
- **THEN** the thread gains a decision listing `adopt` and `dismiss`, quoting none of its text, and stays open

#### Scenario: Untrusted thread dismissed

- **WHEN** a trusted person replied `dismiss spam` in that decision thread
- **THEN** the next round's reply says `dismissed` with the reason `spam`, and the thread is resolved

#### Scenario: Untrusted thread taken as a finding alone

- **WHEN** a wrap-up record links a finding of its own to the thread of an author whose association is `CONTRIBUTOR`, with no decision
- **THEN** nothing is posted, the report names the entry and the thread, and the mode exits with code 3

#### Scenario: Untrusted thread linked by another stage

- **WHEN** an external review, a code review or a QA record links an entry to the thread of an author whose association is `NONE`
- **THEN** nothing is posted, the report names the entry and the thread, and the mode exits with code 3

#### Scenario: Finding thread of the runner's account without access

- **WHEN** publish mode runs with a `gh` account whose association is `CONTRIBUTOR`, and an external review record links an entry to a finding thread a code review posted with that account
- **THEN** the entry is answered in that thread

### Requirement: Comments of untrusted authors do not hold an answered thread open

For an `external-review` or a `wrap-up` attempt, publish mode SHALL NOT count a comment of an author who is not trusted, as the review bots define it, as a thread's last or later comment, unless its marker counts: such a comment neither keeps a thread open nor makes its answer contested.

#### Scenario: Untrusted comment after a wrap-up reply

- **WHEN** a quiet round of wrap-up runs, and an open CodeRabbit thread holds a wrap-up reply naming the fixing commit and then a comment of an author whose association is `NONE`
- **THEN** the thread is resolved, since its last trusted comment is the wrap-up reply

#### Scenario: Untrusted comment after an external review reply

- **WHEN** a quiet round of external review runs, and an open CodeRabbit thread holds an external review reply naming the fixing commit and then a comment of an author whose association is `NONE`
- **THEN** the thread is resolved

#### Scenario: Copied reply

- **WHEN** a quiet round runs, and the last comment of an open Greptile thread is a stranger's with a copied resolution marker and the status line `Status: fixed in abc1234`
- **THEN** the thread is left open
