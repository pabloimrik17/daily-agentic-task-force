## MODIFIED Requirements

### Requirement: Transition by stage

For `grill-me`, transition mode SHALL emit a handoff with the transition question and exit 0. For `proposal`, `implement`, `verify`, `code-review`, `qa` or `external-review` with `HITL`, it SHALL emit a handoff with the approval question and exit 0. For those stages with `AFK`, it SHALL apply the transition to the next stage, `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up`, itself, read it back, emit no handoff, and exit 0 when applied and 3 otherwise.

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
- **THEN** DOT-121 carries `personal`, `AFK` and `qa`, its pull request is still a draft, the report says the transition was applied and carries no handoff, and the process exits with code 0

#### Scenario: HITL task in code-review

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `HITL` and `code-review`, its work is finished and its findings are published
- **THEN** no step runs, the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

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

- **WHEN** the mode would apply the transition of an `AFK` task in `qa` whose tracker has no `external-review` label
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

#### Scenario: AFK task in external-review

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` for a task carrying `personal`, `AFK` and `external-review` whose open attempt holds a current, quiet publish receipt
- **THEN** the task carries `personal`, `AFK` and `wrap-up`, the report carries no handoff, and the process exits with code 0

#### Scenario: HITL task in external-review

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` for a task carrying `personal`, `HITL` and `external-review`
- **THEN** the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: wrap-up not bootstrapped

- **WHEN** an `AFK` task in `external-review` is transitioned and its tracker lacks the label `wrap-up`
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

#### Scenario: AFK task in qa

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `AFK` and `qa`, its work is finished, its findings are published and its QA comment is published
- **THEN** DOT-121 carries `personal`, `AFK` and `external-review`, its pull request is ready for review, the report says the transition was applied and carries no handoff, and the process exits with code 0

#### Scenario: HITL task in qa

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `HITL` and `qa`, its work is finished, its findings are published and its QA comment is published
- **THEN** no step runs, the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: qa not bootstrapped

- **WHEN** the mode would apply the transition of an `AFK` task in `code-review` whose tracker has no `qa` label
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

### Requirement: Expected stage

`--from <stage>` names the stage the caller expects the task to leave: `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` or `ready-to-merge`. A task in another stage SHALL be reported with its labels, with no handoff and nothing written, and exit code 3. `--from` without `--transition`, with any other value, or given twice SHALL be a usage error.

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

### Requirement: Task the transition cannot act on

In transition mode, a task in none of `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` and `ready-to-merge`, a task in `proposal`, `implement`, `verify`, `code-review`, `qa` or `external-review` whose autonomy is missing or in conflict, a task from a disabled source, or one that cannot be read SHALL be reported with the reason, with no handoff, and exit code 3.

