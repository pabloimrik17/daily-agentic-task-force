## MODIFIED Requirements

### Requirement: Notice symbols

Each line SHALL start, after its time when it has one, with the symbol of its kind: `▶` a launch, `⏸` nothing to launch, `✖` not evaluable, `✔` an attempt finalised, `⚠` something that needs the person, `■` the loop stopped, `↻` an update check that the person need not act on, `⏭` the tasks that carry `no-loop`. A stage named in a launch SHALL be preceded by the emoji that stage declares. Lines SHALL carry no colour or other terminal control sequence.

#### Scenario: No control sequences

- **WHEN** any notice is recorded
- **THEN** it holds no escape character

#### Scenario: One symbol per kind

- **WHEN** an iteration retains an attempt and tells a stuck task
- **THEN** both detail lines start with `⚠`

#### Scenario: Update lines

- **WHEN** an update check records a restart line, and a later one fails
- **THEN** the restart line starts with `↻` after its time, and the failure's detail line starts with `⚠`

#### Scenario: No-loop line

- **WHEN** the first iteration of a loop names the tasks that carry `no-loop`
- **THEN** its detail line starts with `⏭`

### Requirement: Detail lines

After its summary line, an iteration SHALL record one detail line, indented by two spaces, for each of: an attempt it finalised, with the task, the stage it completed and the stage label the task now carries, or `closed`; an attempt it newly retained, with the reason; the tasks it newly marked `triage-me`, as a count and at most five names; each stuck task notice; the no-loop line. A session that waits for the person and a task that already carried `triage-me` SHALL produce no line.

#### Scenario: Stage completed

- **WHEN** an iteration finalises `linear:DOT-98:grill-me:1` and the task now carries `proposal`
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

- **WHEN** an iteration launches a session and finalises, retains, marks and newly tells nothing, and records no no-loop line
- **THEN** it records its summary line and no detail line

#### Scenario: Session waiting for the person

- **WHEN** an iteration observes a session that needs a person
- **THEN** no detail line is recorded for it

## ADDED Requirements

### Requirement: No-loop tasks are named once per loop

The first iteration of a loop whose select step read the tasks SHALL record the no-loop line after its other detail lines: `⏭ no-loop <n>: <names>`, naming the open tasks of every scope that carry `no-loop`, the first five in the order of the report and `…` after them when there are more. No later iteration of that loop SHALL record it, and a new loop SHALL record it again. With no such task, no line SHALL be recorded.

#### Scenario: First iteration

- **WHEN** the first iteration's selection finds `linear:DOT-142` and `beads:X-3` carrying `no-loop`
- **THEN** a detail line says `⏭ no-loop 2: linear:DOT-142, beads:X-3`

#### Scenario: Later iteration

- **WHEN** the next iteration of the same loop finds the same two tasks carrying `no-loop`
- **THEN** no detail line names them

#### Scenario: First selection in a later iteration

- **WHEN** the first iteration waits at `capacity` and the second iteration's selection finds `linear:DOT-142` carrying `no-loop`
- **THEN** the second iteration records `⏭ no-loop 1: linear:DOT-142`

#### Scenario: Selection not evaluable in the first iteration

- **WHEN** the first iteration's select step cannot read the tasks, and the second iteration's reads them and finds `linear:DOT-142` carrying `no-loop`
- **THEN** the second iteration records `⏭ no-loop 1: linear:DOT-142`

#### Scenario: Other scope

- **WHEN** the machine scope is `personal` and the first iteration's select step finds a `work` task carrying `no-loop`
- **THEN** the no-loop line names it

#### Scenario: Many tasks that carry no-loop

- **WHEN** the first iteration's selection finds eight tasks carrying `no-loop`
- **THEN** the detail line says `⏭ no-loop 8:`, names five of them and ends with `…`

#### Scenario: No task carries no-loop

- **WHEN** the first iteration's selection finds no task carrying `no-loop`
- **THEN** no no-loop line is recorded in that loop

#### Scenario: New loop with no-loop tasks

- **WHEN** the loop is stopped and started again, and `linear:DOT-142` still carries `no-loop`
- **THEN** the first iteration of the new loop whose selection runs names it again

#### Scenario: Not counted as needing the person

- **WHEN** an iteration's selection excludes three tasks as no-loop and finds no stuck task
- **THEN** its summary line carries no `need you` count
