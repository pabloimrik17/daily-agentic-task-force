## ADDED Requirements

### Requirement: Transition from wrap-up

For a task in `wrap-up` with `HITL`, transition mode SHALL emit a handoff with the approval question and exit 0. When tasks of its change remain unchecked, that question SHALL list them, and `Approve` vouches that they are for after the merge. With `AFK`, it SHALL apply the transition to `ready-to-merge` itself, read it back, emit no handoff, and exit 0 when applied and 3 otherwise.

#### Scenario: HITL task in wrap-up

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` for a task carrying `personal`, `HITL` and `wrap-up` whose guards hold
- **THEN** no step runs, the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: AFK task in wrap-up

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` for a task carrying `personal`, `AFK` and `wrap-up` whose open attempt holds a current, quiet publish receipt, whose merge guards hold and whose change is archived
- **THEN** the task carries `personal`, `AFK` and `ready-to-merge`, the report says the transition was applied and carries no handoff, and the process exits with code 0

#### Scenario: ready-to-merge not bootstrapped

- **WHEN** an `AFK` task in `wrap-up` is transitioned and its tracker lacks the label `ready-to-merge`
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

#### Scenario: HITL task in wrap-up with unchecked tasks

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` for a task carrying `personal`, `HITL` and `wrap-up` whose guards hold and whose change is not archived and has two unchecked tasks
- **THEN** the report carries a handoff with the approval question, which lists the two tasks, nothing is written, and the process exits with code 0

### Requirement: An unchecked task does not refuse an HITL task

Leaving `implement`, `verify`, `code-review`, `qa` or `external-review`, an `HITL` task SHALL NOT be refused for an unchecked task of its change. When its other guards hold, transition mode SHALL emit the approval question, which SHALL list each unchecked task of the change, and a transition answer SHALL NOT be rejected for them: `Approve` vouches that they are for after the merge. An `AFK` task with an unchecked task SHALL still be refused.

#### Scenario: HITL task with an unchecked task

- **WHEN** `--apply --transition linear:DOT-121` runs for an `HITL` task in `implement` whose change has 11 of 12 tasks checked, whose working tree is clean and whose branch is pushed
- **THEN** the report carries a handoff with the approval question, which lists the unchecked task, nothing is written, and the process exits with code 0

#### Scenario: Approved with an unchecked task

- **WHEN** the answer `verify` arrives for an `HITL` task in `implement` whose change has an unchecked task and whose other guards hold
- **THEN** the answer is `applied` and the task carries `personal`, `HITL` and `verify`

#### Scenario: AFK task with an unchecked task

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `external-review` whose change has an unchecked task and whose other guards hold
- **THEN** nothing is written, the report names the change and the count of unchecked tasks, and the process exits with code 3

#### Scenario: HITL task with an unchecked task and a guard that fails

- **WHEN** `--apply --transition linear:DOT-121` runs for an `HITL` task in `code-review` whose change has an unchecked task and whose branch has a commit its remote branch lacks
- **THEN** no approval question is emitted, the report names the unpushed commit and not the unchecked task, and the process exits with code 3

#### Scenario: Every task checked

- **WHEN** the approval question is composed for an `HITL` task in `verify` whose change has every task checked
- **THEN** it lists no task

### Requirement: Leaving wrap-up needs a quiet round and the merge guards

Transition mode and a transition answer SHALL refuse a task in `wrap-up` when its working tree has uncommitted changes, its branch has commits its remote branch lacks, an open attempt of the stage has no publish receipt or has one whose digest is not its record's or that is not a quiet round's, the merge guards of ready to merge fail or cannot be read, or its change is not archived while every task of it is checked. Every reason that holds SHALL be reported, and nothing SHALL be written.

#### Scenario: Round not quiet

- **WHEN** the answer `ready-to-merge` arrives for a task in `wrap-up` whose open attempt's publish receipt is not a quiet round's
- **THEN** the answer is `rejected`, naming the receipt, and the task keeps `wrap-up`

#### Scenario: Thread open

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `wrap-up` whose open attempt holds a current, quiet publish receipt and whose pull request has one unresolved review thread
- **THEN** the report names the thread, nothing is written, and the process exits with code 3

#### Scenario: Conflict with the default branch

- **WHEN** the same transition runs and GitHub reports the pull request's merge state `DIRTY`
- **THEN** the report names the merge state, nothing is written, and the process exits with code 3

#### Scenario: Check failed after the archive push

- **WHEN** the same transition runs and the head commit, which holds the archive of the change, has the check `main` with the conclusion `failure`
- **THEN** the report names `main`, nothing is written, the task keeps `wrap-up`, and the process exits with code 3

#### Scenario: Merge guards unreadable

- **WHEN** the same transition runs and reading the pull request fails
- **THEN** nothing is written, and the report says the merge guards cannot be read, with the error

#### Scenario: HITL task with a guard that fails

- **WHEN** `--apply --transition linear:DOT-121` runs for an `HITL` task in `wrap-up` whose pull request has one unresolved review thread
- **THEN** no approval question is emitted, the report names the thread, and the process exits with code 3

#### Scenario: Change not archived

- **WHEN** every task of the branch's change is checked, the change is not archived, and the other guards hold
- **THEN** the report says the change is not archived, nothing is written, and the process exits with code 3

#### Scenario: Unchecked tasks remain

- **WHEN** the branch's change is not archived and has two unchecked tasks, and the other guards hold
- **THEN** the guards pass and the transition proceeds by the task's autonomy

#### Scenario: Quiet and archived

- **WHEN** the open attempt holds a current, quiet publish receipt and a persistence receipt, the workspace is clean and pushed, the merge guards hold and the branch's change is archived
- **THEN** the guards pass and the transition proceeds by the task's autonomy

#### Scenario: No open attempt

- **WHEN** a task in `wrap-up` has no open attempt of the stage, its merge guards hold and its change is archived
- **THEN** it is transitioned without the receipt checks

### Requirement: Leaving wrap-up needs a current replay QA comment

Transition mode and a transition answer SHALL refuse a task in `wrap-up` when an open attempt of the stage holds the `qa.json` of its replay and has no `qa-published.json`, or one whose digest differs from that `qa.json`, or when that `qa.json` holds a scenario whose verdict is `failed` or cannot be read as a valid record. The reason SHALL name the attempt and each failed scenario, and nothing SHALL be written. An attempt that wrote no `qa.json` SHALL be transitioned without these checks.

#### Scenario: Replay comment never published

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `wrap-up` while attempt `linear:DOT-121:wrap-up:1` holds the `qa.json` of its replay, a current, quiet publish receipt and a persistence receipt, and no `qa-published.json`
- **THEN** nothing is written, the report names the attempt and the missing QA comment receipt, and the process exits with code 3

#### Scenario: Replay comment out of date

- **WHEN** the answer `ready-to-merge` arrives for a task in `wrap-up` whose open attempt changed its `qa.json` after its QA comment was published
- **THEN** the answer is `rejected`, naming the attempt and saying its QA comment is not current, and the task keeps `wrap-up`

#### Scenario: Failed replayed scenario

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `wrap-up` whose open attempt's current `qa.json` holds the replayed scenario `s3` with the verdict `failed`
- **THEN** nothing is written, the report names the attempt and `s3`, and the process exits with code 3

#### Scenario: Replay record that cannot be read

- **WHEN** the open attempt's QA comment receipt is current and its `qa.json` is not a valid record
- **THEN** the transition is refused, and the reason names the attempt and says its verdicts cannot be read

#### Scenario: Replay skipped

- **WHEN** the open attempt skipped the replay, since no commit after the one QA tested changed behaviour, and wrote no `qa.json`, and its other guards hold
- **THEN** the transition proceeds by the task's autonomy

#### Scenario: Receipt of the qa attempt

- **WHEN** a task in `wrap-up` has a replay `qa.json` in its open wrap-up attempt and a current `qa-published.json` only in the directory of its earlier `qa` attempt
- **THEN** the transition is refused for the missing QA comment receipt of the wrap-up attempt

### Requirement: Wrap-up reads the branch's change archived or not

The guard on leaving `wrap-up`, and publish mode for a `wrap-up` attempt, SHALL read the branch's OpenSpec change as the ready to merge prerequisites read it: the one change the branch adds, active or archived, with its unchecked tasks. A branch that adds no OpenSpec change, or more than one, SHALL be refused with that reason. An unchecked task of the change SHALL NOT refuse a task in `wrap-up`, whatever its autonomy.

#### Scenario: Change archived by the branch

- **WHEN** the last commit of the branch of an `AFK` task in `wrap-up` archived its change `add-export`, whose tasks are all checked
- **THEN** the guard reads `add-export` as the branch's change, archived, and does not refuse the task for it

#### Scenario: Publish after the archive

- **WHEN** the run is invoked with `--apply --publish linear:DOT-121:wrap-up:2` for a started attempt with a valid `findings.json` and an open pull request, on a pushed branch whose last commit archived its change
- **THEN** publish mode does not refuse it for its change, and the replies are posted and read back as before the archive

#### Scenario: Branch without a change

- **WHEN** the branch of a task in `wrap-up` adds no OpenSpec change, active or archived
- **THEN** the transition is refused, the reason says the branch adds no OpenSpec change, and nothing is written

#### Scenario: Branch adding more than one change

- **WHEN** the branch of a task in `wrap-up` adds the changes `one` and `two`, one of them archived
- **THEN** the transition is refused, and the reason names `one` and `two`

#### Scenario: AFK task with an unchecked task

- **WHEN** the branch's change of an `AFK` task in `wrap-up` is not archived and has one unchecked task, and the other guards hold
- **THEN** the task is not refused for the unchecked task

## MODIFIED Requirements

### Requirement: Expected stage

`--from <stage>` names the stage the caller expects the task to leave: `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge`. A task in another stage SHALL be reported with its labels, with no handoff and nothing written, and exit code 3. `--from` without `--transition`, with any other value, or given twice SHALL be a usage error.

#### Scenario: Second run after a lost read-back

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121 --from implement` and DOT-121 carries `personal`, `AFK` and `verify`
- **THEN** nothing is written, the report says DOT-121 is in `verify`, not `implement`, with its labels, carries no handoff, and the process exits with code 3

