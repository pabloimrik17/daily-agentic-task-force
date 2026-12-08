## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: A linked entry that is not published is answered

For a linked entry that is not published, publish mode SHALL reply in the thread with its outcome (`not published`, and `refuted`, `dismissed`, `settled` or `asked` when it applies) and its reason, under a hidden `autonomous:resolution v1` marker. It SHALL NOT resolve or unresolve the thread, which a person closes, and SHALL report it among the threads answered. An unpublished entry linked to no thread SHALL post nothing. A QA resolves a thread addressed to it, as its own requirement says.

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
