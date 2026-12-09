# security-tooling Specification

## Purpose

Declares, pins, installs and upgrades the security binaries that the repository's git hooks and CI run (secret, dependency and workflow scanners, and shellcheck, which only CI runs), so every contributor and CI run uses the same checksum-verified versions.

## Requirements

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

### Requirement: Locked and verified installs

The repository SHALL commit a `mise.lock` that records, for each declared tool, the resolved version and a checksum for the linux-x64, macos-arm64 and macos-x64 platforms. `mise.toml` SHALL require mise 2026.10.0 or newer.

#### Scenario: Lockfile platforms

- **WHEN** `mise.lock` is read
- **THEN** every declared tool has a checksummed entry for linux-x64, for macos-arm64 and for macos-x64

#### Scenario: Locked install

- **WHEN** `mise install --locked` runs on a clean clone
- **THEN** it installs every declared tool at the locked version and verifies its checksum

#### Scenario: Old mise

- **WHEN** a contributor with a mise older than 2026.10.0 runs `mise install` in the repository
- **THEN** mise refuses to load the configuration and names the required version

### Requirement: One-line contributor setup

The repository's contributor documentation SHALL give a single command that installs mise and every declared tool: `brew install mise && mise install`.

#### Scenario: Fresh machine

- **WHEN** a contributor on macOS without mise runs the documented command in a clean clone
- **THEN** every declared security binary is installed and the git hooks can run

### Requirement: Hooks run the pinned binaries through mise

A git hook that needs a declared security binary SHALL run it with `mise x --`, so the version pinned in `mise.toml` runs and a same-named binary elsewhere on `PATH` does not. mise SHALL be required to commit and push: when `mise` is not on `PATH`, the pre-commit and pre-push hooks SHALL fail on their first line, before any other check runs, with a single line telling the contributor to install mise.

#### Scenario: Unmanaged copy on PATH

- **WHEN** a hook runs gitleaks and another gitleaks is on `PATH`
- **THEN** the hook runs the gitleaks version pinned in `mise.toml`

#### Scenario: mise not installed

- **WHEN** a hook needs a security binary and `mise` is not on `PATH`
- **THEN** the hook exits non-zero

#### Scenario: Commit without mise

- **WHEN** a contributor without mise commits
- **THEN** the commit is blocked with a one-line hint to install mise
- **AND** no other check of the hook has run

#### Scenario: Push without mise

- **WHEN** a contributor without mise pushes
- **THEN** the push is blocked with a one-line hint to install mise
- **AND** no other check of the hook has run

### Requirement: Automated upgrades

Renovate SHALL detect the tools in `mise.toml` without manager configuration in the repository. A Renovate upgrade of a tool SHALL change `mise.toml` and `mise.lock` in the same pull request.

#### Scenario: New tool release

- **WHEN** a new gitleaks release passes Renovate's minimum release age
- **THEN** Renovate opens a pull request that updates the gitleaks version in `mise.toml` and its entries in `mise.lock`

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
