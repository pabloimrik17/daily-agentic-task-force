## MODIFIED Requirements

### Requirement: Transition mode

With `--transition <source>:<task>`, the run SHALL run no step: it reads the task and acts by the stage label it carries. For `grill-me` it emits a handoff with the transition question and exits 0. For `proposal`, `implement`, `verify`, `code-review` or `external-review` with `HITL` it emits a handoff with the approval question and exits 0. For `proposal`, `implement`, `verify`, `code-review` or `external-review` with `AFK` it applies the transition to the next stage, `implement`, `verify`, `code-review`, `external-review` or `wrap-up`, itself, reads it back, emits no handoff and exits 0 when applied and 3 otherwise. For `ready-to-merge`, whatever the autonomy, it checks the ready to merge prerequisites again and either emits a handoff with the merge question and exits 0, or reports the one that failed, with no handoff, and exits 3. The mode SHALL require `--apply` and MAY be combined with `--from` and `--json` only. Any other combination, or a value without `:` or with an unknown source, is a usage error. `--from <stage>` names the stage the caller expects the task to leave, `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `external-review` or `ready-to-merge`: a task in another stage SHALL be reported with its labels, with no handoff and nothing written, and exit code 3. `--from` without `--transition`, with any other value, or given twice is a usage error. A task in none of these stages, a task in `proposal`, `implement`, `verify`, `code-review` or `external-review` whose autonomy is missing or in conflict, a task from a disabled source, or one that cannot be read SHALL be reported with the reason, with no handoff, and exit code 3.

#### Scenario: Task in grill-me

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110` and DOT-110 carries `personal` and `grill-me`
- **THEN** no step runs, the report carries a handoff with one question, and the process exits with code 0

#### Scenario: HITL task in proposal

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` and DOT-121 carries `personal`, `HITL` and `proposal`
- **THEN** no step runs, the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: AFK task in proposal

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110` and DOT-110 carries `personal`, `AFK` and `proposal`
- **THEN** DOT-110 carries `personal`, `AFK` and `implement`, the report says the transition was applied and carries no handoff, and the process exits with code 0

#### Scenario: AFK task in implement

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `AFK` and `implement`, and its work is finished
- **THEN** DOT-121 carries `personal`, `AFK` and `verify`, the report says the transition was applied and carries no handoff, and the process exits with code 0

#### Scenario: HITL task in implement

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `HITL` and `implement`, and its work is finished
- **THEN** no step runs, the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: AFK task in verify

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `AFK` and `verify`, and its work is finished
- **THEN** DOT-121 carries `personal`, `AFK` and `code-review`, the report says the transition was applied and carries no handoff, and the process exits with code 0

#### Scenario: HITL task in verify

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `HITL` and `verify`, and its work is finished
- **THEN** no step runs, the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: AFK task in code-review

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `AFK` and `code-review`, its work is finished and its findings are published
- **THEN** DOT-121 carries `personal`, `AFK` and `external-review`, the report says the transition was applied and carries no handoff, and the process exits with code 0

#### Scenario: HITL task in code-review

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `HITL` and `code-review`, its work is finished and its findings are published
- **THEN** no step runs, the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: Task not in grill-me

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110` and DOT-110 carries `personal`, `AFK` and `wrap-up`
- **THEN** the report says DOT-110 is in none of `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `external-review` and `ready-to-merge`, carries no handoff, and the process exits with code 3

#### Scenario: Second run after a lost read-back

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121 --from implement` and DOT-121 carries `personal`, `AFK` and `verify`
- **THEN** nothing is written, the report says DOT-121 is in `verify`, not `implement`, with its labels, carries no handoff, and the process exits with code 3

#### Scenario: From names the stage the task is in

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121 --from verify`, DOT-121 carries `personal`, `AFK` and `verify`, and its work is finished
- **THEN** DOT-121 carries `personal`, `AFK` and `code-review`, as without `--from`, and the process exits with code 0

#### Scenario: From without transition

- **WHEN** the run is invoked with `--apply --from verify` and without `--transition`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: implement not bootstrapped

- **WHEN** the mode would apply the transition of an `AFK` task whose tracker has no `implement` label
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

#### Scenario: verify not bootstrapped

- **WHEN** the mode would apply the transition of an `AFK` task in `implement` whose tracker has no `verify` label
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

#### Scenario: code-review not bootstrapped

- **WHEN** the mode would apply the transition of an `AFK` task in `verify` whose tracker has no `code-review` label
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

#### Scenario: external-review not bootstrapped

- **WHEN** the mode would apply the transition of an `AFK` task in `code-review` whose tracker has no `external-review` label
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

#### Scenario: Transition without apply

- **WHEN** the run is invoked with `--transition linear:DOT-110` and without `--apply`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: AFK task in external-review

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` for a task carrying `personal`, `AFK` and `external-review` whose open attempt holds a current, quiet publish receipt
- **THEN** the task carries `personal`, `AFK` and `wrap-up`, the report carries no handoff, and the process exits with code 0

#### Scenario: HITL task in external-review

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` for a task carrying `personal`, `HITL` and `external-review`
- **THEN** the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: wrap-up not bootstrapped