#### Scenario: From names the stage the task is in

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121 --from verify`, DOT-121 carries `personal`, `AFK` and `verify`, and its work is finished
- **THEN** DOT-121 carries `personal`, `AFK` and `code-review`, as without `--from`, and the process exits with code 0

#### Scenario: From without transition

- **WHEN** the run is invoked with `--apply --from verify` and without `--transition`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: From names qa

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121 --from qa` and DOT-121 carries `personal`, `AFK` and `external-review`
- **THEN** nothing is written, the report says DOT-121 is in `external-review`, not `qa`, with its labels, carries no handoff, and the process exits with code 3

#### Scenario: From names wrap-up

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121 --from wrap-up` and DOT-121 carries `personal`, `AFK` and `ready-to-merge`
- **THEN** nothing is written, the report says DOT-121 is in `ready-to-merge`, not `wrap-up`, with its labels, carries no handoff, and the process exits with code 3

### Requirement: Task the transition cannot act on

In transition mode, a task in none of `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` and `ready-to-merge`, a task in `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up` whose autonomy is missing or in conflict, a task from a disabled source, or one that cannot be read SHALL be reported with the reason, with no handoff, and exit code 3.

#### Scenario: Task not in grill-me

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110` and DOT-110 carries `personal` and `AFK` and no stage label
- **THEN** the report says DOT-110 is in none of `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` and `ready-to-merge`, carries no handoff, and the process exits with code 3

