# Spec Delta

## MODIFIED Requirements

### Requirement: A round that acted ends without a transition

When a round pushed a commit, answered a thread or opened a decision thread, the prompt SHALL tell the agent to end in this order: confirm the checks pass locally and push the round's commits once; run publish mode; write `stage-summary.md` and `recommendation.json`, a recommendation for `wrap-up`, and run persist mode; write `logbook-entry.md` and run log mode; write the result marker with the outcome `round-ended`. It SHALL run no transition and ask no approval.

#### Scenario: Commands named

- **WHEN** a wrap-up prompt is written for attempt `linear:DOT-121:wrap-up:1`
- **THEN** it names `/autonomous:run --apply --publish linear:DOT-121:wrap-up:1`, `--persist` and `--log` for that attempt, in that order, and the outcome `round-ended`

#### Scenario: Task after the round

- **WHEN** a round that pushed two fixes ends
- **THEN** the task still carries `wrap-up`, the attempt is completed, and no session of the task is open

#### Scenario: Recommendation for the next round

- **WHEN** a round of `wrap-up` that acted ends
- **THEN** its session has left a recommendation for `wrap-up`, not for `ready-to-merge`

### Requirement: The quiet round ends the stage

When the report is quiet and nothing is left to archive, the prompt SHALL tell the agent to write a record marked quiet, run publish mode, write the stage summary and a recommendation for `ready-to-merge`, and run persist mode, run the transition naming `wrap-up`, write the logbook entry and run log mode, and write the result marker with the outcome `completed`. Nothing is left to archive when the change is archived or has an unchecked task.

#### Scenario: AFK quiet round

- **WHEN** an attempt is launched for an `AFK` task on a quiet report and the change is archived
- **THEN** the answered threads are resolved as the finding threads' quiet round defines, the task carries `ready-to-merge`, and the attempt completes

#### Scenario: Quiet report, change still active

- **WHEN** the report is quiet, the change is active and every task is checked
- **THEN** the round archives the change and ends `round-ended`, and the transition waits for a later quiet round

#### Scenario: Recommendation for the next stage

- **WHEN** the quiet round of `wrap-up` ends
- **THEN** its session has left a recommendation for `ready-to-merge`
