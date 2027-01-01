# Spec Delta

## MODIFIED Requirements

### Requirement: Ready to merge prerequisites

The stage's prerequisites SHALL be the merge guards, and then that the branch adds at most one OpenSpec change. A branch whose pull request was closed without being merged, or that has none, SHALL fail them with that reason. A branch that adds more than one OpenSpec change compared with its base branch, archived changes included, SHALL fail them, and the reason SHALL name the changes.

#### Scenario: Guards hold

- **WHEN** the merge guards hold for a task in `ready-to-merge` and the branch adds at most one OpenSpec change
- **THEN** the stage can be launched

#### Scenario: Pull request closed without a merge

- **WHEN** the branch's pull request was closed and not merged
- **THEN** the prerequisites fail, saying so, and the task is a stuck task

#### Scenario: Failed check

- **WHEN** a check of the head commit failed
- **THEN** no session is launched, and the task is excluded as prerequisites with the check's name

#### Scenario: Branch adding more than one change

- **WHEN** the merge guards hold and the branch adds the changes `one` and `two` under `openspec/changes/` compared with its base branch
- **THEN** the prerequisites fail, saying the branch adds more than one OpenSpec change and naming `one` and `two`, no session is launched, and the task is a stuck task

#### Scenario: Pull request into another branch

- **WHEN** the merge guards hold, the default branch is `main`, the pull request targets `develop`, `develop` holds archived changes that `main` lacks, and the branch adds the change `one` compared with `develop`
- **THEN** the stage can be launched, and its change is `one`
