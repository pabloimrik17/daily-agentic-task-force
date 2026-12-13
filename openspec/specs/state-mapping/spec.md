# state-mapping Specification

## Purpose

Keeps each task's tracker state in step with its stage label: the person maps stages to the states their Linear teams and Beads directory have, and the plugin writes the mapped state whenever it changes a stage label.

## Requirements

### Requirement: State mappings in the configuration file

The configuration file MAY hold `sources.linear.states`, an object keyed by Linear team key whose values map stage labels to state names, and `sources.beads.states`, one object mapping stage labels to Beads statuses. Keys SHALL be stage labels and values non-empty strings, validated strictly. A mapping MAY be partial, several stages MAY share a state, and an empty object is a mapping of no stage. There is no shipped default.

#### Scenario: Linear team mapping

- **WHEN** the file sets `sources.linear.states.DOT` to `{ "implement": "In Progress", "code-review": "In Review" }`
- **THEN** the configuration is accepted and team `DOT` maps `implement` and `code-review`, and no other stage

#### Scenario: Unknown stage

- **WHEN** the file sets `sources.beads.states.reviewing` to `"in_progress"`
- **THEN** the configuration is rejected with the path `sources.beads.states.reviewing`

#### Scenario: Beads closed

- **WHEN** the file sets `sources.beads.states.wrap-up` to `"closed"`
- **THEN** the configuration is rejected with that path, naming `closed` as a finished status

#### Scenario: No mapping

- **WHEN** the file has no `states` under any source
- **THEN** the configuration is accepted and no state is ever written for a stage change

### Requirement: The state follows a stage change

Whenever the plugin writes a stage label to a Linear or Beads task, through a forward transition, the return to the grill, or label triage (by rule, by judgement or from an answer), it SHALL then write the state that the task's team or directory maps that stage to. It SHALL write it only after the stage label was written and read back.

#### Scenario: Transition with a mapping

- **WHEN** an `AFK` task `DOT-172` moves from `verify` to `code-review` and `sources.linear.states.DOT.code-review` is `In Review`
- **THEN** the task carries `code-review` and its state is set to In Review

#### Scenario: Return to the grill

- **WHEN** a Beads task is returned to `grill-me` and `sources.beads.states.grill-me` is `open`
- **THEN** the task carries `grill-me` and its status is set to `open`

#### Scenario: Stage set by label triage

- **WHEN** label triage writes `proposal` by rule to Linear task `MON-12` with `--apply` and team `MON` maps `proposal` to `Todo`
- **THEN** after the read-back of its labels, the task's state is set to Todo

### Requirement: Unmapped stages leave the state untouched

A stage that the task's team or directory does not map, a Linear team with no entry under `sources.linear.states`, a Beads source with no `states`, and every GitHub task SHALL leave the task's state untouched, with no error and no notice.

#### Scenario: Stage not mapped

- **WHEN** a task of team `DOT` moves to `qa` and `sources.linear.states.DOT` has no `qa` key
- **THEN** no state is written and the report carries no notice about the state

#### Scenario: Team without a mapping

- **WHEN** a task of team `MON` moves to `implement` and `sources.linear.states` has no `MON` key
- **THEN** no state is written and the report carries no notice about the state

#### Scenario: GitHub task

- **WHEN** a GitHub issue moves to `implement`
- **THEN** no state is written

### Requirement: A stage change that failed writes no state

When the stage label could not be written or read back, the plugin SHALL NOT write the mapped state.

#### Scenario: Label write fails

- **WHEN** adding `code-review` to a task fails during a transition
- **THEN** the transition is reported failed and the task's state is not written

### Requirement: A failed state write keeps the stage change

When the state write fails, the stage change SHALL stay applied and be reported as applied, and its report SHALL carry a notice naming the task, the Linear team or the Beads directory, the state and the error. The plugin SHALL NOT retry it, undo the label, or ask anyone.

#### Scenario: Linear refuses the state

- **WHEN** a transition moves `DOT-172` to `code-review`, mapped to `In Review`, and the state write exits non-zero
- **THEN** the transition is reported applied, the task carries `code-review`, and the report carries a notice naming `DOT-172`, team `DOT`, `In Review` and the error

### Requirement: Finished states are never written

Before writing a mapped state, the plugin SHALL read the states of the task's Linear team, or the statuses of its Beads directory, and SHALL NOT write a state that is finished (Linear types completed and canceled, or the Duplicate state; Beads `closed` or a status in the `done` category) or that the tracker does not have. Each such refusal SHALL be a notice as for a failed state write.

#### Scenario: Mapped to Done

- **WHEN** `sources.linear.states.DOT.ready-to-merge` is `Done`, whose type is completed, and a task of `DOT` moves to `ready-to-merge`
- **THEN** the transition is applied, no state is written, and the report carries a notice that `Done` is a finished state of team `DOT`

#### Scenario: Custom done status

- **WHEN** `sources.beads.states.qa` names a custom status in the `done` category and a Beads task moves to `qa`
- **THEN** no status is written and the report carries a notice naming the status

