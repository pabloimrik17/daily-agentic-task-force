## MODIFIED Requirements

### Requirement: The proposal stage

The system SHALL register a stage with the id `proposal` and the emoji 📝. Its Claude session SHALL be advised, with the shipped default pair `opus` and `high`, the same for every task.

#### Scenario: Selected proposal unit

- **WHEN** a work unit whose stage is `proposal` reaches `launch` and every precondition holds
- **THEN** an attempt `<source>:<task>:proposal:<n>` is launched, and its session is created with the pair of its advice

#### Scenario: Supplied task

- **WHEN** the run is invoked with `--apply --task linear:DOT-121 --stage proposal`
- **THEN** `proposal` is accepted as a registered stage

#### Scenario: Advice switched off

- **WHEN** `advice.enabled` is false, the stage's default is the shipped one, and a `proposal` attempt is launched
- **THEN** its session is created with `--model opus --effort high`
