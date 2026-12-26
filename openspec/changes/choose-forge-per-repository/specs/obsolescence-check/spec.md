# Spec Delta

## MODIFIED Requirements

### Requirement: A lagging stage label makes the task stuck

A lagging stage label SHALL fail the prerequisites of the task's stage, read in code before any session, with a reason naming the stage label and what was found: the files outside glossaries, ADRs and OpenSpec files, or the pull request and its state. The task is then a stuck task until a person corrects its label. A read that fails SHALL fail the prerequisites as unreadable, or as a forge failure when it is one, naming the command.

#### Scenario: DOT-179's case

- **WHEN** selection picks a task in `proposal` whose implementation is already committed on its branch
- **THEN** no session is launched, the prerequisites fail with a reason naming `proposal` and the files found, and the task is reported as stuck

#### Scenario: Branch cannot be read

- **WHEN** reading the task's branch fails
- **THEN** the prerequisites fail as unreadable, naming the command

#### Scenario: Forge cannot be read

- **WHEN** looking up the pull requests of the branch of a task in `grill-me` fails because the forge cannot be reached
- **THEN** the prerequisites fail as a forge failure and the task is not stuck
