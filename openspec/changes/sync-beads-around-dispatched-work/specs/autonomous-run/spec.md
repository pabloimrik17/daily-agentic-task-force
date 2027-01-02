# Spec Delta

## MODIFIED Requirements

### Requirement: The Beads pull step

With `--apply` and the Beads source enabled, a run without `--task`, or whose `--task` names a Beads task, SHALL run the `beads-pull` step once, after `quota-gate`. The step SHALL list the remotes of the Beads database, pull from its remote and check that no conflict is unresolved, and SHALL end before any Beads task is read for selection or launch. No other step SHALL pull, except to retry a push of `host-beads-sync` rejected as behind. Iterations of a loop or task loop SHALL follow this rule.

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
- **THEN** the steps of the run pulled Beads exactly once, before `select`

#### Scenario: Push rejected before a launch on another host

- **WHEN** an iteration pushes Beads before it launches `beads:X-20` on `studio` and the push is rejected as behind
- **THEN** the `launch` step pulls once and pushes again, and the run still has one `beads-pull` step

### Requirement: Runs that do not pull Beads

A run without `--apply`, a run whose `--task` names a task of another source, a run with Beads not enabled, and a run that an earlier step stopped SHALL run no `beads-pull` step, and no `bd` sync command but those of a push of `host-beads-sync`. When the Beads database has no remote, the step SHALL pull nothing, give no warning and be `advance`.

#### Scenario: Dry run

- **WHEN** the run is invoked without `--apply` and the Beads database has a remote
- **THEN** no `bd` sync command runs and the report has no `beads-pull` step

#### Scenario: Task of another source

- **WHEN** the run is invoked with `--apply --task linear:DOT-120` on a machine with no dispatched attempt on record
- **THEN** no `bd` sync command runs

#### Scenario: Stopped by the quota

- **WHEN** a run with `--apply` waits at `quota-gate`, with no host listed and no dispatched attempt on record
- **THEN** no `bd` sync command runs

#### Scenario: Push repeated before the quota gate

- **WHEN** `studio` is listed, the last Beads push of the loop's machine failed, and the next iteration waits at `quota-gate`
- **THEN** that iteration pushed Beads again, and its report has no `beads-pull` step

#### Scenario: Dispatched stage finalised by a named run

- **WHEN** a person runs `--apply --task linear:DOT-120` on `studio` and the run finalises `beads:X-12:implement:1`, which a loop dispatched there
- **THEN** one push of `host-beads-sync` follows the report, which has no `beads-pull` step

#### Scenario: Database with no remote

- **WHEN** a run with `--apply` starts and the Beads database has no remote
- **THEN** nothing is pulled, no warning appears, and a Beads task can be selected and launched
