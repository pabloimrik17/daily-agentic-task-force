# Spec Delta

## MODIFIED Requirements

### Requirement: A blocked QA ends without a transition

When an `AFK` attempt cannot finish (a fix rejected twice, a check that cannot pass, a fix that needs a human, a declared tool that is missing, a clash on a shared resource, or a mode that fails), the prompt SHALL tell the agent to push what is done, publish the QA comment with the failure, persist a stage summary that explains the blocker, publish a logbook entry that says the attempt is blocked, run no transition, and end by declaring the block, with its reason, in the result marker.

#### Scenario: Fix rejected twice

- **WHEN** an `AFK` orchestrator's fix of a regression is rejected by two fix checks
- **THEN** the task keeps `qa`, the accepted fixes are pushed, the QA comment shows the failing scenario with its evidence, the task's tracker holds a comment explaining the blocker, and the result marker reports `blocked` with the reason

#### Scenario: Blocked attempt is listed

- **WHEN** an attempt blocks
- **THEN** the task keeps `taken`, the attempt occupies no slot, every run lists it as blocked, and the pull request stays a draft
