# Spec Delta

## MODIFIED Requirements

### Requirement: Only the loop is bound

In an iteration of the loop, `capacity` SHALL be `wait` when every kind is full, and `advance` otherwise. In an iteration of a task loop, and outside an iteration, it SHALL be `advance` whatever the counts, and a launch SHALL NOT be refused because a kind is full.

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

#### Scenario: Task loop over the limit

- **WHEN** an iteration of the task loop of `linear:DOT-120` finds every kind full and the task in `implement`
- **THEN** `capacity` is `advance`, the attempt is launched and 3 of 2 work slots are occupied
