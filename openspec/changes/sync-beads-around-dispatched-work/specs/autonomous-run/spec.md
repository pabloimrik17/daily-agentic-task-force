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
- **THEN** Beads was pulled exactly once, before `select`

#### Scenario: Push rejected before a launch on another host

- **WHEN** an iteration pushes Beads before it launches `beads:X-20` on `studio` and the push is rejected as behind
- **THEN** the `launch` step pulls once and pushes again, and the run still has one `beads-pull` step
