# Spec Delta

## MODIFIED Requirements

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

### Requirement: Hooks run the pinned binaries through mise

The pre-commit and pre-push hooks SHALL check every lock platform with `mise lock --check`, run `mise install` in locked mode and invoke the path returned by `mise which gitleaks`. A failed check, install or lookup SHALL stop the hook before the scan. Other declared security binaries SHALL run through `mise x --`. mise SHALL be required to commit and push: when `mise` is not on `PATH`, the pre-commit and pre-push hooks SHALL fail on their first line, before any other check runs, with a single line telling the contributor to install mise.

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

## ADDED Requirements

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
