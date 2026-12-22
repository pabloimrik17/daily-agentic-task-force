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

## MODIFIED Requirements

### Requirement: Gate decision

The gate outcome of an account SHALL be the following, and in an iteration of the loop with hosts listed the step's outcome SHALL also weigh the hosts', as the requirement "The quota of the hosts in an iteration" says:

1. `wait` when any evaluated window with complete, valid, fresh data has `used ≥ limit` and its `resetsAt` is still after `now`, where data is fresh when the account is not stale;
2. otherwise `not-evaluable` when the account is stale, a required window is missing, incomplete or invalid, or a window has `used ≥ limit` with its `resetsAt` at or before `now`, because that exhaustion predates a reset that has already happened;
3. otherwise `advance`.

#### Scenario: Exhausted window

- **WHEN** the weekly window reports 100 used of 100, with its reset still ahead
- **THEN** the outcome is `wait` and the reason names the weekly window and its reset time

#### Scenario: Exhausted beats missing data

- **WHEN** the session window is exhausted and the weekly window is missing
- **THEN** the outcome is `wait`, and the missing weekly window is still reported

#### Scenario: Exhausted window with an OpenUsage error

- **WHEN** a window is exhausted and OpenUsage marks the account stale because its refreshes of that account fail
- **THEN** the outcome is `not-evaluable` and the reason says the data is stale, that OpenUsage is not running or its refreshes of that account are failing

#### Scenario: Projection above capacity

- **WHEN** both windows are below their limit but the session projection is 130%
- **THEN** the outcome is `advance` and the projection is reported

#### Scenario: At capacity

- **WHEN** a window reports exactly `used = limit`, with its reset still ahead
- **THEN** the outcome is `wait`

#### Scenario: Stale data

- **WHEN** OpenUsage marks the selected account as stale
- **THEN** the outcome is `not-evaluable`, the reason says the data is stale, and the last known values are shown flagged as stale

#### Scenario: Incomplete window

- **WHEN** the weekly window is present but has no `resetsAt`, and the session window is complete, valid and below its limit
- **THEN** the outcome is `not-evaluable` and the reason names the weekly window and the missing field

#### Scenario: Invalid window

- **WHEN** the session window reports a limit of 0, a negative used amount, or a window duration of 0, and the weekly window is valid and below its limit
- **THEN** the outcome is `not-evaluable`, never `wait` or `advance`, and the reason names the session window and the invalid value

#### Scenario: Exhausted window past its reset time

- **WHEN** fresh data reports the weekly window at 100 used of 100 with a `resetsAt` before `now`, and the session window is complete, valid and below its limit
- **THEN** the outcome is `not-evaluable`, never `wait`, and the reason says the weekly window's reset time has passed, that OpenUsage refreshes on its own schedule, and that the account can be refreshed in the OpenUsage app
