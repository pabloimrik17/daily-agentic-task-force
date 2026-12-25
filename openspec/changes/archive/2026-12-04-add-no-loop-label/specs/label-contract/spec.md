## MODIFIED Requirements

### Requirement: One spelling per label

Each label SHALL have exactly one spelling, used verbatim on every tracker: `work`, `personal`, `AFK`, `HITL`, `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up`, `ready-to-merge`, `taken`, `triage-me`, `no-loop`. Matching SHALL be exact and case-sensitive; a label that differs only in case or spacing (for example `Grill Me`) is not the contract label.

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

## ADDED Requirements

### Requirement: The no-loop label

The contract SHALL include a `no-loop` label that belongs to no group. It is never required, never missing and never in conflict, and label triage SHALL neither derive it nor ask about it. It SHALL mean that a person has chosen that only a named launch, one that gives the task by name, starts the task's stages, and that selection never chooses the task while it carries the label.

#### Scenario: Task without no-loop

- **WHEN** a task carries `work`, `AFK` and `proposal` and no `no-loop`
- **THEN** it is complete for every group and nothing reports `no-loop` as missing

#### Scenario: Triage of a task that carries no-loop

- **WHEN** label triage judges a task that carries `personal` and `no-loop` and no autonomy or stage label
- **THEN** it judges the autonomy and stage groups as for any task, and neither proposes nor asks about `no-loop`

### Requirement: Who sets the no-loop label

Only a person SHALL add or remove `no-loop`. The runner SHALL NOT add or remove it, whether it launches a session, applies a transition, finalises an attempt, answers a question or closes a task.

#### Scenario: Transition of a task that carries no-loop

- **WHEN** a transition moves a task that carries `personal`, `HITL`, `implement` and `no-loop` to `verify`
- **THEN** the task still carries `no-loop`

#### Scenario: Launch by name

- **WHEN** the runner launches a managed session for a supplied task that carries `no-loop`, and the attempt is later finalised
- **THEN** the task carries `no-loop` throughout, and the runner never adds or removes it

### Requirement: The no-loop label has no aliases and is bootstrapped

The configuration SHALL NOT declare aliases for `no-loop`. The label bootstrap SHALL create `no-loop` like every other contract label, with colour `#374151`.

#### Scenario: Alias for no-loop

- **WHEN** the configuration declares a Beads alias for `no-loop`
- **THEN** the configuration is rejected with the alias's path

#### Scenario: Bootstrap of no-loop on Linear

- **WHEN** Linear lacks `no-loop` and the bootstrap runs
- **THEN** `no-loop` is created at workspace level with colour `#374151` and reported as created

#### Scenario: Bootstrap of no-loop on GitHub

- **WHEN** a configured GitHub repository lacks `no-loop` and the bootstrap runs
- **THEN** `no-loop` is created with colour `#374151` and reported as created
