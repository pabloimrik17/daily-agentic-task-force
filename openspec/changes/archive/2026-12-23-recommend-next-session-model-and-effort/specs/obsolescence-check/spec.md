# Spec Delta

## MODIFIED Requirements

### Requirement: An obsolete or drifted task in proposal preparation

When the check finds a task in `proposal` obsolete or drifted, the session SHALL prepare no proposal and SHALL return the task to the grill, whatever its autonomy, asking the human nothing. The prompt SHALL tell the agent, in this order: write `stage-summary.md` with the outcome, its reason and its evidence, and `recommendation.json`, a recommendation for `grill-me`, and run persist mode; run return mode; when the branch has a pull request, write `logbook-entry.md` and run log mode; write the result marker.

#### Scenario: AFK task already done

- **WHEN** the check finds an `AFK` task in `proposal` already done
- **THEN** the task carries `grill-me` and `AFK` and no `proposal`, its tracker holds the stage summary naming the evidence, no proposal was written, and the result marker exists

#### Scenario: HITL task drifted

- **WHEN** the check finds an `HITL` task in `proposal` drifted
- **THEN** the task is returned to the grill and no question was asked

#### Scenario: Draft pull request from an earlier attempt

- **WHEN** a task returned to the grill has a draft pull request
- **THEN** a logbook entry saying why the task was returned is published on it before the result marker is written

#### Scenario: Recommendation for the grill

- **WHEN** a proposal session returns its task to the grill
- **THEN** it has left a recommendation for `grill-me`, and the next grill's launch can use it

### Requirement: A failed return ends blocked

When persist mode or return mode exits non-zero during a return, the prompt SHALL tell the agent to run it once more and, if it fails again, to end without a result marker and run no other mode, whatever the autonomy, telling the human for an `HITL` task. Reconcile then retains the attempt, so the task is a stuck task until a person acts. A refused recommendation is not such a failed run: the session-recommendation spec's rule for it applies instead.

#### Scenario: Return mode fails twice

- **WHEN** return mode exits 3 twice in an `AFK` proposal session
- **THEN** no result marker is written, no transition mode is run, and reconcile retains the attempt once the session ends

#### Scenario: Cut-short return finished

- **WHEN** the first run of return mode added `grill-me` and failed to remove `proposal`, and the second run succeeds
- **THEN** the task carries `grill-me` and no `proposal`, and the agent goes on to the logbook entry and the result marker

#### Scenario: Recommendation refused during a return

- **WHEN** persist mode refuses the recommendation of a proposal session that is returning its task
- **THEN** the agent follows the session-recommendation spec's rule and goes on with the return, without ending blocked