#### Scenario: Task in wrap-up without autonomy

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110` and DOT-110 carries `personal` and `wrap-up` and no autonomy label
- **THEN** nothing is written, the report gives the missing autonomy as the reason, carries no handoff, and the process exits with code 3

### Requirement: Transition answers

Answer mode SHALL route an answer whose id names the transition to it and read the task again to know which transition it answers. A malformed id or a disabled source is `rejected`. A task in none of `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` and `ready-to-merge`, or no longer in the one the value answers, is `skipped`.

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

- **WHEN** the answer `qa` arrives for a task carrying `personal`, `HITL` and `code-review` whose work is finished and whose findings are published
- **THEN** the task carries `personal`, `HITL` and `qa`, and the answer is `applied`

#### Scenario: Already moved on

- **WHEN** the answer `AFK` arrives for a task that no longer carries `grill-me`
- **THEN** the answer is `skipped` and nothing is written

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

#### Scenario: QA approved

- **WHEN** the answer `external-review` arrives for a task carrying `personal`, `HITL` and `qa` whose guards hold
- **THEN** the answer is `applied` and the task carries `personal`, `HITL` and `external-review`

#### Scenario: External review answered for a task in code-review

- **WHEN** the answer `external-review` arrives for a task carrying `personal`, `HITL` and `code-review`
- **THEN** it is `skipped` and nothing is written

#### Scenario: Wrap-up approved

- **WHEN** the answer `ready-to-merge` arrives for a task carrying `personal`, `HITL` and `wrap-up` whose guards hold
- **THEN** the answer is `applied` and the task carries `personal`, `HITL` and `ready-to-merge`

#### Scenario: Ready to merge answered for a task in external-review

- **WHEN** the answer `ready-to-merge` arrives for a task carrying `personal`, `HITL` and `external-review`
- **THEN** it is `skipped` and nothing is written

### Requirement: Valid transition answers

A transition answer SHALL be valid only as a single value: `AFK` or `HITL` for a task in `grill-me`; `implement` in `proposal`; `verify` in `implement`; `code-review` in `verify`; `qa` in `code-review`; `external-review` in `qa`; `wrap-up` in `external-review`; `ready-to-merge` in `wrap-up`; `merge@<head>` or `later` in `ready-to-merge`, as the ready to merge stage defines. Any other value SHALL be `rejected`.

#### Scenario: Value outside the options

- **WHEN** the answer to the transition question is `grill-me`
- **THEN** it is `rejected` and nothing is written

#### Scenario: Stage value answered for a merge

- **WHEN** the answer `wrap-up` arrives for a task carrying `ready-to-merge`
- **THEN** it is `rejected` and nothing is written

#### Scenario: Merge value answered in wrap-up

- **WHEN** the answer `merge@4f2a9c1` arrives for a task carrying `wrap-up`
- **THEN** it is `rejected` and nothing is written

### Requirement: Persist mode

With `--persist <attempt-id>`, the run SHALL run no step and SHALL persist what that attempt's stage defines: for `grill-me`, the definition and the stage summary; for `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` and `wrap-up`, the stage summary only. It SHALL require `--apply` and MAY be combined with `--json` only; any other flag with it, or a malformed attempt id, is a usage error. It SHALL exit 0 when the receipt is written and 3 otherwise. It takes no run lock.

#### Scenario: Persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:grill-me:1` for a started attempt whose directory holds `definition.md` and `stage-summary.md`
- **THEN** no step runs, the definition and the comment are written and read back, the receipt is written and the process exits with code 0

