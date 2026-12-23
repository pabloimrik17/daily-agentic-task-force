# Spec Delta

## ADDED Requirements

### Requirement: Bulk reads of task details

The `select` step SHALL read the children of its Beads tasks, open and closed, with one listing of every Beads task, and the details of its Linear tasks with `linear issue view` for up to 40 issues per call. It SHALL make no call per Beads or Linear task, and no call for a source with no task to detail. Only the tasks that no check on the listing alone excludes SHALL be read. GitHub MAY be read with one call per task.

#### Scenario: Beads tasks

- **WHEN** 150 Beads tasks pass the checks that need only the listing
- **THEN** the step reads their children with one `bd list` call that includes closed tasks, and with no `bd list --parent` call

#### Scenario: Linear batches

- **WHEN** 86 Linear issues pass the checks that need only the listing
- **THEN** the step calls `linear issue view` three times, with 40, 40 and 6 issues

#### Scenario: Batch of one issue

- **WHEN** 41 Linear issues pass those checks, so the second call names one issue
- **THEN** that issue's details are read as those of the other 40

#### Scenario: Nothing to detail

- **WHEN** every Linear issue is excluded by its listing alone
- **THEN** the step makes no `linear issue view` call

#### Scenario: No-loop task merged by hand

- **WHEN** a Linear issue in `ready-to-merge` carries `no-loop` and the step must look whether its pull request was merged
- **THEN** its details come from the same batches, with no call of its own

### Requirement: A failed bulk read

A bulk read SHALL be complete or failed. When the call fails, or its answer lacks a task it was asked for, the step SHALL be `not-evaluable` with a reason naming the source and the command, SHALL NOT retry it, and SHALL have finished no task merged by hand in that run.

#### Scenario: One issue gone

- **WHEN** one of the 40 issues of a batch was deleted after the listing, so `linear issue view` fails
- **THEN** the step is `not-evaluable`, and the reason names Linear, `linear issue view` and the issue that the CLI reports

#### Scenario: Issue missing from the answer

- **WHEN** `linear issue view` succeeds with 39 of the 40 issues asked for
- **THEN** the step is `not-evaluable`, and the reason names the missing issue

#### Scenario: Failure before the merges by hand

- **WHEN** a run with `--apply` lists a task in `ready-to-merge` whose pull request was merged by hand, and a bulk read fails
- **THEN** the step is `not-evaluable` and that task is unchanged
