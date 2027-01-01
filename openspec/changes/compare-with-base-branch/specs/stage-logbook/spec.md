# Spec Delta

## MODIFIED Requirements

### Requirement: One pull request per workspace branch

Pull-request mode SHALL act on the workspace branch of the attempt it is given. When that branch has an open pull request, the mode SHALL reuse it, open no other and report the branch it targets as the base. Otherwise it SHALL push the branch and open a draft pull request against the repository's default branch. It SHALL never mark a pull request ready, merge it or close it, never force a push and never skip a hook.

#### Scenario: First stage to finish

- **WHEN** pull-request mode runs for an attempt whose branch has one commit ahead of the default branch and no pull request
- **THEN** the branch is pushed and a draft pull request is opened against the default branch

#### Scenario: Pull request already open

- **WHEN** pull-request mode runs for an attempt whose branch already has an open pull request
- **THEN** that pull request is reported and no second one is opened

#### Scenario: Pull request open into another branch

- **WHEN** the repository's default branch is `main` and the attempt's branch has an open pull request into `develop`
- **THEN** the mode reports that pull request with the base `develop`

#### Scenario: Push rejected

- **WHEN** the push is rejected by a hook
- **THEN** no pull request is opened, the report names the failed command, and the mode exits with code 3
