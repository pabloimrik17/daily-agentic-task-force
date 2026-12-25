## MODIFIED Requirements

### Requirement: Stopping leaves the launched sessions

`--stop-loop` SHALL NOT stop, discard or change any session or attempt. An attempt that was open when the loop stopped SHALL stay open and keep its slot, when it occupies one.

#### Scenario: Open attempts

- **WHEN** `--stop-loop` stops a loop that has two open attempts
- **THEN** both sessions keep running, both attempts stay open, and the next run or loop brings them up to date

### Requirement: Iteration summary line

Every iteration SHALL record exactly one summary line, whatever its outcome, in the form `<time> <symbol> <what happened> · next <time>`. What happened SHALL be the launch, naming the stage and the task; or that slots are full, as the requirement "Full slots in the summary line" says; or that nothing was launched, naming the step that waited and its first reason; or that the iteration was not evaluable, naming the step and its first reason. The loop SHALL record nothing between iterations.

#### Scenario: Launch

- **WHEN** an iteration that ends at 10:40 launches `beads:X-12` for `proposal` and the interval is 10 minutes
- **THEN** its summary line is `10:40 ▶ launched 📝 proposal beads:X-12 · next 10:50`, with the emoji the `proposal` stage declares

#### Scenario: Slots full

- **WHEN** an iteration waits at `capacity` because every slot kind is full
- **THEN** its summary line carries `⏸ nothing to launch: capacity:` and that step's first reason

#### Scenario: Not evaluable

- **WHEN** an iteration finds the run lock held by another process
- **THEN** its summary line carries `✖ not evaluable:` and the reason

#### Scenario: Between iterations

- **WHEN** the loop waits out its interval
- **THEN** no line is recorded

## ADDED Requirements

### Requirement: Full slots in the summary line

When an iteration's `select` waits and has excluded at least one task as no free slot, what happened in its summary line SHALL be `⏸ nothing to launch: slots full:`, then each full kind as `<kind> <occupied>/<limit>`, in the order grill, work, merge, separated by commas, then `· <n> wait for a slot`, where `<n>` counts the tasks excluded as no free slot. A `select` that waits with no task excluded as no free slot SHALL keep the line of a step that waited.

#### Scenario: Work and grill slots full

- **WHEN** an iteration that ends at 10:40 finds 1 of 1 grill slots, 2 of 2 work slots and 0 of 2 merge slots occupied, its `select` waits having excluded 242 tasks as no free slot and 368 as classification, no stuck task is of the machine scope, and the interval is 10 minutes
- **THEN** its summary line is `10:40 ⏸ nothing to launch: slots full: grill 1/1, work 2/2 · 242 wait for a slot · next 10:50`

#### Scenario: Stuck tasks as well

- **WHEN** the same iteration's selection also excluded 3 stuck tasks of the machine scope
- **THEN** its summary line is `10:40 ⏸ nothing to launch: slots full: grill 1/1, work 2/2 · 242 wait for a slot · 3 need you · next 10:50`

#### Scenario: No task held back by a slot

- **WHEN** an iteration's `select` waits having excluded 368 tasks as classification and none as no free slot
- **THEN** its summary line carries `⏸ nothing to launch: select: 368 classification`
