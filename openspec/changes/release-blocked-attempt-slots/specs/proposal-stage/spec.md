# Spec Delta

## MODIFIED Requirements

### Requirement: A blocked AFK agent ends without a transition

For an `AFK` task, the prompt SHALL tell the agent what to do when it cannot write a sound proposal: write a stage summary that explains the blocker and run persist mode; when the branch has a pull request, write a logbook entry that says the attempt is blocked and run log mode; run no transition, and end by declaring the block, with its reason, in the result marker.

#### Scenario: Contradictory definition

- **WHEN** an `AFK` agent finds that the definition contradicts itself
- **THEN** the task keeps `proposal`, its tracker holds a comment explaining the blocker, and the result marker reports `blocked` with the reason

## ADDED Requirements

### Requirement: A refused AFK proposal transition ends blocked

When the transition of an `AFK` proposal exits non-zero, the prompt SHALL tell the agent to fix what its reason names, within the stage's constraints, and to run it once more. When it is refused again, or what it names cannot be fixed, the agent SHALL publish a logbook entry that says the attempt is blocked and why, and declare the block in the result marker as its last step. A second refusal because the first run already moved the task SHALL count as applied.

#### Scenario: Refused twice

- **WHEN** the transition of an `AFK` proposal is refused twice because the tracker cannot be written
- **THEN** the task keeps `proposal`, the pull request's logbook says why, and the result marker reports `blocked` with that reason

#### Scenario: Applied but not read back

- **WHEN** the first run moves the task to `implement` and cannot read the labels back, and the second is refused because the task is no longer in `proposal`
- **THEN** the agent goes on to the logbook entry and writes a marker that reports `completed`
