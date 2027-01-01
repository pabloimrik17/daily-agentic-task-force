# Spec Delta

## Purpose

Which branch a task's work is compared with: the base of its open pull request, or the repository's default branch when it has none. Every check that measures what a task's branch adds uses this one rule, so work that other branches hold never counts as the task's.

## ADDED Requirements

### Requirement: The base branch of a task's branch

The base branch of a task's branch SHALL be the branch its open pull request targets or, when it has no open pull request, the repository's default branch. A closed or merged pull request SHALL NOT count.

#### Scenario: Open pull request into another branch

- **WHEN** the default branch is `main` and the branch has an open pull request, draft or not, into `develop`
- **THEN** its base branch is `develop`

#### Scenario: No pull request

- **WHEN** the default branch is `main` and the branch has no pull request
- **THEN** its base branch is `main`

#### Scenario: Only a closed or merged pull request

- **WHEN** the default branch is `main` and the only pull request of the branch, into `develop`, is closed or merged
- **THEN** its base branch is `main`

### Requirement: What is measured from the base branch

Whatever a task's branch adds SHALL be measured from where it leaves its base branch. That covers the change read by the guards on leaving a stage, the prerequisites of the stages from `implement` to `ready-to-merge`, the merge question and publish mode; the files a lagging stage label is judged by; the diff publish mode places threads on; the commits of a logbook entry; and the diff size the advice weighs.

#### Scenario: Leaving implement

- **WHEN** the default branch is `main`, the pull request of a task in `implement` targets `develop`, `develop` holds another task's change and an archived change that `main` lacks, and the work is finished
- **THEN** the transition to `verify` is not refused

#### Scenario: Leaving wrap-up

- **WHEN** the default branch is `main`, the pull request of a task in `wrap-up` targets `develop`, `develop` holds an archived change that `main` lacks, and the other guards hold
- **THEN** the guard reads the task's own change alone, and the transition is not refused

#### Scenario: Stage prerequisites

- **WHEN** the same branches are read for a task in `verify`
- **THEN** the prerequisites find the one change the branch adds compared with `develop`

#### Scenario: Merge question

- **WHEN** the same branches are read for a task in `ready-to-merge` whose merge guards hold
- **THEN** the merge question is asked and names the task's change

#### Scenario: Published diff

- **WHEN** publish mode runs for a pull request into `develop`, which holds files `main` lacks
- **THEN** the final diff holds only what the branch changed since it left `develop`

#### Scenario: Commits of a logbook entry

- **WHEN** log mode runs for a pull request into `develop`, and the branch merged commits of `develop` made since the attempt started
- **THEN** the header names the branch's own commits and none of those of `develop`

#### Scenario: Diff size of the advice

- **WHEN** the advice is made for `verify`, and the branch changes 40 lines since it left `develop`, its pull request's base
- **THEN** the judgement is given 40 lines, whatever `develop` and the default branch differ in

### Requirement: An unreadable base branch is never guessed

When the open pull request or, for a branch without one, the default branch cannot be read, the check SHALL report the failed read, as unreadable where the check tells unreadable from failed, and SHALL NOT compare with another branch instead. The advice SHALL give its diff size as unknown, and the launch SHALL go on.

#### Scenario: Transition while GitHub cannot be read

- **WHEN** looking up the pull request fails as a task in `implement` is moved to `verify`
- **THEN** the transition is refused, the reason names the failed read, and nothing is written

#### Scenario: Stage prerequisites while GitHub cannot be read

- **WHEN** looking up the pull request fails while the prerequisites of a task in `proposal` or `ready-to-merge` are read
- **THEN** they fail as unreadable, and the default branch is not used

#### Scenario: Log mode while the base cannot be read

- **WHEN** log mode finds the pull request and then cannot read the branch it targets
- **THEN** no entry is published, and the reason names the failed read

#### Scenario: Advice while GitHub cannot be read

- **WHEN** looking up the pull request fails while the advice of a `verify` launch is made
- **THEN** the diff size is given as unknown, with the error recorded, and the session is launched

### Requirement: The base branch is fetched before the comparison

The base branch SHALL be fetched from `origin` before anything is compared with it, so a copy that is missing or old locally does not change the outcome. A fetch that fails SHALL be reported as a failed read of the base branch is, and the local copy SHALL NOT be used instead.

#### Scenario: Base missing locally

- **WHEN** the pull request targets `develop` and the local repository has no `origin/develop`
- **THEN** it is fetched, and the comparison is made with it

#### Scenario: Base outdated locally

- **WHEN** the branch was updated with commits that `develop` has on GitHub and the local `origin/develop` lacks
- **THEN** `develop` is fetched first, and those commits do not count as the branch's

#### Scenario: Fetch fails

- **WHEN** `develop` cannot be fetched while the prerequisites of a stage are read
- **THEN** they fail as unreadable, naming the fetch
