## ADDED Requirements

### Requirement: A wrap-up replay publishes a QA comment of its own

A `wrap-up` attempt that replays QA scenarios SHALL publish their results in a QA comment of its own, under every rule of a QA comment: one per attempt, its hidden marker naming the attempt, idempotency, read-back, and the receipt `qa-published.json` in that wrap-up attempt's directory. A receipt SHALL count only for the attempt it names. The mode SHALL leave the QA's comment, an earlier replay's comment and the pull request's readiness for review as they are.

#### Scenario: Replay published

- **WHEN** QA comment mode runs for the started attempt `linear:DOT-121:wrap-up:1`, whose `qa.json` holds two replayed scenarios, on a pull request that is ready for review
- **THEN** the pull request gains one QA comment whose hidden marker names `linear:DOT-121:wrap-up:1`, `qa-published.json` is written in that attempt's directory, and the pull request is still ready for review

#### Scenario: QA's comment kept

- **WHEN** the pull request holds the QA comment of `linear:DOT-121:qa:2` and the mode runs for `linear:DOT-121:wrap-up:1`
- **THEN** a new comment is published for the wrap-up attempt, and the QA's comment is left as it is

#### Scenario: Receipt of another attempt

- **WHEN** a guard reads the replay receipt of `linear:DOT-121:wrap-up:2`, and only `linear:DOT-121:qa:2` and `linear:DOT-121:wrap-up:1` have a `qa-published.json`
- **THEN** the replay of `linear:DOT-121:wrap-up:2` counts as not published

### Requirement: The record of a replay

The record of a replay SHALL be the `qa.json` of the wrap-up attempt, with the schema of a QA's record but holding only the replayed scenarios, each under its id and title in the QA plan. It SHALL also name the last QA comment before it, the QA's or an earlier replay's, the commit that comment tested, and for each scenario the later commits that changed its behaviour. The mode SHALL refuse, publishing nothing, a replay record that lacks one of these, holds no scenario or is a QA skip.

#### Scenario: Record of a replay

- **WHEN** a wrap-up attempt replays `s2` and `s5` of the QA plan, whose QA comment tested `abc1234`, after commit `def5678` changed their behaviour
- **THEN** its `qa.json` holds `s2` and `s5` only, names that QA comment and `abc1234`, and names `def5678` for each of the two scenarios

#### Scenario: Replayed scenario with no later commit

- **WHEN** a replayed scenario of the record names no later commit that changed its behaviour
- **THEN** nothing is uploaded or posted, the report names the scenario and the field, and the mode exits with code 3

#### Scenario: Replay with no scenario

- **WHEN** the `qa.json` of a wrap-up attempt holds no replayed scenario, or is a QA skip
- **THEN** nothing is posted, and the report says that a skipped replay publishes no QA comment

### Requirement: A replay shows what changed since the QA

The head of a replay's QA comment SHALL name the stage `wrap-up` with its emoji, the attempt number, the commit the replay ran on, a link to the QA comment it replays and the commit that comment tested. Each replayed scenario's row and part SHALL name the later commits that changed its behaviour. A scenario of the QA plan that was not replayed SHALL be neither shown nor counted.

#### Scenario: Head of a replay

- **WHEN** the replay of `s2` and `s5` ran on `9f8e7d6`, and the QA comment it replays tested `abc1234`
- **THEN** the comment's head names `wrap-up`, `9f8e7d6` and `abc1234`, links that QA comment, and counts two scenarios

#### Scenario: Commit that changed a scenario

- **WHEN** commit `def5678` of the external review changed the behaviour of `s2`
- **THEN** the row and the part of `s2` name `def5678`

### Requirement: A skipped replay says why

A `wrap-up` attempt that replays no scenario SHALL write no `qa.json` and publish no QA comment. Its stage summary and its logbook entry SHALL say that the replay was skipped and why, naming the commit the last QA comment tested: no later commit changed the behaviour of a scenario of the QA plan, or the QA was a QA skip.

#### Scenario: Only documentation changed

- **WHEN** the commits after `abc1234`, which the last QA comment tested, change only `README.md`
- **THEN** no QA comment is published, and the logbook entry says the replay was skipped, names `abc1234`, and says no later commit changed a scenario's behaviour

