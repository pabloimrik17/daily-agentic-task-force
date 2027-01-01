# Spec Delta

## MODIFIED Requirements

### Requirement: A blocked wrap-up is announced

When the attempt cannot finish (a fix rejected twice, a check that cannot pass, a finding that survives past the round limit, a publish mode that fails, or a refused transition of a quiet round), the prompt SHALL tell the agent to push what is done, run publish mode once if it has not failed, persist a stage summary that explains the blocker, publish a logbook entry saying the attempt is blocked, run no transition, and end by declaring the block, with its reason, in the result marker.

#### Scenario: Blocked attempt

- **WHEN** an attempt blocks past the round limit
- **THEN** the task keeps `wrap-up` and `taken`, the result marker reports `blocked` with the reason, every run lists the attempt as blocked, and the pull request's logbook says why

#### Scenario: Transition refused in a quiet round

- **WHEN** a round is quiet and the transition is refused because the base branch requires a merge queue
- **THEN** the attempt is blocked, and its stage summary and logbook entry name the merge queue, and the result marker reports `blocked` with it as the reason
