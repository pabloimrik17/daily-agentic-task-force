# Spec Delta

## ADDED Requirements

### Requirement: Scope counts in the summary line

When the iteration's selection excluded tasks as scope not accepted on this machine, the summary line SHALL carry `· <n> scope not accepted`, and when it set candidates aside as lower scope tier, `· <n> lower scope tier`, in that order, before `need you`. A count of 0 SHALL be left out. These counts SHALL NOT raise a `⚠` notice or a detail line, and SHALL NOT count among the tasks that need the person.

#### Scenario: Work tasks on a personal machine

- **WHEN** an iteration on a `personal` machine launches a session and its selection excluded 12 tasks as scope not accepted on this machine
- **THEN** the summary line carries `· 12 scope not accepted` and no detail line names them

#### Scenario: Personal task behind a work task

- **WHEN** an iteration on a `work` machine launches a `work` task and its selection set 2 candidates aside as lower scope tier
- **THEN** the summary line carries `· 2 lower scope tier`

#### Scenario: Nothing excluded for scope

- **WHEN** an iteration's selection excluded no task for its scope and set none aside as lower scope tier
- **THEN** the summary line carries neither count

## MODIFIED Requirements

### Requirement: Stuck task notices

An iteration SHALL record, as detail lines, one notice per stuck task of an accepted scope that the loop has not yet told with that reason, as `⚠ stuck <source>:<id>: <reason>`. When more than five are new in one iteration, it SHALL record the first five and one more line with the count of the rest and where the full list is. A stuck task of a scope the machine does not accept SHALL NOT produce a notice. A `work` machine accepts `work` and `personal`, a `personal` machine only `personal`.

#### Scenario: First time

- **WHEN** an iteration excludes `beads:X-12`, of an accepted scope, as repository
- **THEN** one detail line says `⚠ stuck beads:X-12:` followed by the reason

#### Scenario: Same task and reason in the next iteration

- **WHEN** the next iteration excludes `beads:X-12` for the same reason
- **THEN** no detail line is recorded for it

#### Scenario: Reason changed

- **WHEN** `beads:X-12` gains a repository label and is then excluded as repository prerequisites
- **THEN** one detail line names it with the new reason

#### Scenario: Many stuck tasks

- **WHEN** the first iteration finds 56 stuck tasks of an accepted scope
- **THEN** five detail lines name one task each, and one says that 51 more are stuck and names the iteration log

#### Scenario: Personal task on a work machine

- **WHEN** the machine scope is `work` and a `personal` task is excluded as repository
- **THEN** one detail line names it

#### Scenario: Other scope

- **WHEN** the machine scope is `personal` and a `work` task is excluded as repository
- **THEN** no detail line is recorded for it, and the iteration's report still lists it as stuck

#### Scenario: Scope changed

- **WHEN** the machine scope is `personal` and `beads:X-12`, a `work` task excluded as repository, gains `personal` with the same reason
- **THEN** one detail line names it

#### Scenario: New loop

- **WHEN** the loop is stopped and started again, and `beads:X-12` is still stuck for the same reason
- **THEN** the first iteration of the new loop records its detail line again

### Requirement: Order of the stuck task notices

The stuck task notices of an iteration SHALL be ordered before the first five are taken: tasks stuck for a retained attempt, for prerequisites or for unreadable prerequisites, then for repository prerequisites, then for repository. Inside each group the order SHALL be the order of the report.

#### Scenario: Most actionable first

- **WHEN** an iteration finds, new and of an accepted scope, six tasks stuck as repository and then one stuck as prerequisites
- **THEN** the first notice names the task stuck as prerequisites, four name tasks stuck as repository, and one says that 2 more are stuck

### Requirement: Unreadable prerequisites are remembered

When an iteration's selection is `not-evaluable` and names a task whose prerequisites could not be read, the loop SHALL remember that task and reason for the rest of the loop and SHALL record no notice for it. A new loop SHALL start with nothing remembered.

#### Scenario: Remembered without a notice

- **WHEN** an iteration's selection is `not-evaluable` because the prerequisites of `linear:DOT-1` cannot be read
- **THEN** no notice is recorded for it, and the next iteration's selection is given that the task was named

#### Scenario: Told when set aside

- **WHEN** the next iteration excludes `linear:DOT-1` as unreadable prerequisites and the task is of an accepted scope
- **THEN** one notice says `stuck linear:DOT-1:` followed by the read error

### Requirement: Stuck count in the summary line

When the iteration's selection found stuck tasks of an accepted scope, the summary line SHALL carry `· <n> need you` before the next iteration's time, counting all of them, told or not. With none, or when selection did not run, it SHALL carry no count.

#### Scenario: Three stuck tasks already told

- **WHEN** an iteration launches a session and its selection excluded three stuck tasks of an accepted scope, all told by an earlier iteration
- **THEN** the summary line carries `· 3 need you` and no detail line names them

#### Scenario: Both scopes on a work machine

- **WHEN** an iteration on a `work` machine excluded two stuck `work` tasks and one stuck `personal` task
- **THEN** the summary line carries `· 3 need you`

#### Scenario: Selection did not run

- **WHEN** an iteration waits at the quota gate
- **THEN** the summary line carries no count

### Requirement: Full slots in the summary line

When an iteration's `select` waits and has excluded at least one task as no free slot, what happened in its summary line SHALL be `⏸ nothing to launch: slots full:`, then each full kind as `<kind> <occupied>/<limit>`, in the order grill, work, merge, separated by commas, then `· <n> wait for a slot`, where `<n>` counts the tasks excluded as no free slot. A `select` that waits with no task excluded as no free slot SHALL keep the line of a step that waited.

#### Scenario: Work and grill slots full

- **WHEN** an iteration that ends at 10:40 finds 1 of 1 grill slots, 2 of 2 work slots and 0 of 2 merge slots occupied, its `select` waits having excluded 242 tasks as no free slot and 368 as classification, no stuck task is of an accepted scope, and the interval is 10 minutes
- **THEN** its summary line is `10:40 ⏸ nothing to launch: slots full: grill 1/1, work 2/2 · 242 wait for a slot · next 10:50`

#### Scenario: Stuck tasks as well

- **WHEN** the same iteration's selection also excluded 3 stuck tasks of an accepted scope
- **THEN** its summary line is `10:40 ⏸ nothing to launch: slots full: grill 1/1, work 2/2 · 242 wait for a slot · 3 need you · next 10:50`

#### Scenario: No task held back by a slot

- **WHEN** an iteration's `select` waits having excluded 368 tasks as classification and none as no free slot
- **THEN** its summary line carries `⏸ nothing to launch: select: 368 classification`
