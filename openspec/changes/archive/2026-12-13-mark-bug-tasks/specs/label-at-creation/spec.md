## MODIFIED Requirements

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

## ADDED Requirements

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

The helper's `decide` mode SHALL print one `bug` line. It SHALL hold the tracker's mark (`--type bug` on Beads, `--type Bug` on GitHub, `--label bug` on Linear) when the user named a bug type or a `bug` label, or when the bug judgement is at or above `judgement.threshold`; and `none` when the user named another type, or no bug judgement was given.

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

The helper SHALL print an `ask bug` line, with a reason and the options `bug` and `not a bug`, when the bug judgement is below the threshold, or when a bug judgement is given and the configuration cannot be loaded. After the answer, the session SHALL run `decide` again with the bug named, or with no bug judgement, as the user answered. A session that cannot ask SHALL create the task without the bug mark and say so in its reply.

#### Scenario: Unsure bug

- **WHEN** a GitHub issue's bug judgement is 0.7 and the threshold is 0.95
- **THEN** the `bug` line is `none` and an `ask bug` line names the threshold and the confidence

#### Scenario: Answer bug

- **WHEN** the user answers `bug` for a GitHub issue
- **THEN** `decide` runs again with `--type Bug` and no bug judgement, and the issue is created with `--type Bug`

#### Scenario: Session that cannot ask about a bug

- **WHEN** an `ask bug` line is returned in a session without an interactive user
- **THEN** the task is created without the bug mark, and the reply says the bug was left undecided and why
