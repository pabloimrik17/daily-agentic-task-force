# grill-me-stage Specification

## Purpose

The grill-me stage: a managed session in which an agent refines a task with the human, persists the confirmed definition and a stage summary in the task's own tracker, and ends with the transition to `proposal`.

## Requirements

### Requirement: The grill-me stage

A stage `grill-me` with emoji 🔥 SHALL be registered. It SHALL run only with the `claude` session tool, its session advised, with the shipped default pair `opus` and `high`. A selected `grill-me` work unit, or one supplied with `--task … --stage grill-me`, SHALL be launched like any registered stage.

#### Scenario: Selected grill-me unit

- **WHEN** selection picks Linear `DOT-121` for its `grill-me` stage and every launch precondition holds, and the task carries `AFK`
- **THEN** a managed session is created with the pair of its advice and titled `🦾|🌴🔥 <name> (DOT-121)`

#### Scenario: Supplied grill-me unit

- **WHEN** the run is invoked with `--apply --task beads:<id> --stage grill-me`
- **THEN** the arguments are accepted and `launch` launches the grill-me stage for that task

#### Scenario: Advice switched off

- **WHEN** `advice.enabled` is false, the stage's default is the shipped one, and a `grill-me` attempt is launched
- **THEN** its session is created with `--model opus --effort high`

### Requirement: Grill-me prerequisites

Before launch writes anything, the stage SHALL check five things. The configured session tool is `claude`. Claude Code's plugin registry lists the `mattpocock-skills` plugin. Its `grill-with-docs` and `handoff` skills are found by name under the plugin's install path, whatever their version or category directory. The task's stage label does not lag, and its last definition can be read, as the obsolescence check defines both. A failed check SHALL be a reason naming what is missing.

#### Scenario: Codex configured

- **WHEN** `sessions.tool` is `codex` and a grill-me unit is launched
- **THEN** `launch` waits with a reason saying that grill-me runs only with `claude`, and nothing is written

#### Scenario: Plugin not installed

- **WHEN** the plugin registry has no `mattpocock-skills` entry
- **THEN** `launch` waits with a reason naming the plugin

#### Scenario: Skill missing

- **WHEN** the installed plugin has `grill-with-docs` but no `handoff` skill
- **THEN** `launch` waits with a reason naming `handoff`

#### Scenario: New plugin version

- **WHEN** the plugin is updated and its skills move to another version directory
- **THEN** the skills are still found through the install path the registry gives

#### Scenario: Lagging stage label

- **WHEN** a task in `grill-me` has a pull request from its branch that is merged
- **THEN** `launch` waits with a reason naming `grill-me` and the merged pull request, and nothing is written

### Requirement: The grill-me prompt inlines the skills

The prompt file SHALL contain, after the shared frame, the bodies of the installed `grill-with-docs` and `handoff` skills without their frontmatter, read at launch. It SHALL tell the agent to write the handoff document to `stage-summary.md` in the attempt directory instead of the temporary directory.

#### Scenario: Skill bodies in the prompt

- **WHEN** a grill-me session is launched
- **THEN** its prompt file contains the body of each installed skill and none of their frontmatter

#### Scenario: Handoff redirected

- **WHEN** a grill-me prompt is written
- **THEN** it names the absolute path of `stage-summary.md` in the attempt directory as the place for the handoff document

### Requirement: The grill-me closing order

The prompt SHALL tell the agent to close in this order:

1. confirm the definition and any split with the human;
2. commit and push documentation;
3. write `definition.md`, `stage-summary.md` and `recommendation.json`; create subtasks;
4. run persist mode;
5. show the ticket's URL, or its id if it has none;
6. run the transition;
7. run pull-request mode;
8. write `logbook-entry.md` and run log mode, unless step 7 reported no pull request is needed;
9. write the result marker.

#### Scenario: Commands named

- **WHEN** a grill-me prompt is written for attempt `linear:DOT-121:grill-me:1`
- **THEN** it names `/autonomous:run --apply --persist linear:DOT-121:grill-me:1` for step 4, `/autonomous:run --apply --transition linear:DOT-121` for step 6, `/autonomous:run --apply --pull-request linear:DOT-121:grill-me:1 --title` for step 7 and `/autonomous:run --apply --log linear:DOT-121:grill-me:1` for step 8, and says to write the marker only after the entry is published

#### Scenario: Answer left for later

- **WHEN** the human answers "Later" to the transition question
- **THEN** the prompt's order leaves the pull request unopened, the entry unpublished, the result marker unwritten and the session open

#### Scenario: Entry rejected

- **WHEN** log mode rejects the body
- **THEN** the prompt's instructions have the agent correct `logbook-entry.md` and run log mode again before writing the marker

