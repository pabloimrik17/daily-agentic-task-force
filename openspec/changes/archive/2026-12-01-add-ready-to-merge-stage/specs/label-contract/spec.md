## MODIFIED Requirements

### Requirement: A transition replaces the stage

A transition SHALL move a task out of its stage. It adds the next stage and, when the stage decided it, the answered autonomy; then it removes the stage it leaves and, when an autonomy was answered, every other autonomy label; and it reads the task back. Labels SHALL be added before any is removed. It is the first exception to the rule that the loop never removes a label, and it removes nothing else. There SHALL be seven transitions: from `grill-me` to `proposal`, on a human's answer that sets the autonomy; from `proposal` to `implement`; from `implement` to `verify`; from `verify` to `code-review`; from `code-review` to `external-review`; from `external-review` to `wrap-up`; and out of `ready-to-merge`, which is the merge. The last six change no autonomy. The merge adds no label: it removes `ready-to-merge`, and only once the task's pull request reads as merged.

#### Scenario: Grill ends with AFK

- **WHEN** a transition is applied with the answer `AFK` to a task carrying `work` and `grill-me`
- **THEN** the task carries `work`, `AFK` and `proposal`

#### Scenario: Autonomy replaced

- **WHEN** a transition is applied with the answer `AFK` to a task carrying `work`, `HITL` and `grill-me`
- **THEN** the task carries `work`, `AFK` and `proposal`, and `HITL` was removed

#### Scenario: Autonomy conflict resolved

- **WHEN** a transition is applied with the answer `HITL` to a task carrying `personal`, `AFK`, `HITL` and `grill-me`
- **THEN** the task carries `personal`, `HITL` and `proposal`

#### Scenario: Write cut short

- **WHEN** adding `proposal` fails after `AFK` was added to a task carrying `work` and `grill-me`
- **THEN** nothing is removed and the task still carries `grill-me`

#### Scenario: Proposal ready

- **WHEN** the transition out of `proposal` is applied to a task carrying `personal`, `HITL` and `proposal`
- **THEN** the task carries `personal`, `HITL` and `implement`, and `proposal` was removed

#### Scenario: Implementation done

- **WHEN** the transition out of `implement` is applied to a task carrying `personal`, `HITL` and `implement`
- **THEN** the task carries `personal`, `HITL` and `verify`, and `implement` was removed

#### Scenario: Verification done

- **WHEN** the transition out of `verify` is applied to a task carrying `personal`, `HITL` and `verify`
- **THEN** the task carries `personal`, `HITL` and `code-review`, and `verify` was removed

#### Scenario: Code review done

- **WHEN** the transition out of `code-review` is applied to a task carrying `personal`, `HITL` and `code-review`
- **THEN** the task carries `personal`, `HITL` and `external-review`, and `code-review` was removed

#### Scenario: External review done

- **WHEN** the transition out of `external-review` is applied to a task carrying `personal`, `HITL` and `external-review`
- **THEN** the task carries `personal`, `HITL` and `wrap-up`, and `external-review` was removed

#### Scenario: Merged

- **WHEN** the transition out of `ready-to-merge` is applied to a task carrying `personal`, `AFK` and `ready-to-merge` and its pull request reads as merged
- **THEN** the task carries `personal` and `AFK`, no stage label was added, and `ready-to-merge` was removed

#### Scenario: Merge refused

- **WHEN** the merge of the pull request fails
- **THEN** the task still carries `ready-to-merge`

### Requirement: Optional configuration blocks with shipped defaults

The configuration file MAY omit the `sessions`, `workspace`, `naming`, `runner`, `review` and `merge` blocks or any key inside them. The plugin SHALL ship a defaults file for those blocks, and a key absent from the user's file SHALL take the shipped value, key by key. A key present in the user's file SHALL still be validated strictly, and an unknown key is still an error. Every run SHALL report the keys that took a shipped default.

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

### Requirement: Runner settings

The configuration SHALL hold, under `runner`: `grills`, the limit of grill slots; `parallel`, the limit of work slots; `merges`, the limit of merge slots; and `intervalMinutes`, the time between two iterations of the loop. `grills`, `parallel` and `merges` SHALL be integers of 0 or more and `intervalMinutes` an integer of 1 or more. The shipped defaults SHALL be 1, 2, 2 and 10.

#### Scenario: Shipped defaults

- **WHEN** the file carries no `runner` block
- **THEN** the limits are 1 grill slot, 2 work slots and 2 merge slots, and the interval is 10 minutes

#### Scenario: Negative limit

- **WHEN** the file sets `runner.parallel` to `-1`
- **THEN** the configuration is rejected with the path `runner.parallel`

#### Scenario: Fractional interval

- **WHEN** the file sets `runner.intervalMinutes` to `2.5`
- **THEN** the configuration is rejected with the path `runner.intervalMinutes`

#### Scenario: Negative merge limit

- **WHEN** the file sets `runner.merges` to `-1`
- **THEN** the configuration is rejected with the path `runner.merges`

## ADDED Requirements

### Requirement: Leaving ready-to-merge always needs an answer

The transition out of `ready-to-merge` SHALL be applied only on a human's answer to the merge question, whatever the task's autonomy. It SHALL NOT be applied without an answer for a task carrying `AFK`.

#### Scenario: AFK task

- **WHEN** the transition out of `ready-to-merge` is requested for a task carrying `work`, `AFK` and `ready-to-merge`
- **THEN** nothing is merged and the merge question is handed off

#### Scenario: HITL task not merged

- **WHEN** the human answers `Later` for a task carrying `HITL` and `ready-to-merge`
- **THEN** the task keeps `ready-to-merge` and nothing is merged
