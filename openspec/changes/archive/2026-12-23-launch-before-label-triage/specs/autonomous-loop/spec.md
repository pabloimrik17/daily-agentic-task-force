# autonomous-loop Delta

## MODIFIED Requirements

### Requirement: An iteration

An iteration SHALL run the steps of a run without a supplied task, in the same order and under the same rules, with the slot limits enforced and with no handoff. It SHALL launch at most one session.

#### Scenario: One launch per iteration

- **WHEN** an iteration finds two free slots and three candidates
- **THEN** it launches one session and the next iteration may launch another

#### Scenario: Question left by triage

- **WHEN** `label-triage` cannot decide the scope of a task during an iteration
- **THEN** the iteration's report lists the group as left for the human and carries no handoff

#### Scenario: Launch before the triage

- **WHEN** an iteration launches a session and 20 tasks lack a label
- **THEN** the session is launched before `label-triage` judges any of them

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

#### Scenario: Triage after a launch

- **WHEN** an iteration launches `beads:X-12` for `proposal` and its `label-triage` step is then not evaluable
- **THEN** its summary line carries `▶ launched 📝 proposal beads:X-12`, and the log holds the outcome of `label-triage`

#### Scenario: Triage after nothing to launch

- **WHEN** an iteration waits at `select` and its `label-triage` step then runs
- **THEN** its summary line names `select` and its first reason, or the full slots, and not `label-triage`

### Requirement: Step lines in the notices

In the first iteration of the loop's process, the loop SHALL record a step line `<time> ⋯ <step>` in its notices as each step that runs starts, in step order. Later iterations of the same process SHALL record no step line in the notices. A restarted loop is a new process, so its first iteration records step lines again.

#### Scenario: First iteration that launches

- **WHEN** the first iteration of a loop runs every step and launches a session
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

- **WHEN** the first iteration of a loop finds the run lock held by another process, so no step runs
- **THEN** its notices hold the start line and its summary line, and the second iteration records no step line

#### Scenario: First iteration with nothing to launch

- **WHEN** the first iteration of a loop waits at `select`
- **THEN** its notices hold the step lines of `reconcile`, `capacity`, `quota-gate`, `select` and `label-triage`, in that order, and none of `launch`
