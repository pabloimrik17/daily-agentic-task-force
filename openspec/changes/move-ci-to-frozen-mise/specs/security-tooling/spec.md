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

## ADDED Requirements

### Requirement: CI runs the hosts' mise

Every CI step that installs mise SHALL install the same mise release: the one frozen on the maintainers' hosts, which is at least the minimum in `mise.toml`. The version SHALL change only by hand, together with the host freeze. Renovate SHALL NOT propose a change to it.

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
- **THEN** the `main` check fails at the lock check

#### Scenario: Missing lock platform

- **WHEN** `mise.lock` lacks the `macos-arm64` entry of a pinned tool
- **THEN** the `main` check fails at the lock check
