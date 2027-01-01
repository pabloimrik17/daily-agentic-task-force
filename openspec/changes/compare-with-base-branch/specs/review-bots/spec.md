# Spec Delta

## MODIFIED Requirements

### Requirement: Checks, requests for changes and conflicts in the report of a wrap-up

The report of a wrap-up round SHALL also hold: one finding of the reviewer `ci` per failed check of the head commit, as an external review's report does; each review bot's review in the state `CHANGES_REQUESTED`, with its body as quoted material; and the pull request's merge state when it conflicts with the base branch or is behind it.

#### Scenario: Failed check after the archive push

- **WHEN** the check `main` failed on the head commit, which holds the archive of the change
- **THEN** the report holds one finding of the reviewer `ci` naming `main`

#### Scenario: Conflict with the default branch

- **WHEN** GitHub reports the merge state `DIRTY`
- **THEN** the report says the pull request conflicts with the base branch

#### Scenario: Request for changes

- **WHEN** CodeRabbit's review on the head commit is `CHANGES_REQUESTED`
- **THEN** the report lists it with CodeRabbit's body as quoted material

### Requirement: A quiet report of wrap-up

A wrap-up report SHALL be quiet when nothing is left open: no finding, no decision to carry out, no decision thread waiting for the person, no unresolved thread of an untrusted author, no standing request for changes of a person, no failed check, and no conflict with the base branch. A review bot's request for changes whose threads are all resolved or accounted for SHALL NOT keep it from being quiet.

#### Scenario: Everything answered

- **WHEN** every thread is resolved or accounted for as answered, every check passed, the merge state is `CLEAN`, and CodeRabbit's review is `CHANGES_REQUESTED`
- **THEN** the report is quiet

#### Scenario: Untrusted thread left

- **WHEN** nothing else is open and one thread of an untrusted author is unresolved
- **THEN** the report is not quiet

#### Scenario: A person's request for changes stands

- **WHEN** nothing else is open and a collaborator's latest review is `CHANGES_REQUESTED`, with all their threads answered
- **THEN** the report is not quiet
