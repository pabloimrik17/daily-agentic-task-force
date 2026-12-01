## MODIFIED Requirements

### Requirement: An attempt

An attempt SHALL be one launch of a managed session for one stage of one task, identified as `<source>:<task>:<stage>:<n>`, where `n` counts the attempts of that task and stage from 1. Its record SHALL hold the task, the stage, the attempt number, its state, the time of each state change, the workspace, the session, whether `taken` was added and removed, the last observation, and any retention or pending cleanup. The record SHALL be kept outside every tracker and outside the workspace. The stages an attempt MAY name SHALL be `test` and every stage the system declares, registered or not: `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` and `ready-to-merge`. A record of a declared stage SHALL be read whether or not the running build registers an implementation for it.

#### Scenario: Second attempt of a stage

- **WHEN** Linear `DOT-109` was attempted once for `grill-me` and is launched again for it
- **THEN** the new attempt is `linear:DOT-109:grill-me:2`

#### Scenario: Record outside the workspace

- **WHEN** an attempt is launched for a task whose worktree is `/w/repo-worktrees/feature-DOT-109`
- **THEN** no file of the attempt is written under that worktree

#### Scenario: Record of a stage this build does not implement

- **WHEN** the state holds the record `linear:DOT-121:code-review:1`, written by a build that implements code review, and a build that only declares `code-review` reads the attempts
- **THEN** the record is read and the run goes on

#### Scenario: Record naming ready-to-merge

- **WHEN** a record names the stage `ready-to-merge`
- **THEN** it matches the attempt schema and is read

### Requirement: Completion needs two proofs

An attempt's stage SHALL count as completed only when a valid result marker exists for that attempt and the stage's own check against the task's tracker holds. A marker is valid when it parses, names that attempt's id and reports outcome `completed`, or `round-ended` as an ended round defines, or `deferred` as a deferred merge defines. A marker that is missing, malformed, or names another attempt SHALL count as absent and be reported.

#### Scenario: Marker from another attempt

- **WHEN** the marker in attempt 2's directory names attempt 1
- **THEN** the marker counts as absent and attempt 2 is not completed

#### Scenario: Tracker changed by hand

- **WHEN** the stage's tracker check holds but no marker was written
- **THEN** the attempt is not completed

#### Scenario: Both proofs present

- **WHEN** the marker is valid and the stage's tracker check holds
- **THEN** the attempt is eligible for finalisation

#### Scenario: Round ended in a stage that has no rounds

- **WHEN** the marker of a `verify` attempt reports `round-ended`
- **THEN** the marker counts as absent and is reported

#### Scenario: Deferred in a stage that asks no merge

- **WHEN** the marker of a `verify` attempt reports `deferred`
- **THEN** the marker counts as absent and is reported

### Requirement: Finalisation

An eligible attempt SHALL be finalised only when its session is `open` without being running, `exited` or `gone`; a session reporting `running`, `starting` or `creating` SHALL be left alone. Finalisation SHALL, in order: save the agent's conversation id and a capture of the session in the attempt directory, remove the session, mark the attempt `completed`, then remove `taken` from the task. The attempt directory SHALL be kept, and the workspace too, except after a merge.

#### Scenario: Agent still running

- **WHEN** both proofs are present and the session reports `running`
- **THEN** nothing is removed and the attempt is reported as completing

#### Scenario: Successful finalisation

- **WHEN** both proofs are present and the session reports `idle`
- **THEN** the session is removed, the attempt reads `completed`, `taken` is removed from the task and the worktree still exists

#### Scenario: Finalisation after a merge

- **WHEN** a `ready-to-merge` attempt whose marker reports `completed` is finalised and its worktree has no uncommitted change
- **THEN** the session is removed, the attempt reads `completed`, `taken` is removed from the task, the worktree is removed and its branch still exists

## ADDED Requirements

### Requirement: A deferred merge completes its attempt

A marker reporting `deferred` SHALL be valid only for an attempt of the `ready-to-merge` stage. Its attempt SHALL count as completed when the task still carries `ready-to-merge` and the attempt's directory holds the record of the answer `later`. It SHALL then be finalised as any completed attempt, and the task keeps its stage label.

#### Scenario: Merge deferred

- **WHEN** the marker of `linear:DOT-121:ready-to-merge:1` reports `deferred`, the task carries `ready-to-merge`, and the attempt holds the record of the answer `later`
- **THEN** the attempt is eligible for finalisation, its slot is freed, and the task keeps `ready-to-merge`

#### Scenario: Deferred without a recorded answer

- **WHEN** the same marker exists and the attempt's directory holds no record of the answer `later`
- **THEN** the attempt is not completed, and it is retained when its session ends