#### Scenario: Proposal attempt persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:proposal:1` for a started attempt whose directory holds `stage-summary.md`
- **THEN** the comment is written and read back, the task's description is unchanged, the receipt is written and the process exits with code 0

#### Scenario: Implementation attempt persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:implement:1` for a started attempt whose directory holds `stage-summary.md`
- **THEN** the comment is written and read back, the task's description is unchanged, the receipt is written and the process exits with code 0

#### Scenario: Verification attempt persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:verify:1` for a started attempt whose directory holds `stage-summary.md`
- **THEN** the comment is written and read back, the task's description is unchanged, the receipt is written and the process exits with code 0

#### Scenario: Code review attempt persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:code-review:1` for a started attempt whose directory holds `stage-summary.md`
- **THEN** the comment is written and read back, the task's description is unchanged, the receipt is written and the process exits with code 0

#### Scenario: Persist without apply

- **WHEN** the run is invoked with `--persist linear:DOT-121:grill-me:1` and without `--apply`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: External review attempt persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:external-review:2` for a started attempt whose directory holds `stage-summary.md`
- **THEN** the comment is written and read back, the task's description is unchanged, the receipt is written and the process exits with code 0

#### Scenario: QA attempt persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:qa:1` for a started attempt whose directory holds `stage-summary.md`
- **THEN** the task has a new comment whose first line is `autonomous · qa · linear:DOT-121:qa:1 · stage summary saved`, the comment is read back, the task's description is unchanged, the receipt is written and the process exits with code 0

