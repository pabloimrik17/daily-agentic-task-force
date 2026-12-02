## RENAMED Requirements

- FROM: `### Requirement: The seven transitions`
- TO: `### Requirement: The eight transitions`

## MODIFIED Requirements

### Requirement: The eight transitions

There SHALL be eight transitions: from `grill-me` to `proposal`, on a human's answer that sets the autonomy; from `proposal` to `implement`; from `implement` to `verify`; from `verify` to `code-review`; from `code-review` to `qa`; from `qa` to `external-review`; from `external-review` to `wrap-up`; and out of `ready-to-merge`, which is the merge. The last seven SHALL change no autonomy. The merge SHALL add no label: it removes `ready-to-merge`, only once the task's pull request reads as merged.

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
- **THEN** the task carries `personal`, `HITL` and `qa`, and `code-review` was removed

#### Scenario: External review done

- **WHEN** the transition out of `external-review` is applied to a task carrying `personal`, `HITL` and `external-review`
- **THEN** the task carries `personal`, `HITL` and `wrap-up`, and `external-review` was removed

#### Scenario: Merged

- **WHEN** the transition out of `ready-to-merge` is applied to a task carrying `personal`, `AFK` and `ready-to-merge` and its pull request reads as merged
- **THEN** the task carries `personal` and `AFK`, no stage label was added, and `ready-to-merge` was removed

#### Scenario: Merge refused

- **WHEN** the merge of the pull request fails
- **THEN** the task still carries `ready-to-merge`

#### Scenario: QA done

- **WHEN** the transition out of `qa` is applied to a task carrying `personal`, `HITL` and `qa`
- **THEN** the task carries `personal`, `HITL` and `external-review`, and `qa` was removed

### Requirement: The autonomy decides whether leaving code-review needs an answer

The transition from `code-review` to `qa` SHALL be applied without a human's answer for a task carrying `AFK`, and only on a human's approval for a task carrying `HITL`. A task in `code-review` whose autonomy is missing or in conflict SHALL NOT be transitioned.

#### Scenario: AFK task

- **WHEN** the transition out of `code-review` is requested for a task carrying `work`, `AFK` and `code-review`, its work is finished and its findings are published
- **THEN** it is applied with no question, and the task carries `work`, `AFK` and `qa`

#### Scenario: HITL task not approved

- **WHEN** the human answers "Later" for a task carrying `HITL` and `code-review`
- **THEN** the task keeps `code-review` and nothing is written

#### Scenario: Autonomy missing

- **WHEN** the transition out of `code-review` is requested for a task carrying `personal` and `code-review` only
- **THEN** nothing is written and the reason names the missing autonomy

## ADDED Requirements

### Requirement: The autonomy decides whether leaving qa needs an answer

The transition from `qa` to `external-review` SHALL be applied without a human's answer for a task carrying `AFK`, and only on a human's approval for a task carrying `HITL`. A task in `qa` whose autonomy is missing or in conflict SHALL NOT be transitioned.

#### Scenario: AFK task

- **WHEN** the transition out of `qa` is requested for a task carrying `work`, `AFK` and `qa`, its work is finished, its findings are published and its QA comment is published
- **THEN** it is applied with no question, and the task carries `work`, `AFK` and `external-review`

#### Scenario: HITL task not approved

- **WHEN** the human answers "Later" for a task carrying `HITL` and `qa`
- **THEN** the task keeps `qa` and nothing is written

#### Scenario: Autonomy missing

- **WHEN** the transition out of `qa` is requested for a task carrying `personal` and `qa` only
- **THEN** nothing is written and the reason names the missing autonomy

#### Scenario: Autonomy in conflict

- **WHEN** the transition out of `qa` is requested for a task carrying `personal`, `AFK`, `HITL` and `qa`
- **THEN** nothing is written and the reason names the autonomy conflict
