# hit-and-loop Specification

## Purpose

Lets a person turn one free-text prompt into a task whose repository, stage and labels are settled before it exists, and start the task loop of that task in the same command.

## Requirements

### Requirement: Only a person starts the command

`/autonomous:hit-and-loop` SHALL run only when a person types it. The model SHALL NOT be able to invoke it.

#### Scenario: Request in plain words

- **WHEN** a person asks an agent, without typing the command, to create a task and start its loop
- **THEN** the agent cannot invoke `/autonomous:hit-and-loop`

### Requirement: Flags and prompt

The command SHALL read its flags first. The prompt SHALL start at the first word that is neither a flag nor a flag's value, and everything after that word SHALL be text of the prompt, even when it looks like a flag. It SHALL accept `--apply`, `--force`, `--json`, `--interval <minutes>` and `--session-manager <rex|aoe>`, with the values a task loop accepts.

#### Scenario: Flag-like text in the prompt

- **WHEN** the person types `/autonomous:hit-and-loop --apply --interval 5 add a --verbose flag to the CLI`
- **THEN** the flags are `--apply --interval 5` and the prompt is `add a --verbose flag to the CLI`

### Requirement: Input errors

A flag the command does not accept, `--task`, `--grills` and `--parallel` included, a flag with a missing or invalid value, a flag with a value given twice, or an empty prompt SHALL end the command with an error that names it, before anything is asked or created, with or without `--apply`.

#### Scenario: Flag of the general loop

- **WHEN** the person types `/autonomous:hit-and-loop --apply --grills 2 fix the login`
- **THEN** the command ends with an error that names `--grills`, and no task exists

#### Scenario: Invalid value

- **WHEN** the person types `/autonomous:hit-and-loop --apply --interval soon fix the login`
- **THEN** the command ends with an error that names `--interval`, and no task exists

#### Scenario: No prompt

- **WHEN** the person types `/autonomous:hit-and-loop --apply`
- **THEN** the command ends with an error that says the prompt is missing, and no task exists

### Requirement: Settling the destination

The command SHALL settle the repository and the tracker from the prompt, the conversation and the current directory, which is a hint and never enough against other evidence. It SHALL ask when its confidence is below `judgement.threshold` or when the evidence conflicts. It SHALL offer only enabled trackers where the repository resolves, and SHALL NOT ask for the tracker when there is only one.

#### Scenario: Prompt and directory disagree

- **WHEN** the prompt names one repository and the current directory is another
- **THEN** the command asks which repository the task is for

#### Scenario: One tracker possible

- **WHEN** the repository is settled and it resolves in only one enabled tracker
- **THEN** that tracker is used without a question

#### Scenario: Several trackers possible

- **WHEN** the repository resolves in Linear and in GitHub, and neither the prompt nor the conversation names a tracker
- **THEN** the command asks which of the two to use, and offers no other

### Requirement: The destination resolves to one repository

Before it creates a task, the command SHALL check that the destination resolves to exactly one cloned repository by the rule `launch` uses: the name of the Linear project, the labels the Beads task will carry, or a GitHub repository listed in the configuration. The check SHALL run however confident the command is. A destination that does not resolve SHALL end the command with the reason and no task.

#### Scenario: Project without a clone

- **WHEN** the chosen Linear project matches no cloned repository
- **THEN** the command ends with that reason, and no task exists

#### Scenario: Labels that name two repositories

- **WHEN** the labels a Beads task would carry match two cloned repositories
- **THEN** the command ends with a reason that names both, and no task exists

#### Scenario: GitHub repository outside the configuration

- **WHEN** the chosen GitHub repository is cloned but is not listed in the configuration
- **THEN** the command ends with that reason, and no task exists

### Requirement: The team of a Linear task

A Linear task SHALL be created in the project that resolved, in that project's team. When the project has several teams and the prompt or the conversation names none of them, the command SHALL ask which.

#### Scenario: Project with one team

- **WHEN** the project belongs to one team
- **THEN** the issue is created in that team without a question

#### Scenario: Project with two teams

- **WHEN** the project belongs to two teams and nothing names one
- **THEN** the command asks which of the two to use

### Requirement: The stage is the person's choice

Unless the prompt says it, the command SHALL ask the stage as one question with three options: `grill-me`, `proposal` with `AFK`, and `proposal` with `HITL`. It SHALL NOT infer the stage or propose one as the likely answer. When the prompt says `proposal` without an autonomy, it SHALL ask only between `AFK` and `HITL`.

#### Scenario: Prompt without a stage

- **WHEN** the prompt says only what to do, however simple the work
- **THEN** the command asks the stage with the three options

#### Scenario: Prompt with the stage

- **WHEN** the prompt says to grill the task first
- **THEN** the task gets `grill-me`, no autonomy label, and no question about its stage

#### Scenario: Autonomy without a stage

- **WHEN** the prompt says `AFK` and names no stage
- **THEN** the command asks the stage with the three options

### Requirement: Repository ready for the stage

Before it creates a task, the command SHALL check that the repository meets the prerequisites that `launch` reads from the repository alone for the chosen stage. A repository that does not SHALL end the command with `launch`'s reason and no task.

#### Scenario: Proposal in a repository without OpenSpec

- **WHEN** the stage is `proposal` and the repository has no `openspec` directory
- **THEN** the command ends with the reason `launch` would give, and no task exists

### Requirement: Scope and bug mark

The command SHALL settle the scope and the bug mark by the rules of creation-time labelling, with the destination's repository label and the chosen stage and autonomy given as named labels. It SHALL ask what those rules say to ask.

#### Scenario: Scope from a structural rule

- **WHEN** the configuration makes every Linear task `personal` and the destination is Linear
- **THEN** the task gets `personal` without a question