#### Scenario: Task not in grill-me

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110` and DOT-110 carries `personal`, `AFK` and `wrap-up`
- **THEN** the report says DOT-110 is in none of `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` and `ready-to-merge`, carries no handoff, and the process exits with code 3

### Requirement: Transition answers

Answer mode SHALL route an answer whose id names the transition to it and read the task again to know which transition it answers. A malformed id or a disabled source is `rejected`. A task in none of `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` and `ready-to-merge`, or no longer in the one the value answers, is `skipped`.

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

### Requirement: Valid transition answers

A transition answer SHALL be valid only as a single value: `AFK` or `HITL` for a task in `grill-me`; `implement` in `proposal`; `verify` in `implement`; `code-review` in `verify`; `qa` in `code-review`; `external-review` in `qa`; `wrap-up` in `external-review`; `merge@<head>` or `later` in `ready-to-merge`, as the ready to merge stage defines. Any other value SHALL be `rejected`.

#### Scenario: Value outside the options

- **WHEN** the answer to the transition question is `grill-me`
- **THEN** it is `rejected` and nothing is written

#### Scenario: Stage value answered for a merge

- **WHEN** the answer `wrap-up` arrives for a task carrying `ready-to-merge`
- **THEN** it is `rejected` and nothing is written

### Requirement: Approval question

The question for an `HITL` task in `proposal`, `implement`, `verify`, `code-review`, `qa` or `external-review` SHALL have the same id shape and step as the transition question, and the same header rule with `approval` in place of `autonomy`. Its text names the source, task id, title and labels, and says that the proposal, implementation, verification, code review, QA or external review is ready, for a task in each of those stages in that order.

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

### Requirement: Approval options

The approval question's options SHALL be `Approve`, with the value of the next stage, `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up`, and `Later`, with a null value, and it SHALL accept a single choice. It SHALL NOT ask for autonomy or scope.

#### Scenario: Options

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `proposal`
- **THEN** it offers `Approve` and `Later` only

#### Scenario: Later

- **WHEN** the human answers `Later`
- **THEN** no answer is applied and the task keeps `proposal`

#### Scenario: Approve value per stage

- **WHEN** the approval question is composed for a task in `proposal`, `implement`, `verify`, `code-review`, `qa` or `external-review`
- **THEN** `Approve` carries the value `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up` respectively

### Requirement: Persist mode

With `--persist <attempt-id>`, the run SHALL run no step and SHALL persist what that attempt's stage defines: for `grill-me`, the definition and the stage summary; for `proposal`, `implement`, `verify`, `code-review`, `qa` and `external-review`, the stage summary only. It SHALL require `--apply` and MAY be combined with `--json` only; any other flag with it, or a malformed attempt id, is a usage error. It SHALL exit 0 when the receipt is written and 3 otherwise. It takes no run lock.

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

### Requirement: Persist preconditions

Persist mode SHALL write nothing when the attempt is unknown, is not open, or belongs to a stage other than `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa` and `external-review`, or when its directory lacks a file its stage persists, or that file is empty: `definition.md` and `stage-summary.md` for `grill-me`, `stage-summary.md` for `proposal`, `implement`, `verify`, `code-review`, `qa` and `external-review`. It SHALL report the reason and exit 3.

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

### Requirement: The transition waits for the persistence receipt

Transition mode and a transition answer SHALL refuse a task that has an open attempt of the stage it is leaving, `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa` or `external-review`, whose directory holds no persistence receipt. Transition mode reports it with no handoff and exit code 3, and applies nothing. The answer is `rejected`, naming the attempt. A task with no open attempt of that stage SHALL be transitioned as before.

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

### Requirement: Leaving code-review needs the work finished

Transition mode and a transition answer SHALL refuse a task in `code-review` on the guards of a task in `verify`: an unchecked task of the change, uncommitted changes in the working tree, or commits the remote branch lacks, with the change found as the stage's prerequisites find it. Every reason that holds SHALL be reported, and nothing SHALL be written.

#### Scenario: Uncommitted fix

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `code-review` whose workspace has an uncommitted change
- **THEN** the report names the uncommitted changes, nothing is written, and the process exits with code 3

#### Scenario: Unpushed fix

- **WHEN** the answer `qa` arrives for a task in `code-review` whose branch has a commit its remote branch lacks
- **THEN** the answer is `rejected`, naming the unpushed commit, and the task keeps `code-review`

### Requirement: The transition waits for the publish receipt

Transition mode and a transition answer SHALL refuse a task in `code-review` or `qa` that has an open attempt of that stage whose directory holds no `published.json`, or one whose digest differs from the attempt's current `findings.json`. Transition mode reports it with no handoff and exit code 3; the answer is `rejected`, naming the attempt. A task with no open attempt of the stage SHALL be transitioned without this check.

#### Scenario: Never published

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `code-review` while attempt `linear:DOT-121:code-review:1` holds a persistence receipt and no `published.json`
- **THEN** nothing is written, the report names the attempt and the missing publish receipt, and the process exits with code 3

#### Scenario: Record changed after publishing

- **WHEN** a human round changed `findings.json` after the last publish of a `code-review` attempt, and the answer `qa` arrives
- **THEN** the answer is `rejected`, naming the attempt and saying its record is not published

#### Scenario: Published

- **WHEN** the attempt's `published.json` holds the digest of its current `findings.json`, the persistence receipt exists and the guards pass
- **THEN** the transition proceeds by the task's autonomy

#### Scenario: QA never published

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `qa` while attempt `linear:DOT-121:qa:1` holds a persistence receipt and no `published.json`
- **THEN** nothing is written, the report names the attempt and the missing publish receipt, and the process exits with code 3

### Requirement: Publish mode

With `--publish <attempt-id>`, the run SHALL run no step and SHALL publish that attempt's findings and walkthrough as the finding threads and the walkthrough define. It SHALL require `--apply` and MAY be combined with `--json` only; any other flag with it, or a malformed attempt id, is a usage error. It SHALL exit 0 when the publish receipt is written and 3 otherwise. It takes no run lock.

#### Scenario: Published

- **WHEN** the run is invoked with `--apply --publish linear:DOT-121:code-review:1` for a started attempt with a valid `findings.json` and an open pull request
- **THEN** no step runs, the threads are posted and read back, the receipt is written and the process exits with code 0

#### Scenario: Publish without apply

- **WHEN** the run is invoked with `--publish linear:DOT-121:code-review:1` and without `--apply`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: External review attempt published

- **WHEN** the run is invoked with `--apply --publish linear:DOT-121:external-review:1` for a started attempt with a valid `findings.json` and an open pull request
- **THEN** no step runs, the replies are posted and read back, the receipt is written and the process exits with code 0

#### Scenario: QA attempt published

- **WHEN** the run is invoked with `--apply --publish linear:DOT-121:qa:1` for a started attempt with a valid `findings.json` and an open pull request
- **THEN** no step runs, the threads and replies are posted and read back, the receipt is written and the process exits with code 0

### Requirement: Publish preconditions

Publish mode SHALL write nothing, and exit 3, when the attempt is unknown or not open, belongs to a stage other than `code-review`, `qa` and `external-review`, its directory lacks `findings.json`, the workspace branch has no open pull request, or the branch has commits its remote branch lacks, since a thread can only be anchored to pushed lines. It SHALL report the reason.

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

### Requirement: Log mode

With `--log <attempt-id>`, the run SHALL run no step and SHALL publish that attempt's logbook entry as the stage logbook defines. It SHALL require `--apply` and MAY be combined with `--json` only; any other flag with it, or a malformed attempt id, is a usage error. It SHALL write nothing when the attempt is unknown or not open, or its directory lacks `logbook-entry.md`. It SHALL exit 0 when the receipt is written and 3 otherwise. It takes no run lock.

#### Scenario: Entry logged

- **WHEN** the run is invoked with `--apply --log linear:DOT-121:grill-me:1` for a started attempt with a valid body and an open pull request
- **THEN** no step runs, the entry is published and read back, the receipt is written and the process exits with code 0

#### Scenario: Log mode without apply

- **WHEN** the run is invoked with `--log linear:DOT-121:grill-me:1` and without `--apply`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Body file missing

- **WHEN** the attempt's directory holds no `logbook-entry.md`
- **THEN** nothing is published, the report names the missing file and the process exits with code 3

#### Scenario: QA entry logged

- **WHEN** the run is invoked with `--apply --log linear:DOT-121:qa:1` for a started attempt with an open pull request, a published QA comment and a valid body that links to it
- **THEN** no step runs, the entry is published and read back, the receipt is written and the process exits with code 0

### Requirement: The transition into external-review marks the pull request ready

A transition whose next stage is `external-review` SHALL mark the task's pull request ready for review, unless it already is, before it writes any label, whichever stage the task leaves; no other transition SHALL mark it. When the marking fails, nothing SHALL be written and the transition is reported as not applied, so running it again repeats the marking. A task whose workspace this machine does not hold SHALL be transitioned without the marking, and the report SHALL say so.

#### Scenario: Code review approved

- **WHEN** the answer `qa` is applied to an `HITL` task in `code-review` whose pull request is a draft
- **THEN** the pull request is still a draft and the task carries `qa`

#### Scenario: Marking fails

- **WHEN** an `AFK` task in `qa` is transitioned and marking its pull request ready fails
- **THEN** the task keeps `qa`, the report names the failure, and the process exits with code 3

#### Scenario: Already ready

- **WHEN** the transition out of `qa` runs for a task whose pull request is not a draft
- **THEN** the pull request is unchanged and the transition is applied

#### Scenario: No workspace on this machine

- **WHEN** the transition out of `qa` runs for a task with no attempt record in the state directory
- **THEN** the labels are written, and the report says the pull request was not marked

#### Scenario: QA approved

- **WHEN** the answer `external-review` is applied to an `HITL` task in `qa` whose pull request is a draft and whose guards hold
- **THEN** the pull request is ready for review and the task carries `external-review`

### Requirement: Entering external-review needs no failed check

Transition mode and a transition answer SHALL refuse a task whose next stage is `external-review` when a check of its pull request's head commit has failed, naming each failed check. A check that has not ended SHALL NOT refuse it. A check run of a review bot is not a check of the pull request. The transition from `code-review` to `qa` SHALL NOT be refused for a check.

#### Scenario: Failed check

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `qa` whose head commit has the check `main` with the conclusion `failure`
- **THEN** the report names `main`, the pull request stays a draft, nothing is written, and the process exits with code 3

#### Scenario: Check still running

- **WHEN** the same transition runs while `main` is in progress and no check has failed
- **THEN** the transition is applied

#### Scenario: Failed check on the way to qa

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `code-review` whose head commit has the check `main` with the conclusion `failure` and whose other guards hold
- **THEN** the transition is applied, the task carries `qa` and the pull request stays a draft

### Requirement: Update check at the start of a run

A run in its pipeline mode, with or without `--task`, SHALL run one update check before its steps, with `--apply` when the run has it, and its steps SHALL run on the copy it runs from whatever the check finds. Answer mode, the loop's iterations, `--discard`, `--bootstrap-labels`, `--triage-questions`, `--transition`, `--persist`, `--pull-request`, `--log`, `--publish` and `--qa-comment` SHALL NOT run one.

#### Scenario: Run after a release

- **WHEN** the session runs 2.7.0, 2.8.0 is released, and the user runs `/autonomous:run --apply`
- **THEN** the run installs 2.8.0, its steps run on 2.7.0, and its report shows `autonomous 2.8.0 installed (this session runs 2.7.0) · /reload-plugins to load it here`

#### Scenario: Dry run after a release

- **WHEN** 2.8.0 is released and the user runs `/autonomous:run` without `--apply` from 2.7.0
- **THEN** nothing is installed and the report shows `update available: 2.7.0 → 2.8.0`

#### Scenario: Answer mode

- **WHEN** the agent runs the runner with `--apply --answer` after a round of questions
- **THEN** no update check runs

#### Scenario: Mode of a stage session

- **WHEN** a stage session runs the runner with `--apply --persist <attempt>`
- **THEN** no update check runs

#### Scenario: Iteration of the loop

- **WHEN** the loop runs an iteration
- **THEN** the iteration runs no update check of its own; the loop runs its own between iterations

## ADDED Requirements

### Requirement: Leaving qa needs the work finished and a current QA comment

Transition mode and a transition answer SHALL refuse a task in `qa` on the guards of a task in `code-review`, and also when an open attempt of the stage has no `qa-published.json`, or one whose digest differs from the attempt's current `qa.json`. Every reason that holds SHALL be reported, nothing SHALL be written, and the pull request SHALL stay a draft. A task with no open attempt of the stage SHALL be transitioned without the receipt checks.

#### Scenario: Uncommitted fix

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `qa` whose workspace has an uncommitted change
- **THEN** the report names the uncommitted changes, nothing is written, and the process exits with code 3

#### Scenario: QA comment never published

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `qa` while attempt `linear:DOT-121:qa:1` holds a persistence receipt and a current publish receipt, and no `qa-published.json`
- **THEN** nothing is written, the pull request stays a draft, the report names the attempt and the missing QA comment receipt, and the process exits with code 3

#### Scenario: QA comment out of date

- **WHEN** the answer `external-review` arrives for a task in `qa` whose open attempt changed `qa.json` after its QA comment was published
- **THEN** the answer is `rejected`, naming the attempt and saying its QA comment is not current, and the task keeps `qa`

#### Scenario: HITL task with a guard that fails

- **WHEN** `--apply --transition linear:DOT-121` runs for an `HITL` task in `qa` whose open attempt has no QA comment receipt
- **THEN** no approval question is emitted, the report names the missing QA comment receipt, and the process exits with code 3

#### Scenario: QA skip

- **WHEN** the open attempt ended in a QA skip and holds a persistence receipt, a current publish receipt and a current receipt of its short QA comment, and the workspace is clean and pushed
- **THEN** the guards pass as for a QA that ran its scenarios

#### Scenario: Everything in place

- **WHEN** the open attempt holds a persistence receipt, a current publish receipt and a current QA comment receipt, every task of the change is checked, the working tree is clean, the branch is pushed and no check has failed
- **THEN** the transition proceeds by the task's autonomy

### Requirement: Leaving qa needs no failed scenario

Transition mode and a transition answer SHALL refuse a task in `qa`, whatever its autonomy, when an open attempt of the stage has a current QA comment receipt and its `qa.json` holds a scenario whose verdict is `failed`, or cannot be read as a valid record. The reason SHALL name the attempt and each failed scenario. Nothing SHALL be written, and the pull request SHALL stay a draft.

#### Scenario: Failed scenario

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `qa` whose open attempt's current `qa.json` holds the scenario `s6` with the verdict `failed`
- **THEN** nothing is written, the pull request stays a draft, the report names the attempt and `s6`, and the process exits with code 3

#### Scenario: HITL task with a failed scenario

- **WHEN** `--apply --transition linear:DOT-121` runs for an `HITL` task in `qa` whose open attempt's current `qa.json` holds the scenario `s6` with the verdict `failed`
- **THEN** no approval question is emitted, the report names `s6`, and the process exits with code 3

#### Scenario: Flaky scenario

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `qa` whose open attempt's current `qa.json` holds the scenario `s4` with the verdict `flaky` and no failed scenario
- **THEN** the scenario is no reason to refuse the transition, and the task leaves `qa`

#### Scenario: Record that cannot be read

- **WHEN** the open attempt's QA comment receipt is current and its `qa.json` is not a valid record
- **THEN** the transition is refused, and the reason names the attempt and says its verdicts cannot be read

### Requirement: QA comment mode

With `--qa-comment <attempt-id>`, the run SHALL run no step and SHALL publish that attempt's QA comment on its pull request as the QA evidence defines. It SHALL require `--apply` and MAY be combined with `--json` only; any other flag with it, or a malformed attempt id, is a usage error. It SHALL exit 0 when the QA comment receipt is written and 3 otherwise. It takes no run lock.

#### Scenario: QA comment published

- **WHEN** the run is invoked with `--apply --qa-comment linear:DOT-121:qa:1` for a started attempt with a valid `qa.json`, an open pull request and a pushed branch
- **THEN** no step runs, the QA comment is published and read back, the receipt is written and the process exits with code 0

#### Scenario: QA comment already published

- **WHEN** the same command runs again and the pull request already holds the attempt's QA comment for the current `qa.json`
- **THEN** nothing is posted, the receipt is there and the process exits with code 0

#### Scenario: QA comment mode without apply

- **WHEN** the run is invoked with `--qa-comment linear:DOT-121:qa:1` and without `--apply`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Combined with another mode

- **WHEN** the run is invoked with `--apply --qa-comment linear:DOT-121:qa:1 --publish linear:DOT-121:qa:1`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Malformed attempt id

- **WHEN** the run is invoked with `--apply --qa-comment DOT-121`
- **THEN** the run prints a usage message and exits with code 1

### Requirement: QA comment preconditions

QA comment mode SHALL write nothing, and exit 3, when the attempt is unknown or not open, belongs to a stage other than `qa`, its directory lacks `qa.json`, the workspace branch has no open pull request, or the branch has commits its remote branch lacks, since the comment names the commit tested. It SHALL report the reason.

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

### Requirement: QA comment report

With `--json`, QA comment mode SHALL print one JSON document identified by `schema: "autonomous.qa-comment.v1"`. It holds the start time, the outcome, the attempt id, the task, the pull request, the comment's URL or null, whether the comment was published now or was already there, the commit tested, the attachments uploaded, the reasons, and the receipt's path when one was written. Without `--json`, it is a text report of the same information.

#### Scenario: QA comment JSON report

- **WHEN** the run is invoked with `--apply --qa-comment <attempt-id> --json` and the comment is published
- **THEN** stdout contains exactly one JSON document with `schema` equal to `autonomous.qa-comment.v1`, the comment's URL, the commit tested and the receipt's path

#### Scenario: Refused attempt

- **WHEN** the run is invoked with `--apply --qa-comment <attempt-id> --json` for an attempt of the `verify` stage
- **THEN** the JSON document carries a reason naming the stage, a null comment URL and no receipt
