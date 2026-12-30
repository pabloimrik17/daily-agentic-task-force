# Spec Delta

## MODIFIED Requirements

### Requirement: The QA stage

The system SHALL register a stage with the id `qa` and the emoji 🧪. Its Claude session SHALL be advised, with the shipped default pair `opus` and `high`, the same for every task.

#### Scenario: Selected qa unit

- **WHEN** a work unit whose stage is `qa` reaches `launch` and every precondition holds, and the task carries `AFK`
- **THEN** an attempt `<source>:<task>:qa:<n>` is launched, and its session is created with the pair of its advice and titled `🦾|🌴🧪 <name> (<task id>)`

#### Scenario: Supplied task

- **WHEN** the run is invoked with `--apply --task linear:DOT-121 --stage qa`
- **THEN** `qa` is accepted as a registered stage

#### Scenario: Advice switched off

- **WHEN** `advice.enabled` is false, the stage's default is the shipped one, and a `qa` attempt is launched
- **THEN** its session is created with `--model opus --effort high`
