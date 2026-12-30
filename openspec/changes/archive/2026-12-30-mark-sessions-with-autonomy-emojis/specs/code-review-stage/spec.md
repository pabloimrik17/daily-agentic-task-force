# Spec Delta

## MODIFIED Requirements

### Requirement: The code review stage

The system SHALL register a stage with the id `code-review` and the emoji 🧐. Its Claude session SHALL be advised, with the shipped default pair `opus` and `high`, the same for every task.

#### Scenario: Selected code-review unit

- **WHEN** a work unit whose stage is `code-review` reaches `launch` and every precondition holds, and the task carries `AFK`
- **THEN** an attempt `<source>:<task>:code-review:<n>` is launched, and its session is created with the pair of its advice and titled `🦾|🌴🧐 <name> (<task id>)`

#### Scenario: Supplied task

- **WHEN** the run is invoked with `--apply --task linear:DOT-121 --stage code-review`
- **THEN** `code-review` is accepted as a registered stage

#### Scenario: Advice switched off

- **WHEN** `advice.enabled` is false, the stage's default is the shipped one, and a `code-review` attempt is launched
- **THEN** its session is created with `--model opus --effort high`