#### Scenario: Wrap-up attempt persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:wrap-up:2` for a started attempt whose directory holds `stage-summary.md`
- **THEN** the comment is written and read back, the task's description is unchanged, the receipt is written and the process exits with code 0

### Requirement: Persist preconditions

Persist mode SHALL write nothing when the attempt is unknown, is not open, or belongs to a stage other than `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` and `wrap-up`, or when its directory lacks a file its stage persists, or that file is empty: `definition.md` and `stage-summary.md` for `grill-me`, `stage-summary.md` for `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` and `wrap-up`. It SHALL report the reason and exit 3.

#### Scenario: Missing stage summary

- **WHEN** the attempt directory holds `definition.md` but no `stage-summary.md`
- **THEN** nothing is written to the tracker, the report names the missing file and the process exits with code 3

#### Scenario: Attempt already completed

- **WHEN** the attempt named is `completed`
- **THEN** nothing is written and the process exits with code 3

#### Scenario: Proposal attempt without a definition file

- **WHEN** a `proposal` attempt's directory holds `stage-summary.md` and no `definition.md`
- **THEN** persist mode does not report the definition as missing

#### Scenario: Test stage

- **WHEN** the attempt named belongs to the `test` stage
- **THEN** nothing is written and the process exits with code 3

#### Scenario: Verification attempt without a stage summary

- **WHEN** a `verify` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

#### Scenario: Code review attempt without a stage summary

- **WHEN** a `code-review` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

#### Scenario: External review attempt without a stage summary

- **WHEN** an `external-review` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

#### Scenario: QA attempt without a stage summary

- **WHEN** a `qa` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

#### Scenario: Wrap-up attempt without a stage summary

- **WHEN** a `wrap-up` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

### Requirement: The transition waits for the persistence receipt

Transition mode and a transition answer SHALL refuse a task that has an open attempt of the stage it is leaving, `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up`, whose directory holds no persistence receipt. Transition mode reports it with no handoff and exit code 3, and applies nothing. The answer is `rejected`, naming the attempt. A task with no open attempt of that stage SHALL be transitioned as before.

#### Scenario: Definition not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs while attempt `linear:DOT-121:grill-me:1` is started and has no receipt
- **THEN** the report names the attempt and the missing receipt, carries no handoff, and the process exits with code 3

#### Scenario: Definition persisted

- **WHEN** the same attempt holds a receipt
- **THEN** transition mode emits its question as before

#### Scenario: Stage summary not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `proposal` while attempt `linear:DOT-121:proposal:1` is started and has no receipt
- **THEN** nothing is written, the report names the attempt and the missing receipt, and the process exits with code 3

#### Scenario: Manual transition

- **WHEN** a task in `grill-me` has no open attempt
- **THEN** transition mode emits its question without checking any receipt

#### Scenario: Implementation summary not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `implement` while attempt `linear:DOT-121:implement:1` is started and has no receipt
- **THEN** the report names the attempt and the missing receipt, nothing is written, and the process exits with code 3

#### Scenario: Verification summary not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `verify` while attempt `linear:DOT-121:verify:1` is started and has no receipt
- **THEN** the report names the attempt and the missing receipt, nothing is written, and the process exits with code 3

#### Scenario: Code review summary not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `code-review` while attempt `linear:DOT-121:code-review:1` is started and has no receipt
- **THEN** the report names the attempt and the missing receipt, nothing is written, and the process exits with code 3

#### Scenario: External review summary not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `external-review` while attempt `linear:DOT-121:external-review:2` is started and has no receipt
- **THEN** the report names the attempt and the missing receipt, nothing is written, and the process exits with code 3

#### Scenario: QA summary not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `qa` while attempt `linear:DOT-121:qa:1` is started and has no receipt
- **THEN** the report names the attempt and the missing receipt, nothing is written, the pull request stays a draft, and the process exits with code 3

