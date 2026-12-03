# Spec Delta

## MODIFIED Requirements

### Requirement: A task asked later waits

A task in `ready-to-merge` whose latest ready-to-merge attempt on this machine recorded the answer `later` SHALL be excluded from selection as **asked later** until `merge.askAgainIterations` times the loop's interval has passed since that answer. The exclusion SHALL apply after the repository exclusions and before no free slot, SHALL NOT make the task stuck, and SHALL NOT apply to a task supplied with `--task`, except in a task loop. The report SHALL give the time the wait ends.

#### Scenario: Within the wait

- **WHEN** the answer `later` was recorded 30 minutes ago, the interval is 10 minutes and `merge.askAgainIterations` is 10
- **THEN** the task is excluded as asked later, and the report gives the time 70 minutes from now

#### Scenario: Wait over

- **WHEN** the answer `later` was recorded 100 minutes ago under the same settings
- **THEN** the task is a candidate

#### Scenario: Supplied task

- **WHEN** the same task is supplied with `--task` within the wait
- **THEN** it is launched

#### Scenario: Interval changed

- **WHEN** the interval is set to 5 minutes and the answer was recorded 50 minutes ago
- **THEN** the task is a candidate

#### Scenario: Task loop within the wait

- **WHEN** the task loop of the same task runs an iteration 30 minutes after the answer, with an interval of 10 minutes and `merge.askAgainIterations` of 10
- **THEN** its `launch` waits with the task asked later, and the task loop keeps iterating

### Requirement: A pull request merged by hand finishes the task

In the `select` step, and in an iteration of a task loop, a task in `ready-to-merge` whose latest attempt's branch has a merged pull request SHALL be excluded as **merged**. With `--apply` the step SHALL remove `ready-to-merge` from it, close it in its tracker and remove its workspace as after a merge; without `--apply` it SHALL only report it. It SHALL launch no session for it. A failure SHALL be reported with its reason and tried again by the next run.

#### Scenario: Merged by hand

- **WHEN** a run with `--apply` finds a task in `ready-to-merge` whose pull request a person merged
- **THEN** the task is closed and carries no `ready-to-merge`, the report lists it as merged, and no session is launched for it

#### Scenario: Dry run

- **WHEN** the same run is invoked without `--apply`
- **THEN** the report lists the task as merged and nothing is written

#### Scenario: Merged during the wait

- **WHEN** the task was asked later and its pull request is merged by hand within the wait
- **THEN** it is excluded as merged, not as asked later

#### Scenario: No attempt record

- **WHEN** this machine holds no attempt record of the task
- **THEN** its pull request is not looked for by this rule

#### Scenario: Merged by hand while a task loop follows it

- **WHEN** an iteration of the task loop of a task in `ready-to-merge` runs with `--apply` after a person merged its pull request
- **THEN** the task is closed and carries no `ready-to-merge`, no session is launched, and the task loop ends
