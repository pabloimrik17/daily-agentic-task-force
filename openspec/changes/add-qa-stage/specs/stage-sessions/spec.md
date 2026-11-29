## MODIFIED Requirements

### Requirement: Stage contract

A stage SHALL declare: its id, its emoji, its prerequisites, its prompt for a task, its agent arguments, and its completion check against the task's tracker. A stage MAY also declare a check for a round that ended without a transition; a stage that declares none never accepts the result marker outcome `round-ended`. A stage's prerequisites SHALL be checked by `launch` before anything is written, and what they read at launch MAY be given to its prompt. A stage SHALL be launchable only when an implementation is registered for its id: a declared stage with none makes `launch` wait, saying the stage has no implementation. Registering a stage SHALL require no change to `reconcile` or `launch`.

#### Scenario: Stage registered later

- **WHEN** an implementation for `grill-me` is registered
- **THEN** `launch` can launch `grill-me` units without any change to the steps

#### Scenario: Stage without prerequisites

- **WHEN** the `test` stage is launched
- **THEN** its prerequisites hold without any check

#### Scenario: Supplied task in a stage with no implementation

- **WHEN** a task is supplied with `--task` and carries `wrap-up`, which is declared and has no implementation
- **THEN** `launch` waits with `<source>:<id> is excluded: unsupported stage` and writes nothing

#### Scenario: Declared stage without implementation reaches launch

- **WHEN** `launch` is reached with the declared stage `wrap-up`, which has no implementation
- **THEN** `launch` waits with `stage wrap-up has no implementation` and writes nothing

#### Scenario: Stage with rounds

- **WHEN** the `external-review` stage is registered
- **THEN** its contract declares both the completion check and the check of an ended round

### Requirement: Repository prerequisites of a stage

A stage MAY declare repository prerequisites: checks that read only the repository, never the task or its tracker. `select` SHALL use them to exclude tasks, and they SHALL also hold as part of the stage's prerequisites that `launch` checks. A stage that declares none SHALL have none checked.

#### Scenario: OpenSpec stages

- **WHEN** the repository of a task in `proposal`, `implement`, `verify`, `code-review`, `qa` or `external-review` has no OpenSpec root
- **THEN** the stage's repository prerequisites fail with a reason naming the repository and the missing OpenSpec root

#### Scenario: Stage with no repository prerequisites

- **WHEN** the `test` or the `grill-me` stage is asked for its repository prerequisites
- **THEN** they hold without any check

#### Scenario: Supplied task in a repository that fails them

- **WHEN** a task is supplied with `--task` for `proposal` and its repository has no OpenSpec root
- **THEN** `launch` waits with the same reason, and nothing is written
