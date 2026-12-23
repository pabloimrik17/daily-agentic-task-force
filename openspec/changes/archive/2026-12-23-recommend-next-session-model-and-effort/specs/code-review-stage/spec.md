# Spec Delta

## MODIFIED Requirements

### Requirement: The code review closing order

The prompt SHALL tell the agent to end the stage in this order: confirm the checks pass and every commit is pushed; run publish mode; for `HITL`, send the walkthrough and hold the human rounds; write `stage-summary.md` and `recommendation.json`, a recommendation for `qa`, and run persist mode; run the transition, naming `code-review`; write `logbook-entry.md` and run log mode; write the result marker. It SHALL say that a command's end is not the end of the turn: the agent ends its turn only to wait for the human or after the marker.

#### Scenario: Commands named

- **WHEN** a code review prompt is written for attempt `linear:DOT-121:code-review:1`
- **THEN** it names `/autonomous:run --apply --publish linear:DOT-121:code-review:1`, `/autonomous:run --apply --persist linear:DOT-121:code-review:1`, `/autonomous:run --apply --transition linear:DOT-121 --from code-review` and `/autonomous:run --apply --log linear:DOT-121:code-review:1`, in that order, and does not name pull-request mode

#### Scenario: Answer left for later

- **WHEN** the human answers "Later" to the approval question
- **THEN** the prompt's order leaves the entry unpublished, the result marker unwritten and the session open

#### Scenario: Publish report is not the end of the turn

- **WHEN** an `HITL` session has run publish mode and relayed its report
- **THEN** the session goes on in the same turn to show the outcome and send the walkthrough, without an external prompt

#### Scenario: Publish mode fails

- **WHEN** publish mode exits 3 in an `AFK` attempt
- **THEN** the prompt tells the agent to follow the blocked path and to run no transition

#### Scenario: Recommendation before persist mode

- **WHEN** a code review prompt is written
- **THEN** its closing tells the agent to write `recommendation.json`, for `qa`, before the persist command