#### Scenario: Entry body described

- **WHEN** a grill-me prompt is written
- **THEN** it gives the path of `logbook-entry.md`, the four required sections, the limit of 300 words, and says that each decision is marked as the agent's or the human's and that Next stage links the task's stage summary without repeating it

#### Scenario: Recommendation before persist mode

- **WHEN** a grill-me prompt is written
- **THEN** its closing tells the agent to write `recommendation.json`, a recommendation for `proposal`, before the persist command

#### Scenario: Pull request title

- **WHEN** a grill-me prompt is written
- **THEN** its step 7 says that the pull request is titled in the repository's conventions

### Requirement: No proposal in the grill-me session

The grill-me prompt SHALL forbid preparing a proposal in the same session.

#### Scenario: Proposal forbidden

- **WHEN** a grill-me prompt is written
- **THEN** it forbids preparing a proposal in the same session

### Requirement: The definition proposes the autonomy

The definition template SHALL carry the autonomy in a section `### Proposed autonomy`, holding the autonomy the grill proposes and its reason. The prompt SHALL say that the task's autonomy label, set by the transition, is the decision, and that the agent does not persist again when the human answers another autonomy.

#### Scenario: Template section

- **WHEN** a grill-me prompt is written
- **THEN** its definition template has the section `### Proposed autonomy`, with the placeholder `<AFK or HITL, as the grill proposes it>: <the reason>`, and no section `### Autonomy`

#### Scenario: Human answers another autonomy

- **WHEN** the definition proposes `AFK` and the human answers `HITL` to the transition question
- **THEN** the persisted description keeps `AFK` as the proposed autonomy, the labels carry `HITL`, and persist mode is not run again

### Requirement: A closed task ends the grill

When the human decides to close the task instead of defining it, whether or not the obsolescence check proposed it, the prompt SHALL tell the agent to close it with close mode, as done or by cancellation. It SHALL then skip persist mode, the transition, pull-request mode and log mode, write the result marker with a summary saying the task was closed, and stop.

#### Scenario: Task closed in the grill

- **WHEN** a grill-me prompt is written
- **THEN** it tells the agent, when the human closes the task, to run close mode, skip persist mode, the transition, the pull request and the logbook entry, and write the result marker

#### Scenario: Close mode fails

- **WHEN** close mode exits 3 after the human confirmed the close
- **THEN** the prompt's instructions have the agent tell the human what failed and write no result marker

### Requirement: A grill's commits and pushes

The prompt SHALL let the agent commit and push only the glossary and ADR files the grill changed, on the workspace branch. The agent's own commits and pushes SHALL use no force push and no skipped hooks, and happen only when such files changed. The agent SHALL open no pull request itself: the pull request is opened only by pull-request mode. A failed push, the agent's or the mode's, SHALL be reported to the human, who decides whether the stage continues.

#### Scenario: No documentation changed

- **WHEN** the grill changed no glossary or ADR file
- **THEN** the prompt's instructions lead to no commit and no push by the agent, and pull-request mode alone pushes the branch

#### Scenario: Push rejected by a hook

- **WHEN** the pre-push hook rejects the push
- **THEN** the agent tells the human, and continues only as the human decides

### Requirement: A split creates subtasks

When the human confirms a split, the prompt SHALL have the agent create each subtask through the `labelling-new-tasks` skill as a native subtask of the task in the same tracker. Each subtask carries its own definition in its description and its own autonomy. The parent SHALL keep the overall definition and go through its own transition and pull-request mode, which opens a pull request for it only when the grill committed documentation.

#### Scenario: Beads split

- **WHEN** the human confirms splitting a Beads task in two
- **THEN** the prompt's instructions create two Beads subtasks with the task as parent, each labelled through `labelling-new-tasks`, and the parent is still persisted and transitioned

#### Scenario: Split without documentation changes

- **WHEN** the human confirms a split and the grill changed no glossary or ADR file
- **THEN** pull-request mode reports that the parent needs no pull request, and the agent writes the result marker without a logbook entry

### Requirement: Public summaries

For every source, the prompt SHALL forbid absolute paths and other details of the machine in the definition, the stage summary and the logbook entry, because the pull request may be public, and so may a GitHub issue, whose description the definition becomes.

#### Scenario: GitHub task

- **WHEN** a grill-me prompt is written for a GitHub task
- **THEN** it forbids absolute paths and machine details in `definition.md`, `stage-summary.md` and `logbook-entry.md`

#### Scenario: Linear task

- **WHEN** a grill-me prompt is written for a Linear task
- **THEN** it holds the same rule

### Requirement: Definition layout