#### Scenario: QA was a QA skip

- **WHEN** the task's QA ended as a QA skip
- **THEN** no QA comment is published, and the stage summary says the replay was skipped because the QA was a QA skip

### Requirement: A failed replayed scenario is a finding of the wrap-up

A replayed scenario whose verdict is `failed` SHALL be a finding in the wrap-up attempt's `findings.json`, reproduced by the scenario's steps and QA evidence, and triaged, refuted and fixed as any finding of the round. Its finding thread's folded trace SHALL hold the scenario's id, its steps and the commit it failed on, and its part of the QA comment SHALL hold the thread's URL when the record holds it.

#### Scenario: Replayed scenario fails

- **WHEN** the replayed scenario `s2` fails on `9f8e7d6`
- **THEN** the wrap-up attempt's `findings.json` holds a finding reproduced by the steps of `s2`, and the QA comment shows `s2` as failed

#### Scenario: Failure fixed in the round

- **WHEN** `s2` failed on `9f8e7d6` and passed on the fix `1a2b3c4`
- **THEN** the QA comment shows the failing capture as `before` and the passing one as `after`, naming `1a2b3c4`, and the finding's thread is published resolved

## MODIFIED Requirements

### Requirement: One QA comment per attempt

The mode SHALL publish at most one QA comment per `qa` attempt, and per `wrap-up` attempt that replays QA scenarios, as a comment on the open pull request of the attempt's workspace branch, written by code from the record and never from the agent's free text. It SHALL refuse an attempt of any other stage. When the branch has no open pull request, nothing is published and the mode exits with code 3.

#### Scenario: Comment published

- **WHEN** the mode runs for a started `qa` attempt with a valid record and an open pull request
- **THEN** that pull request gains one comment holding the QA comment

#### Scenario: No pull request

- **WHEN** the mode runs for an attempt whose branch has no open pull request
- **THEN** nothing is uploaded or posted, the report says so, and the mode exits with code 3

#### Scenario: Attempt of another stage

- **WHEN** the mode runs for a `code-review` attempt
- **THEN** nothing is posted and the report names the stage

#### Scenario: Wrap-up attempt

- **WHEN** the mode runs for a started `wrap-up` attempt with a valid replay record and an open pull request
- **THEN** that pull request gains one comment holding the QA comment of the replay

### Requirement: The logbook entry links to the QA comment

The logbook entry of a `qa` or `wrap-up` attempt with a `qa-published.json`, or of a `qa` attempt with a recorded transition, SHALL hold its QA comment's URL. Log mode SHALL reject the entry, publishing nothing, when the body does not hold the URL `qa-published.json` records, or when a `qa` attempt has a recorded transition and no `qa-published.json`. Otherwise, as for a blocked attempt whose QA comment mode failed or a wrap-up that skipped its replay, the entry SHALL be published unlinked.

#### Scenario: Entry with the link

- **WHEN** log mode runs for a `qa` attempt whose body holds the URL in `qa-published.json`
- **THEN** the entry is published

#### Scenario: Entry without the link

- **WHEN** the body of a `qa` attempt's entry does not hold the QA comment's URL
- **THEN** nothing is published, the report names the rule, and the mode exits with code 3

#### Scenario: Entry before the QA comment

- **WHEN** log mode runs for a `qa` attempt that has a recorded transition and no `qa-published.json`
- **THEN** nothing is published and the report names the missing receipt

#### Scenario: Blocked attempt whose QA comment failed

- **WHEN** log mode runs for a `qa` attempt that has no recorded transition and no `qa-published.json`
- **THEN** the entry is published without the link

#### Scenario: Wrap-up entry with the link

- **WHEN** log mode runs for a `wrap-up` attempt that has a `qa-published.json`, and the body does not hold the URL it records
- **THEN** nothing is published, the report names the rule, and the mode exits with code 3

#### Scenario: Wrap-up quiet round without a replay

- **WHEN** log mode runs for a `wrap-up` attempt that has a recorded transition and no `qa-published.json`, because it skipped its replay
- **THEN** the entry is published without the link

## RENAMED Requirements

- FROM: `### Requirement: Publishing the QA comment leaves the pull request a draft`
- TO: `### Requirement: Publishing the QA comment changes nothing else of the pull request`
