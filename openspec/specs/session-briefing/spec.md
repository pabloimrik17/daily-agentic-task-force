# session-briefing Specification

## Purpose

Reminds the person what a task is about just before a stage's session first asks them for something, so that they can decide well about a task they filed long ago.

## Requirements

### Requirement: Which sessions give a briefing

The prompts of `grill-me` and `ready-to-merge` SHALL ask for a briefing whatever the task's autonomy. The prompts of `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` and `wrap-up` SHALL ask for one only when the task carries `HITL`, and the stage's instructions for an `AFK` task SHALL not mention one.

#### Scenario: AFK task in ready-to-merge

- **WHEN** a `ready-to-merge` prompt is written for a task carrying `AFK`
- **THEN** it asks for a briefing, as for a task carrying `HITL`

#### Scenario: Grill of a task with either autonomy

- **WHEN** a `grill-me` prompt is written for a task carrying `AFK`, `HITL` or neither
- **THEN** it asks for a briefing

#### Scenario: HITL task in a stage between them

- **WHEN** a `verify` prompt is written for a task carrying `HITL`
- **THEN** it asks for a briefing

#### Scenario: AFK task in a stage between them

- **WHEN** a `verify` prompt is written for a task carrying `AFK`
- **THEN** the stage's instructions do not mention a briefing, not even for a session that ends blocked

### Requirement: The briefing opens the first request

A prompt that asks for a briefing SHALL place it at the top of the first message that asks the person for anything: a question, a choice, a confirmation, a failure for them to decide on, or a look at the agent's work, such as a plan, a finding triage or the finished result. It SHALL tell the agent not to give it at the start of the session and to give it only once. A session that asks the person nothing SHALL give none.

#### Scenario: Work before the first request

- **WHEN** an `implement` session of an `HITL` task works for hours before it shows the person the finished work
- **THEN** its briefing opens the message that shows them the work

#### Scenario: Finding triage or plan as the first request

- **WHEN** the first thing an `HITL` `verify` session shows the person is its finding triage, or an `HITL` `qa` session its checked plan
- **THEN** the briefing opens that message, although the work is not finished

#### Scenario: The grill opens with a close proposal

- **WHEN** a grill's obsolescence check finds the task obsolete
- **THEN** the briefing stands at the top of the message that proposes to close it

#### Scenario: The grill opens with a return's reason

- **WHEN** a grill opens with the reason a proposal attempt returned the task for
- **THEN** the briefing stands at the top of that same message, above the reason

#### Scenario: Proposal that returns its task

- **WHEN** the obsolescence check of an `HITL` `proposal` session returns the task to the grill and the session asks the person nothing
- **THEN** the session gives no briefing

### Requirement: A briefing before a question a command asks

When the first request is a question that a command or a tool puts to the person, such as the transition, approval or merge question, the prompt SHALL tell the agent to write the briefing in the session just before it runs that command. When the command then asks nothing, the agent SHALL not give the briefing again.

#### Scenario: Merge question

- **WHEN** a `ready-to-merge` prompt is written
- **THEN** its first step gives the briefing and then runs the transition that asks the merge question

#### Scenario: Approval as the first request

- **WHEN** the quiet round of an `HITL` `external-review` asked the person nothing before its transition
- **THEN** the briefing comes just before the agent runs the transition, above the approval question

#### Scenario: Transition refused

- **WHEN** a `ready-to-merge` session gave its briefing and the transition then exits non-zero with no question
- **THEN** the agent tells the person the reason without repeating the briefing

### Requirement: The length of a briefing before a command

For the short version, that of `ready-to-merge` included, the prompt SHALL tell the agent to make the message before a command the briefing alone: two sentences of at most 12 words each or, when the attempt repeats its stage, three of at most 8 words each, the third on what changed. Longer text there can reach the person condensed, with points missing. In any other message, only the limits of the short briefing and of a repeated stage hold. The detailed version SHALL get no such limit.

#### Scenario: Short briefing before a command, first attempt

- **WHEN** the prompt of a first `ready-to-merge` attempt is written
- **THEN** it asks that the message before the command hold the briefing alone, with no word on the agent's own work, in two sentences of at most 12 words each

#### Scenario: Short briefing before a command, repeated stage

- **WHEN** the prompt of `linear:DOT-9:external-review:2` is written for an `HITL` task
- **THEN** it asks that the message before the command hold the briefing alone, in three sentences of at most 8 words each, the third on what changed

#### Scenario: Detailed briefing before a command

- **WHEN** a `grill-me` prompt is written, whether or not the attempt repeats its stage
- **THEN** it tells the agent to write the briefing just before the command, and sets no limit of words per sentence