#### Scenario: State the team lacks

- **WHEN** `sources.linear.states.DOT.verify` is `Testing` and team `DOT` has no state named Testing
- **THEN** no state is written and the report carries a notice naming team `DOT` and `Testing`

### Requirement: The task's state is never read

The plugin SHALL NOT read a task's state to decide anything about the state mapping: it SHALL write the mapped state whatever the task's current state, SHALL NOT read the state back, and SHALL NOT detect or correct a state moved by hand. The state of an open task changes only at its next stage change.

#### Scenario: Moved by hand

- **WHEN** a person moves a task in `implement` from In Progress to Todo by hand
- **THEN** the plugin leaves it in Todo until the task's next stage change writes the state mapped to the next stage

#### Scenario: Already in the state

- **WHEN** a task already in In Review moves to a stage mapped to In Review
- **THEN** the state is written all the same

### Requirement: Stage changes outside the mapping

Launching an attempt, adding or removing `taken`, the merge, closing as done or as cancelled, and labelling a task at its creation SHALL NOT write a mapped state, and closing and merging SHALL keep writing the finished state as before.

#### Scenario: Launch

- **WHEN** a task in `implement` is launched and gets `taken`
- **THEN** no state is written

### Requirement: Tasks in a mapped Beads status stay listed

The Beads listings of label triage and of selection SHALL read the tasks whose status is `open`, `in_progress`, or any status `sources.beads.states` names, so that a task its mapping moved stays visible to the plugin.

#### Scenario: Mapped to blocked

- **WHEN** `sources.beads.states.external-review` is `blocked` and a Beads task in `external-review` has status `blocked`
- **THEN** label triage and selection both read it as an open task

#### Scenario: Unmapped status

- **WHEN** no Beads mapping names `deferred` and a Beads task has status `deferred`
- **THEN** neither listing reads it, as before

### Requirement: The bootstrap reads the states of each scope

The label bootstrap SHALL read, for every Linear team the Linear CLI lists and for the configured Beads directory, the states it could map to: every state that is not finished, in the tracker's own order. A read that fails SHALL make that source not evaluable in the report, naming the command, and the other sources SHALL still be processed.

#### Scenario: Team DOT

- **WHEN** team `DOT` has Backlog, Todo, In Progress, In Review, Done, Canceled and Duplicate
- **THEN** the bootstrap offers Backlog, Todo, In Progress and In Review for `DOT`

#### Scenario: Beads statuses

- **WHEN** `bd statuses` lists the built-in statuses and no custom status
- **THEN** the bootstrap offers every status except `closed` for the Beads directory

### Requirement: The bootstrap asks for a missing mapping

For each scope with no saved mapping (a Linear team without a key under `sources.linear.states`, or Beads without `states`), the bootstrap report SHALL carry one mapping question, at most four per bootstrap; the scopes left without a question are asked at a later bootstrap. A scope with a saved mapping, an empty one included, SHALL get no question; the person changes it in the file or removes it to be asked again.

#### Scenario: Team without a mapping

- **WHEN** the bootstrap runs and `sources.linear.states` has `DOT` but not `MON`
- **THEN** the report carries a mapping question for `MON` and none for `DOT`

#### Scenario: More than four scopes without a mapping

- **WHEN** the bootstrap runs and five scopes have no saved mapping
- **THEN** the report carries a mapping question for four of them and none for the fifth
- **AND** a later bootstrap asks for the fifth once the other four are saved

### Requirement: The bootstrap proposes a mapping

Each offered state SHALL carry a phase from the tracker's own data (Linear type unstarted or started; Beads category active is unstarted, wip is started; otherwise none). The bootstrap SHALL propose, from the offered states in tracker order: `grill-me` and `proposal` the first unstarted state; `implement` the first started state; the other six stages the last started state. A stage whose phase has no state SHALL be left out. The proposal SHALL use only phase and order, never names.

#### Scenario: Proposal for DOT

- **WHEN** team `DOT` offers Backlog, Todo (unstarted), In Progress (started) and In Review (started)
- **THEN** the proposal maps `grill-me` and `proposal` to Todo, `implement` to In Progress, and the other six stages to In Review

#### Scenario: Proposal for Beads

- **WHEN** the Beads directory offers `open` (active) and `in_progress` (wip)
- **THEN** the proposal maps `grill-me` and `proposal` to `open`, and `implement` and the other six stages to `in_progress`

#### Scenario: Team with no started state

- **WHEN** a team offers only Backlog (no phase) and Todo (unstarted)
- **THEN** the proposal maps `grill-me` and `proposal` to Todo and leaves the other seven stages out

### Requirement: What a mapping question holds

A mapping question SHALL carry an `id` (source, scope, digest of the offered states), a `header` of at most 12 characters, and four options in order: "Use this mapping" (`proposed`), "Customize" (`customize`), "Leave unchanged" (`none`, saves an empty mapping), "Later" (null). Its text SHALL show the nine stages with their proposed state or "unchanged", number every offered state, and explain the edit through "Other", whose text SHALL be kept.

