# Spec Delta

## ADDED Requirements

### Requirement: Reconcile failure lines

The detail line of an attempt `reconcile` failed on SHALL be `⚠ reconcile failed <attempt>: <error>`. Every iteration in which `reconcile` fails on the attempt SHALL record it, whether or not an earlier one did. The failure SHALL produce no stuck task notice and SHALL NOT be counted in `need you`.

#### Scenario: Start keeps failing

- **WHEN** starting the session of `beads:X-12:grill-me:1` fails in two iterations in a row while that session is open
- **THEN** each of the two records a detail line that starts with `⚠ reconcile failed beads:X-12:grill-me:1:` and gives the error

#### Scenario: Another task is launched

- **WHEN** `reconcile` fails on `beads:X-12:grill-me:1` and the same iteration launches `linear:DOT-98` for `proposal`
- **THEN** the summary line carries `▶ launched 📝 proposal linear:DOT-98` and no `need you` count for `beads:X-12`, and a detail line names `beads:X-12:grill-me:1` and its error

## MODIFIED Requirements

### Requirement: Detail lines

After its summary line, an iteration SHALL record one detail line, indented by two spaces, for each of: an attempt it finalised, with the task, the stage completed and the stage label the task now carries, or `closed`; an attempt it newly retained, with the reason; each `reconcile` failure; the tasks newly marked `triage-me`, as a count and at most five names; each stuck task notice; the no-loop line. A session waiting for the person and a task already carrying `triage-me` SHALL produce no line.

#### Scenario: Stage completed

- **WHEN** an iteration finalises `linear:DOT-98:grill-me:1` and the task now carries `proposal`
- **THEN** a detail line says `✔ linear:DOT-98 grill-me → proposal`

#### Scenario: Created attempt finalised

- **WHEN** an iteration finalises `linear:DOT-98:grill-me:1` from `created`, because its start failed and its session is gone, and the task now carries `proposal`
- **THEN** a detail line says `✔ linear:DOT-98 grill-me → proposal`

#### Scenario: Attempt retained

- **WHEN** an iteration retains `linear:DOT-77:grill-me:1` because its session exited
- **THEN** a detail line starts with `⚠ retained linear:DOT-77:grill-me:1:` and gives the reason

#### Scenario: Tasks newly marked

- **WHEN** an iteration adds `triage-me` to `linear:DOT-130` and `beads:X-12`
- **THEN** a detail line says `⚠ triage-me +2: linear:DOT-130, beads:X-12`

#### Scenario: Many tasks newly marked

- **WHEN** an iteration adds `triage-me` to eight tasks
- **THEN** the detail line says `⚠ triage-me +8:`, names five of them and ends with `…`

#### Scenario: Stuck task

- **WHEN** an iteration tells `beads:X-12` as stuck for the first time
- **THEN** a detail line says `⚠ stuck beads:X-12:` followed by the reason

#### Scenario: Nothing beyond the summary

- **WHEN** an iteration launches a session and finalises, retains, marks and newly tells nothing, `reconcile` failed on no attempt, and it records no no-loop line
- **THEN** it records its summary line and no detail line

#### Scenario: Session waiting for the person

- **WHEN** an iteration observes a session that needs a person
- **THEN** no detail line is recorded for it
