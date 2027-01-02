# Spec Delta

## MODIFIED Requirements

### Requirement: The implementation closing order

The prompt SHALL tell the agent to end the stage in this order:

1. confirm the checks pass and every commit is pushed;
2. for `HITL`, review the implementation with the human;
3. write `stage-summary.md` and `recommendation.json`, a recommendation for `verify`, and run persist mode;
4. run the transition, naming `implement` as the stage it leaves;
5. write `logbook-entry.md`, with a section `### Implementation`, and run log mode;
6. write the result marker.

#### Scenario: Commands named

- **WHEN** an implementation prompt is written for attempt `linear:DOT-121:implement:1`
- **THEN** it names `/autonomous:run --apply --persist linear:DOT-121:implement:1`, `/autonomous:run --apply --transition linear:DOT-121 --from implement` and `/autonomous:run --apply --log linear:DOT-121:implement:1`, in that order, and does not name pull-request mode

#### Scenario: Answer left for later

- **WHEN** the human answers "Later" to the approval question
- **THEN** the prompt's order leaves the entry unpublished, the result marker unwritten and the session open

#### Scenario: Transition refused, HITL

- **WHEN** the transition of an `HITL` task is refused because an uncommitted change is left or a commit is unpushed
- **THEN** the prompt's order leaves the entry unpublished, the result marker unwritten and the session open

#### Scenario: Unchecked task, HITL

- **WHEN** the transition of an `HITL` task runs while a task of the change is unchecked, and nothing else refuses it
- **THEN** it is not refused: it hands off the approval question, which lists the unchecked task, and `Approve` vouches that it is for after the merge

#### Scenario: Transition refused once, AFK

- **WHEN** the transition of an `AFK` task is refused because a task of the change is unchecked, an uncommitted change is left or a commit is unpushed
- **THEN** the prompt tells the agent to fix what the refusal names, checking a task only when it is done, and to run the transition once more

#### Scenario: Transition refused again, AFK

- **WHEN** the transition of an `AFK` task is refused a second time, or the refusal names something the agent cannot fix, such as a task that needs a human
- **THEN** the prompt tells the agent not to post the stage summary again, to publish a logbook entry that says the attempt is blocked and why, quoting the transition's reason, to declare the block in the result marker as its last step and to stop, so the task keeps `implement`

#### Scenario: Transition applied but not read back, AFK

- **WHEN** the first transition of an `AFK` task moves its labels but cannot read them back, and the second run is refused because the task is no longer in `implement`, carrying `verify` and no `implement`
- **THEN** the prompt tells the agent the transition is applied and to go on to the logbook entry, not to the blocked path

#### Scenario: Logbook section

- **WHEN** an implementation prompt is written
- **THEN** it tells the agent that the `### Implementation` section lists the tasks done and the commits by subject

#### Scenario: Recommendation before persist mode

- **WHEN** an implementation prompt is written
- **THEN** its closing tells the agent to write `recommendation.json`, for `verify`, before the persist command

### Requirement: A blocked AFK orchestrator ends without a transition

For an `AFK` task, the prompt SHALL tell the agent what to do when it cannot finish the implementation, because the proposal contradicts itself, a check cannot be made to pass, or a task needs a human: commit and push what is done, write a stage summary that explains the blocker and run persist mode, write a logbook entry that says the attempt is blocked and run log mode, run no transition, and end by declaring the block, with its reason, in the result marker.

#### Scenario: Check that cannot pass

- **WHEN** an `AFK` orchestrator cannot make the repository's tests pass
- **THEN** the task keeps `implement`, the work done is pushed, the task's tracker holds a comment explaining the blocker, and the result marker reports `blocked` with the reason

#### Scenario: Push that fails

- **WHEN** the push of the work done fails on the blocked path of an `AFK` orchestrator
- **THEN** the prompt tells the agent not to retry it, to keep the commits, and to name the push's error and the unpushed commits in the stage summary and the logbook entry
