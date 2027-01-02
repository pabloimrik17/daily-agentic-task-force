# Spec Delta

## ADDED Requirements

### Requirement: The record names a created follow-up by URL or Beads reference

A record SHALL name a created follow-up task by an http(s) URL, or, for a task in Beads, by `beads:<id>`, the id made of letters, digits, `.`, `_` and `-`. Publish mode SHALL refuse a `linear:` or `github:` reference with a message to name that follow-up by its URL, and SHALL refuse any other value. It SHALL NOT read the tracker to check that the task exists.

#### Scenario: Beads reference

- **WHEN** an entry is deferred with the follow-up `beads:agentic-task-awpo`
- **THEN** the record is accepted

#### Scenario: Linear or GitHub reference

- **WHEN** an entry is deferred with the follow-up `linear:DOT-170` or `github:42`
- **THEN** nothing is posted, and the report names the field and says to name the follow-up by its URL

#### Scenario: Neither form

- **WHEN** an entry is deferred with the follow-up `agentic-task-awpo`, `beads:` or `beads:two words`
- **THEN** nothing is posted, and the report names the field

### Requirement: Stage prompts name the form of a created follow-up

Every stage prompt that tells the agent to record a created follow-up task (code review, QA, external review and wrap-up) SHALL tell it to record the task's URL, or `beads:<id>` for a task created in Beads, and the record example it shows SHALL hold both forms.

#### Scenario: HITL code review of a Beads task

- **WHEN** a code review prompt is written for a Beads task carrying `HITL`
- **THEN** it tells the agent to record a created follow-up as `beads:<id>`, and its record example shows that form

#### Scenario: Wrap-up that carries out a defer reply

- **WHEN** a wrap-up prompt is written for a Beads task
- **THEN** it tells the agent to record the follow-up it creates as `beads:<id>`

## MODIFIED Requirements

### Requirement: A thread's state follows the finding's outcome

A published thread SHALL be resolved when the finding is accounted for: a fixed `CRITICAL` or `WARNING`, with its commit, or a finding deferred to a follow-up task that was created, with the task's URL, or, for a task created in Beads, with its reference `beads:<id>`. It SHALL stay open when someone must act before the merge: a deferred finding whose follow-up is only proposed, a finding passed on, a blocked finding, or a doubt.

#### Scenario: Fixed warning

- **WHEN** the record holds a `WARNING` fixed in commit `abc1234`
- **THEN** its thread is published resolved, and its status line names `abc1234`

#### Scenario: Follow-up only proposed

- **WHEN** an `AFK` record holds a deferred finding whose follow-up task is proposed and not created
- **THEN** its thread is published open

#### Scenario: Created follow-up

- **WHEN** an `HITL` record holds a deferred finding whose follow-up task was created at `https://linear.app/monolab/issue/DOT-170`
- **THEN** its thread is published resolved, and its status line holds that URL

#### Scenario: Created Beads follow-up

- **WHEN** a record holds a deferred finding whose follow-up task was created in Beads as `agentic-task-k70.12`
- **THEN** its thread is resolved, and its status line reads `deferred to beads:agentic-task-k70.12`

### Requirement: The comment format

Each published comment SHALL be in English, open with a Conventional Comments label (`issue`, `suggestion` or `question`, decorated `blocking` for a `CRITICAL` finding and for a doubt), and hold a one-to-three-line statement, a status line, a folded trace (reporters, severity, reproduction, tool versions) and hidden markers. Follow-up references SHALL be explicit URLs, except that a follow-up task in Beads, which has no URL, SHALL be named `beads:<id>`.

#### Scenario: Critical finding

- **WHEN** a `CRITICAL` finding reported by `code-review` and `codex` is published
- **THEN** its comment opens with `issue (blocking):`, and its folded trace names both reporters and the severity `CRITICAL`

#### Scenario: Doubt

- **WHEN** an `AFK` doubt is published
- **THEN** its comment opens with `question (blocking):` and its thread is open

#### Scenario: Reference to a Beads follow-up

- **WHEN** a finding deferred to the Beads task `agentic-task-5mv1` is published
- **THEN** its status line holds `beads:agentic-task-5mv1`, with the `beads:` prefix
