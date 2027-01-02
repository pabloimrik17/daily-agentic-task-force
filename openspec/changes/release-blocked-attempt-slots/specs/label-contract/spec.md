# Spec Delta

## MODIFIED Requirements

### Requirement: Runner settings

The configuration SHALL hold, under `runner`: `grills`, the limit of grill slots; `parallel`, the limit of work slots; `merges`, the limit of merge slots; `blockedLimit`, the blocked limit; and `intervalMinutes`, the time between two iterations of the loop. `grills`, `parallel` and `merges` SHALL be integers of 0 or more, and `blockedLimit` and `intervalMinutes` integers of 1 or more. The shipped defaults SHALL be 1, 3, 2, 5 and 10.

#### Scenario: Shipped defaults

- **WHEN** the file carries no `runner` block
- **THEN** the limits are 1 grill slot, 3 work slots and 2 merge slots, the blocked limit is 5, and the interval is 10 minutes

#### Scenario: Negative limit

- **WHEN** the file sets `runner.parallel` to `-1`
- **THEN** the configuration is rejected with the path `runner.parallel`

#### Scenario: Fractional interval

- **WHEN** the file sets `runner.intervalMinutes` to `2.5`
- **THEN** the configuration is rejected with the path `runner.intervalMinutes`

#### Scenario: Negative merge limit

- **WHEN** the file sets `runner.merges` to `-1`
- **THEN** the configuration is rejected with the path `runner.merges`

#### Scenario: Blocked limit of zero

- **WHEN** the file sets `runner.blockedLimit` to `0`
- **THEN** the configuration is rejected with the path `runner.blockedLimit`

#### Scenario: Blocked limit from the file

- **WHEN** the file sets `runner.blockedLimit` to `8` and no other `runner` key
- **THEN** the blocked limit is 8 and the other `runner` keys take the shipped defaults
