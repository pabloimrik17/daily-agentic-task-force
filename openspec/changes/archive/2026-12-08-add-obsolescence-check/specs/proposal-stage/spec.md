## ADDED Requirements

### Requirement: A lagging stage label fails the proposal prerequisites

Besides the checks of the proposal prerequisites, the stage's prerequisites SHALL fail when the task's stage label lags, as the obsolescence check defines it, with a reason naming `proposal` and what was found.

#### Scenario: Implementation already committed

- **WHEN** a task in `proposal` has commits on its branch that change a file that is not a glossary, an ADR or an OpenSpec file
- **THEN** the prerequisites fail with a reason naming `proposal` and those files, and nothing is written

#### Scenario: Earlier proposal attempt

- **WHEN** a task in `proposal` has commits that change only its OpenSpec change, and a draft pull request
- **THEN** this check holds, and an attempt can continue the change

## MODIFIED Requirements

### Requirement: Proposal completion

The stage's completion check SHALL hold when the task carries `implement` and no `proposal`. It SHALL also hold when the task carries `grill-me` and no `proposal`, after a return to the grill, and when the task is closed in its tracker.

#### Scenario: Transitioned

- **WHEN** the task carries `personal`, `AFK` and `implement`
- **THEN** the check holds

#### Scenario: Transition not applied

- **WHEN** the task still carries `proposal`
- **THEN** the check does not hold

#### Scenario: Task closed

- **WHEN** the task was closed in its tracker
- **THEN** the check holds

#### Scenario: Returned to the grill

- **WHEN** the task carries `personal`, `HITL` and `grill-me`, and no `proposal`
- **THEN** the check holds
