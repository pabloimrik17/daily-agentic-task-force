# Spec Delta

## ADDED Requirements

### Requirement: A GitHub task whose text is not trusted goes to the grill

For a GitHub task with no stage label whose description or title is not trusted, as the trusted descriptions define it, the step SHALL derive the stage `grill-me` with confidence 1, tier `code` and a reason naming what is not trusted. No judgement SHALL be requested for its autonomy, no autonomy SHALL be derived, and an autonomy label it already carries SHALL stay and SHALL NOT make the stage `proposal`. Its scope SHALL be decided as for any other task.

#### Scenario: Stranger's unlabelled issue

- **WHEN** a run finds a stranger's GitHub issue with no autonomy and no stage label
- **THEN** `grill-me` is derived with tier `code`, and the model is not asked for its autonomy

#### Scenario: Autonomy already present

- **WHEN** a stranger's GitHub issue carries `personal` and `AFK` and no stage label
- **THEN** `grill-me` is derived, not `proposal`, and `AFK` stays

#### Scenario: Alias for the autonomy

- **WHEN** a stranger's GitHub issue carries an alias for `AFK` and no stage label
- **THEN** `grill-me` is derived, and neither `AFK` nor `proposal` is

#### Scenario: Marked task

- **WHEN** a stranger's GitHub issue carries `personal` and `triage-me` and no stage label
- **THEN** `grill-me` is derived, its autonomy is not listed for the human, and with `--apply` the mark is removed

#### Scenario: Scope without evidence

- **WHEN** a stranger's GitHub issue also lacks a scope, and no rule decides it
- **THEN** the model is asked for its scope only

#### Scenario: Task already in a stage

- **WHEN** a stranger's GitHub issue carries `proposal`
- **THEN** triage does not read who wrote its text, and the stage's prerequisites decide

### Requirement: A failed read of the writers leaves the task undecided

When who wrote a GitHub task's text cannot be read, the step SHALL derive neither its autonomy nor its stage in that run, SHALL request no judgement for its autonomy, and SHALL report the task as not judged with the error. The rest of the step SHALL go on.

#### Scenario: Read fails for one task

- **WHEN** the read fails for an issue that carries `AFK` and no stage label
- **THEN** no stage is written to it, it is reported as not judged with the command that failed, and the other tasks are triaged as usual

## MODIFIED Requirements

### Requirement: Derive labels by rule first, then by judgement

For a missing group, the step SHALL first apply the contract's evidence: a structural rule or an alias yields its label with confidence 1 and tier `code`. For a scope or autonomy group that no rule decides, it SHALL obtain a judgement, tier `llm`, from an LLM run in print mode with a JSON schema, given the task's title, description, existing labels and source, and returning per group the labels, a confidence between 0 and 1 and a one-sentence reason. The stage group SHALL never be judged.

#### Scenario: Scope by structural rule

- **WHEN** a Linear task lacks a scope label and the configuration makes Linear `personal`
- **THEN** `personal` is derived with confidence 1 and reason naming the rule

#### Scenario: Entry by judgement

- **WHEN** a task lacks an autonomy label and a stage label, and no evidence decides its autonomy
- **THEN** the LLM is asked and its autonomy decision, confidence and reason are recorded for that task

### Requirement: The stage follows the autonomy

Except for a GitHub task whose text is not trusted, a missing stage SHALL be derived as `proposal`, with confidence 1 and tier `code`, when the task carries an autonomy label or one is eligible for writing in the same run. When the autonomy decision is `grill-me`, the stage SHALL be `grill-me` and no autonomy is written. A missing stage SHALL never be judged or asked on its own: while the autonomy is undecided, the stage stays missing.

#### Scenario: Stage by rule

- **WHEN** a task carries `work` and `AFK` and no stage label
- **THEN** `proposal` is derived with confidence 1, tier `code`, and a reason naming `AFK`

#### Scenario: Stage after a rule-derived autonomy

- **WHEN** a Beads task carrying `work` and the alias `human` for `HITL` has no autonomy and no stage label
- **THEN** `HITL` and `proposal` are both derived with confidence 1

#### Scenario: Grill decided by judgement

- **WHEN** a task with no autonomy and no stage label is judged `grill-me` at 0.97
- **THEN** `grill-me` is eligible and no autonomy label and no `proposal` are derived

#### Scenario: Autonomy left for the human

- **WHEN** a task with no autonomy and no stage label is judged `AFK` at 0.8
- **THEN** neither `AFK` nor `proposal` is written, and the autonomy group is listed for the human
