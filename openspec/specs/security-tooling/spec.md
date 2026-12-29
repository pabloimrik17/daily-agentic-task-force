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

The repository SHALL commit a `mise.lock` that records, for each declared tool, the resolved version and a checksum for the linux-x64, macos-arm64 and macos-x64 platforms. `mise.toml` SHALL require mise 2026.11.15 or newer, and that minimum SHALL be no older than the first mise release that reads the format of `mise.lock`.

#### Scenario: Lockfile platforms

- **WHEN** `mise.lock` is read
- **THEN** every declared tool has a checksummed entry for linux-x64, for macos-arm64 and for macos-x64

#### Scenario: Locked install

- **WHEN** `mise install --locked` runs on a clean clone
- **THEN** it installs every declared tool at the locked version and verifies its checksum

#### Scenario: Old mise

- **WHEN** a contributor with a mise older than 2026.11.15 runs `mise install` in the repository
- **THEN** mise refuses to load the configuration and names the required version

#### Scenario: Lock format and minimum version agree

- **WHEN** `mise.lock` declares `lockfile_version = 5`
- **THEN** the `min_version` of `mise.toml` is 2026.11.15 or newer

### Requirement: One-line contributor setup

The repository's contributor documentation SHALL give a single command that installs mise and every declared tool: `brew install mise && mise install`.

#### Scenario: Fresh machine

- **WHEN** a contributor on macOS without mise runs the documented command in a clean clone
- **THEN** every declared security binary is installed and the git hooks can run

### Requirement: Hooks run the pinned binaries through mise

The pre-commit and pre-push hooks SHALL run `mise install` in locked mode, then check every lock platform with `mise lock --check`, and invoke the path returned by `mise which gitleaks`. A failed check, install or lookup SHALL stop the hook before the scan. osv-scanner SHALL run from the path returned by `mise which osv-scanner`. Other declared security binaries SHALL run through `mise x --`.

#### Scenario: Fresh clone

- **WHEN** a contributor commits or pushes from a clone that mise has never trusted
- **THEN** the locked install trusts the repository's `mise.toml`, and the lock check that follows can read it

#### Scenario: Unmanaged copy on PATH

- **WHEN** a hook runs gitleaks and another gitleaks is on `PATH`
- **THEN** the hook runs the gitleaks version pinned in `mise.toml`

### Requirement: The hooks need mise

mise SHALL be required to commit and push: when `mise` is not on `PATH`, the pre-commit and pre-push hooks SHALL fail on their first line, before any other check runs, with a single line telling the contributor to install mise.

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

### Requirement: CI runs the hosts' mise

Every CI step that installs mise SHALL install the same mise release: the one frozen on the maintainers' hosts, which is at least the minimum in `mise.toml`. The version SHALL change only by hand, together with the host freeze. Renovate SHALL NOT propose a change to it. Every CI installation SHALL install all tools in locked mode with the mise action cache disabled. Only `~/.cache/mise/downloads-cas` SHALL be cached for mise, keyed by runner OS, architecture and the hash of `mise.lock`.

#### Scenario: One mise version across CI

- **WHEN** the `version` input of every `jdx/mise-action` step under `.github/` is read
- **THEN** every step names the same version, and it is not older than the `min_version` of `mise.toml`

#### Scenario: New mise release

- **WHEN** a new mise release passes Renovate's minimum release age
- **THEN** Renovate opens no pull request that changes the `version` input of a `jdx/mise-action` step

### Requirement: CI checks the lock against mise.toml

The `main` job of `ci.yml` SHALL run `mise lock --check` after installing mise, on every pull request and every push to `main`. A pin in `mise.toml` without a matching `mise.lock` entry on every lock platform SHALL fail the required check.

#### Scenario: Pin bumped without a lock update

- **WHEN** a pull request changes the gitleaks version in `mise.toml` and leaves `mise.lock` as it is
- **THEN** the `main` check fails at the locked install, before the lock check

#### Scenario: Missing lock platform

- **WHEN** `mise.lock` lacks the `macos-arm64` entry of a pinned tool
- **THEN** the `main` check fails at the lock check
