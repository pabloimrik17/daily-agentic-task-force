## MODIFIED Requirements

### Requirement: The code review leaves the pull request a draft

The stage SHALL leave the task's pull request a draft: neither the prompt, nor publish, persist or log mode, nor the transition the stage ends with SHALL mark it ready for review. The transition to `qa` writes labels only, and QA runs on the draft.

#### Scenario: Before the transition

- **WHEN** a code review's orchestrator has run publish mode and persist mode and has not run the transition
- **THEN** the task's pull request is still a draft

#### Scenario: Code review complete

- **WHEN** an attempt of the code review stage completes through its transition, on a machine that holds the task's workspace
- **THEN** the task carries `qa` and its pull request is still a draft

### Requirement: Code review completion

The stage's completion check SHALL hold when the task carries `qa` and no `code-review`. It SHALL also hold when the task is closed in its tracker.

#### Scenario: Transitioned

- **WHEN** the task carries `personal`, `HITL` and `qa`
- **THEN** the check holds

#### Scenario: Transition not applied

- **WHEN** the task still carries `code-review`
- **THEN** the check does not hold

#### Scenario: Task closed

- **WHEN** the task was closed in its tracker
- **THEN** the check holds
