# Spec Delta

## ADDED Requirements

### Requirement: Detail lines about the Beads pull

After its other detail lines, an iteration SHALL record one line when the Beads pull starts to fail, with the reason, and one when it no longer fails, none in between. When a conflict is unresolved, the line SHALL say that it lasts until a person resolves it; a conflict that follows another failure SHALL be told once more. An iteration without a `beads-pull` step SHALL record no such line and change nothing about the next one.

#### Scenario: Three failures in a row

- **WHEN** the Beads pull fails in three iterations in a row because the remote cannot be reached, and works in the fourth
- **THEN** the first records a detail line that starts with `⚠ Beads: the pull failed:`, the second and the third none about it, and the fourth one that starts with `✔ Beads:`

#### Scenario: Conflict

- **WHEN** the Beads pull leaves an unresolved conflict in one iteration, and the next one finds it still unresolved
- **THEN** the first records a detail line that starts with `⚠ Beads: a conflict is unresolved:` and says that no Beads task is launched until a person resolves it, and the second records none about it

#### Scenario: Conflict after a failed pull

- **WHEN** the Beads pull fails in one iteration because the remote cannot be reached, and leaves an unresolved conflict in the next two
- **THEN** the first and the second record one `⚠ Beads:` line each, and the third none

#### Scenario: Conflict after a check that cannot run

- **WHEN** the Beads pull works but the check for conflicts cannot run in one iteration, and the next one finds an unresolved conflict
- **THEN** the first records a detail line that starts with `⚠ Beads: the pull failed:`, and the second one that starts with `⚠ Beads: a conflict is unresolved:`

#### Scenario: Iteration that does not reach the pull

- **WHEN** the Beads pull fails in one iteration, the next waits at `quota-gate`, and the pull fails again in the one after
- **THEN** only the first records a detail line about the pull

#### Scenario: New loop while the pull still fails

- **WHEN** the loop is stopped and started again while the Beads pull still fails
- **THEN** the first iteration of the new loop that reaches the pull records its `⚠` line again

## MODIFIED Requirements

### Requirement: Detail lines

After its summary line, an iteration SHALL record one detail line, indented by two spaces, for each of: an attempt it finalised, with the task, the stage it completed and the stage label the task now carries, or `closed`; an attempt it newly retained, with the reason; the tasks it newly marked `triage-me`, as a count and at most five names; each stuck task notice; the no-loop line; what "Detail lines about a host" and "Detail lines about the Beads pull" name.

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

### Requirement: Step lines in the notices

In the first iteration of the loop's process, the loop SHALL record a step line `<time> ⋯ <step>` in its notices as each step that runs starts, in step order. Later iterations of the same process SHALL record no step line in the notices. A restarted loop is a new process, so its first iteration records step lines again.

#### Scenario: First iteration that launches

- **WHEN** the first iteration of a loop with Beads not enabled runs every step and launches a session
- **THEN** after the start line its notices hold, in order, the step lines of `reconcile`, `capacity`, `quota-gate`, `select`, `launch` and `label-triage`, then the summary line

#### Scenario: Only the steps that run

- **WHEN** the first iteration of a loop waits at `quota-gate`
- **THEN** its notices hold the step lines of `reconcile`, `capacity` and `quota-gate` and no other step line

#### Scenario: Later iteration

- **WHEN** the second iteration of the same loop process runs
- **THEN** its notices gain its summary and detail lines and no step line

#### Scenario: After a restart

- **WHEN** `/autonomous:loop-restart` starts the loop again
- **THEN** the new loop's notices start with its start line, followed by the step lines of its first iteration

#### Scenario: First iteration finds the run lock held

- **WHEN** the first iteration of a loop finds the run lock held by another process until its wait runs out, so no step runs
- **THEN** its notices hold the start line, its waiting line and its summary line and no step line, and the second iteration records no step line

#### Scenario: First iteration with nothing to launch

- **WHEN** the first iteration of a loop with Beads not enabled waits at `select`
- **THEN** its notices hold the step lines of `reconcile`, `capacity`, `quota-gate`, `select` and `label-triage`, in that order, and none of `launch`

#### Scenario: First iteration with hosts listed

- **WHEN** the first iteration of a loop with hosts listed launches a session
- **THEN** its notices hold the step line of `dispatch` between those of `select` and `launch`

#### Scenario: First iteration with Beads enabled

- **WHEN** the first iteration of a loop with Beads enabled launches a session
- **THEN** its notices hold the step line of `beads-pull` between those of `quota-gate` and `select`

### Requirement: Notice symbols

Each line SHALL start, after its time when it has one, with the symbol of its kind: `▶` a launch, `⏸` nothing to launch, `✖` not evaluable, `✔` an attempt finalised or a Beads pull working again, `⚠` something that needs the person, `■` the loop stopped, `↻` an update check the person need not act on, `⏭` the tasks that carry `no-loop`, `⌂` the host inventory, a host in it, one that stops answering or answers again. A stage named in a launch SHALL be preceded by the emoji that stage declares.

#### Scenario: One symbol per kind

- **WHEN** an iteration retains an attempt and tells a stuck task
- **THEN** both detail lines start with `⚠`

#### Scenario: Update lines

- **WHEN** an update check records a restart line, and a later one fails
- **THEN** the restart line starts with `↻` after its time, and the failure's detail line starts with `⚠`

#### Scenario: No-loop line

- **WHEN** the first iteration of a loop names the tasks that carry `no-loop`
- **THEN** its detail line starts with `⏭`

#### Scenario: Inventory lines

- **WHEN** an inventory finds one host in and one out
- **THEN** its line and the in host's detail line start with `⌂`, and the out host's detail line starts with `⚠`

#### Scenario: Host that stops answering and answers again

- **WHEN** a host with open dispatched attempts stops answering in one iteration and answers again in a later one
- **THEN** both detail lines start with `⌂`

#### Scenario: Beads pull that fails and then works

- **WHEN** the Beads pull fails in one iteration and works in the next
- **THEN** the first one's detail line starts with `⚠` and the second one's with `✔`

### Requirement: No-loop tasks are named once per loop

The first iteration of a loop whose select step read the tasks of every enabled source SHALL record the no-loop line after its other detail lines: `⏭ no-loop <n>: <names>`, naming the open tasks of every scope that carry `no-loop`, the first five in the order of the report and `…` after them when there are more. No later iteration of that loop SHALL record it, and a new loop SHALL record it again. With no such task, no line SHALL be recorded.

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

#### Scenario: Beads left out of the first iteration

- **WHEN** the Beads pull fails in the first iteration and works in the second, and `linear:DOT-142` and `beads:X-3` carry `no-loop`
- **THEN** the first iteration records no no-loop line, and the second records `⏭ no-loop 2:` with both tasks
