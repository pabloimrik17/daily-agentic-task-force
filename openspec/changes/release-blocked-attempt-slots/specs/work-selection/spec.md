# Spec Delta

## MODIFIED Requirements

### Requirement: Stuck tasks

An excluded task SHALL be a **stuck task** when its exclusion is repository, repository prerequisites, prerequisites or unreadable prerequisites, or open attempt with a retained or a blocked attempt. The reason for a blocked attempt SHALL name it and give the block's reason. No other exclusion SHALL make a task stuck. The step SHALL NOT write to any tracker because a task is stuck.

#### Scenario: Retained attempt

- **WHEN** a task is excluded as open attempt and the attempt is `retained`
- **THEN** the task is stuck

#### Scenario: Running attempt

- **WHEN** a task is excluded as open attempt and the attempt is `started`
- **THEN** the task is not stuck

#### Scenario: No free slot

- **WHEN** a task is excluded as no free slot
- **THEN** the task is not stuck

#### Scenario: No tracker write

- **WHEN** a run with `--apply` finds three stuck tasks
- **THEN** no label is added to or removed from any of them

#### Scenario: Blocked attempt

- **WHEN** a task is excluded as open attempt and `linear:DOT-121:qa:1` is blocked because `scenario s3 fails after two fixes`
- **THEN** the task is stuck with the reason `attempt linear:DOT-121:qa:1 is blocked: scenario s3 fails after two fixes`

#### Scenario: Resumed attempt

- **WHEN** a task is excluded as open attempt and the attempt is resumed
- **THEN** the task is not stuck
