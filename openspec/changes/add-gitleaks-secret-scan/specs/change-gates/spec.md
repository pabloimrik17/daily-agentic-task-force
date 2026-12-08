# Spec Delta

## MODIFIED Requirements

### Requirement: Pre-commit checks staged changes

The pre-commit hook SHALL check only what is staged:

- Format every staged file.
- Run ESLint on staged TypeScript and YAML files.
- Run markdownlint on staged Markdown files.
- Run the Renovate validator when `renovate.json` is staged.
- Run `fallow audit` when a file fallow analyses is staged.
- Run gitleaks over the staged changes, ignoring inline `gitleaks:allow` comments.
- Run zizmor and actionlint when a workflow file under `.github/workflows/` is staged.

Any failing check SHALL abort the commit.

#### Scenario: Staged fake secret

- **WHEN** a contributor stages a file containing a token that matches a gitleaks rule and commits
- **THEN** the commit is aborted, and the report names the file and rule without printing the secret value

#### Scenario: Staged secret with an inline allow comment

- **WHEN** a contributor stages a line that holds a token matching a gitleaks rule and a `gitleaks:allow` comment, and commits
- **THEN** the commit is aborted, as it is without the comment

#### Scenario: Staged workflow with a finding

- **WHEN** a contributor stages a workflow file that actionlint or zizmor reports a finding for and commits
- **THEN** the commit is aborted and the finding is printed

#### Scenario: No workflow staged

- **WHEN** the staged files include no file under `.github/workflows/`
- **THEN** neither zizmor nor actionlint runs

#### Scenario: Unstaged secret

- **WHEN** a secret is present only in an unstaged change and the staged changes are clean
- **THEN** the commit succeeds

### Requirement: Pre-push checks the outgoing commits

Before a push leaves the machine, the pre-push hook SHALL run these checks in order:

1. gitleaks over the commits on HEAD that no remote-tracking ref has yet, including the diffs of two-parent merge commits, ignoring inline `gitleaks:allow` comments.
2. osv-scanner on the repository's lockfile (`bun.lock` here).
3. knip.
4. The repository typecheck.
5. The unit tests.

The checks look at HEAD and the working tree, not at the refs being pushed; CI checks the pull request. Any failing check except osv-scanner SHALL abort the push.

#### Scenario: Secret in a pushed commit

- **WHEN** a commit being pushed adds a token that matches a gitleaks rule, for example a commit made with `--no-verify`
- **THEN** the push is aborted, and the report names the commit and rule without printing the secret value

#### Scenario: Pushed secret with an inline allow comment

- **WHEN** a commit being pushed adds a line that holds a token matching a gitleaks rule and a `gitleaks:allow` comment
- **THEN** the push is aborted, as it is without the comment

#### Scenario: New branch

- **WHEN** the checked-out branch, which does not exist on the remote, is pushed
- **THEN** gitleaks scans only the commits that no remote-tracking ref has

#### Scenario: Commits already on the remote

- **WHEN** the checked-out branch is pushed and its earlier commits are already on the remote
- **THEN** gitleaks scans only the new commits

#### Scenario: Secret added in a merge commit

- **WHEN** a merge commit being pushed adds a token that matches a gitleaks rule in its own changes, not in either parent
- **THEN** the push is aborted, and the report names the commit and rule without printing the secret value

#### Scenario: Vulnerable dependency

- **WHEN** the commits being pushed change `bun.lock` and it resolves a package version with an unaccepted advisory, dev dependency or not
- **THEN** the advisory is printed and the push goes ahead
