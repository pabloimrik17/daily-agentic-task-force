# Spec Delta

## MODIFIED Requirements

### Requirement: A blocked AFK code review ends without a transition

For an `AFK` task, the prompt SHALL tell the agent what to do when it cannot finish: a fix rejected twice, a check that cannot pass, a fix that needs a human, or a publish mode that fails. It commits and pushes what is done, runs publish mode once if it has not failed, persists a stage summary that explains the blocker, publishes a logbook entry that says the attempt is blocked, runs no transition, and ends by declaring the block, with its reason, in the result marker.

#### Scenario: Fix rejected twice

- **WHEN** an `AFK` orchestrator's fix of a finding is rejected by two fix checks
- **THEN** the task keeps `code-review`, the accepted fixes are pushed, the finding is published as an open blocked thread, the task's tracker holds a comment explaining the blocker, and the result marker reports `blocked` with the reason
