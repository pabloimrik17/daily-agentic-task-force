# Spec Delta

## MODIFIED Requirements

### Requirement: A task loop keeps waiting

An iteration that ends in `wait` or `not-evaluable` for any other reason SHALL NOT end the task loop. Such reasons include an exhausted quota, an unreachable tracker, a forge failure, an open attempt of the task that is not retained, the review bots' wait, the waits for decision-thread replies and a person's review, an open blocker, and a merge answered `Later`. When the task has an open blocker, `launch` SHALL wait with a reason that names each open blocker, so the summary line of each iteration names them. Its scenarios are of a task whose host is this machine, or that has no host.

#### Scenario: Quota exhausted

- **WHEN** an iteration of a task loop waits at the quota gate
- **THEN** the task loop waits the interval and runs the next iteration

#### Scenario: Session waiting for the person

- **WHEN** the session of the task's `grill-me` attempt waits for the person's answer
- **THEN** the task loop keeps iterating and launches nothing

#### Scenario: Cleanup pending

- **WHEN** the task's last attempt completed but its session could not be removed, so the task still carries `taken`
- **THEN** the task loop keeps iterating, and launches the next stage once a later iteration clears the cleanup

#### Scenario: Attempt launched by the loop

- **WHEN** a task loop starts while an attempt the loop launched for its task is started
- **THEN** it waits, and launches the task's next stage in the iteration that finalises that attempt

#### Scenario: Merge left for later

- **WHEN** the human answers `Later` to the merge question of `linear:DOT-120`
- **THEN** the task loop keeps iterating, and the merge is asked again as the loop would ask it

#### Scenario: Open blocker

- **WHEN** `linear:DOT-120` has the open blocker `DOT-119`
- **THEN** the task loop keeps iterating, and the summary line of each iteration names `DOT-119`

#### Scenario: Waiting for replies in decision threads

- **WHEN** a wrap-up round of `linear:DOT-120` ended `round-ended` with two decision threads open, and an iteration finds neither with a reply
- **THEN** the task loop keeps iterating and launches nothing, and the iteration that finds both replied launches the next wrap-up round

#### Scenario: Forge that cannot be used

- **WHEN** three iterations in a row wait because GitHub cannot be reached
- **THEN** the task loop keeps iterating, the summary line of each one gives the reason, and the iteration that reads GitHub again goes on
