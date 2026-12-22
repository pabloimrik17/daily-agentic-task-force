# Spec Delta

## ADDED Requirements

### Requirement: The quota of the hosts in an iteration

In an iteration of the loop, `quota-gate` SHALL evaluate the local account as always and read each host's outcome from its `status` answer. When the local account does not advance and a host that is in does, the step SHALL be `advance`, and nothing SHALL be launched on the local host in that iteration. When no host advances, the step SHALL have the local account's outcome and reasons, followed by each host's.

#### Scenario: Only a host has quota

- **WHEN** the local account's weekly window is exhausted and `studio`, which is in, has quota
- **THEN** the step is `advance`, its reasons name the local window and `studio`, and the iteration can only launch on `studio`

#### Scenario: Nobody has quota

- **WHEN** the local account's and `studio`'s weekly windows are exhausted
- **THEN** the step is `wait` with the local window's reason and then `studio`'s, and no later step runs

#### Scenario: Local quota not evaluable

- **WHEN** OpenUsage cannot be read on the loop's machine and `studio`, which is in, has quota
- **THEN** the step is `advance`, and its reasons say why the local account could not be evaluated

#### Scenario: Run outside the loop

- **WHEN** `/autonomous:run` runs with the local account exhausted while hosts are listed
- **THEN** the step is `wait`, as with no hosts listed