- **WHEN** an `AFK` task in `external-review` is transitioned and its tracker lacks the label `wrap-up`
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

#### Scenario: Task in ready-to-merge

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` for a task carrying `personal`, `HITL` and `ready-to-merge` whose merge guards hold and whose branch adds at most one OpenSpec change
- **THEN** no step runs, the report carries a handoff with the merge question, nothing is written, and the process exits with code 0

#### Scenario: AFK task in ready-to-merge

- **WHEN** the same run is invoked for a task carrying `personal`, `AFK` and `ready-to-merge` whose merge guards hold and whose branch adds at most one OpenSpec change
- **THEN** the report carries a handoff with the merge question, nothing is merged, and the process exits with code 0

#### Scenario: Task in ready-to-merge that cannot be merged

- **WHEN** the same run is invoked for a task in `ready-to-merge` whose pull request has an unresolved thread
- **THEN** the report names the unresolved thread, carries no handoff, and the process exits with code 3

### Requirement: Transition answers

Answer mode SHALL route an answer whose id names the transition to it, and SHALL read the task again to know which transition it answers. For a task in `grill-me`, only a single `AFK` or `HITL` is valid. For a task in `proposal`, only a single `implement` is valid. For a task in `implement`, only a single `verify` is valid. For a task in `verify`, only a single `code-review` is valid. For a task in `code-review`, only a single `external-review` is valid. For a task in `external-review`, only a single `wrap-up` is valid. For a task in `ready-to-merge`, only a single `merge@<head>` or `later` is valid, as the ready to merge stage defines. Any other value, a malformed id or a disabled source is `rejected`. A task that carries none of these stages, or no longer the one the value answers, is `skipped`. A tracker lacking a label the transition adds makes the answer `failed`, naming `--bootstrap-labels`, before any write. Otherwise the transition is applied and read back; a failed write or read-back is `failed`.

#### Scenario: Transition applied

- **WHEN** the answer `AFK` arrives for a Linear task carrying `work`, `HITL` and `grill-me`
- **THEN** the task carries `work`, `AFK` and `proposal`, and the answer is `applied`

#### Scenario: Proposal approved

- **WHEN** the answer `implement` arrives for a task carrying `personal`, `HITL` and `proposal`
- **THEN** the task carries `personal`, `HITL` and `implement`, and the answer is `applied`

#### Scenario: Implementation approved

- **WHEN** the answer `verify` arrives for a task carrying `personal`, `HITL` and `implement` whose work is finished
- **THEN** the task carries `personal`, `HITL` and `verify`, and the answer is `applied`

#### Scenario: Verification approved

- **WHEN** the answer `code-review` arrives for a task carrying `personal`, `HITL` and `verify` whose work is finished
- **THEN** the task carries `personal`, `HITL` and `code-review`, and the answer is `applied`

#### Scenario: Code review approved

- **WHEN** the answer `external-review` arrives for a task carrying `personal`, `HITL` and `code-review` whose work is finished and whose findings are published
- **THEN** the task carries `personal`, `HITL` and `external-review`, and the answer is `applied`

#### Scenario: Already moved on

- **WHEN** the answer `AFK` arrives for a task that no longer carries `grill-me`
- **THEN** the answer is `skipped` and nothing is written

#### Scenario: proposal not bootstrapped

- **WHEN** the answer `HITL` arrives for a GitHub task whose repository has no `proposal` label
- **THEN** the answer is `failed`, naming `--bootstrap-labels`, and the task's labels are unchanged

#### Scenario: Value outside the options

- **WHEN** the answer to the transition question is `grill-me`
- **THEN** it is `rejected` and nothing is written

#### Scenario: Autonomy answered for a task in proposal

- **WHEN** the answer `AFK` arrives for a task carrying `HITL` and `proposal`
- **THEN** it is `skipped` and nothing is written

#### Scenario: External review approved

- **WHEN** the answer `wrap-up` arrives for a task carrying `personal`, `HITL` and `external-review` whose guards hold
- **THEN** the answer is `applied` and the task carries `personal`, `HITL` and `wrap-up`

#### Scenario: Merge answered

- **WHEN** the answer `merge@4f2a9c1` arrives for a task carrying `personal`, `AFK` and `ready-to-merge` whose merge guards hold and whose pull request's head commit is `4f2a9c1`
- **THEN** the answer is `applied`, the pull request is merged, and the task is closed and carries no `ready-to-merge`

#### Scenario: Later answered for a merge

- **WHEN** the answer `later` arrives for a task carrying `ready-to-merge`
- **THEN** the answer is `applied`, nothing is merged, and the task keeps `ready-to-merge`

#### Scenario: Stage value answered for a merge

- **WHEN** the answer `wrap-up` arrives for a task carrying `ready-to-merge`
- **THEN** it is `rejected` and nothing is written
