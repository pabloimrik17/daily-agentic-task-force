# Spec Delta

## MODIFIED Requirements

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
