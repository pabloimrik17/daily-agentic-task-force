## ADDED Requirements

### Requirement: The return to the grill

Besides the transitions that move a task forward, there SHALL be one that moves it back: from `proposal` to `grill-me`, the return to the grill, which return mode applies. It SHALL change no autonomy and need no answer, whatever the autonomy. A task returned to `grill-me` SHALL keep its autonomy label for the grill to confirm.

#### Scenario: HITL task returned

- **WHEN** the return to the grill is applied to a task carrying `personal`, `HITL` and `proposal`
- **THEN** the task carries `personal`, `HITL` and `grill-me`, `proposal` was removed, and no question was asked

#### Scenario: AFK task returned

- **WHEN** the return to the grill is applied to a task carrying `work`, `AFK` and `proposal`
- **THEN** the task carries `work`, `AFK` and `grill-me`

## MODIFIED Requirements

### Requirement: Optional configuration blocks with shipped defaults

The configuration file MAY omit the `sessions`, `workspace`, `naming`, `runner`, `review`, `merge` and `obsolescence` blocks or any key inside them. The plugin SHALL ship a defaults file for those blocks, and a key absent from the user's file SHALL take the shipped value, key by key. A key present in the user's file SHALL still be validated strictly, and an unknown key is still an error. Every run SHALL report the keys that took a shipped default.

#### Scenario: Block omitted

- **WHEN** the file has no `sessions` block
- **THEN** every `sessions` key takes the shipped default and the report lists them

#### Scenario: One key set

- **WHEN** the file sets `sessions.tool` only
- **THEN** that value is used and the other `sessions` keys take the shipped defaults

#### Scenario: Mistyped optional key

- **WHEN** the file sets `naming.effort` to `"fast"`
- **THEN** the configuration is rejected with the path `naming.effort`

#### Scenario: Runner block omitted

- **WHEN** the file has no `runner` block
- **THEN** every `runner` key takes the shipped default and the report lists them

#### Scenario: Review block omitted

- **WHEN** the file has no `review` block
- **THEN** every `review` key takes the shipped default and the report lists them

#### Scenario: Merge block omitted

- **WHEN** the file has no `merge` block
- **THEN** every `merge` key takes the shipped default and the report lists them

#### Scenario: Obsolescence block omitted

- **WHEN** the file has no `obsolescence` block
- **THEN** `obsolescence.fullJudgementAfterDays` takes the shipped default of 30 and the report lists it
