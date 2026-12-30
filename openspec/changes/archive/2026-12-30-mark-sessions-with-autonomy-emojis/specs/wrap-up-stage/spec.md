# Spec Delta

## MODIFIED Requirements

### Requirement: The wrap-up stage

The system SHALL register a stage with the id `wrap-up` and the emoji 🎁, which occupies a work slot. Its Claude session SHALL be advised, with the shipped default pair `opus` and `high`, the same for every task.

#### Scenario: Selected wrap-up unit

- **WHEN** a work unit whose stage is `wrap-up` reaches `launch` and every precondition holds, and the task carries `AFK`
- **THEN** an attempt `<source>:<task>:wrap-up:<n>` is launched, and its session is created with the pair of its advice and titled `🦾|🌴🎁 <name> (<task id>)`

#### Scenario: Supplied task

- **WHEN** the run is invoked with `--apply --task linear:DOT-121 --stage wrap-up`
- **THEN** `wrap-up` is accepted as a registered stage

#### Scenario: Advice switched off

- **WHEN** `advice.enabled` is false, the stage's default is the shipped one, and a `wrap-up` attempt is launched
- **THEN** its session is created with `--model opus --effort high`
