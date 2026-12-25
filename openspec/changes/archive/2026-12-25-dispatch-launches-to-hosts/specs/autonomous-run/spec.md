# Spec Delta

## MODIFIED Requirements

### Requirement: Ordered steps stop at the first non-advance

The run SHALL execute its steps in a fixed order: `reconcile`, `capacity`, `quota-gate`, `select`, `launch`, `label-triage`. An iteration of a loop with hosts listed SHALL also run `dispatch`, between `select` and `launch`. Each step SHALL produce an outcome of `advance`, `wait` or `not-evaluable`, a list of human-checkable reasons, and step-specific data. The run SHALL stop at the first step whose outcome is not `advance`, except that `label-triage` SHALL still run when that step is `select` or `launch`. In an iteration with hosts listed, it SHALL also still run when that step is `dispatch`. The run outcome SHALL be the outcome of the first step that did not advance, or `advance` when every step advanced.

#### Scenario: Gate does not advance

- **WHEN** `quota-gate` returns `wait`
- **THEN** no later step runs and the run outcome is `wait`

#### Scenario: All steps advance

- **WHEN** every step returns `advance`
- **THEN** the run outcome is `advance`

#### Scenario: Reconcile runs before the gate

- **WHEN** a run starts
- **THEN** `reconcile` runs before `quota-gate`

#### Scenario: Capacity runs before the gate

- **WHEN** a run starts
- **THEN** `capacity` runs after `reconcile` and before `quota-gate`

#### Scenario: Supplied task

- **WHEN** the run is invoked with `--task beads:agentic-task-2x0`
- **THEN** `reconcile`, `capacity`, `quota-gate` and `launch` run, in that order

#### Scenario: Launch before the triage

- **WHEN** a run without `--task` reaches `launch` and `launch` advances
- **THEN** `label-triage` starts only after `launch` has ended

#### Scenario: Nothing to launch

- **WHEN** `select` returns `wait`
- **THEN** `launch` does not run, `label-triage` runs, and the run outcome is `wait` whatever `label-triage` returned

#### Scenario: Selection not evaluable

- **WHEN** `select` returns `not-evaluable`
- **THEN** `launch` does not run, `label-triage` runs, and the run outcome is `not-evaluable`

#### Scenario: Launch does not advance

- **WHEN** `launch` returns `wait` and `label-triage` returns `advance`
- **THEN** the run outcome is `wait` and the report holds the results of both steps

#### Scenario: Triage not evaluable after a launch

- **WHEN** `launch` advances with a session launched and `label-triage` returns `not-evaluable`
- **THEN** the run outcome is `not-evaluable`, the report holds the launch, and the launched session and its attempt stay as `launch` left them

#### Scenario: Questions after the launch

- **WHEN** a run with `--apply` and without `--no-handoff` launches a session and `label-triage` leaves a question for the human
- **THEN** the report carries the launch and a `handoff` with that question

#### Scenario: Iteration with hosts listed

- **WHEN** an iteration of a loop with one host listed runs and every step advances
- **THEN** `dispatch` runs after `select` and before `launch`

#### Scenario: Dispatch does not advance

- **WHEN** an iteration of a loop with hosts listed selects a task and `dispatch` returns `wait`
- **THEN** `launch` does not run, `label-triage` runs, and the run outcome is `wait`
