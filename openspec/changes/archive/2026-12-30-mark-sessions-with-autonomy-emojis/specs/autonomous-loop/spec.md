# Spec Delta

## MODIFIED Requirements

### Requirement: Iteration summary line

Every iteration SHALL record exactly one summary line, whatever its outcome, unless a stop ended its wait for the run lock, in the form `<time> <symbol> <what happened> · next <time>`. The loop SHALL record nothing between iterations.

#### Scenario: Launch

- **WHEN** an iteration that ends at 10:40 launches `beads:X-12`, which carries `AFK`, for `proposal` and the interval is 10 minutes
- **THEN** its summary line is `10:40 ▶ launched 🌴📝 proposal beads:X-12 · next 10:50`, with the emoji the `proposal` stage declares

#### Scenario: Between iterations

- **WHEN** the loop waits out its interval
- **THEN** no line is recorded

### Requirement: What the summary line says happened

What happened, in an iteration's summary line, SHALL be the launch, naming the stage and the task, and the host when it is another one, with the task's autonomy emoji right before the stage's and no 🦾 or 📡 mark; or that slots are full, as the requirement "Full slots in the summary line" says; or that nothing was launched, naming the step that waited and its first reason; or that the iteration was not evaluable, naming the step and its first reason.

#### Scenario: Slots full

- **WHEN** an iteration waits at `capacity` because every slot kind is full
- **THEN** its summary line carries `⏸ nothing to launch: capacity:` and that step's first reason

#### Scenario: Not evaluable

- **WHEN** an iteration finds the run lock still held by another process once its wait has run out
- **THEN** its summary line carries `✖ not evaluable:` and the reason

#### Scenario: Triage after a launch

- **WHEN** an iteration launches `beads:X-12`, which carries `AFK`, for `proposal` and its `label-triage` step is then not evaluable
- **THEN** its summary line carries `▶ launched 🌴📝 proposal beads:X-12`, and the log holds the outcome of `label-triage`

#### Scenario: Triage after nothing to launch

- **WHEN** an iteration waits at `select` and its `label-triage` step then runs
- **THEN** its summary line names `select` and its first reason, or the full slots, and not `label-triage`

#### Scenario: Launch on another host

- **WHEN** an iteration that ends at 10:40 launches `linear:DOT-9`, which carries `HITL`, for `implement` on `studio` and the interval is 10 minutes
- **THEN** its summary line is `10:40 ▶ launched`, 🙋 and the emoji the `implement` stage declares, `implement linear:DOT-9 on studio · next 10:50`

#### Scenario: Launch of a task with no autonomy label

- **WHEN** an iteration launches `beads:X-12`, which has no autonomy label, for `grill-me`
- **THEN** its summary line carries `▶ launched ❔🔥 grill-me beads:X-12`
