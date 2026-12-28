# Spec Delta

## MODIFIED Requirements

### Requirement: The grill-me closing order

The prompt SHALL tell the agent to close in this order:

1. confirm the definition and any split with the human;
2. commit and push documentation;
3. write `definition.md`, `stage-summary.md` and `recommendation.json`, a recommendation for `proposal`; create subtasks;
4. run persist mode;
5. show the ticket's URL, or its id if it has none;
6. run the transition;
7. run pull-request mode, titled in the repository's conventions;
8. write `logbook-entry.md` and run log mode, unless step 7 reported no pull request is needed;
9. write the result marker.

#### Scenario: Commands named

- **WHEN** a grill-me prompt is written for attempt `linear:DOT-121:grill-me:1`
- **THEN** it names `/autonomous:run --apply --persist linear:DOT-121:grill-me:1` for step 4, `/autonomous:run --apply --transition linear:DOT-121` for step 6, `/autonomous:run --apply --pull-request linear:DOT-121:grill-me:1 --title` for step 7 and `/autonomous:run --apply --log linear:DOT-121:grill-me:1` for step 8, and says to write the marker only after the entry is published

#### Scenario: Answer left for later

- **WHEN** the human answers "Later" to the transition question
- **THEN** the prompt's order leaves the pull request unopened, the entry unpublished, the result marker unwritten and the session open

#### Scenario: Entry rejected

- **WHEN** log mode rejects the body
- **THEN** the prompt's instructions have the agent correct `logbook-entry.md` and run log mode again before writing the marker

#### Scenario: Entry body described

- **WHEN** a grill-me prompt is written
- **THEN** it gives the path of `logbook-entry.md`, the four required sections, the limit of 300 words, and says that each decision is marked as the agent's or the human's and that Next stage links the task's stage summary without repeating it

#### Scenario: Recommendation before persist mode

- **WHEN** a grill-me prompt is written
- **THEN** its closing tells the agent to write `recommendation.json`, for `proposal`, before the persist command
