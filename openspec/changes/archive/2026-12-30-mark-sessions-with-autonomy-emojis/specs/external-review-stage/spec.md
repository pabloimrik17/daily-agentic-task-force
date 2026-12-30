# Spec Delta

## MODIFIED Requirements

### Requirement: The external review stage

The system SHALL register a stage with the id `external-review` and the emoji 🤖. Its Claude session SHALL be advised, with the shipped default pair `opus` and `high`, the same for every task.

#### Scenario: Selected external-review unit

- **WHEN** a work unit whose stage is `external-review` reaches `launch` and every precondition holds, and the task carries `AFK`
- **THEN** an attempt `<source>:<task>:external-review:<n>` is launched, and its session is created with the pair of its advice and titled `🦾|🌴🤖 <name> (<task id>)`

#### Scenario: Supplied task

- **WHEN** the run is invoked with `--apply --task linear:DOT-121 --stage external-review`
- **THEN** `external-review` is accepted as a registered stage

#### Scenario: Advice switched off

- **WHEN** `advice.enabled` is false, the stage's default is the shipped one, and a `external-review` attempt is launched
- **THEN** its session is created with `--model opus --effort high`
