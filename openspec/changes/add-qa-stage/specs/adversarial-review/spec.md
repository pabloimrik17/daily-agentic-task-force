## MODIFIED Requirements

### Requirement: What the caller supplies

The skill SHALL take from its caller: the subject of the review, the references it is checked against, the procedure of the report, the scale of severities and its floor, the later reviews a finding can be passed on to, where the record of the findings is kept, and whether a human follows the review. A caller MAY also add human rounds and name the reporters whose findings the refutation only advises on, and MAY supply the report itself in place of its procedure. It SHALL hold no fact about a particular stage.

#### Scenario: Verification as caller

- **WHEN** the verification stage inlines the skill
- **THEN** its own prompt supplies the implementation as subject, the proposal and the definition as references, the verify workflow as the report's procedure, `CRITICAL` as the floor, code review and QA as later reviews, and the attempt's directory for the record

#### Scenario: Code review as caller

- **WHEN** the code review stage inlines the skill for an `HITL` task
- **THEN** its own prompt supplies the pull request's diff as subject, the definition and the proposal as references, the review team as the report's procedure, `CRITICAL` as the floor, QA as the only later review, `findings.json` for the record, and human rounds whose reporter, `human`, the refutation only advises on

#### Scenario: QA as caller

- **WHEN** the QA stage inlines the skill
- **THEN** its own prompt supplies the scenarios that failed as the report, with no reporter of its own, the definition and the proposal as references, external review as the only later review, `findings.json` for the record, and whether a human follows the review from the autonomy

### Requirement: The refutation

Teammates SHALL try to refute each finding sent to fix or to defer; findings passed on or dismissed SHALL NOT be refuted. A finding SHALL survive only with its reproduction: a test that fails because of it, when a test can show it; the steps and QA evidence of a QA scenario that someone else can repeat, when the finding comes from running what the subject delivers; or else the exact text it contradicts or misses beside the place that does so. For a reporter the caller names as one the refutation only advises on, the orchestrator SHALL show that reporter the outcome and its counter-evidence, and the finding SHALL survive or not as they decide; a fix check then judges a fix with no reproduction against the finding's statement.

#### Scenario: Behaviour a test can show

- **WHEN** a finding says a scenario's behaviour is missing and a test can show it
- **THEN** it survives only with a test that fails because of it

#### Scenario: Failure of a QA scenario

- **WHEN** a finding says a QA scenario failed, and a teammate who did not run it repeats its steps and captures the same failure
- **THEN** it survives, and its reproduction is those steps and that QA evidence

#### Scenario: Steps that do not fail again

- **WHEN** a teammate repeats the steps of a failed QA scenario and the expected result shows
- **THEN** the finding does not survive, and the record says what the repeat showed

#### Scenario: Refuted

- **WHEN** the refutation finds the requirement implemented under another name
- **THEN** the finding does not survive, and the record says why

#### Scenario: Advisory refutation

- **WHEN** the refutation finds no reproduction for a finding of a reporter the caller names as advised only, and that reporter keeps it
- **THEN** the finding survives, goes to its fix, and its fix check judges the fix against the finding's statement

### Requirement: The fix check

Teammates SHALL judge each fix: its reproduction no longer holds, a reproduction test fails without the fix and passes with it, a reproduction made of steps no longer shows the failure when the steps are repeated with the fix, and the fix does no more than its finding asks. A fix SHALL get at most two fix checks: a fix rejected by its first SHALL go back to the fix with the reasons; a fix rejected by its second SHALL block the review when no human follows it, and go to the human otherwise.

#### Scenario: Accepted fix

- **WHEN** the reproduction test fails without the fix and passes with it, and the fix touches only what the finding needs
- **THEN** the fix is accepted and the orchestrator commits it

#### Scenario: Fix of a failed QA scenario

- **WHEN** a finding's reproduction is the steps and QA evidence of a QA scenario, and the checker repeats the steps with the fix
- **THEN** the fix is accepted only when the expected result shows and the fix touches only what the finding needs

#### Scenario: Rejected twice

- **WHEN** a fix is rejected by its second fix check and no human follows the review
- **THEN** the review is blocked and names the finding and the rejections
