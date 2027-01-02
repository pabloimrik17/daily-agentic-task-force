# Spec Delta

## MODIFIED Requirements

### Requirement: A failed return ends blocked

When persist mode or return mode exits non-zero during a return, the prompt SHALL tell the agent to run it once more and, if it fails again, to run no other mode, whatever the autonomy, tell the human for an `HITL` task, and declare the block in the result marker as its last step, with the mode that failed as the reason. The task is then a stuck task until a person acts. A refused recommendation is not such a failed run: the session-recommendation spec's rule for it applies instead.

#### Scenario: Return mode fails twice

- **WHEN** return mode exits 3 twice in an `AFK` proposal session
- **THEN** no transition mode is run, and the result marker reports `blocked` with return mode's failure as the reason

#### Scenario: Cut-short return finished

- **WHEN** the first run of return mode added `grill-me` and failed to remove `proposal`, and the second run succeeds
- **THEN** the task carries `grill-me` and no `proposal`, and the agent goes on to the logbook entry and the result marker

#### Scenario: Recommendation refused during a return

- **WHEN** persist mode refuses the recommendation of a proposal session that is returning its task
- **THEN** the agent follows the session-recommendation spec's rule and goes on with the return, without ending blocked
