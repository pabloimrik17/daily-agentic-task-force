# Spec Delta

## MODIFIED Requirements

### Requirement: The proposal closing order

The prompt SHALL tell the agent to end the stage in this order:

1. commit and push the proposal;
2. run pull-request mode, with a title in the repository's conventions;
3. for `HITL`, review the proposal with the human;
4. write `stage-summary.md` and `recommendation.json`, a recommendation for `implement`, and run persist mode;
5. run the transition;
6. write `logbook-entry.md` and run log mode;
7. write the result marker.

#### Scenario: Commands named

- **WHEN** a proposal prompt is written for attempt `linear:DOT-121:proposal:1`
- **THEN** it names `/autonomous:run --apply --pull-request linear:DOT-121:proposal:1 --title`, `/autonomous:run --apply --persist linear:DOT-121:proposal:1`, `/autonomous:run --apply --transition linear:DOT-121` and `/autonomous:run --apply --log linear:DOT-121:proposal:1`, in that order

#### Scenario: Answer left for later

- **WHEN** the human answers "Later" to the approval question
- **THEN** the prompt's order leaves the entry unpublished, the result marker unwritten and the session open

#### Scenario: Stage summary content

- **WHEN** a proposal prompt is written
- **THEN** it tells the agent that the stage summary names the pull request's URL, the OpenSpec change and each deviation from the task's definition

#### Scenario: Logbook section

- **WHEN** a proposal prompt is written
- **THEN** it tells the agent to add a section `### Proposal` to the logbook entry, naming the OpenSpec change and its files

#### Scenario: Recommendation before persist mode

- **WHEN** a proposal prompt is written
- **THEN** its closing tells the agent to write `recommendation.json`, for `implement`, before the persist command
