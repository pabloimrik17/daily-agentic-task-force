# label-at-creation Specification

## Purpose

Applies the label contract when a task is created in Linear, Beads or GitHub. The creating session sets one label from each group at creation time, with the same meaning and threshold the triage step uses, and asks the user for what it is not sure about, without ever blocking creation.

## Requirements

### Requirement: When the skill applies

The `autonomous` plugin SHALL provide a skill that a session loads when it is about to create an issue or task in Linear, Beads or GitHub, whatever tool it uses for the write (the tracker's CLI or an MCP server). The skill SHALL NOT apply to other tracker operations: reading, editing or relabelling an existing task, commenting, closing, or opening a pull request.

#### Scenario: Beads task requested

- **WHEN** the user asks the session to create a Beads task
- **THEN** the skill is loaded before the task is created

#### Scenario: Pull request requested

- **WHEN** the user asks the session to open a pull request for the current branch
- **THEN** the skill is not loaded

#### Scenario: Comment on an existing issue

- **WHEN** the user asks the session to comment on an existing Linear issue
- **THEN** the skill is not loaded

### Requirement: Creation is never blocked or altered

The skill SHALL only add labels to a creation the session performs anyway. It SHALL NOT decide whether a task is created or in which tracker, SHALL NOT change the task's title, description, parent or any field other than its labels, and SHALL NOT prevent or postpone the creation beyond asking the user about labels.

#### Scenario: Nothing is certain and nobody can answer

- **WHEN** no group reaches the threshold and the session cannot ask the user
- **THEN** the task is still created, with the fields the session intended and no contract label it was not confident about

### Requirement: One source for meaning and threshold

The skill SHALL judge labels against the criteria text that the `label-triage` judgement prompt embeds, received verbatim from the helper, and SHALL NOT restate the meanings of the labels in its own words. The confidence threshold SHALL be the `judgement.threshold` of the user configuration, applied by the helper, never a value written in the skill.

#### Scenario: Criteria edited

- **WHEN** the criteria file changes
- **THEN** the triage judgement prompt and the text the skill receives both carry the new wording, without editing the skill

#### Scenario: Threshold changed

- **WHEN** the configuration's `judgement.threshold` is changed from 0.95 to 0.9
- **THEN** a judgement at 0.92 is applied at creation, as it would be by the triage step

### Requirement: Helper reports the state of each group

The plugin SHALL provide a helper, run with `bun`, whose `prepare` mode takes the tracker (`linear`, `beads` or `github`), the repository for GitHub, and the labels the task will carry at creation, whether named by the user or inherited from a parent task. It SHALL print the criteria text, then one entry per group of the contract: present, derived from evidence (the labels and the evidence that gives them), in conflict, or to be judged.

#### Scenario: Labels named by the user

- **WHEN** the user asks for a task labelled `HITL`
- **THEN** autonomy is reported as present with `HITL`, and stage as derived `proposal`

#### Scenario: Labels inherited from a parent

- **WHEN** a Beads task is about to be created under a parent that carries `work` and `AFK`, and Beads will copy those labels to it
- **THEN** scope and autonomy are reported as present, and stage as derived `proposal`

#### Scenario: Both scopes named

- **WHEN** the labels the task will carry include `work` and `personal`
- **THEN** scope is reported in conflict

### Requirement: Helper reports the stage from the autonomy

The helper SHALL report the stage as derived `proposal` when the autonomy is present or derived, and as following the autonomy judgement when the autonomy is to be judged. For a task that will carry `grill-me`, the helper SHALL NOT report the autonomy as to be judged.

#### Scenario: Grill named by the user

- **WHEN** the user asks for a task labelled `grill-me`
- **THEN** stage is reported as present with `grill-me`, and autonomy needs no judgement

### Requirement: Helper derives evidence from the configuration

Evidence SHALL come from the contract's aliases and structural rules in the user configuration. A GitHub structural rule SHALL apply only to the repositories listed in the configuration. For any other repository, the helper SHALL derive no structural evidence and SHALL say that the contract labels may not exist there.

#### Scenario: Linear with a structural rule

- **WHEN** the configuration makes every Linear task `personal` and a Linear task is about to be created with no labels
- **THEN** scope is reported as derived `personal` by that rule, autonomy as to be judged, and stage as following the autonomy

#### Scenario: Unconfigured GitHub repository

- **WHEN** a GitHub issue is about to be created in a repository missing from the configured list, whose rule makes GitHub `personal`
- **THEN** scope is reported as to be judged, and the output says the contract labels may not exist in that repository

### Requirement: Helper decides what to apply and what to ask

The helper's `decide` mode SHALL take the same inputs plus the creating agent's judgement for each group to be judged, as labels and a confidence between 0 and 1. It SHALL print the labels to apply and, for every other group, the group to ask about with its labels and a reason. Each group SHALL be decided independently, except that the stage follows the autonomy.

#### Scenario: One group applied, one asked

- **WHEN** scope is derived by rule and autonomy is judged at 0.6
- **THEN** the scope label is applied and autonomy is asked about

### Requirement: When a group is applied

A group SHALL be applied when it is present and valid, when it is derived from evidence, or when it is judged at or above the threshold and valid under the contract. An applied `AFK` or `HITL` SHALL bring `proposal` with it when no stage label is named; an applied `grill-me` judgement SHALL apply `grill-me` only.

#### Scenario: Confident entry

- **WHEN** autonomy is judged `AFK` at 0.97, the threshold is 0.95 and no stage label is named
- **THEN** `AFK` and `proposal` are in the labels to apply

#### Scenario: Grill judged

- **WHEN** autonomy is judged `grill-me` at 0.97 and no stage label is named
- **THEN** `grill-me` is applied, and no autonomy label and no `proposal`

### Requirement: When a group is asked about

A group SHALL be asked about when:

- it is judged below the threshold;
- it is invalid: two labels of one group, a label outside the group, or `grill-me` judged for a task that will carry a stage label;
- it is in conflict;
- it is to be judged but no judgement was given;
- its judgement disagrees with its evidence.

#### Scenario: Entry below threshold

- **WHEN** autonomy is judged `AFK` at 0.8 and the threshold is 0.95
- **THEN** autonomy is asked about, with a reason naming the threshold and the confidence, and `proposal` is not applied

#### Scenario: Invalid judgement

- **WHEN** autonomy is judged `AFK` and `HITL` at 0.99
- **THEN** autonomy is asked about as invalid under the contract, and neither label is applied

#### Scenario: Judgement disagrees with evidence

- **WHEN** Linear is `personal` by structural rule and the agent judges scope `work` at 0.99
- **THEN** scope is asked about, with both the evidence and the judgement in the reason

### Requirement: Missing configuration degrades to asking

When the user configuration cannot be loaded, both helper modes SHALL still print the criteria text and a decision, and SHALL name the configuration path and the error. With no configuration, the helper SHALL derive no evidence, SHALL apply no judged label, and SHALL list as a group to ask about every scope or autonomy group that is not present and valid, and a stage group in conflict. A missing stage SHALL NOT be asked about on its own: it follows the autonomy.

#### Scenario: No configuration file

- **WHEN** no file exists at the configuration path and the user named `personal` for a new task
- **THEN** `personal` is applied, autonomy is asked about, the stage is not asked about, and the output names the missing path

### Requirement: Judgement by the creating agent

For every group the helper reports as to be judged, the creating agent SHALL judge it from the whole conversation together with the task's intended title and description. It SHALL answer with labels from that group only and a confidence that is its honest probability of being right. Labels the user names explicitly SHALL be passed to the helper as labels the task will carry, in the contract's spelling, and SHALL NOT be judged again. A near-miss such as `Grill Me` SHALL be written as `grill-me`.

#### Scenario: Near-miss spelling from the user

- **WHEN** the user asks for a Linear issue tagged `Grill Me`
- **THEN** the issue is created with `grill-me` and without `Grill Me`

### Requirement: Asking the user, or leaving groups to triage

When the helper returns groups to ask about and the session can ask the user, the skill SHALL ask before the create call, one question per group with that group's labels and the helper's reason, and SHALL check the answer through the helper before using it. When the session cannot ask the user (print mode, a subagent, a scheduled loop), it SHALL create the task with the labels to apply only, and its reply SHALL name each group left out and why, for the `label-triage` step to label later.

#### Scenario: Interactive session

- **WHEN** autonomy is to be asked about in an interactive session
- **THEN** the user is asked for the autonomy before the task is created, and the answer is applied if valid

#### Scenario: Session that cannot ask

- **WHEN** autonomy is to be asked about in a session without an interactive user
- **THEN** the task is created with the scope label only, and the reply says that autonomy was left for triage and why

### Requirement: Labels are written in the create call

The labels to apply SHALL be set in the create call itself, through the label option of the tool the session uses (`bd create --labels`, `gh issue create --label`, `linear issue create --label`, or the labels field of a Linear MCP create), never by a separate write afterwards. The bug mark the helper returns SHALL be set in the same call: `bd create --type bug`, `gh issue create --type Bug`, or the `bug` label on Linear. The skill SHALL NOT create, rename or remove labels on a tracker.

#### Scenario: Beads task with both groups

- **WHEN** a Beads task is created with `work`, `AFK` and `proposal` to apply
- **THEN** a single `bd create` call carries the three labels

#### Scenario: Several tasks at once

- **WHEN** the session creates three Beads tasks in one request
- **THEN** each task gets its own decision, and each `bd create` call carries that task's labels

#### Scenario: GitHub bug issue

- **WHEN** a GitHub issue is created with `personal`, `AFK` and `proposal` to apply and the bug mark `--type Bug`
- **THEN** a single `gh issue create` call carries the three labels and `--type Bug`, and no `bug` label

### Requirement: Creation retried without rejected labels

When a tracker rejects the creation because a label does not exist there, the skill SHALL create the task again without the rejected labels. When a GitHub repository rejects the issue type `Bug`, the skill SHALL create the issue again without the type and SHALL say so in the reply. The reply SHALL name the rejected labels and say that `/autonomous:run --bootstrap-labels` creates them, for a GitHub repository only once it is in the configuration.

#### Scenario: Label missing on a GitHub repository

- **WHEN** `gh issue create --label personal` fails because the repository has no `personal` label
- **THEN** the issue is created without it, no label is created, and the reply points to `--bootstrap-labels`

#### Scenario: Issue type missing on a GitHub repository

- **WHEN** `gh issue create --type Bug` fails because the repository has no issue type `Bug`
- **THEN** the issue is created without a type, and the reply says it was meant to be a bug and has no type `Bug`

### Requirement: Helper reports whether the task is a bug

The helper's `prepare` mode SHALL also take the type the user names for the task (`--type`, on Beads and GitHub only) and SHALL print one `bug` entry: named, when the user named a type or a `bug` label, with what they named, or to be judged otherwise.

#### Scenario: Type named on Beads

- **WHEN** a Beads task is about to be created and the user named the type `bug`
- **THEN** the `bug` entry is reported as named, with type `bug`

#### Scenario: Nothing named

- **WHEN** a GitHub issue is about to be created and the user named no type and no `bug` label
- **THEN** the `bug` entry is reported as to be judged

#### Scenario: Type on Linear

- **WHEN** `prepare` is given `--type bug` for Linear
- **THEN** it prints a usage error, since Linear has no issue types

### Requirement: The creating agent judges whether a task is a bug

When the `bug` entry is to be judged and the creating agent thinks the task may be a bug, it SHALL pass its judgement to `decide` as `--judged bug=bug@<confidence>`, where the confidence is its honest probability that the task is a bug. When it does not think so, it SHALL pass no bug judgement.

#### Scenario: Crash report

- **WHEN** the user asks for a task titled "Run exits 1 when the config file is empty"
- **THEN** the agent passes `--judged bug=bug@<confidence>` with its confidence

#### Scenario: New feature

- **WHEN** the user asks for a task titled "Add a --json flag to the bootstrap"
- **THEN** the agent passes no bug judgement

### Requirement: Helper returns the tracker's bug mark

The helper's `decide` mode SHALL print one `bug` line, from the first input that applies. A type the user named decides first: a bug type (any case) gives the tracker's mark (`--type bug` on Beads, `--type Bug` on GitHub, `--label bug` on Linear), and any other type gives `none`. Else a named `bug` label gives the mark. Else the judgement decides: at or above `judgement.threshold` gives the mark, anything lower or no judgement gives `none`.

#### Scenario: Confident bug on Beads

- **WHEN** a Beads task's bug judgement is 0.97 and the threshold is 0.95
- **THEN** the `bug` line holds `--type bug`

#### Scenario: Bug label named on GitHub

- **WHEN** the user asks for a GitHub issue labelled `bug` and names no type
- **THEN** the `bug` line holds `--type Bug` without any judgement, and `bug` is not among the labels to apply

#### Scenario: Other type named

- **WHEN** the user names the Beads type `feature` and the agent passes a bug judgement of 0.99
- **THEN** the `bug` line is `none`, and the user's type is kept

#### Scenario: No judgement

- **WHEN** a Linear issue is decided with no bug judgement and no `bug` label
- **THEN** the `bug` line is `none` and nothing is asked about the bug

### Requirement: An unsure bug judgement is asked about

When the user named no type and no `bug` label, the helper SHALL print an `ask bug` line, with a reason and the options `bug` and `not a bug`, when the bug judgement is below the threshold, or when a bug judgement is given and the configuration cannot be loaded. After the answer, the session SHALL run `decide` again with the bug named, or with no bug judgement, as the user answered. A session that cannot ask SHALL create the task without the bug mark and say so in its reply.

#### Scenario: Unsure bug

- **WHEN** a GitHub issue's bug judgement is 0.7 and the threshold is 0.95
- **THEN** the `bug` line is `none` and an `ask bug` line names the threshold and the confidence

#### Scenario: Answer bug

- **WHEN** the user answers `bug` for a GitHub issue
- **THEN** `decide` runs again with `--type Bug` and no bug judgement, and the issue is created with `--type Bug`

#### Scenario: Session that cannot ask about a bug

- **WHEN** an `ask bug` line is returned in a session without an interactive user
- **THEN** the task is created without the bug mark, and the reply says the bug was left undecided and why
