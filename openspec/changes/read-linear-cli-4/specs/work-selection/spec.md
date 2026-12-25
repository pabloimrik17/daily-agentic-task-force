## MODIFIED Requirements

### Requirement: Linear reads that reach the limit

A Linear read whose blocker relations for an open task (from `linear issue query --all-teams`) reach 100, the most `linear-cli` v4.0.0 returns, SHALL be incomplete and SHALL count as a failed read, so the step is `not-evaluable`. The relations of a completed or canceled issue SHALL NOT be checked: the merged-by-hand rule, the only one that reads such an issue, reads none. The children of a task (from `linear issue view <id>`) SHALL have no limit.

#### Scenario: Linear read reaches the limit

- **WHEN** `linear issue query --all-teams` returns 100 blocker relations for a task
- **THEN** the read is incomplete, the step is `not-evaluable` and the reason names Linear and `linear issue query --all-teams`

#### Scenario: Linear children reach the limit

- **WHEN** `linear issue view <id>` returns 250 children for a task, the limit of `linear-cli` v2.6.0
- **THEN** the read is complete and the task has 250 children

#### Scenario: Closed issue with many relations

- **WHEN** `linear issue query --all-teams` returns 100 inverse relations for a completed issue that does not carry `ready-to-merge`
- **THEN** the read is complete and the completed issue is not among the tasks
