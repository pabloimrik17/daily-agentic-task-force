# Spec Delta

## MODIFIED Requirements

### Requirement: One spelling per label

Each label SHALL have exactly one spelling, used verbatim on every tracker: `work`, `personal`, `AFK`, `HITL`, `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up`, `ready-to-merge`, `taken`, `triage-me`, `no-loop`, `bug`, `by-autonomous`. On a task, matching SHALL be exact and case-sensitive; a label that differs only in case or spacing (for example `Grill Me`) is not the contract label. On a pull request, `pull-request-labels` says how names compare.

#### Scenario: Near-miss spelling

- **WHEN** a Linear task carries `Grill Me` and the configuration declares no alias for it
- **THEN** the task is untagged for the stage group

#### Scenario: Near-miss taken

- **WHEN** a task carries `Taken`
- **THEN** it is not taken

#### Scenario: Near-miss proposal

- **WHEN** a task carries `Proposal`
- **THEN** the task is untagged for the stage group

#### Scenario: Near-miss code-review

- **WHEN** a task carries `Code Review` and the configuration declares no alias for it
- **THEN** the task is untagged for the stage group

#### Scenario: Near-miss external-review

- **WHEN** a task carries `External Review` and the configuration declares no alias for it
- **THEN** the task is untagged for the stage group

#### Scenario: Near-miss no-loop

- **WHEN** a task carries `No-Loop`
- **THEN** it is not excluded as no-loop

#### Scenario: Near-miss bug

- **WHEN** a Linear task carries `Bug` and not `bug`
- **THEN** it is not a bug task

#### Scenario: Near-miss by-autonomous

- **WHEN** a launched task carries `By-Autonomous` and not `by-autonomous`
- **THEN** it does not count as carrying the label, and the launch tries to add `by-autonomous`

### Requirement: Aliases are evidence, never removed

The configuration MAY declare, per source, alias labels that count as evidence for one contract label (for example Beads `nazaries` for `work`, `human` for `HITL`). An alias SHALL NOT count as the contract label being present. The system SHALL NOT remove, rename or replace an alias or any other label outside the contract. On a task, apart from a transition, the removal of `taken` and the removal of `triage-me` by label triage, it only adds contract labels.

#### Scenario: Alias present

- **WHEN** a Beads task carries `nazaries` and no scope label
- **THEN** it is untagged for the scope group, with `nazaries` recorded as evidence for `work`

#### Scenario: Alias kept by a transition

- **WHEN** a transition moves a Beads task carrying `nazaries`, `work` and `grill-me` to `proposal`
- **THEN** the task still carries `nazaries` and `work`

### Requirement: Triage and selection ignore whether a task is a bug

Label triage SHALL neither derive, propose nor ask about `bug`, and SHALL NOT use whether a task is a bug. Selection SHALL NOT choose, exclude or order a task by whether it is a bug, and stage sessions SHALL advance a bug task like any other.

#### Scenario: Triage of a Linear bug task

- **WHEN** label triage judges a Linear task that carries `personal` and `bug` and no autonomy or stage label
- **THEN** it judges the autonomy and stage groups as for any task, and neither proposes nor asks about `bug`

#### Scenario: Selection of a Beads bug task

- **WHEN** two Beads tasks in `proposal` differ only in that one has type `bug`
- **THEN** selection judges and orders them as it would two tasks of the same type

### Requirement: Who sets the bug label

The runner SHALL add and remove `bug` only on pull requests, where it follows whether the task is a bug task. It SHALL NOT add or remove `bug` on a task, nor change a task's type, whether it launches a session, applies a transition, finalises an attempt, answers a question or closes a task.

#### Scenario: Transition of a Linear bug task

- **WHEN** a transition moves a Linear task that carries `work`, `HITL`, `implement` and `bug` to `verify`
- **THEN** the task still carries `bug`

#### Scenario: Pull request of a task that is no longer a bug

- **WHEN** a Linear task whose `bug` a person removed is launched, and its open pull request carries `bug`
- **THEN** `bug` is removed from the pull request, and the runner writes no `bug` to the task
