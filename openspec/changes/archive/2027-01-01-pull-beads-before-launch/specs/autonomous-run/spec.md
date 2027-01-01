# Spec Delta

## ADDED Requirements

### Requirement: The Beads pull step

With `--apply` and the Beads source enabled, a run without `--task`, or whose `--task` names a Beads task, SHALL run the `beads-pull` step once, after `quota-gate`. The step SHALL list the remotes of the Beads database, pull from its remote and check that no conflict is unresolved, and SHALL end before any Beads task is read for selection or launch. No other step SHALL pull. An iteration of the loop or of a task loop SHALL follow the same rule.

#### Scenario: Task taken on another machine

- **WHEN** another machine added `taken` to `beads:X-12` and pushed, the local database still has it as a candidate, and a run with `--apply` starts
- **THEN** the pull brings the label, `select` excludes `beads:X-12` as taken, and no session starts for it

#### Scenario: Task closed on another machine

- **WHEN** the pull of a run with `--apply` brings the only Beads candidate as closed
- **THEN** no session starts for it

#### Scenario: Task marked no-loop on another machine

- **WHEN** the pull of an iteration of the loop brings its only Beads candidate with `no-loop`
- **THEN** `select` excludes it as no-loop and no session starts for it

#### Scenario: Named task taken on another machine

- **WHEN** the run is invoked with `--apply --task beads:X-12` and the pull brings the task with `taken`
- **THEN** `launch` waits, naming the exclusion taken, and no session starts

#### Scenario: Named task marked no-loop on another machine

- **WHEN** the run is invoked with `--apply --task beads:X-12`, the pull brings the task with `no-loop`, and nothing else excludes it
- **THEN** its next stage is launched

#### Scenario: One pull in a run that asks

- **WHEN** a run with `--apply` launches a session and `label-triage` then hands off a question about a Beads task
- **THEN** Beads was pulled exactly once, before `select`

### Requirement: Runs that do not pull Beads

A run without `--apply`, a run whose `--task` names a task of another source, a run with Beads not enabled, and a run that an earlier step stopped SHALL run no `beads-pull` step and no `bd` sync command. When the Beads database has no remote, the step SHALL pull nothing, give no warning and be `advance`.

#### Scenario: Dry run

- **WHEN** the run is invoked without `--apply` and the Beads database has a remote
- **THEN** no `bd` sync command runs and the report has no `beads-pull` step

#### Scenario: Task of another source

- **WHEN** the run is invoked with `--apply --task linear:DOT-120`
- **THEN** no `bd` sync command runs

#### Scenario: Stopped by the quota

- **WHEN** a run with `--apply` waits at `quota-gate`
- **THEN** no `bd` sync command runs

#### Scenario: Database with no remote

- **WHEN** a run with `--apply` starts and the Beads database has no remote
- **THEN** nothing is pulled, no warning appears, and a Beads task can be selected and launched

### Requirement: A failed Beads pull

The pull SHALL count as failed when the remotes cannot be listed, when the pull fails, when a conflict is unresolved after it, or when the check for conflicts cannot be made. The step SHALL give the reason, saying whether it is a conflict, with a check that cannot be made given as one, and SHALL NOT resolve one. Without `--task` it SHALL still be `advance`, and no Beads task SHALL be launched. With `--task` it SHALL be `not-evaluable`, so nothing is launched.

#### Scenario: Other trackers go on

- **WHEN** the pull of a run with `--apply` fails and a Linear task is a candidate
- **THEN** the Linear task is selected and launched, and the run's exit code is 0

#### Scenario: Unresolved conflict

- **WHEN** the pull succeeds but leaves an unresolved conflict
- **THEN** no Beads task is launched, the reason says that a conflict is unresolved, and the database keeps the conflict

#### Scenario: Named task

- **WHEN** the run is invoked with `--apply --task beads:X-12` and the pull fails
- **THEN** nothing is launched, the report gives the reason under `beads-pull`, and the exit code is 3

### Requirement: Time limit of the Beads pull step

The `beads-pull` step SHALL end within 120 seconds, and a pull stopped by its time limit SHALL count as failed.

#### Scenario: Remote that does not answer

- **WHEN** the remote of the Beads database accepts the connection and never answers
- **THEN** the step ends within 120 seconds with the failure as its reason, and the run goes on to `select`

## MODIFIED Requirements

### Requirement: Ordered steps stop at the first non-advance

The run SHALL execute its steps in a fixed order: `reconcile`, `capacity`, `quota-gate`, `select`, `launch`, `label-triage`. It SHALL also run `beads-pull` after `quota-gate` as "The Beads pull step" says and, in an iteration of a loop with hosts listed, `dispatch` between `select` and `launch`. The run SHALL stop at the first step whose outcome is not `advance`, except that `label-triage` SHALL still run when that step is `select`, `dispatch` or `launch`.

#### Scenario: Gate does not advance

- **WHEN** `quota-gate` returns `wait`
- **THEN** no later step runs and the run outcome is `wait`

#### Scenario: Reconcile runs before the gate

- **WHEN** a run starts
- **THEN** `reconcile` runs before `quota-gate`

#### Scenario: Capacity runs before the gate

- **WHEN** a run starts
- **THEN** `capacity` runs after `reconcile` and before `quota-gate`

#### Scenario: Supplied task

- **WHEN** the run is invoked with `--task beads:agentic-task-2x0` and without `--apply`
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

#### Scenario: Questions after the launch

- **WHEN** a run with `--apply` and without `--no-handoff` launches a session and `label-triage` leaves a question for the human
- **THEN** the report carries the launch and a `handoff` with that question

#### Scenario: Iteration with hosts listed

- **WHEN** an iteration of a loop with one host listed runs and every step advances
- **THEN** `dispatch` runs after `select` and before `launch`

#### Scenario: Dispatch does not advance

- **WHEN** an iteration of a loop with hosts listed selects a task and `dispatch` returns `wait`
- **THEN** `launch` does not run, `label-triage` runs, and the run outcome is `wait`

#### Scenario: Run that pulls Beads

- **WHEN** a run with `--apply`, with Beads enabled, runs every step
- **THEN** `beads-pull` runs after `quota-gate` and before `select`

#### Scenario: Supplied Beads task with apply

- **WHEN** the run is invoked with `--apply --task beads:agentic-task-2x0`
- **THEN** `reconcile`, `capacity`, `quota-gate`, `beads-pull` and `launch` run, in that order

### Requirement: No-handoff flag

The run SHALL accept `--no-handoff`, which prevents the report from carrying a `handoff` and changes nothing else about the run, except that the `label-triage` step does not clear the record of unpushed answers. It is meant for invocations with no human present, such as a `/loop`. The flag MAY be combined with every run flag, and SHALL NOT be combined with `--bootstrap-labels`, `--answer` or `--transition`.

#### Scenario: Loop invocation

- **WHEN** `/loop` runs `/autonomous:run --apply --no-handoff`
- **THEN** the steps run and write as with `--apply`, and no question is asked

#### Scenario: Transition without a handoff

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110 --no-handoff`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Beads pulled without a handoff

- **WHEN** the run is invoked with `--apply --no-handoff` and Beads is enabled
- **THEN** `beads-pull` pulls Beads before `select` reads a task, as without the flag
