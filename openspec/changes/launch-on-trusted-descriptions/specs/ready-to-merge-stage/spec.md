# Spec Delta

## ADDED Requirements

### Requirement: Ready to merge needs a trusted description and title

Besides the merge guards and the check of the branch's OpenSpec change, and after them, the stage's prerequisites SHALL fail when the task's description or title is not trusted, as the trusted descriptions define it.

#### Scenario: Description edited by a stranger

- **WHEN** the merge guards hold and the issue's author, who is not a trusted author, edited the description last
- **THEN** no session is launched, and the task is a stuck task with the reason

#### Scenario: Pull request already merged

- **WHEN** the pull request is already merged and the description is not trusted
- **THEN** the reason is the merged pull request, as today
