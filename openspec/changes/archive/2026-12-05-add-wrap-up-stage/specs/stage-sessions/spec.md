## MODIFIED Requirements

### Requirement: Registered stage implementations

A stage SHALL be launchable only when an implementation is registered for its id: a declared stage with none makes `launch` wait, saying the stage has no implementation. Registering a stage SHALL require no change to `reconcile` or `launch`.

#### Scenario: Stage registered later

- **WHEN** an implementation for `grill-me` is registered
- **THEN** `launch` can launch `grill-me` units without any change to the steps

#### Scenario: Supplied task in a stage with no implementation

- **WHEN** a task is supplied with `--task` and carries the label of a stage that is declared and has no implementation
- **THEN** `launch` waits with `<source>:<id> is excluded: unsupported stage` and writes nothing

#### Scenario: Declared stage without implementation reaches launch

- **WHEN** `launch` is reached with a declared stage `<stage>` that has no implementation
- **THEN** `launch` waits with `stage <stage> has no implementation` and writes nothing

### Requirement: An ended round completes its attempt

A marker reporting `round-ended` SHALL be valid only for a stage whose contract declares the check of an ended round. Its attempt SHALL count as completed when that check holds for the task and the attempt's directory holds a persistence receipt and a publish receipt whose digest is its record's. It SHALL then be finalised as any completed attempt, and the task keeps its stage label.

#### Scenario: Round ended

- **WHEN** the marker of `linear:DOT-121:external-review:1` reports `round-ended`, the task carries `external-review`, and the attempt holds both receipts, the publish receipt current
- **THEN** the attempt is eligible for finalisation, its slot is freed, and the task keeps `external-review`

#### Scenario: Round ended without a publish receipt

- **WHEN** the same marker exists and the attempt's directory holds no publish receipt
- **THEN** the attempt is not completed, and it is retained when its session ends

#### Scenario: Wrap-up round that opened decision threads

- **WHEN** the marker of `linear:DOT-121:wrap-up:2` reports `round-ended`, the task carries `wrap-up`, the round opened two decision threads, and the attempt holds both receipts, the publish receipt current
- **THEN** the attempt is eligible for finalisation, its slot is freed, and the task keeps `wrap-up`
