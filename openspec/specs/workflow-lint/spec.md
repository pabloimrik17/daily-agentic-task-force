# workflow-lint Specification

## Purpose
Defines the Workflow lint in CI, the check that fails a change when a CI workflow would not run as written: which actionlint it runs, when shellcheck is part of it, its config file and how its Accepted findings are recorded. Its pre-commit run is defined in `change-gates`; how actionlint and shellcheck are pinned and installed is defined in `security-tooling`.

## Requirements

### Requirement: The lint uses the pinned actionlint with the repository config

The Workflow lint SHALL run actionlint at the version `mise.toml` pins, from the `aqua:rhysd/actionlint` backend, reading `.github/actionlint.yaml`. It SHALL NOT run pyflakes. Each finding SHALL name the file, line, column and rule.

#### Scenario: Invalid expression

- **WHEN** a workflow uses an expression with an unknown context or a wrong type
- **THEN** the Workflow lint reports it with its file, line, column and rule
- **AND** exits non-zero

#### Scenario: Pinned version

- **WHEN** a different actionlint is on the developer's PATH
- **THEN** the Workflow lint still runs the version `mise.toml` pins

### Requirement: CI lints every workflow with shellcheck

The `main` job of `ci.yml` SHALL run the Workflow lint over every workflow on every pull request and every push to `main`, with shellcheck at the version `mise.toml` pins checking each `run:` script, and SHALL fail on any finding. It SHALL report each finding as an annotation of the run and SHALL NOT upload SARIF.

#### Scenario: Shell finding in CI

- **WHEN** a pull request adds a `run:` script with an unquoted variable expansion
- **THEN** the `main` check fails with the shellcheck finding
- **AND** the finding appears as an annotation on the pull request

#### Scenario: Pull request that changes no workflow

- **WHEN** a pull request changes no workflow file
- **THEN** the `main` job still lints every workflow

### Requirement: The Workflow lint config file always exists

The repository SHALL keep `.github/actionlint.yaml`. Its header comment SHALL say that actionlint reads the file and that each entry in it is an Accepted finding recorded with its reason. The file SHALL hold nothing else.

#### Scenario: Developer opens the config file

- **WHEN** a developer opens `.github/actionlint.yaml`
- **THEN** it starts with that header comment
- **AND** each `ignore` entry has a comment giving its reason

### Requirement: Workflow lint Accepted findings are recorded with a reason

A Workflow lint finding SHALL stay in place only as an Accepted finding. A shellcheck finding is recorded on the line above the code in its `run:` script as `# shellcheck disable=SC<code> # <reason>`. Any other finding is recorded in `.github/actionlint.yaml` as an `ignore` entry for the paths it affects, matching only that finding's message, with a comment giving the reason. Neither the hook nor CI SHALL pass ignore flags on the command line.

#### Scenario: Self-repository syntax

- **WHEN** a workflow step runs a same-repository action as `uses: $/.github/actions/osv-scan`, which actionlint 1.7.12 rejects as an action in invalid format because its ref is missing
- **THEN** the Workflow lint passes on that line through the `.github/actionlint.yaml` entry
- **AND** still reports any other finding in the same file

#### Scenario: Accepted shellcheck finding

- **WHEN** a `run:` script carries `# shellcheck disable=SC<code> # <reason>` above the line shellcheck flags
- **THEN** the `main` job does not report that finding

### Requirement: The Workflow lint is documented

`README.md` SHALL describe the Workflow lint under "Working on this repository": the command that runs it by hand from the repository root, that the hook runs it without shellcheck while CI runs it with shellcheck, and how to record an Accepted finding.

#### Scenario: Developer reads README

- **WHEN** a developer looks up how to run the Workflow lint locally
- **THEN** README gives a command that runs as written from the repository root
- **AND** explains where each kind of Accepted finding is recorded
