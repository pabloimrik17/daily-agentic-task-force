## RENAMED Requirements

- FROM: `### Requirement: Two kinds of slot`
- TO: `### Requirement: Kinds of slot`

## MODIFIED Requirements

### Requirement: Kinds of slot

A slot SHALL be a grill slot when its attempt's stage is `grill-me`, a merge slot when it is `ready-to-merge`, and a work slot for any other stage. The three kinds SHALL be counted separately.

#### Scenario: Grill attempt

- **WHEN** the attempt `linear:DOT-120:grill-me:1` is open
- **THEN** one grill slot is occupied and no work slot is

#### Scenario: Test stage attempt

- **WHEN** the attempt `linear:DOT-109:test:1` is open
- **THEN** one work slot is occupied

#### Scenario: Ready to merge attempt

- **WHEN** the attempt `linear:DOT-121:ready-to-merge:1` is open
- **THEN** one merge slot is occupied and no work slot is

### Requirement: Slot limits

Each kind SHALL have a limit: `runner.grills` for grill slots, `runner.parallel` for work slots and `runner.merges` for merge slots, each an integer of 0 or more. In a loop, `--grills` and `--parallel` SHALL replace the configured value for that loop; the merge slot limit has no flag. A kind SHALL be full when its occupied slots are equal to or above its limit.

#### Scenario: Shipped defaults

- **WHEN** the configuration file has no `runner` block and no flag is given
- **THEN** the limits are 1 grill slot, 2 work slots and 2 merge slots

#### Scenario: Flag over file

- **WHEN** the file sets `runner.parallel` to 2 and the loop is started with `--parallel 1`
- **THEN** the work slot limit of that loop is 1

#### Scenario: Limit of zero

- **WHEN** the grill slot limit is 0
- **THEN** the grill kind is full with no open attempt

### Requirement: Only the loop is bound

In an iteration, `capacity` SHALL be `wait` when every kind is full, and `advance` otherwise. Outside an iteration it SHALL be `advance` whatever the counts, and a launch SHALL NOT be refused because a kind is full.

#### Scenario: Iteration with every kind full

- **WHEN** an iteration finds 1 of 1 grill slots, 2 of 2 work slots and 2 of 2 merge slots occupied
- **THEN** `capacity` is `wait` with a reason naming the three kinds, and no later step runs

#### Scenario: Iteration with one kind free

- **WHEN** an iteration finds 1 of 1 grill slots and 1 of 2 work slots occupied
- **THEN** `capacity` is `advance`

#### Scenario: Manual run over the limit

- **WHEN** `/autonomous:run --apply --task linear:DOT-120` runs with 1 of 1 grill slots occupied and the task is in `grill-me`
- **THEN** `capacity` is `advance`, the attempt is launched and 2 grill slots are occupied

#### Scenario: Iteration with only merge slots free

- **WHEN** an iteration finds 1 of 1 grill slots, 2 of 2 work slots and 1 of 2 merge slots occupied
- **THEN** `capacity` is `advance`