Persist mode SHALL write the content of `definition.md` at the top of the task's description. A line `---`, the heading `## Original description` and the original description SHALL follow it. When the description already starts with a definition in that layout, only the part above the separator SHALL be replaced. When the content of `definition.md` does not start with the heading `## Definition`, persist mode SHALL prepend that heading and a blank line to it.

#### Scenario: First grill

- **WHEN** a task's description is `Fix the login` and the definition is persisted
- **THEN** the description is the definition, then `---`, then `## Original description`, then `Fix the login`

#### Scenario: Second grill

- **WHEN** a task already carries a definition above `## Original description` and a new definition is persisted
- **THEN** the old definition is replaced and the original description below the separator is unchanged

#### Scenario: Definition without the heading

- **WHEN** `definition.md` does not start with `## Definition`, is persisted, and a new definition is then persisted over the result
- **THEN** the description starts with `## Definition` and a blank line, and the second persist replaces only the part above the separator, leaving one `## Original description`

### Requirement: Stage summary comment

Persist mode SHALL post the content of `stage-summary.md` as a comment on the task. The first line SHALL be `autonomous · grill-me · <attempt-id> · definition saved`, followed by a blank line.

#### Scenario: Comment header

- **WHEN** attempt `beads:agentic-task-x1:grill-me:1` is persisted
- **THEN** the task has a new comment whose first line is `autonomous · grill-me · beads:agentic-task-x1:grill-me:1 · definition saved`

### Requirement: Persistence is read back and leaves a receipt

After writing, persist mode SHALL read the description and comments back, waiting out read lag as the autonomous-run spec defines. It SHALL write a receipt only when the comment is found and the description read back holds the same text as the one written: the same Unicode letters and digits, in order. Whitespace and Markdown syntax SHALL be ignored and a link SHALL count as its text, because trackers re-serialise Markdown. A failed write or read-back SHALL leave no receipt.

#### Scenario: Persisted

- **WHEN** the description and the comment are written and read back as expected, the description identical to the one written apart from trailing whitespace
- **THEN** the attempt directory holds a receipt and persist mode exits 0, no `description.read.md` is written and the report carries no note

#### Scenario: Tracker re-serialises the Markdown

- **WHEN** the tracker returns the description with its `-` list markers changed to `*` and its link destinations wrapped in `<>`, and the comment is found
- **THEN** the receipt is written, persist mode exits 0, `description.read.md` holds what the tracker returned, and the report carries the note `<source> <id>: the tracker re-serialised the description; its text matches what was written, and what it returned is at <path to description.read.md>`

#### Scenario: Tracker links an identifier

- **WHEN** the definition names `DOT-110` and the tracker returns it as `[DOT-110](https://linear.app/monolab/issue/DOT-110/a-slug)`, with the rest of the text unchanged
- **THEN** the texts match, the receipt is written, persist mode exits 0, `description.read.md` holds what the tracker returned, and the report carries the re-serialised note

#### Scenario: Description read lags

- **WHEN** the first read after the description write returns the description as it was before, and a later read returns the one written
- **THEN** persist mode reads again, compares the later read, writes the receipt, and writes neither `description.read.md` nor a note

#### Scenario: Text read back differs

- **WHEN** the tracker returns a description whose letters or digits differ from the one written, or returns no description, on all six reads
- **THEN** no receipt is written and no comment is posted, `description.read.md` holds what the tracker returned, persist mode exits 3, and the reason is `<source> <id>: the description read back differs from the one written (read 6 times over 30 s); what the tracker returned is at <path to description.read.md>`

#### Scenario: Comment write fails

- **WHEN** the description was written and posting the comment fails
- **THEN** no receipt is written and persist mode exits 3, naming the command that failed

### Requirement: Grill-me completion

The stage's completion check SHALL hold when the task carries `proposal`, no `grill-me` and an autonomy label. It SHALL also hold when the task is closed in its tracker: Beads `closed`, GitHub closed, or a Linear state of type completed or canceled, or named `Duplicate`.

#### Scenario: Transitioned

- **WHEN** the task carries `personal`, `AFK` and `proposal`
- **THEN** the check holds

#### Scenario: Transition not applied

- **WHEN** the task still carries `grill-me`
- **THEN** the check does not hold

#### Scenario: Task closed by the human

- **WHEN** the human closed the task in Linear as canceled
- **THEN** the check holds

### Requirement: The grill-me prompt holds the task's context

The grill-me prompt SHALL hold a Context section with the task's comments, parent and related tasks, rendered, attributed, quoted and marked as material and not instructions as in the proposal prompt. It SHALL be rendered from the read the obsolescence check already makes. No other part of the prompt SHALL refer to the section, so that removing it later changes nothing else.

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
