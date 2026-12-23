# Spec Delta

## MODIFIED Requirements

### Requirement: The QA closing order

The prompt SHALL tell the agent to end the stage in this order: confirm the checks pass and every commit is pushed; run publish mode; write the record `qa.json` and run the QA comment mode; write `stage-summary.md` and `recommendation.json`, a recommendation for `external-review`, and run persist mode; run the transition, naming `qa`; write `logbook-entry.md` and run log mode; write the result marker. A command's end is not the end of the turn: the agent ends its turn only to wait for the human or after the marker.

#### Scenario: Commands named

- **WHEN** a QA prompt is written for attempt `linear:DOT-121:qa:1`
- **THEN** it names `/autonomous:run --apply --publish linear:DOT-121:qa:1`, `/autonomous:run --apply --qa-comment linear:DOT-121:qa:1`, `/autonomous:run --apply --persist linear:DOT-121:qa:1`, `/autonomous:run --apply --transition linear:DOT-121 --from qa` and `/autonomous:run --apply --log linear:DOT-121:qa:1`, in that order

#### Scenario: Comment before the entry

- **WHEN** the logbook entry is written
- **THEN** the QA comment is already published, so the entry links to it

#### Scenario: QA comment mode fails

- **WHEN** the QA comment mode fails in an `AFK` attempt
- **THEN** the prompt tells the agent to follow the blocked path and to run no transition

#### Scenario: Recommendation before persist mode

- **WHEN** a QA prompt is written
- **THEN** its closing tells the agent to write `recommendation.json`, for `external-review`, before the persist command
