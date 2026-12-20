## MODIFIED Requirements

### Requirement: The implementation stage

The system SHALL register a stage with the id `implement` and the emoji 🛠️. Its Claude session SHALL be advised, with the shipped default pair `opus` and `high`, the same for every task.

#### Scenario: Selected implement unit

- **WHEN** a work unit whose stage is `implement` reaches `launch` and every precondition holds
- **THEN** an attempt `<source>:<task>:implement:<n>` is launched, and its session is created with the pair of its advice

#### Scenario: Supplied task

- **WHEN** the run is invoked with `--apply --task linear:DOT-121 --stage implement`
- **THEN** `implement` is accepted as a registered stage

#### Scenario: Advice switched off

- **WHEN** `advice.enabled` is false, the stage's default is the shipped one, and a `implement` attempt is launched
- **THEN** its session is created with `--model opus --effort high`
