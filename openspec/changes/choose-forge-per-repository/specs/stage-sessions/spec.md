# Spec Delta

## MODIFIED Requirements

### Requirement: Repository prerequisites of a stage

A stage MAY declare repository prerequisites: checks that read only the repository, never the task or its tracker. `select` SHALL use them to exclude tasks, and they SHALL also hold as part of the stage's prerequisites that `launch` checks. Every stage but `test` SHALL need a repository whose forge is known and supports the stage; a stage MAY declare more. `select` SHALL leave a failed local read of the remotes to the stage's own prerequisites.

#### Scenario: OpenSpec stages

- **WHEN** the repository of a task in `proposal`, `implement`, `verify`, `code-review`, `qa` or `external-review` has no OpenSpec root
- **THEN** the stage's repository prerequisites fail with a reason naming the repository and the missing OpenSpec root

#### Scenario: Stage with no repository prerequisites

- **WHEN** the `test` stage is asked for its repository prerequisites
- **THEN** they hold without any check

#### Scenario: Supplied task in a repository that fails them

- **WHEN** a task is supplied with `--task` for `proposal` and its repository has no OpenSpec root
- **THEN** `launch` waits with the same reason, and nothing is written

#### Scenario: Forge not known

- **WHEN** a task in `grill-me` belongs to a repository whose `origin` is on a host that is not supported
- **THEN** the repository prerequisites fail with the reason that names `origin` and the host

#### Scenario: Remotes that Git cannot read

- **WHEN** `select` judges a task in `grill-me` whose repository has remotes that Git cannot list
- **THEN** its repository prerequisites are not unreadable for that reason, and the stage's own prerequisites meet the failed read when the task is chosen

#### Scenario: Stage not supported on the forge

- **WHEN** a task in `code-review` is supplied with `--task` and its repository is on Bitbucket
- **THEN** `launch` waits with the reason that `code-review` is not supported on Bitbucket yet, and nothing is written

#### Scenario: Stage with waits in a task loop

- **WHEN** a task loop runs a task in `wrap-up` whose repository is on Bitbucket
- **THEN** `launch` waits with the reason that `wrap-up` is not supported on Bitbucket yet, no review bot or thread is read, and the task loop ends with that reason

### Requirement: Prerequisites that cannot be read

A stage's prerequisites SHALL tell a check that cannot read what it needs (a file that cannot be read or parsed, a command that cannot run, a tracker or a local git read that fails) apart from a check that read and found the prerequisite missing, and both apart from a forge failure. `launch` SHALL wait with the reason in every case.

#### Scenario: Plugin registry cannot be read

- **WHEN** the plugin registry under the home of a `grill-me` task's session cannot be read
- **THEN** the prerequisites fail as unreadable with the read error, and `launch` waits with that reason

#### Scenario: Skill missing from a readable registry

- **WHEN** the plugin registry is read and the plugin that holds a required skill is not installed
- **THEN** the prerequisites fail, not as unreadable

#### Scenario: OpenSpec CLI cannot run

- **WHEN** `openspec --version` cannot run for a task in `proposal`
- **THEN** the prerequisites fail as unreadable

#### Scenario: OpenSpec root cannot be read

- **WHEN** reading the OpenSpec root of a `proposal` task's repository fails for a reason other than its absence
- **THEN** the prerequisites fail as unreadable, and `launch` waits with the read error

#### Scenario: Forge failure

- **WHEN** the pull request of a task in `implement` cannot be looked up because GitHub cannot be reached
- **THEN** the prerequisites fail as a forge failure, and `launch` waits with a reason that names the command
