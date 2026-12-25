# change-gates Specification

## Purpose

Defines what the repository checks before a commit and before a push, and which CI checks back up the checks that otherwise run only in local git hooks, so problems are caught early and nothing depends on a hook alone.

## Requirements

### Requirement: Pre-commit checks staged changes

The pre-commit hook SHALL check only what is staged:

- Format every staged file.
- Run ESLint on staged TypeScript and YAML files.
- Run markdownlint on staged Markdown files.
- Run the Renovate validator when `renovate.json` is staged.
- Run `fallow audit` when a file fallow analyses is staged.
- Run gitleaks over the staged changes.
- Run the Workflow lint and the Workflow audit when a workflow file directly under `.github/workflows/` is staged.

Any failing check SHALL abort the commit.

#### Scenario: Staged fake secret

- **WHEN** a contributor stages a file containing a token that matches a gitleaks rule and commits
- **THEN** the commit is aborted, and the report names the file and rule without printing the secret value

#### Scenario: Staged secret with an inline allow comment

- **WHEN** a contributor stages a line that holds a token matching a gitleaks rule and a `gitleaks:allow` comment, and commits
- **THEN** the commit is aborted, as it is without the comment

#### Scenario: Staged workflow with a finding

- **WHEN** a contributor stages a workflow file that the Workflow lint or the Workflow audit reports a finding for and commits
- **THEN** the commit is aborted and the finding is printed

#### Scenario: Shell finding at commit time

- **WHEN** a staged workflow's only problem is an unquoted variable in a `run:` script
- **THEN** the commit proceeds, because the hook runs the Workflow lint without shellcheck
- **AND** the `main` check reports the finding

#### Scenario: No workflow staged

- **WHEN** the staged files include no file under `.github/workflows/`
- **THEN** neither the Workflow lint nor the Workflow audit runs

#### Scenario: File in a subdirectory of the workflows folder

- **WHEN** the only staged file under `.github/workflows/` is in a subdirectory of it, which GitHub never runs as a workflow
- **THEN** neither the Workflow lint nor the Workflow audit runs

#### Scenario: Unstaged secret

- **WHEN** a secret is present only in an unstaged change and the staged changes are clean
- **THEN** the commit succeeds

### Requirement: Pre-commit stays fast and offline

The pre-commit hook SHALL complete in under 5 seconds for a typical change of a few files on a contributor's machine. It SHALL NOT need network access. Workflow scanning SHALL run in zizmor's offline mode even when a GitHub token is present in the environment.

#### Scenario: Token in the environment

- **WHEN** `GH_TOKEN` is set and a workflow file is staged
- **THEN** zizmor runs offline and makes no GitHub API request

### Requirement: Branch name is checked only on a branch

The pre-commit hook SHALL validate the current branch name against `validate-branch-name.config.cjs` when HEAD is on a branch. When HEAD is detached, it SHALL skip that check and continue with the remaining checks.

#### Scenario: Badly named branch

- **WHEN** a contributor commits on a branch named `wip-thing`
- **THEN** the commit is aborted by the branch-name check

#### Scenario: Detached HEAD

- **WHEN** a contributor commits while HEAD is detached, for example while amending a commit during an interactive rebase
- **THEN** the branch-name check is skipped, and the commit succeeds if every other check passes

### Requirement: Pre-push checks the outgoing commits

Before a push leaves the machine, the pre-push hook SHALL run these checks in order:

1. gitleaks over the commits on HEAD that no remote-tracking ref has yet, including the diffs of two-parent merge commits.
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

### Requirement: knip runs at pre-push, not pre-commit

knip SHALL run in the pre-push hook and in CI. It SHALL NOT run in the pre-commit hook.

#### Scenario: Commit with an unused export

- **WHEN** a contributor commits a change that adds an unused export
- **THEN** the commit is not blocked by knip, and the next push is

### Requirement: CI backs up the branch-name check

On every pull request, CI SHALL validate the pull request's head branch name against `validate-branch-name.config.cjs`, as a step inside an existing job. A name that does not match SHALL fail the job. The branch name SHALL reach the check as data, never interpolated into the script.

#### Scenario: Badly named PR branch

- **WHEN** a pull request is opened from a branch named `wip-thing`
- **THEN** the CI job fails at the branch-name step

#### Scenario: Release and Renovate branches

- **WHEN** a pull request comes from `release-please--branches--main` or `renovate/<name>`
- **THEN** the branch-name step passes

#### Scenario: Push to main

- **WHEN** CI runs for a push to `main`
- **THEN** the branch-name step does not run

### Requirement: Pre-push osv-scanner only reports

The pre-push osv-scanner step SHALL run only when the commits on HEAD change `bun.lock` against their merge base with `origin/main`, and SHALL read `osv-scanner.toml` as its configuration. A finding, a scanner error, or a failed comparison with `origin/main` SHALL be reported and SHALL NOT abort the push; CI's CVE gate decides. A failed locked install of the pinned tools stops the hook before this step.

#### Scenario: Lockfile unchanged

- **WHEN** the commits on HEAD do not change `bun.lock` against their merge base with `origin/main`, even if `origin/main` has moved on since
- **THEN** osv-scanner does not run

#### Scenario: Accepted advisory in a lockfile change

- **WHEN** the commits being pushed change `bun.lock` and its only advisory is accepted in `osv-scanner.toml`
- **THEN** the scan reports no finding

#### Scenario: Scanner cannot run

- **WHEN** the lockfile changed and osv-scanner exits with an error, or `origin/main` does not exist locally
- **THEN** the hook prints what went wrong and the push goes ahead
