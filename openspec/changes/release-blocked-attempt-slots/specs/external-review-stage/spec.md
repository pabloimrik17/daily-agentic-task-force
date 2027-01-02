# Spec Delta

## MODIFIED Requirements

### Requirement: A blocked external review is announced

When the attempt cannot finish (a fix rejected twice, a check that cannot pass, a finding that survives past the round limit, or a publish mode that fails), the prompt SHALL tell the agent to push what is done, run publish mode once if it has not failed, persist a stage summary that explains the blocker, publish a logbook entry saying the attempt is blocked, run no transition, and end by declaring the block, with its reason, in the result marker, for `AFK` and `HITL` alike.

#### Scenario: Blocked attempt

- **WHEN** an attempt blocks past the round limit
- **THEN** the task keeps `external-review` and `taken`, the result marker reports `blocked` with the reason, every run lists the attempt as blocked, and the pull request's logbook says why
