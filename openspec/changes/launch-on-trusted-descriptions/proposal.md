# Proposal

## Why

On a public GitHub repository a stranger can open an issue and edit its title and body at any time, the saved definition included. Every stage prompt holds that text, the sessions commit and push, and label triage can send such an issue straight to `proposal` as `AFK`. Task: beads:agentic-task-v748.1.1.

## What Changes

GitHub only: Linear and Beads tasks always count as trusted.

- A task's description is trusted by its last writer, and its title by its last rename (ADR 0022, in pabloimrik17/daily-agentic-task-force#247). A title unchanged since the edit that approved the description is approved with it.
- Every stage after `grill-me`, `ready-to-merge` included, fails its prerequisites when the description or the title is not trusted, for `AFK` and `HITL`. The reason says which one and how to clear it, and the task is reported as stuck.
- The grill still launches. Its prompt quotes the text that is not trusted and says that its writer is not trusted.
- After a grill, the prompt leaves out the part under `## Original description`, with a note, when the issue's author is not a trusted author.
- A parent's description that is not trusted is left out with a line under "Not read", and never stops the subtask. One that is rendered is always quoted, for every tracker.
- The titles of a GitHub task's parent and related tasks are rendered quoted, on one line, and are not checked.
- Label triage decides `grill-me` in code for a GitHub task with no stage label whose description or title is not trusted.
- The README says what an edit approves, that another account of the owner's needs collaborator access, and what reopens the decision not to filter Linear.

Non-goals: tracker comments (agentic-task-v748), pull-request text (agentic-task-v748.1.2), a filter for Linear or Beads, an allowlist of logins, and checking who wrote related tasks' titles.

## Capabilities

### New Capabilities

- `trusted-descriptions`: which descriptions and titles are trusted, which launches they stop, and how trusted and untrusted text of the task and its parent reaches a stage prompt.

### Modified Capabilities

- `label-triage`: a GitHub task with no stage label and text that is not trusted gets `grill-me` by rule, before any alias, judgement or present autonomy label decides its stage.
- `ready-to-merge-stage`: its prerequisites also need a trusted description and title.

## Impact

`plugins/autonomous`: the trust rule, a new GitHub read of who wrote an issue's text, the GitHub context reader and the context's rendering, the shared prompt frame, the prerequisites of every stage, label triage, fixtures, tests and the README. One more `gh` call per checked launch, and one per GitHub task without a stage label in each triage. No new configuration and no dependency.

The glossary terms and ADR 0022 are in pabloimrik17/daily-agentic-task-force#247, which should merge first.
