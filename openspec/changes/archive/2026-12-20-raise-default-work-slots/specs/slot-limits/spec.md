# Spec Delta

## MODIFIED Requirements

### Requirement: Slot limits

Each kind SHALL have a limit: `runner.grills` for grill slots, `runner.parallel` for work slots and `runner.merges` for merge slots, each an integer of 0 or more. In a loop, `--grills` and `--parallel` SHALL replace the configured value for that loop; the merge slot limit has no flag. A kind SHALL be full when its occupied slots are equal to or above its limit.

#### Scenario: Shipped defaults

- **WHEN** the configuration file has no `runner` block and no flag is given
- **THEN** the limits are 1 grill slot, 3 work slots and 2 merge slots

#### Scenario: File over default

- **WHEN** the file sets `runner.parallel` to 2 and no flag is given
- **THEN** the work slot limit is 2, from the file

#### Scenario: Flag over file

- **WHEN** the file sets `runner.parallel` to 2 and the loop is started with `--parallel 1`
- **THEN** the work slot limit of that loop is 1

#### Scenario: Limit of zero

- **WHEN** the grill slot limit is 0
- **THEN** the grill kind is full with no open attempt
