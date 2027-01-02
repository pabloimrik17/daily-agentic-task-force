## MODIFIED Requirements

### Requirement: The run gathers the task's context

Before the prompt is written, the run SHALL read the task's context from its tracker, in code: every comment it keeps, with its author, oldest first; the parent with its id, title, state, URL and description; and the children, the tasks that block it, the tasks it blocks, the related tasks and the duplicates, each with its id, title, state and URL. It SHALL read nothing about those tasks beyond that. A read that fails SHALL fail the prerequisites, naming the command.

#### Scenario: Linear task after a grill

- **WHEN** the context is read for a Linear task that has a grill's stage summary as a comment, a parent, and one issue that blocks it
- **THEN** the context holds that comment, the parent with its description, and the blocker with its id, title, state and URL and without its description

#### Scenario: Task with no relations

- **WHEN** the context is read for a task with no comment, parent or relation
- **THEN** the context holds none, and the prerequisites hold

#### Scenario: Tracker read fails

- **WHEN** reading the task's comments fails
- **THEN** the prerequisites fail with a reason naming the command, and nothing is written

## ADDED Requirements

### Requirement: A GitHub task's context keeps only trusted authors' comments

For a GitHub task, the context SHALL keep only the comments whose author GitHub names as the repository's owner, a member or a collaborator. A comment with no author or no association SHALL be left out. This SHALL hold for every stage and both autonomies, and nothing that reads the context SHALL see a comment left out. A Linear or Beads task SHALL keep every comment.

#### Scenario: Trusted associations

- **WHEN** a GitHub issue has one comment each by an `OWNER`, a `MEMBER` and a `COLLABORATOR`
- **THEN** the context holds the three, oldest first

#### Scenario: Other associations

- **WHEN** a GitHub issue has one comment each by a `CONTRIBUTOR`, a `FIRST_TIME_CONTRIBUTOR` and a `NONE`
- **THEN** the context holds none of them

#### Scenario: No author or no association

- **WHEN** a comment has a null author, even with the association `OWNER`, or has no association
- **THEN** the context does not hold it

#### Scenario: The run's own stage summary

- **WHEN** the run's account, the repository's `OWNER`, posted a grill's stage summary on the issue
- **THEN** the context holds it

#### Scenario: A stranger copies a stage summary

- **WHEN** the only comment that reads as a grill's stage summary is by an author who is not trusted
- **THEN** it sets no last definition, gives no return reason and makes no attempt a repeated one

#### Scenario: Linear and Beads

- **WHEN** the context is read for a Linear or a Beads task
- **THEN** it holds every comment, whoever wrote it, and reports none left out

### Requirement: Comments left out are counted under Not read

When the context leaves out any comment, the Context section SHALL hold under "Not read" one line with their number and why, with no login and no part of a body, and SHALL NOT say that the task has no comments. When none is left out it SHALL hold no such line.

#### Scenario: Two left out

- **WHEN** two comments of a GitHub issue are by authors who are not trusted
- **THEN** "Not read" holds `github: 2 comments by authors who are not the repository's owner, members or collaborators were left out`, and the prompt holds neither their logins nor their bodies

#### Scenario: One left out

- **WHEN** one comment is left out
- **THEN** the line says `1 comment`, in the singular

#### Scenario: Every comment left out

- **WHEN** a task with no relation has only comments by authors who are not trusted
- **THEN** the Context section says that it has no comments by trusted authors, not that it has no comments

#### Scenario: Nothing left out

- **WHEN** every comment of the issue is by a trusted author
- **THEN** "Not read" holds no line about comments left out

### Requirement: An attended session is told about comments left out

When comments are left out, the Context section of an `HITL` prompt SHALL tell the agent to tell the human how many, with the issue's URL, and to weigh a comment the human pastes into the session as the human's own material. An `AFK` prompt SHALL NOT hold this, and neither SHALL a prompt when nothing was left out.

#### Scenario: HITL with comments left out

- **WHEN** an `HITL` stage prompt is written for a GitHub task with two comments left out
- **THEN** its Context section tells the agent to tell the human that two were left out, gives the issue's URL, and says how to weigh a pasted comment

#### Scenario: AFK with comments left out

- **WHEN** an `AFK` stage prompt is written for the same task
- **THEN** it holds the "Not read" line and nothing about telling a human

#### Scenario: HITL with nothing left out

- **WHEN** an `HITL` stage prompt is written and no comment was left out
- **THEN** it holds nothing about comments left out