### Requirement: The detailed briefing

The prompts of `grill-me` and `proposal` SHALL ask for the detailed version, at most 150 words: where the task comes from and when it was created, the problem it solves, and what is already decided. They SHALL give the task's creation date, as the run read it from the tracker at launch.

#### Scenario: Grill prompt

- **WHEN** a `grill-me` prompt is written for a task created on 2026-11-15
- **THEN** it asks for the three points in at most 150 words, and names 2026-11-15 as the task's creation date

#### Scenario: Proposal prompt after a grill

- **WHEN** a `proposal` prompt is written for an `HITL` task whose last definition is newer than its creation
- **THEN** it names the task's creation date for the briefing, not the date of the last definition

#### Scenario: Unreadable creation date

- **WHEN** the date the tracker gives for the task's creation cannot be read as a date and the prerequisites hold
- **THEN** the prompt asks for the three points and names no creation date

### Requirement: The short briefing

The prompts of the stages from `implement` on SHALL ask for the short version, two or three sentences and at most 60 words: what the task is for and where it stands. Only the `ready-to-merge` prompt SHALL also ask for what the pull request changes, and it SHALL tell the agent to read the pull request for it without changing anything on it.

#### Scenario: Implement prompt

- **WHEN** an `implement` prompt is written for an `HITL` task
- **THEN** it asks for what the task is for and where it stands, in two or three sentences and at most 60 words, and not for what the pull request changes

#### Scenario: Ready to merge prompt

- **WHEN** a `ready-to-merge` prompt is written
- **THEN** it asks for the same, and for what the pull request changes, within the same 60 words

### Requirement: What a briefing leaves out

No prompt SHALL ask the briefing to list what the stage does or which questions follow. The briefing SHALL be text in the session alone: the prompt SHALL tell the agent not to save it in the task, the pull request or a file.

#### Scenario: Any prompt with a briefing

- **WHEN** a prompt that asks for a briefing is written
- **THEN** it tells the agent to leave out what the stage does and what it will ask, and to write the briefing in the session only

### Requirement: The briefing of a repeated stage

The prompt of an attempt that repeats a stage SHALL ask for the same version plus one sentence, beyond its word limit, on what changed since the previous attempt. An attempt repeats its stage when its number is above 1, or when the context read at launch holds a stage summary comment of that stage for the same task, whatever its attempt number. A `grill-me` attempt also repeats it when the task was returned from `proposal`. The prompt of any other attempt SHALL not ask for that sentence.

#### Scenario: Second round of external review

- **WHEN** the prompt of `linear:DOT-9:external-review:2` is written for an `HITL` task
- **THEN** it asks for one more sentence on what changed since the previous attempt

#### Scenario: First attempt

- **WHEN** the prompt of `linear:DOT-9:verify:1` is written for an `HITL` task with no verification stage summary among its comments
- **THEN** it does not ask for that sentence

#### Scenario: Returned to a grill for the first time

- **WHEN** a task that never had a grill is returned from `proposal`, and the prompt of its attempt `linear:DOT-9:grill-me:1` is written
- **THEN** it asks for that sentence, and does not say that the stage ran before

#### Scenario: Stage repeated on another machine

- **WHEN** the prompt of a first `wrap-up` attempt on one machine is written for an `HITL` task whose comments hold the stage summary of a `wrap-up` attempt of another machine
- **THEN** it asks for that sentence

#### Scenario: Summary of another task

- **WHEN** the prompt of `linear:DOT-9:verify:1` is written for an `HITL` task whose only `verify` stage summary among its comments is that of `linear:DOT-7:verify:1`
- **THEN** it does not ask for that sentence

#### Scenario: GitHub task written in another case

- **WHEN** the prompt of a first `verify` attempt of the GitHub task `example/tidy-notes#42` is written for an `HITL` task whose comments hold the stage summary of `github:Example/Tidy-Notes#42:verify:1`
- **THEN** it asks for that sentence, since the ids of GitHub tasks are compared ignoring case

#### Scenario: Merge asked again

- **WHEN** the prompt of `linear:DOT-9:ready-to-merge:2` is written
- **THEN** it asks for that sentence

### Requirement: A briefing costs a launch nothing

A launch SHALL make no additional model call and no additional tracker read for the briefing: its prompt SHALL be composed from what the stage's prerequisites already read.

#### Scenario: Reads of a grill's launch

- **WHEN** a `grill-me` attempt is launched
- **THEN** the task's context is read from its tracker once, for the obsolescence check, the Context section and the briefing together

#### Scenario: Reads of a merge's launch

- **WHEN** a `ready-to-merge` attempt is launched
- **THEN** its prerequisites read no comment or related task for the briefing
