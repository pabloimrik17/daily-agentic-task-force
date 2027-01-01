# Spec Delta

## MODIFIED Requirements

### Requirement: The verification closing order

The prompt SHALL tell the agent to end the stage in this order: confirm the checks pass and every commit is pushed; for `HITL`, review the outcome with the human; write `stage-summary.md` and `recommendation.json` and run persist mode; run the transition, naming `verify` as the stage it leaves; write `logbook-entry.md`, with a section `### Verification`, and run log mode; write the result marker. A refused transition SHALL be handled as in the implementation stage.

#### Scenario: Commands named

- **WHEN** a verification prompt is written for attempt `linear:DOT-121:verify:1`
- **THEN** it names `/autonomous:run --apply --persist linear:DOT-121:verify:1`, `/autonomous:run --apply --transition linear:DOT-121 --from verify` and `/autonomous:run --apply --log linear:DOT-121:verify:1`, in that order, and does not name pull-request mode

#### Scenario: Answer left for later

- **WHEN** the human answers "Later" to the approval question
- **THEN** the prompt's order leaves the entry unpublished, the result marker unwritten and the session open

#### Scenario: Summary written after the review

- **WHEN** an `HITL` verification prompt is written
- **THEN** it tells the agent to write `stage-summary.md` only once the review with the human is over, never before it, not even while it waits for the human's answer

#### Scenario: Transition refused again, AFK

- **WHEN** the transition of an `AFK` task is refused a second time
- **THEN** the prompt tells the agent to publish a logbook entry that says the attempt is blocked and why, to declare the block in the result marker as its last step and to stop, so the task keeps `verify`

#### Scenario: Logbook section

- **WHEN** a verification prompt is written
- **THEN** it tells the agent that the `### Verification` section lists the findings fixed, with their commits by subject, and those refuted, passed on, deferred and dismissed

#### Scenario: Recommendation before persist mode

- **WHEN** a verification prompt is written
- **THEN** its closing tells the agent to write `recommendation.json`, a recommendation for `code-review`, before the persist command

### Requirement: A blocked AFK verification ends without a transition

For an `AFK` task, the prompt SHALL tell the agent what to do when it cannot finish the verification, because a fix is rejected twice, a check cannot be made to pass, or a fix needs a human: commit and push what is done, write a stage summary that explains the blocker and run persist mode, write a logbook entry that says the attempt is blocked and run log mode, run no transition, and end by declaring the block, with its reason, in the result marker.

#### Scenario: Fix rejected twice

- **WHEN** an `AFK` orchestrator's fix of a finding is rejected by two fix checks
- **THEN** the task keeps `verify`, the accepted fixes are pushed, the task's tracker holds a comment explaining the blocker, and the result marker reports `blocked` with the reason
