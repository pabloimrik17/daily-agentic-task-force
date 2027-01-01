# Spec Delta

## MODIFIED Requirements

### Requirement: The subject of a review

The subject SHALL be the current branch's changes against a base: the merge base of `HEAD` with the base ref the caller gives or, when none is given, with its base branch, as the base-branch spec defines it. When the open pull request cannot be read, or the base branch cannot be fetched, the plan SHALL stop with that error, which says that a base can be given, and no reviewer runs. A base the caller gives SHALL be used as it is, with no read and no fetch.

#### Scenario: Branch with an open pull request

- **WHEN** no base is given and the branch has an open pull request against `develop`
- **THEN** the subject is the diff from the merge base with `develop` to `HEAD`

#### Scenario: Branch with no pull request

- **WHEN** no base is given and the branch has no open pull request
- **THEN** the subject is the diff from the merge base with the default branch to `HEAD`

#### Scenario: Pull request cannot be read

- **WHEN** no base is given and looking up the branch's pull request fails for any reason other than that there is none
- **THEN** the plan stops with that error, which says that a base can be given, and the default branch is not used

#### Scenario: Base given while GitHub cannot be read

- **WHEN** the base `develop` is given and GitHub cannot be read
- **THEN** the subject is the diff from the merge base with `develop` to `HEAD`

#### Scenario: No branch checked out

- **WHEN** no base is given and `HEAD` is detached
- **THEN** the subject is the diff from the merge base with the default branch to `HEAD`, since no branch means no pull request
