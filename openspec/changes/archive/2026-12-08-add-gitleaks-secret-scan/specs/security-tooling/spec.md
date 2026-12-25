# Spec Delta

## MODIFIED Requirements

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

### Requirement: CI installs the scanner from the lock

A CI job that runs osv-scanner or gitleaks SHALL install it through mise at the version in `mise.toml`, verified against `mise.lock`, using a mise release pinned in the workflow that is at least the repository's minimum. A lock entry that is missing or does not match SHALL fail the job. A workflow whose steps commit through the git hooks SHALL install mise and gitleaks the same way before those steps.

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
