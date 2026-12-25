# Spec Delta

## MODIFIED Requirements

### Requirement: Declared security binaries

The repository SHALL declare its security binaries in a root `mise.toml` each at an exact version: osv-scanner, gitleaks, zizmor, actionlint and shellcheck. Renovate moves the versions; the spec does not name them. actionlint SHALL come from the `aqua:rhysd/actionlint` backend. shellcheck is declared for the Workflow lint in CI; no git hook runs it. `mise.toml` SHALL declare no language runtime; Bun stays pinned by `.bun-version`.

#### Scenario: Tool set

- **WHEN** a contributor lists the tools `mise.toml` declares
- **THEN** exactly osv-scanner, gitleaks, zizmor, actionlint and shellcheck are listed, each at an exact version

#### Scenario: actionlint backend

- **WHEN** mise resolves actionlint for this repository
- **THEN** it uses the `aqua:rhysd/actionlint` backend, not the registry short name

#### Scenario: Runtimes stay outside mise

- **WHEN** `mise.toml` is read
- **THEN** it declares no `bun` or `node` tool

### Requirement: CI installs the scanner from the lock

A CI job that runs a declared security binary SHALL install it through mise at the version in `mise.toml`, verified against `mise.lock`, using a mise release pinned in the workflow that is at least the repository's minimum. A lock entry that is missing or does not match SHALL fail the job. A workflow whose steps commit through the git hooks SHALL install mise and gitleaks the same way before those steps.

#### Scenario: Locked install in CI

- **WHEN** a CVE scan job installs its tools
- **THEN** its log shows a locked mise install of the osv-scanner version pinned in `mise.toml`

#### Scenario: Stale lock

- **WHEN** `mise.toml` pins an osv-scanner version that `mise.lock` does not record
- **THEN** the install step fails and no scan runs

#### Scenario: Locked gitleaks install

- **WHEN** the `main` job of `ci.yml` installs gitleaks for the Secret scan
- **THEN** its log shows a locked mise install of the gitleaks version pinned in `mise.toml`

#### Scenario: Stale gitleaks lock

- **WHEN** `mise.toml` pins a gitleaks version that `mise.lock` does not record, or `mise.lock` is missing
- **THEN** the `main` job fails before the Secret scan runs

#### Scenario: Agent workflow

- **WHEN** the Pullfrog workflow starts
- **THEN** mise and the locked gitleaks are installed before the agent step, so a commit the agent makes passes the mise check of the pre-commit hook

#### Scenario: Locked install for the Workflow lint and the Workflow audit

- **WHEN** the `main` job of `ci.yml` installs the tools of the Workflow lint and the Workflow audit
- **THEN** its log shows a locked mise install of the zizmor, actionlint and shellcheck versions pinned in `mise.toml`

#### Scenario: Stale lock for a workflow tool

- **WHEN** `mise.toml` pins a zizmor, actionlint or shellcheck version that `mise.lock` does not record
- **THEN** the install step of the `main` job fails, and neither the Workflow lint nor the Workflow audit gives a result

#### Scenario: Locked install for the daily Workflow audit

- **WHEN** the Workflow audit report installs zizmor
- **THEN** its log shows a locked mise install of the zizmor version pinned in `mise.toml`, and a lock entry that is missing or does not match fails the run
