# Spec Delta

## MODIFIED Requirements

### Requirement: A round that acted ends without a transition

When a round fixed a finding or answered a thread, the prompt SHALL tell the agent to end in this order: confirm the checks pass locally and push the round's commits once; run publish mode; write `stage-summary.md` and `recommendation.json`, a recommendation for `external-review`, and run persist mode; write `logbook-entry.md` and run log mode; write the result marker with the outcome `round-ended`. It SHALL run no transition and ask no approval.

#### Scenario: Commands named

- **WHEN** an external review prompt is written for attempt `linear:DOT-121:external-review:1`
- **THEN** it names `/autonomous:run --apply --publish linear:DOT-121:external-review:1`, `--persist` and `--log` for that attempt, in that order, and the outcome `round-ended`

#### Scenario: Task after the round

- **WHEN** a round that pushed two fixes ends
- **THEN** the task still carries `external-review`, the attempt is completed, and no session of the task is open

#### Scenario: Recommendation for the next round

- **WHEN** a round of `external-review` that acted ends
- **THEN** its session has left a recommendation for `external-review`, not for `wrap-up`

### Requirement: The quiet round ends the stage

When the report is quiet, the prompt SHALL tell the agent to write a record marked quiet, run publish mode, write the stage summary and a recommendation for `wrap-up`, and run persist mode, run the transition naming `external-review`, write the logbook entry and run log mode, and write the result marker with the outcome `completed`. A round whose findings were all taken from review bodies and refuted, so that it fixed nothing and answered no thread, SHALL end the same way.

#### Scenario: Nothing new

- **WHEN** an attempt is launched on a quiet report for an `AFK` task
- **THEN** the answered threads are resolved as the finding threads' quiet round defines, so one with a later comment stays open, the task carries `wrap-up`, and the attempt completes

#### Scenario: First report already quiet

- **WHEN** the first attempt of a task finds every review bot reported with no thread and every check passed
- **THEN** it runs as a quiet round and no fix round takes place

#### Scenario: Recommendation for the next stage

- **WHEN** the quiet round of `external-review` ends
- **THEN** its session has left a recommendation for `wrap-up`
