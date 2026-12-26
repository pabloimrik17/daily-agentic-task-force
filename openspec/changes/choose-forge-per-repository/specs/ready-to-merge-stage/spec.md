# Spec Delta

## MODIFIED Requirements

### Requirement: The ready to merge stage

The system SHALL register a stage with the id `ready-to-merge`, launched for a task that carries that label, whatever its autonomy. Its Claude session SHALL be advised, with the shipped default pair `sonnet` and `low`. It SHALL declare no repository prerequisites beyond the one of every stage but `test`: a repository whose forge is known and supports the stage.

#### Scenario: Launch

- **WHEN** a task carrying `personal`, `AFK` and `ready-to-merge` is selected and its prerequisites hold
- **THEN** an attempt `<source>:<task>:ready-to-merge:1` is launched with the pair of its advice

#### Scenario: Repository without OpenSpec

- **WHEN** the repository of a task in `ready-to-merge` is on GitHub and has no OpenSpec root
- **THEN** the task is not excluded for its repository prerequisites

#### Scenario: Repository on Bitbucket

- **WHEN** the repository of a task in `ready-to-merge` is on Bitbucket
- **THEN** the task is excluded for its repository prerequisites, with the reason that `ready-to-merge` is not supported on Bitbucket yet

#### Scenario: Advice switched off

- **WHEN** `advice.enabled` is false, the stage's default is the shipped one, and a `ready-to-merge` attempt is launched
- **THEN** its session is created with `--model sonnet --effort low`
