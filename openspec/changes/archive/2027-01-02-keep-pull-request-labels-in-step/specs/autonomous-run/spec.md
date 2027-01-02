# Spec Delta

## MODIFIED Requirements

### Requirement: Pull-request report

With `--json`, pull-request mode SHALL print one JSON document identified by `schema: "autonomous.pull-request.v1"`. It holds the start time, the outcome, the attempt id, the task, the branch, the pull request's number and URL or null, whether it was opened or reused, whether an empty commit was added, the pull request labels it ends with, and the reasons. Without `--json`, it is a text report of the same information. A configuration that cannot be loaded is reported as in answer mode.

#### Scenario: Pull-request JSON report

- **WHEN** the run is invoked with `--apply --pull-request <attempt-id> --json` for a branch whose pull request is already open
- **THEN** stdout contains exactly one JSON document with `schema` equal to `autonomous.pull-request.v1`, the pull request's URL, and the pull request marked as reused

#### Scenario: Bug label in the report

- **WHEN** pull-request mode opens or reuses the pull request of a bug task that carries `AFK` and `proposal`, with `--json`, and brings it in line
- **THEN** the document lists `AFK`, `proposal`, `by-autonomous` and `bug` as its labels, whether this run added them or the pull request had them

#### Scenario: Labels that could not be read

- **WHEN** the labels of the pull request cannot be read
- **THEN** the document lists no label, and its reasons hold the warning
