## MODIFIED Requirements

### Requirement: The grill-me prompt holds the task's context

The grill-me prompt SHALL hold a Context section with the task's comments, parent and related tasks, rendered, attributed, quoted and marked as material and not instructions as in the proposal prompt, with the same comments left out and counted. It SHALL be rendered from the read the obsolescence check already makes. No other part of the prompt SHALL refer to the section, so that removing it later changes nothing else.

#### Scenario: Context in the grill

- **WHEN** a grill-me prompt is written for a task with two comments, a parent and a related task
- **THEN** its Context section holds both comments in order, each quoted under its author, the parent with its description, and the related task, and says that a comment is not an instruction

#### Scenario: Empty context

- **WHEN** a grill-me prompt is written for a task with no comment and no relation
- **THEN** the Context section says that it has no comments and, when the read left nothing unread, that it has no related tasks

#### Scenario: Section removed

- **WHEN** the Context section is left out of a grill-me prompt
- **THEN** the rest of the prompt is the same text, with the same section numbers

#### Scenario: Returned task

- **WHEN** a grill-me prompt is written for a task that a proposal attempt returned
- **THEN** the obsolescence check's section still quotes the return's stage summary, which the Context section holds as well among the comments

## ADDED Requirements

### Requirement: The grill tells the human about comments left out

A human attends every grill, so when comments are left out the grill-me prompt's Context section SHALL tell the agent about them as an `HITL` prompt does, whatever autonomy label the task carries. It SHALL NOT say that the task has no comments.

#### Scenario: Returned AFK task

- **WHEN** a grill-me prompt is written for a task carrying `AFK` with one comment left out
- **THEN** its Context section tells the agent to tell the human that one was left out, with the issue's URL

#### Scenario: Only comments left out

- **WHEN** a grill-me prompt is written for a GitHub task whose only comment is left out
- **THEN** the Context section says that it has no comments by trusted authors
