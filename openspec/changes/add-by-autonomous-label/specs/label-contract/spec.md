# Spec Delta

## ADDED Requirements

### Requirement: The by-autonomous label

The contract SHALL include a `by-autonomous` label that belongs to no group. It is never required, never missing and never in conflict. It SHALL mean that the runner has launched at least one attempt of the task, whether selection or a named launch chose the task and however the attempt ended.

#### Scenario: Task without by-autonomous

- **WHEN** a task carries `work`, `AFK` and `proposal` and no `by-autonomous`
- **THEN** it is complete for every group and nothing reports `by-autonomous` as missing

#### Scenario: Task with by-autonomous

- **WHEN** a task carries `personal`, `HITL`, `implement` and `by-autonomous`
- **THEN** it is complete for every group and nothing reports `by-autonomous` as in conflict

### Requirement: Who sets the by-autonomous label

The runner SHALL add `by-autonomous` to a task only when it launches an attempt of it, and SHALL never remove it: not in a transition, a return, a discard, a finalisation, an answer, a close or a merge. Label triage SHALL never add it.

#### Scenario: Transition

- **WHEN** a transition moves a task that carries `personal`, `AFK`, `implement` and `by-autonomous` to `verify`
- **THEN** the task still carries `by-autonomous`

#### Scenario: Discarded attempt

- **WHEN** the only attempt of a task that carries `by-autonomous` is discarded
- **THEN** `taken` is removed and the task still carries `by-autonomous`

#### Scenario: Merged and closed

- **WHEN** the pull request of a task that carries `ready-to-merge` and `by-autonomous` is merged and the runner closes the task
- **THEN** `ready-to-merge` is removed and the closed task still carries `by-autonomous`

### Requirement: Triage and selection ignore by-autonomous

Label triage SHALL neither derive, propose nor ask about `by-autonomous`. Selection SHALL NOT choose, exclude or order a task by it. Neither the prompt of the triage judgement nor that of the selection comparison SHALL show it. On Beads it SHALL NOT count as a signal of the task's repository.

#### Scenario: Triage of a task that carries by-autonomous

- **WHEN** label triage judges a task that carries `personal` and `by-autonomous` and no autonomy or stage label
- **THEN** it judges the autonomy and stage groups as for any task, the judgement's prompt does not hold `by-autonomous`, and nothing proposes or asks about it

#### Scenario: Selection between two tasks

- **WHEN** two candidates differ only in that one carries `by-autonomous`
- **THEN** neither is excluded for it, and the comparison's prompt gives both the same labels

#### Scenario: Repository of a Beads task

- **WHEN** a Beads task carries `work`, `AFK`, `proposal`, `by-autonomous` and `monolab`, and `monolab` is a repository under the workspace root
- **THEN** the repository is inferred from `monolab` alone

### Requirement: The by-autonomous label has no aliases and is bootstrapped

The configuration SHALL NOT declare aliases for `by-autonomous`, nor use it as an alias of another label. The label bootstrap SHALL create or recolour it on Linear at workspace level and on each configured GitHub repository, with colour `#7c3aed`, and SHALL do nothing for it on Beads.

#### Scenario: Alias for by-autonomous

- **WHEN** the configuration declares a Linear alias for `by-autonomous`
- **THEN** the configuration is rejected with the alias's path

#### Scenario: Alias value

- **WHEN** the configuration lists `by-autonomous` as an alias of `AFK`
- **THEN** the configuration is rejected with the path of `AFK`'s aliases

#### Scenario: Bootstrap on GitHub

- **WHEN** a configured GitHub repository lacks `by-autonomous` and the bootstrap runs
- **THEN** it is created there with colour `#7c3aed` and reported as created

#### Scenario: Bootstrap on Beads

- **WHEN** the bootstrap processes Beads
- **THEN** it reports that Beads needs no label creation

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

### Requirement: Colour of each label

Each label SHALL have one colour, applied on trackers that support colour: `AFK` `#5e6ad2`, `HITL` `#eb5757`, `grill-me` `#f2994a`, `proposal` `#bb87fc`, `implement` `#26b5ce`, `verify` `#d6409f`, `code-review` `#a3e635`, `qa` `#0d9488`, `external-review` `#8b5e3c`, `wrap-up` `#64748b`, `ready-to-merge` `#15803d`, `work` `#2f80ed`, `personal` `#27ae60`, `taken` `#95a2b3`, `bug` `#d73a4a`, `by-autonomous` `#7c3aed`. A tracker without label colours SHALL carry the name only.

#### Scenario: Tracker without colours

- **WHEN** the contract is applied to Beads
- **THEN** labels are matched by name and no colour is involved

#### Scenario: implement bootstrapped

- **WHEN** Linear lacks `implement` and the bootstrap runs
- **THEN** `implement` is created at workspace level with colour `#26b5ce` and reported as created

#### Scenario: verify bootstrapped

- **WHEN** Linear lacks `verify` and the bootstrap runs
- **THEN** `verify` is created at workspace level with colour `#d6409f` and reported as created

#### Scenario: code-review bootstrapped

- **WHEN** Linear lacks `code-review` and the bootstrap runs
- **THEN** `code-review` is created at workspace level with colour `#a3e635` and reported as created

#### Scenario: external-review bootstrapped

- **WHEN** Linear lacks `external-review` and the bootstrap runs
- **THEN** `external-review` is created at workspace level with colour `#8b5e3c` and reported as created

#### Scenario: Declared stage labels bootstrapped

- **WHEN** Linear lacks `qa`, `external-review`, `wrap-up` and `ready-to-merge` and the bootstrap runs
- **THEN** each is created at workspace level with its colour and reported as created

#### Scenario: bug bootstrapped

- **WHEN** Linear lacks `bug` and the bootstrap runs
- **THEN** `bug` is created at workspace level with colour `#d73a4a` and reported as created

#### Scenario: by-autonomous bootstrapped

- **WHEN** Linear lacks `by-autonomous` and the bootstrap runs
- **THEN** `by-autonomous` is created at workspace level with colour `#7c3aed` and reported as created
