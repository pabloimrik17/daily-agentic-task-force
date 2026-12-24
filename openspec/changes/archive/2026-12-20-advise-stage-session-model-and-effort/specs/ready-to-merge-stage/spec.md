## MODIFIED Requirements

### Requirement: The ready to merge stage

The system SHALL register a stage with the id `ready-to-merge`, launched for a task that carries that label, whatever its autonomy. Its Claude session SHALL be advised, with the shipped default pair `sonnet` and `low`. It SHALL declare no repository prerequisites.

#### Scenario: Launch

- **WHEN** a task carrying `personal`, `AFK` and `ready-to-merge` is selected and its prerequisites hold
- **THEN** an attempt `<source>:<task>:ready-to-merge:1` is launched with the pair of its advice

#### Scenario: Repository without OpenSpec

- **WHEN** the repository of a task in `ready-to-merge` has no OpenSpec root
- **THEN** the task is not excluded for its repository prerequisites

#### Scenario: Advice switched off

- **WHEN** `advice.enabled` is false, the stage's default is the shipped one, and a `ready-to-merge` attempt is launched
- **THEN** its session is created with `--model sonnet --effort low`
