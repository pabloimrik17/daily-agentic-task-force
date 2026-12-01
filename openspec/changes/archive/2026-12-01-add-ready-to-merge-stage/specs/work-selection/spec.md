## MODIFIED Requirements

### Requirement: The select step

`/autonomous:run` SHALL run a `select` step after `quota-gate` and `label-triage`, so it runs only when both advanced. The step SHALL write nothing to any tracker, except that with `--apply` it finishes a task in `ready-to-merge` whose pull request was merged by hand, as the ready to merge stage defines, and SHALL contribute no questions to the handoff.

#### Scenario: Triage not evaluable

- **WHEN** `label-triage` is `not-evaluable` because `bd` cannot be executed
- **THEN** the `select` step does not run

#### Scenario: Selection with --apply

- **WHEN** the run is invoked with `--apply` and the `select` step selects a task
- **THEN** no label or status of any task changes because of the `select` step, and the handoff carries no question from it

#### Scenario: Pull request merged by hand

- **WHEN** the run is invoked with `--apply` and a task in `ready-to-merge` has a pull request that a person merged
- **THEN** the `select` step removes `ready-to-merge` from that task and closes it, and changes no other task

### Requirement: Read the tasks again

The step SHALL read the open tasks of every enabled source itself, after `label-triage`, with the same sources, open states, strict validation and 120 s limit that `label-triage` uses to read them, and the closed tasks that still carry `ready-to-merge`, which only the merged-by-hand rule looks at, and only once no attempt holds them. A read that fails SHALL make the step `not-evaluable`, with a reason naming the source and the command.

#### Scenario: Read fails after triage

- **WHEN** `linear issue view` for a task fails during the `select` step
- **THEN** the step is `not-evaluable` and the reason names Linear and the command

#### Scenario: Finish left to do

- **WHEN** a run with `--apply` closed a task merged by hand but failed to remove `ready-to-merge` from it
- **THEN** the next run reads that closed task, finds its pull request merged and removes the label

#### Scenario: Finish left to an open attempt

- **WHEN** a merge answer closed its task but failed to remove `ready-to-merge`, and its ready-to-merge attempt still holds the task
- **THEN** the `select` step leaves that closed task out, looks up no pull request for it and removes no workspace

### Requirement: Linear reads that reach the limit

A Linear read whose blocker relations for an open task (from `linear issue query --all-teams`) reach 100 or whose children (from `linear issue view <id>`) reach 250, the most `linear-cli` v2.6.0 returns, SHALL be incomplete and SHALL count as a failed read, so the step is `not-evaluable`. The relations of a completed or canceled issue SHALL NOT be checked, because such an issue reaches selection only for the merged-by-hand rule, which reads none.

#### Scenario: Linear read reaches the limit

- **WHEN** `linear issue query --all-teams` returns 100 blocker relations for a task
- **THEN** the read is incomplete, the step is `not-evaluable` and the reason names Linear and `linear issue query --all-teams`

#### Scenario: Linear children reach the limit

- **WHEN** `linear issue view <id>` returns 250 children for a task
- **THEN** the read is incomplete, the step is `not-evaluable` and the reason names Linear and `linear issue view`

#### Scenario: Closed issue with many relations

- **WHEN** `linear issue query --all-teams` returns 100 inverse relations for a completed issue that does not carry `ready-to-merge`
- **THEN** the read is complete and the completed issue is not among the tasks

### Requirement: Next stage of a task

The next stage of a task SHALL be the stage label it carries: `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge`. A task without a stage label has no next stage and is excluded under classification. The supported stages SHALL be `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `external-review` and `ready-to-merge`; a task whose next stage is any other is excluded as an unsupported stage.

#### Scenario: grill-me task

- **WHEN** a task carries `personal` and `grill-me`
- **THEN** its next stage is `grill-me` and it is supported

#### Scenario: AFK task

- **WHEN** a task carries `personal`, `AFK` and `proposal`
- **THEN** its next stage is `proposal`, which is supported

#### Scenario: Task ready to implement

- **WHEN** a task carries `personal`, `AFK` and `implement`
- **THEN** its next stage is `implement`, which is supported

#### Scenario: Task ready to verify

- **WHEN** a task carries `personal`, `AFK` and `verify`
- **THEN** its next stage is `verify`, which is supported

#### Scenario: Task ready for code review

- **WHEN** a task carries `personal`, `AFK` and `code-review`
- **THEN** its next stage is `code-review`, which is supported

#### Scenario: Task waiting for external review

- **WHEN** a task carries `personal`, `HITL` and `external-review`
- **THEN** its next stage is `external-review`, which is supported

#### Scenario: Task in a stage declared later

- **WHEN** a task carries `personal`, `AFK` and one of `qa` or `wrap-up`
- **THEN** its next stage is that label, which is not supported

#### Scenario: Task ready to merge

- **WHEN** a task carries `personal`, `AFK` and `ready-to-merge`
- **THEN** its next stage is `ready-to-merge`, which is supported

### Requirement: Most advanced stage first

Before the choice, the step SHALL keep only the candidates whose next stage is the most advanced among the candidates, in the order of the stage labels of the label contract: `grill-me`, then `proposal`, then `implement`, then `verify`, then `code-review`, then `external-review`, then `ready-to-merge`. The other candidates SHALL be set aside for this run and reported as such. The rule SHALL apply whatever the scope of the candidates, in a run and in an iteration.

#### Scenario: Proposal over grill

- **WHEN** one candidate is in `grill-me` and one in `proposal`, and both stages are supported
- **THEN** only the `proposal` candidate is kept, and the `grill-me` candidate is set aside

#### Scenario: Other scope at a later stage

- **WHEN** the machine scope is `work`, a `personal` candidate is in `proposal` and a `work` candidate is in `grill-me`, and both stages are supported
- **THEN** the `personal` candidate is kept and selected as a machine-scope exception

#### Scenario: Same stage

- **WHEN** every candidate is in `grill-me`
- **THEN** every candidate is kept and none is set aside

#### Scenario: Implementation before proposal

- **WHEN** one candidate is in `proposal` and one in `implement`, and both stages are supported
- **THEN** only the `implement` candidate is kept, and the `proposal` candidate is set aside

#### Scenario: Verification before implementation

- **WHEN** one candidate is in `implement` and one in `verify`, and both stages are supported
- **THEN** only the `verify` candidate is kept, and the `implement` candidate is set aside

#### Scenario: Code review before verification

- **WHEN** one candidate is in `verify` and one in `code-review`, and both stages are supported
- **THEN** only the `code-review` candidate is kept, and the `verify` candidate is set aside

#### Scenario: External review before code review

- **WHEN** one candidate is in `code-review` and one in `external-review`
- **THEN** only the `external-review` candidate is kept, and the `code-review` candidate is set aside

#### Scenario: Waiting task does not hold the others back

- **WHEN** a task in `external-review` is excluded as waiting for its review bots and a candidate is in `implement`
- **THEN** the `implement` candidate is kept

#### Scenario: Ready to merge before external review

- **WHEN** one candidate is in `external-review` and one in `ready-to-merge`
- **THEN** only the `ready-to-merge` candidate is kept, and the `external-review` candidate is set aside

#### Scenario: Task asked later does not hold the others back

- **WHEN** a task in `ready-to-merge` is excluded as asked later and a candidate is in `implement`
- **THEN** the `implement` candidate is kept
