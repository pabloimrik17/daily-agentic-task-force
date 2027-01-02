# Proposal

## Why

Every stage prompt with a Context section holds every tracker comment on the task, and those sessions commit and push, an `AFK` one with no human watching. On a public GitHub repository anyone can comment on a labelled issue after triage. Attributing and quoting the comments (pabloimrik17/daily-agentic-task-force#87) still lets a stranger's text reach the session. Task: beads:agentic-task-v748.

## What Changes

- A GitHub task's context keeps only comments by trusted authors: `authorAssociation` `OWNER`, `MEMBER` or `COLLABORATOR`. A comment with no author or no association is left out.
- When any is left out, "Not read" holds one line with their count, with no login and no body. The Context section then no longer says that the task has no comments.
- A session a human attends (an `HITL` stage, and every grill) is told to tell the human how many were left out and to give the issue's URL. A comment the human pastes in is the human's own material. An `AFK` prompt never holds this.
- Everything that reads the task's context follows: a stranger's comment no longer passes for a stage summary.
- Linear and Beads are unchanged.

Non-goals: task and parent descriptions, titles and pull-request text (subtasks of agentic-task-v748.1); Linear external commenters; a configurable allowlist of logins; the comments that label triage, persist mode and close mode read for their own markers, which reach no stage prompt.

## Capabilities

### New Capabilities

- none

### Modified Capabilities

- `proposal-stage`: the context every stage reads leaves out the comments of authors who are not trusted; its count is reported, and an attended session is told about it. The other stage specs render the Context section as this one does.
- `grill-me-stage`: the grill's Context section follows the same rule, is always treated as attended, and does not say that the task has no comments when some were left out.

## Impact

`plugins/autonomous`: the GitHub context reader, the context type and its rendering, the shared Context section and the stage prompts that call it, fixtures and tests, README and glossary. No new tracker call, no new configuration, no dependency.
