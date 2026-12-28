# work-selection Delta

## MODIFIED Requirements

### Requirement: The select step

`/autonomous:run` SHALL run a `select` step after `quota-gate`, so it runs only when `reconcile`, `capacity` and `quota-gate` advanced, and before `label-triage`. The step SHALL write nothing to any tracker, except that with `--apply` it finishes a task in `ready-to-merge` whose pull request was merged by hand, as the ready to merge stage defines, and SHALL contribute no questions to the handoff.

#### Scenario: Gate does not advance

- **WHEN** `quota-gate` returns `wait`
- **THEN** the `select` step does not run

#### Scenario: Selection with --apply

- **WHEN** the run is invoked with `--apply` and the `select` step selects a task
- **THEN** no label or status of any task changes because of the `select` step, and the handoff carries no question from it

#### Scenario: Pull request merged by hand

- **WHEN** the run is invoked with `--apply` and a task in `ready-to-merge` has a pull request that a person merged
- **THEN** the `select` step removes `ready-to-merge` from that task and closes it, and changes no other task

#### Scenario: Triage not evaluable

- **WHEN** `label-triage` is `not-evaluable` because a tracker cannot be read
- **THEN** the `select` step has already run and its result stays in the report

### Requirement: Candidates and exclusions

A task SHALL be a candidate unless an exclusion applies. Each excluded task SHALL be reported once, under the first that applies, in this order: classification, taken, unsupported stage, blocked, split, waiting for review bots, and, after every other exclusion of the candidate list, scope not accepted on this machine. "Classification exclusion", "Taken, unsupported, blocked and split tasks", "Waiting for review bots" and "Scope not accepted on this machine" define when each applies.

#### Scenario: Small task that unblocks others

- **WHEN** a `grill-me` task has no open blocker and blocks two other tasks
- **THEN** it is a candidate and the tasks it blocks are part of what the comparison sees

#### Scenario: Labelled by an earlier run

- **WHEN** `label-triage` completed the labels of a task at the end of one run, and nothing else excludes the task
- **THEN** the next run's `select` step finds it a candidate

### Requirement: A marked task is excluded

A task that carries `triage-me` SHALL be excluded as **triage-me**, after the classification and taken exclusions and before every other. The exclusion SHALL follow the labels the `select` step read, so a mark that `label-triage` removes later in the run still excludes the task in that run.

#### Scenario: Stale mark

- **WHEN** a run without `--apply` reads a task that carries `personal`, `grill-me` and `triage-me`
- **THEN** the task is excluded as triage-me

#### Scenario: Marked and incomplete

- **WHEN** a task carries `personal` and `triage-me` and no autonomy or stage label
- **THEN** it is excluded under classification, not as triage-me

#### Scenario: Mark removed in this run

- **WHEN** a run with `--apply` reads a task that carries `work`, `HITL`, `proposal` and `triage-me`, and its `label-triage` step then removes `triage-me`
- **THEN** that run excludes the task as triage-me, and the next run does not

## ADDED Requirements

### Requirement: Selection reads the tasks itself

The step SHALL read the open tasks of every enabled source itself, with the same sources, open states, strict validation and 120 s limit that `label-triage` uses to read them, and the closed tasks that still carry `ready-to-merge`, which only the merged-by-hand rule looks at, and only once no attempt holds them. A read that fails SHALL make the step `not-evaluable`, with a reason naming the source and the command.

#### Scenario: Read fails

- **WHEN** `linear issue view` for a task fails during the `select` step
- **THEN** the step is `not-evaluable` and the reason names Linear and the command

#### Scenario: Finish left to do

- **WHEN** a run with `--apply` closed a task merged by hand but failed to remove `ready-to-merge` from it
- **THEN** the next run reads that closed task, finds its pull request merged and removes the label

#### Scenario: Finish left to an open attempt

- **WHEN** a merge answer closed its task but failed to remove `ready-to-merge`, and its ready-to-merge attempt still holds the task
- **THEN** the `select` step leaves that closed task out, looks up no pull request for it and removes no workspace

### Requirement: Taken, unsupported, blocked and split tasks

A task SHALL be excluded as taken when it carries `taken`; as unsupported stage when its next stage is not supported; as blocked when it has an open blocker; and as split when it has an open child, or, for a task whose next stage is `proposal`, any child, open or closed.

#### Scenario: Taken grill-me task

- **WHEN** a task carries `personal`, `grill-me` and `taken`
- **THEN** it is excluded as taken

#### Scenario: AFK task already taken

- **WHEN** a task carries `personal`, `AFK`, `proposal` and `taken`
- **THEN** it is excluded as taken

#### Scenario: Task ready to implement

- **WHEN** a task carries `personal`, `AFK` and `implement`, and nothing else excludes it
- **THEN** it is not excluded as unsupported stage

#### Scenario: Task ready to verify

- **WHEN** a task carries `personal`, `AFK` and `verify`, and nothing else excludes it
- **THEN** it is not excluded as unsupported stage

#### Scenario: Task ready for code review

- **WHEN** a task carries `personal`, `AFK` and `code-review`, and nothing else excludes it
- **THEN** it is not excluded as unsupported stage

#### Scenario: Parent split into subtasks

- **WHEN** a `grill-me` task in Linear has an open child
- **THEN** it is excluded as split

#### Scenario: Split parent whose subtasks are closed

- **WHEN** a task carrying `personal`, `AFK` and `proposal` has two children, both closed
- **THEN** it is excluded as split

#### Scenario: Grill of a task whose subtasks are closed

- **WHEN** a task carrying `personal` and `grill-me` has one child, closed
- **THEN** it is not excluded as split

## REMOVED Requirements

### Requirement: Read the tasks again

**Reason**: No step reads the tasks before `select` any more, so there is nothing to read again and no read "after triage".
**Migration**: "Selection reads the tasks itself" keeps every other rule and scenario.

### Requirement: Exclusions from taken to split

**Reason**: The exclusion "labelled this run" and its three scenarios go away, because `label-triage` runs after `select` and `launch`.
**Migration**: "Taken, unsupported, blocked and split tasks" keeps the other exclusions and their scenarios unchanged.
