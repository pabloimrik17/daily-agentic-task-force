## ADDED Requirements

### Requirement: Return mode

`--return <attempt-id>` SHALL apply the return to the grill to the task of a `proposal` attempt: add `grill-me`, read it back, remove `proposal`, read the task back, and record the return as the attempt's transition. It SHALL change no autonomy label, emit no handoff whatever the autonomy, run no step, and exit 0 when the task carries `grill-me` and no `proposal`, 3 otherwise. It SHALL require `--apply` and MAY be combined with `--json` only.

#### Scenario: AFK task returned

- **WHEN** the run is invoked with `--apply --return linear:DOT-121:proposal:1`, DOT-121 carries `personal`, `AFK` and `proposal`, and the attempt's persistence receipt exists
- **THEN** DOT-121 carries `personal`, `AFK` and `grill-me`, the report says the task was returned to the grill and carries no handoff, and the process exits with code 0

#### Scenario: HITL task returned

- **WHEN** the same is run for a task carrying `HITL`
- **THEN** the task is returned the same way, and the report carries no handoff

#### Scenario: Second run after a cut-short return

- **WHEN** an earlier return added `grill-me` and failed to remove `proposal`, and return mode runs again for the same attempt
- **THEN** `proposal` is removed, the task carries `grill-me` only as its stage label, and the process exits with code 0

#### Scenario: Return with another mode

- **WHEN** the run is invoked with `--apply --return linear:DOT-121:proposal:1 --transition linear:DOT-121`
- **THEN** the run prints a usage message and exits with code 1

### Requirement: Return preconditions

Return mode SHALL write nothing and exit 3, with the reason, when the attempt is unknown or not open, when its stage is not `proposal`, when its task is closed or carries neither `proposal` nor `grill-me` as its stage label, or when the attempt's directory holds no persistence receipt, so the reason for the return is on the task before the task moves.

#### Scenario: Not a proposal attempt

- **WHEN** the run is invoked with `--apply --return linear:DOT-121:implement:1`
- **THEN** nothing is written, the reason names the attempt's stage, and the process exits with code 3

#### Scenario: Task already moved on

- **WHEN** the task of the attempt carries `implement`
- **THEN** nothing is written, the reason names `implement`, and the process exits with code 3

#### Scenario: No persistence receipt

- **WHEN** the attempt's directory holds no persistence receipt
- **THEN** nothing is written, the reason says to run persist mode first, and the process exits with code 3

### Requirement: Close mode

`--close <attempt-id> --as <done|cancelled> --reason <text>`, with `--link <ref>`, SHALL close the task of a `grill-me` attempt. It SHALL post a comment whose first line is `autonomous · grill-me · <attempt-id> · closed as <done|cancelled>`, followed by a blank line, the reason and the link, then close the task, read both back, and exit 0 when the comment is found and the task reads as closed, and 3 otherwise.

#### Scenario: Closed as done

- **WHEN** the run is invoked with `--apply --close beads:agentic-task-x1:grill-me:1 --as done --reason "Done in the release flow" --link https://github.com/o/r/pull/7`
- **THEN** the task has a comment whose first line is `autonomous · grill-me · beads:agentic-task-x1:grill-me:1 · closed as done` and that links the pull request, the task reads as closed, and the process exits with code 0

#### Scenario: Cancelled

- **WHEN** close mode runs with `--as cancelled --reason "The loop no longer uses this flag"` and no `--link`
- **THEN** the task is closed by cancellation, its comment holds the reason, and the process exits with code 0

#### Scenario: Close fails

- **WHEN** posting the comment succeeds and closing the task fails
- **THEN** the process exits with code 3, naming the command that failed, and a second run posts no second comment

### Requirement: Close preconditions

Close mode SHALL write nothing and exit 3 when the attempt is unknown or not open, its stage is not `grill-me`, its task does not carry `grill-me`, or it already has a close comment with the other outcome. Without `--apply`, `--as` or `--reason`, with `--as done` and no `--link`, or with a flag other than `--json`, it SHALL be a usage error. It SHALL post no comment twice and close no task twice.

#### Scenario: Proposal attempt

- **WHEN** the run is invoked with `--apply --close linear:DOT-121:proposal:1 --as cancelled --reason "x"`
- **THEN** nothing is written, the reason says that only a grill closes a task, and the process exits with code 3

#### Scenario: Done without a link

- **WHEN** the run is invoked with `--apply --close linear:DOT-121:grill-me:1 --as done --reason "x"`
- **THEN** the run prints a usage message naming `--link` and exits with code 1

#### Scenario: Run twice

- **WHEN** close mode already closed the task and posted its comment, and runs again for the same attempt
- **THEN** nothing is written and the process exits with code 0

#### Scenario: Other outcome already recorded

- **WHEN** close mode runs with `--as cancelled` for an attempt whose task already has its `closed as done` comment
- **THEN** nothing is written, the reason names the recorded outcome, and the process exits with code 3

### Requirement: Return and close reports

With `--json`, return mode SHALL print one JSON document with `schema: "autonomous.return.v1"` and close mode one with `schema: "autonomous.close.v1"`. Each holds the start time, the outcome, the attempt id, the task (source, id, title, labels; null when unreadable) and the reasons; close mode's also holds how it closed the task and the comment. Without `--json`, each prints the same as text. A configuration that cannot be loaded is reported as in answer mode.

#### Scenario: Return report

- **WHEN** the run is invoked with `--apply --return linear:DOT-121:proposal:1 --json` and the return is applied
- **THEN** stdout is one JSON document with `schema` `autonomous.return.v1`, the outcome, the attempt id and the task's labels after the return

#### Scenario: Close report

- **WHEN** the run is invoked with `--apply --close linear:DOT-121:grill-me:1 --as cancelled --reason "x" --json` and the task is closed
- **THEN** stdout is one JSON document with `schema` `autonomous.close.v1`, the outcome, `cancelled` and the comment

### Requirement: Closing as done or by cancellation in each tracker

Closing as done SHALL be the close the merge uses. Closing by cancellation SHALL move a Linear issue to its team's state of type canceled, close a GitHub issue with the reason `not planned`, and close a Beads task with `bd close` and the reason. A Linear team with no state of type canceled SHALL make close mode exit 3, naming the team, with nothing closed.

#### Scenario: Linear cancellation

- **WHEN** close mode cancels Linear `DOT-121` and the DOT team has the state `Canceled` of type canceled
- **THEN** DOT-121 is in `Canceled` and the process exits with code 0

#### Scenario: GitHub cancellation

- **WHEN** close mode cancels a GitHub issue
- **THEN** the issue is closed with the reason `not planned`

#### Scenario: Beads cancellation

- **WHEN** close mode cancels a Beads task with the reason "Covered by agentic-task-x2"
- **THEN** the task is closed and its close reason is that text

#### Scenario: No canceled state

- **WHEN** the Linear team of the task has no state of type canceled
- **THEN** nothing is closed, the reason names the team, and the process exits with code 3
