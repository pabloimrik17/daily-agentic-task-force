# Spec Delta

## MODIFIED Requirements

### Requirement: An iteration

An iteration SHALL run the steps of a run without a supplied task, in the same order and under the same rules, with the slot limits enforced and with no handoff. With hosts listed, it SHALL also run the `dispatch` step between `select` and `launch`. It SHALL launch at most one session.

#### Scenario: One launch per iteration

- **WHEN** an iteration finds two free slots and three candidates
- **THEN** it launches one session and the next iteration may launch another

#### Scenario: Several hosts with free capacity

- **WHEN** an iteration finds two free slots, three candidates, and two hosts that can take any of them
- **THEN** it launches one session, on one host

#### Scenario: Steps with hosts listed

- **WHEN** an iteration of a loop with one host listed runs every step
- **THEN** `dispatch` runs after `select` and before `launch`, and the first iteration's notices hold its step line there

#### Scenario: Question left by triage

- **WHEN** `label-triage` cannot decide the scope of a task during an iteration
- **THEN** the iteration's report lists the group as left for the human and carries no handoff