#### Scenario: Unsure bug

- **WHEN** the bug judgement is below the threshold
- **THEN** the command asks whether the task is a bug before it creates it

### Requirement: The machine accepts the scope

Before it creates a task, the command SHALL check that this machine accepts the task's scope. A scope it does not accept, or a machine scope that cannot be read, SHALL end the command with the reason and no task.

#### Scenario: Work task on a personal machine

- **WHEN** the scope is `work` and the machine is `personal`
- **THEN** the command ends saying that this machine does not accept `work`, and no task exists

### Requirement: Nothing undecided is created

When the repository, tracker, team, stage, autonomy, scope or bug mark stays undecided, because the person does not answer or the session cannot ask, the command SHALL end naming what is missing, and SHALL create no task.

#### Scenario: Session that cannot ask

- **WHEN** the prompt does not say the stage and the session has no way to ask
- **THEN** the command ends saying that the stage is missing, and no task exists

#### Scenario: Question dismissed

- **WHEN** the person dismisses the question about the scope
- **THEN** the command ends saying that the scope is missing, and no task exists

### Requirement: Title and description

The title and a short description SHALL be in English and SHALL carry the context of the conversation the prompt refers to. They SHALL invent no requirement. The description SHALL end with the original prompt, in its own language, with any secret replaced by a placeholder. Neither SHALL hold a secret, an absolute path or another detail of the machine.

#### Scenario: Prompt that refers to the conversation

- **WHEN** the prompt is `fix what we just found` after a conversation about a crash
- **THEN** the description says which crash, and ends with `fix what we just found`

#### Scenario: Prompt with a token

- **WHEN** the prompt holds an API token
- **THEN** the created description shows a placeholder in its place

### Requirement: Creating the task

With `--apply` and everything settled, the command SHALL create exactly one task without asking for confirmation, with every label and the bug mark in the create call. It SHALL NOT add `no-loop`, look for duplicates or split the prompt into several tasks.

#### Scenario: Everything settled

- **WHEN** the destination, stage, scope and bug mark are settled
- **THEN** one task is created with those labels, and no confirmation is asked

### Requirement: A label the tracker lacks

When the tracker rejects the creation because a label the task needs does not exist there, the command SHALL NOT create the task without that label. It SHALL end with no task, naming the label and `/autonomous:run --bootstrap-labels`. A GitHub repository without the issue type `Bug` SHALL NOT stop the creation.

#### Scenario: Contract label missing

- **WHEN** a GitHub repository rejects the issue because it has no label `grill-me`
- **THEN** the command ends naming `grill-me` and `--bootstrap-labels`, and no task exists

### Requirement: Unclear creation errors

After a create call whose result is unclear, such as a timeout, the command SHALL look for the task in the destination before anything else. A task it finds SHALL be used as the created one. It SHALL look once, and SHALL NOT make the create call again, because the first one may still be stored. When the look fails or finds none, it SHALL end, starting no loop, and say that the task may exist, with its title and destination.

#### Scenario: Timeout after the task was created

- **WHEN** the create call times out and the task is in the tracker
- **THEN** the command goes on with that task and creates no other

#### Scenario: Tracker unreachable

- **WHEN** the create call times out and the look for the task fails too
- **THEN** the command creates nothing more, starts no loop, and says that the task may exist

#### Scenario: Task not found

- **WHEN** the create call times out and the look works but finds no task
- **THEN** the command creates nothing more, starts no loop, and says that the task may exist, with its title and destination

### Requirement: Report of the created task

After it creates the task, and before it hands over, the command SHALL show the task's title, link, destination and labels, and the exact command that starts its loop with the flags given. A Beads task, which has no link, SHALL show its id instead, here and wherever a link is shown.

#### Scenario: Task created

- **WHEN** the task `linear:DOT-120` was created with `--interval 5`
- **THEN** the person sees its title, link, project, team, repository and labels, and `/autonomous:loop --apply --interval 5 --task linear:DOT-120`

### Requirement: Hand-over to the task loop

After the report, the command SHALL run `/autonomous:loop` with `--apply`, the flags given and `--task <source>:<id>`, and SHALL follow it to its end: its update check, its questions, its start and its relay of the notices. Once the task loop has started, the command SHALL add no text of its own.

#### Scenario: Loop started

- **WHEN** the task was created and the task loop starts
- **THEN** its notices are shown as `/autonomous:loop --apply --task` shows them, until its stop line

#### Scenario: First iteration

- **WHEN** the task loop runs its first iteration and no other wait applies
- **THEN** the task passes the label, scope and repository checks of `launch`

### Requirement: A loop that does not start

When the task exists and its loop does not start, the command SHALL leave the task as it is, and SHALL end showing its link and the exact command that starts its loop, with the flags given. It SHALL NOT delete the task or create it again.

#### Scenario: Update hold left for later

- **WHEN** the person answers `Later` to an update hold
- **THEN** the task stays in its tracker, and the command ends with its link and `/autonomous:loop --apply --task <source>:<id>`

### Requirement: Preview without --apply

Without `--apply` the command SHALL create nothing, start nothing and ask nothing. It SHALL show the draft title and description, the destination and labels as far as they are settled, each question it would ask with its options, any refusal it already knows, and the loop command with a placeholder for the id.

#### Scenario: Preview with an open stage

- **WHEN** the person types `/autonomous:hit-and-loop add a retry to the sync` and the stage is not said
- **THEN** the draft and the stage question with its three options are shown, no question is asked and no task exists

#### Scenario: Preview of a refusal

- **WHEN** the scope is settled as one this machine does not accept
- **THEN** the preview says that the command would refuse, and why
