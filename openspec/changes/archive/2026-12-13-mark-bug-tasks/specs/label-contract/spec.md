## MODIFIED Requirements

### Requirement: One spelling per label

Each label SHALL have exactly one spelling, used verbatim on every tracker: `work`, `personal`, `AFK`, `HITL`, `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up`, `ready-to-merge`, `taken`, `triage-me`, `no-loop`, `bug`. Matching SHALL be exact and case-sensitive; a label that differs only in case or spacing (for example `Grill Me`) is not the contract label.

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

### Requirement: Colour of each label

Each label SHALL have one colour, applied on trackers that support colour: `AFK` `#5e6ad2`, `HITL` `#eb5757`, `grill-me` `#f2994a`, `proposal` `#bb87fc`, `implement` `#26b5ce`, `verify` `#d6409f`, `code-review` `#a3e635`, `qa` `#0d9488`, `external-review` `#8b5e3c`, `wrap-up` `#64748b`, `ready-to-merge` `#15803d`, `work` `#2f80ed`, `personal` `#27ae60`, `taken` `#95a2b3`, `bug` `#d73a4a`. A tracker without label colours SHALL carry the name only.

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

### Requirement: Label bootstrap

On request, the system SHALL make every contract label exist on every enabled source with the contract's colour. It lists the source's labels, creates each missing contract label with its colour where the tracker supports colour, and recolours each existing contract label whose colour differs, reporting it as recoloured. It SHALL never touch a label outside the contract, rename a label or delete one.

#### Scenario: Label present with another colour

- **WHEN** GitHub repository `dotfiles` has `AFK` in colour `#000000`
- **THEN** its colour is changed to `#5e6ad2` and it is reported as recoloured

#### Scenario: Label outside the contract

- **WHEN** GitHub repository `dotfiles` has a label `enhancement` in any colour
- **THEN** the bootstrap leaves it untouched and does not report it

## ADDED Requirements

### Requirement: The bug label

The contract SHALL include a `bug` label that belongs to no group. It is never required, never missing and never in conflict. It SHALL mean that the pull request, or on Linear the task, belongs to a bug task. A task that carries it SHALL keep every other contract label it carries.

#### Scenario: Bug task with its usual labels

- **WHEN** a Linear task carries `work`, `AFK`, `proposal` and `bug`
- **THEN** it is complete for every group and nothing reports `bug` as missing or in conflict

#### Scenario: Task without bug

- **WHEN** a task carries `personal`, `HITL` and `implement` and no `bug`
- **THEN** it is complete for every group and nothing reports `bug` as missing

### Requirement: Each tracker marks a bug task by its own means

A task SHALL be a bug task when its tracker marks it as one: on Beads its type is `bug`, on GitHub its issue type is `Bug`, and on Linear it carries the label `bug`, matched exactly. No other label or field SHALL make a task a bug task.

#### Scenario: Beads task typed bug

- **WHEN** a Beads task has type `bug` and carries no `bug` label
- **THEN** it is a bug task

#### Scenario: Beads task labelled bug

- **WHEN** a Beads task has type `task` and carries the label `bug`
- **THEN** it is not a bug task

#### Scenario: GitHub issue of type Bug

- **WHEN** a GitHub issue has issue type `Bug` and no `bug` label
- **THEN** it is a bug task

#### Scenario: GitHub issue labelled bug without a type

- **WHEN** a GitHub issue has no issue type and carries the label `bug`
- **THEN** it is not a bug task

#### Scenario: Linear issue labelled bug

- **WHEN** a Linear issue carries the label `bug`
- **THEN** it is a bug task

### Requirement: Triage and selection ignore whether a task is a bug

Label triage SHALL neither derive, propose nor ask about `bug`, and SHALL NOT read whether a task is a bug. Selection SHALL NOT choose, exclude or order a task by whether it is a bug, and stage sessions SHALL advance a bug task like any other.

#### Scenario: Triage of a Linear bug task

- **WHEN** label triage judges a Linear task that carries `personal` and `bug` and no autonomy or stage label
- **THEN** it judges the autonomy and stage groups as for any task, and neither proposes nor asks about `bug`

#### Scenario: Selection of a Beads bug task

- **WHEN** two Beads tasks in `proposal` differ only in that one has type `bug`
- **THEN** selection judges and orders them as it would two tasks of the same type

### Requirement: Who sets the bug label

The runner SHALL add `bug` only to a pull request it opens for a bug task. It SHALL NOT add or remove `bug` on a task, nor change a task's type, whether it launches a session, applies a transition, finalises an attempt, answers a question or closes a task.

#### Scenario: Transition of a Linear bug task

- **WHEN** a transition moves a Linear task that carries `work`, `HITL`, `implement` and `bug` to `verify`
- **THEN** the task still carries `bug`

### Requirement: The bug label has no aliases and is bootstrapped

The configuration SHALL NOT declare aliases for `bug`. The label bootstrap SHALL create or recolour `bug` on Linear at workspace level and on each configured GitHub repository, with colour `#d73a4a`, and SHALL do nothing for it on Beads. It SHALL NOT read, create or change GitHub issue types.

#### Scenario: Alias for bug

- **WHEN** the configuration declares a Linear alias for `bug`
- **THEN** the configuration is rejected with the alias's path

#### Scenario: Bootstrap of bug on GitHub

- **WHEN** a configured GitHub repository has `bug` in colour `#ee0701`
- **THEN** `bug` is recoloured to `#d73a4a` and reported as recoloured

#### Scenario: Bootstrap on Beads

- **WHEN** the bootstrap processes Beads
- **THEN** it reports that Beads needs no label creation, and no Beads task's type or labels change

### Requirement: The bootstrap never duplicates a case variant

When a contract label is missing but a label whose name differs from it only in case exists where the bootstrap would look for it, the bootstrap SHALL create nothing for that label and SHALL report it as failed, naming the variant for a person to rename. It SHALL leave the variant untouched.

#### Scenario: Case variant on Linear

- **WHEN** Linear has a workspace label `Bug` and no `bug`, and the bootstrap runs
- **THEN** no `bug` is created, `Bug` is left untouched, and `bug` is reported as failed with a note naming `Bug` to rename by hand

#### Scenario: Case variant renamed

- **WHEN** a person has renamed Linear's `Bug` to `bug`, in colour `#eb5757`, and the bootstrap runs
- **THEN** `bug` is recoloured to `#d73a4a` and reported as recoloured
