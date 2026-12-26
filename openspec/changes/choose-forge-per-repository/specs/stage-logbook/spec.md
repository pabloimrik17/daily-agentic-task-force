# Spec Delta

## MODIFIED Requirements

### Requirement: The pull request of a bug task carries bug

When pull-request mode opens a pull request for a bug task, it SHALL add the `bug` label to it after opening it, where the forge has labels. It SHALL add no label to a pull request it opens for any other task, and none to a pull request it reuses. A label not added, because it failed or the forge has none, SHALL be reported as a reason without closing the pull request or changing the exit code.

#### Scenario: Beads bug task

- **WHEN** pull-request mode opens the pull request of a Beads task of type `bug`
- **THEN** the draft pull request carries `bug`

#### Scenario: Task that is not a bug

- **WHEN** pull-request mode opens the pull request of a GitHub issue with no issue type
- **THEN** the pull request carries no label

#### Scenario: Pull request already open

- **WHEN** pull-request mode runs for a Linear bug task whose branch already has an open pull request without `bug`
- **THEN** the pull request is reused and no label is added

#### Scenario: Label missing in the repository

- **WHEN** pull-request mode opens the pull request of a bug task in a repository that has no `bug` label
- **THEN** the pull request is opened and reported, the report names the failed label command, and the mode exits with code 0

#### Scenario: Forge without labels

- **WHEN** pull-request mode opens the pull request of a bug task in a Bitbucket repository
- **THEN** the draft pull request is opened and reported with no label, the report says that Bitbucket pull requests have no labels, and the mode exits with code 0
