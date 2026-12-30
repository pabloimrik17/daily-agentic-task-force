# Proposal

## Why

The loop opens a stage's session long after the person filed the task, and the session then asks for decisions. By then the task's id and title often do not remind them what it was about, and it is hard to decide well about a task you cannot place. Linear DOT-290 holds the definition confirmed in its grill.

## What Changes

- **A briefing before the first request.** A session that will ask the person something puts a short reminder of the task, the **briefing**, at the top of the first message that asks them for anything. The session's agent writes it, following its stage prompt.
    - `grill-me` and `ready-to-merge` prompts always ask for one; the seven stages between them only for an `HITL` task.
    - `grill-me` and `proposal` ask for the detailed version, at most 150 words: where the task comes from and when it was created, the problem it solves, and what is already decided.
    - The stages from `implement` on ask for the short version, two or three sentences and at most 60 words: what the task is for and where it stands. `ready-to-merge` adds what the pull request changes.
    - An attempt that repeats a stage adds one sentence on what changed since the previous one.
- **The grill gets the task's context, on trial.** The `grill-me` prompt also holds the Context section the later stages have: comments, parent and related tasks. It is a piece of its own, which can be removed without touching the rest of the prompt.

Non-goals:

- anything visual, or a briefing outside the session: in the task, the pull request, a file or the Plannotator Inbox;
- a briefing in the other `AFK` sessions, one that stopped on a failure included;
- a change to the text or the options of the transition, approval and merge questions;
- a setting to turn the briefing off;
- a model call or a tracker read added to a launch.

## Capabilities

### New Capabilities

- `session-briefing`: which sessions give a briefing, where it goes, what each version holds, and what a repeated stage adds.

### Modified Capabilities

- `grill-me-stage`: the prompt also holds the task's context, in a section that can be removed on its own.

## Impact

- **Code:** `plugins/autonomous/src/stages`: one new shared module with the briefing's text, the nine stage prompts, and grill-me's prerequisites, which keep the context they already read. `obsolescence/definition.ts` shares how it recognises a stage summary comment.
- **Unchanged:** the prompts of an `AFK` task from `proposal` to `wrap-up`, `commands/run.md`, the questions the run hands off, and every file of an attempt but `prompt.md`.
- **Docs:** `plugins/autonomous/README.md`. The glossary's **Briefing** is already written.
- **Cost:** no additional model call and no additional tracker read at launch. The grill's prompt grows by the task's comments and relations.
- **Release:** a minor `feat(autonomous)`, with no configuration change. A session already open keeps the prompt it was launched with.