#### Scenario: Wrap-up summary not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `wrap-up` while attempt `linear:DOT-121:wrap-up:2` is started and has no receipt
- **THEN** the report names the attempt and the missing receipt, nothing is written, and the process exits with code 3

### Requirement: Approval question

The question for an `HITL` task in `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up` SHALL have the same id shape and step as the transition question, and the same header rule with `approval` in place of `autonomy`. Its text names the source, task id, title and labels, and says that the proposal, implementation, verification, code review, QA, external review or wrap-up is ready, for a task in each of those stages in that order.

#### Scenario: Implementation ready

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `implement`
- **THEN** it says the implementation is ready

#### Scenario: Verification ready

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `verify`
- **THEN** it says the verification is ready

#### Scenario: Code review ready

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `code-review`
- **THEN** it says the code review is ready

#### Scenario: External review ready

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `external-review`
- **THEN** it says the external review is ready

#### Scenario: QA ready

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `qa`
- **THEN** it says the QA is ready

#### Scenario: Wrap-up ready

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `wrap-up`
- **THEN** it says the wrap-up is ready

### Requirement: Approval options

The approval question's options SHALL be `Approve`, with the value of the next stage, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge`, and `Later`, with a null value, and it SHALL accept a single choice. It SHALL NOT ask for autonomy or scope.

#### Scenario: Options

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `proposal`
- **THEN** it offers `Approve` and `Later` only

#### Scenario: Later

- **WHEN** the human answers `Later`
- **THEN** no answer is applied and the task keeps `proposal`

#### Scenario: Approve value per stage

- **WHEN** the approval question is composed for a task in `proposal`, `implement`, `verify`, `code-review`, `qa` or `external-review`
- **THEN** `Approve` carries the value `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up` respectively

#### Scenario: Approve value in wrap-up

- **WHEN** the approval question is composed for a task in `wrap-up`
- **THEN** `Approve` carries the value `ready-to-merge`

### Requirement: Leaving implement needs the work finished

Transition mode and a transition answer SHALL refuse a task in `implement` while, in the task's workspace, the working tree has uncommitted changes, the branch has commits its remote branch lacks, or, for an `AFK` task, the change the stage implements has an unchecked task. The change SHALL be found as the stage's prerequisites find it. Transition mode reports every reason that holds, with no handoff and exit code 3; the answer is `rejected`, naming them. Nothing SHALL be written.

#### Scenario: Unchecked task

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `implement` whose change has 11 of 12 tasks checked
- **THEN** the report names the change and the count of unchecked tasks, nothing is written, and the process exits with code 3

#### Scenario: Uncommitted changes

- **WHEN** the workspace of an `HITL` task in `implement` has an uncommitted change
- **THEN** transition mode emits no approval question, names the uncommitted changes, and exits with code 3

#### Scenario: Unpushed commits

- **WHEN** the answer `verify` arrives for a task in `implement` whose branch has two commits its remote branch lacks
- **THEN** the answer is `rejected`, naming the unpushed commits, and the task keeps `implement`

#### Scenario: No workspace

- **WHEN** the transition out of `implement` is requested for a task that has no workspace
- **THEN** nothing is written and the reason says there is no workspace to check

#### Scenario: Work finished

- **WHEN** every task of the change is checked, the working tree is clean and the branch is pushed
- **THEN** the guards pass and the transition proceeds by the task's autonomy

### Requirement: Leaving verify needs the work finished

Transition mode and a transition answer SHALL refuse a task in `verify` on the same guards as a task in `implement`: an unchecked task of the change for an `AFK` task, uncommitted changes in the working tree, or commits the remote branch lacks, with the change found as the stage's prerequisites find it. Every reason that holds SHALL be reported, and nothing SHALL be written.

#### Scenario: Uncommitted fix

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `verify` whose workspace has an uncommitted change
- **THEN** the report names the uncommitted changes, nothing is written, and the process exits with code 3

#### Scenario: Unpushed fix

- **WHEN** the answer `code-review` arrives for a task in `verify` whose branch has a commit its remote branch lacks
- **THEN** the answer is `rejected`, naming the unpushed commit, and the task keeps `verify`