#### Scenario: Question for DOT

- **WHEN** the bootstrap asks about team `DOT`
- **THEN** the question shows the proposed table, numbers Backlog 1, Todo 2, In Progress 3 and In Review 4, explains that an answer reads `<stage>=<number or state name>` pairs separated by spaces and `<stage>=none`, and offers the four options in order

### Requirement: How a mapping answer reads

An answer SHALL be `proposed` (saves the proposal), `none` (saves an empty mapping), `customize` (saves nothing) or `<stage>=<value>` pairs separated by spaces, an edit on top of the proposal. A value SHALL be a listed number, a state name (case-insensitive) or `none` (stage left unchanged); a stage appears at most once; stages not named keep the proposed state. An answer breaking a rule SHALL be rejected whole and nothing saved for that scope.

#### Scenario: Valid answer

- **WHEN** the answer for `DOT` is `implement=3 code-review=4`
- **THEN** `DOT` maps `implement` to In Progress and `code-review` to In Review, and every other stage as proposed

#### Scenario: Unknown number

- **WHEN** the answer for `DOT` is `implement=9`
- **THEN** the answer is rejected and nothing is saved for `DOT`

#### Scenario: Use this mapping

- **WHEN** the answer for `DOT` is `proposed`
- **THEN** `sources.linear.states.DOT` is saved with the proposal

#### Scenario: Edit through Other

- **WHEN** the answer for `DOT` is `qa=none verify=in review`
- **THEN** `qa` is left out of the saved mapping, `verify` is In Review, and the other stages are as proposed

#### Scenario: Customize

- **WHEN** the answer for `DOT` is `customize`
- **THEN** nothing is saved for `DOT` and the report carries the nine stage questions for `DOT`

### Requirement: Customize asks one question per stage

For a scope answered `customize`, the mode's report SHALL carry `mappingQuestions`: nine stage questions in pipeline order, id `state-mapping:<source>:<scope>:<digest>:<stage>`, asking which state a task entering that stage moves to, naming the proposed state and numbering every offered state. Options, at most four and none null: the proposed state, its neighbours in tracker order, "Leave unchanged" (`none`) last; a state option's value is the state name.

#### Scenario: Stage question options

- **WHEN** the stage question for `implement` of `DOT` is composed with In Progress proposed
- **THEN** its options are In Progress, Todo, In Review and Leave unchanged, in that order, and the text names In Progress and numbers the four states

#### Scenario: Stage answers saved

- **WHEN** the mode receives answers to the nine stage questions of `DOT`
- **THEN** the mapping of `DOT` is saved from those answers, and a stage question left unanswered takes the proposed state and is stated in the report

#### Scenario: Stage question after a state change

- **WHEN** team `DOT` gained a state after the stage questions were asked
- **THEN** the scope is rejected as stale and nothing is saved for it

### Requirement: State mapping mode

With `--apply` and one or more `--state-mapping <id>=<answer>`, the run SHALL apply those answers and exit, running no step, and SHALL reject an answer whose digest no longer matches the scope's states. It MAY be combined with `--json` only. Its report SHALL carry `mappingQuestions` when an answer led to stage questions. It SHALL exit 0 when every answer was saved or led to stage questions, 3 when any was rejected or failed, and 1 for a usage error.

#### Scenario: Answer saved

- **WHEN** the run is invoked with `--apply --state-mapping <id of DOT>=proposed`
- **THEN** `sources.linear.states.DOT` holds the proposal in the file and the process exits 0

#### Scenario: States changed since the question

- **WHEN** team `DOT` gained a state after the bootstrap asked
- **THEN** the answer is rejected as stale, nothing is saved, and the process exits 3

#### Scenario: Customize leads to questions

- **WHEN** the run is invoked with `--apply --state-mapping <id of DOT>=customize`
- **THEN** nothing is saved, the report carries the stage questions of `DOT`, and the process exits 0

#### Scenario: Without apply

- **WHEN** the run is invoked with `--state-mapping <id>=proposed` and without `--apply`
- **THEN** the run prints a usage message and exits with code 1

### Requirement: Saving a mapping keeps the rest of the file

Saving a mapping SHALL change only the saved scope's entry in the configuration file, keep every other key and value, and replace the file only after the new content passes the configuration's strict validation.

#### Scenario: Other settings kept

- **WHEN** a mapping for `MON` is saved into a file that sets `runner.parallel` and a mapping for `DOT`
- **THEN** both are still in the file, unchanged

### Requirement: Warning about Linear Git automation

The bootstrap SHALL read, for each Linear team that has a saved mapping, whether its Git automation moves issues between states, and SHALL report a warning for each such team, naming it. The warning SHALL NOT change the bootstrap's outcome, and the plugin SHALL NOT change the team's Git automation.

#### Scenario: Automation on

- **WHEN** team `DOT` has a mapping and its Git automation moves an issue to In Review on review
- **THEN** the bootstrap report warns that team `DOT`'s Git automation also moves its issues, and the exit code is unchanged
