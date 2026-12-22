# Spec Delta

## MODIFIED Requirements

### Requirement: Ordered steps stop at the first non-advance

The run SHALL execute its steps in a fixed order: `reconcile`, `capacity`, `quota-gate`, `label-triage`, `select`, `launch`. An iteration of a loop with hosts listed SHALL also run `dispatch`, between `select` and `launch`. Each step SHALL produce an outcome of `advance`, `wait` or `not-evaluable`, a list of human-checkable reasons, and step-specific data. The run SHALL stop at the first step whose outcome is not `advance`, and the run outcome SHALL be that step's outcome, or `advance` when every step advanced.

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

#### Scenario: Iteration with hosts listed

- **WHEN** an iteration of a loop with one host listed runs and every step advances
- **THEN** `dispatch` runs after `select` and before `launch`