#### Scenario: Work finished

- **WHEN** every task of the change is checked, the working tree is clean and the branch is pushed
- **THEN** the guards pass and the transition proceeds by the task's autonomy

### Requirement: Leaving code-review needs the work finished

Transition mode and a transition answer SHALL refuse a task in `code-review` on the guards of a task in `verify`: an unchecked task of the change for an `AFK` task, uncommitted changes in the working tree, or commits the remote branch lacks, with the change found as the stage's prerequisites find it. Every reason that holds SHALL be reported, and nothing SHALL be written.

#### Scenario: Uncommitted fix

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `code-review` whose workspace has an uncommitted change
- **THEN** the report names the uncommitted changes, nothing is written, and the process exits with code 3

#### Scenario: Unpushed fix

- **WHEN** the answer `qa` arrives for a task in `code-review` whose branch has a commit its remote branch lacks
- **THEN** the answer is `rejected`, naming the unpushed commit, and the task keeps `code-review`

### Requirement: Publish preconditions

Publish mode SHALL write nothing, and exit 3, when the attempt is unknown or not open, belongs to a stage other than `code-review`, `qa`, `external-review` and `wrap-up`, its directory lacks `findings.json`, the workspace branch has no open pull request, or the branch has commits its remote branch lacks, since a thread can only be anchored to pushed lines. It SHALL report the reason.

#### Scenario: Verification attempt

- **WHEN** the attempt named belongs to the `verify` stage
- **THEN** nothing is posted and the process exits with code 3

#### Scenario: Record missing

- **WHEN** a `code-review` attempt's directory holds no `findings.json`
- **THEN** nothing is posted, the report names the missing file and the process exits with code 3

#### Scenario: Fix not pushed

- **WHEN** the workspace branch has a commit its remote branch lacks
- **THEN** nothing is posted, the report names the unpushed commit and the process exits with code 3

#### Scenario: External review attempt

- **WHEN** the attempt named belongs to the `external-review` stage, holds a valid `findings.json`, and its branch is pushed
- **THEN** publish mode does not refuse it for its stage

#### Scenario: QA attempt

- **WHEN** the attempt named belongs to the `qa` stage, holds a valid `findings.json`, and its branch is pushed
- **THEN** publish mode does not refuse it for its stage

#### Scenario: Wrap-up attempt

- **WHEN** the attempt named belongs to the `wrap-up` stage, holds a valid `findings.json`, and its branch is pushed
- **THEN** publish mode does not refuse it for its stage

### Requirement: QA comment preconditions

QA comment mode SHALL write nothing, and exit 3, when the attempt is unknown or not open, belongs to a stage other than `qa` and `wrap-up`, its directory lacks `qa.json`, the workspace branch has no open pull request, or the branch has commits its remote branch lacks, since the comment names the commit tested. It SHALL report the reason.

#### Scenario: Code review attempt

- **WHEN** the attempt named belongs to the `code-review` stage
- **THEN** nothing is uploaded or posted and the process exits with code 3

#### Scenario: Completed attempt

- **WHEN** the attempt named is `completed`
- **THEN** nothing is uploaded or posted and the process exits with code 3

#### Scenario: Record missing

- **WHEN** a `qa` attempt's directory holds no `qa.json`
- **THEN** nothing is uploaded or posted, the report names the missing file and the process exits with code 3

#### Scenario: No pull request

- **WHEN** the workspace branch of a `qa` attempt has no open pull request
- **THEN** nothing is uploaded or posted, the report says there is no pull request and the process exits with code 3

#### Scenario: Fix not pushed

- **WHEN** the workspace branch has a commit its remote branch lacks
- **THEN** nothing is uploaded or posted, the report names the unpushed commit and the process exits with code 3

#### Scenario: Wrap-up attempt

- **WHEN** the run is invoked with `--apply --qa-comment linear:DOT-121:wrap-up:1` for a started attempt whose directory holds the `qa.json` of its replay, with an open pull request and a pushed branch
- **THEN** the QA comment is published and read back, and its receipt `qa-published.json` is written in the directory of `linear:DOT-121:wrap-up:1`, not in that of a `qa` attempt
