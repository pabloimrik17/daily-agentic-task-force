# Spec Delta

## ADDED Requirements

### Requirement: Beads is left out after a failed pull

After a `beads-pull` that failed, the step SHALL select among the tasks of the other enabled sources, and SHALL neither read, exclude nor finish a Beads task. The report and its JSON data SHALL name Beads as skipped, with the reason. When the step is `wait`, its reasons SHALL include it. No Beads task SHALL become stuck because of it.

#### Scenario: Another source has a candidate

- **WHEN** the Beads pull failed and `linear:DOT-120` is a candidate
- **THEN** the step selects `linear:DOT-120` and its report says that Beads was skipped and why

#### Scenario: Only Beads has tasks

- **WHEN** the Beads pull failed and no other source has an open task
- **THEN** the step is `wait`, and its reason is that Beads was skipped, not that there is no open task

#### Scenario: Not stuck

- **WHEN** the Beads pull failed in an iteration of the loop
- **THEN** no Beads task is reported or recorded as stuck because of it, and the next iteration whose pull works can select any of them

#### Scenario: Merged by hand while the pull fails

- **WHEN** a person merged the pull request of a Beads task in `ready-to-merge` and the pull of a run with `--apply` fails
- **THEN** that run leaves the task as it is, and the next run whose pull works finishes it

## MODIFIED Requirements

### Requirement: Selection reads the tasks itself

The step SHALL read the open tasks of every enabled source itself, with the same sources, open states, strict validation and 120 s limit that `label-triage` uses to read them, and the closed tasks that still carry `ready-to-merge`, which only the merged-by-hand rule looks at, and only once no attempt holds them. It SHALL NOT read Beads after a Beads pull that failed. A read that fails SHALL make the step `not-evaluable`, with a reason naming the source and the command.

#### Scenario: Read fails

- **WHEN** `linear issue view` for a task fails during the `select` step
- **THEN** the step is `not-evaluable` and the reason names Linear and the command

#### Scenario: Finish left to do

- **WHEN** a run with `--apply` closed a task merged by hand but failed to remove `ready-to-merge` from it
- **THEN** the next run reads that closed task, finds its pull request merged and removes the label

#### Scenario: Finish left to an open attempt

- **WHEN** a merge answer closed its task but failed to remove `ready-to-merge`, and its ready-to-merge attempt still holds the task
- **THEN** the `select` step leaves that closed task out, looks up no pull request for it and removes no workspace
