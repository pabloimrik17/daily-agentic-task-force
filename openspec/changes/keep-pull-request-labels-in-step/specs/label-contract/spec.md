# Spec Delta

## MODIFIED Requirements

### Requirement: Aliases are evidence, never removed

The configuration MAY declare, per source, alias labels that count as evidence for one contract label (for example Beads `nazaries` for `work`, `human` for `HITL`). An alias SHALL NOT count as the contract label being present. The system SHALL NOT remove, rename or replace an alias or any other label outside the contract. On a task, apart from a transition, the removal of `taken` and the removal of `triage-me` by label triage, it only adds contract labels.

#### Scenario: Alias present

- **WHEN** a Beads task carries `nazaries` and no scope label
- **THEN** it is untagged for the scope group, with `nazaries` recorded as evidence for `work`

#### Scenario: Alias kept by a transition

- **WHEN** a transition moves a Beads task carrying `nazaries`, `work` and `grill-me` to `proposal`
- **THEN** the task still carries `nazaries` and `work`

### Requirement: Who sets the bug label

The runner SHALL add and remove `bug` only on pull requests, where it follows whether the task is a bug task. It SHALL NOT add or remove `bug` on a task, nor change a task's type, whether it launches a session, applies a transition, finalises an attempt, answers a question or closes a task.

#### Scenario: Transition of a Linear bug task

- **WHEN** a transition moves a Linear task that carries `work`, `HITL`, `implement` and `bug` to `verify`
- **THEN** the task still carries `bug`

#### Scenario: Pull request of a task that is no longer a bug

- **WHEN** a Linear task whose `bug` a person removed is launched, and its open pull request carries `bug`
- **THEN** `bug` is removed from the pull request, and the runner writes no `bug` to the task
