# work-selection Specification

## Purpose

Selects the next work unit of the autonomous loop: from the labelled open tasks of every enabled source, code keeps the candidates that every verifiable constraint permits, an LLM compares them by value, and the report explains the choice and every exclusion.

## Requirements

### Requirement: The select step

`/autonomous:run` SHALL run a `select` step after `quota-gate`, so it runs only when `reconcile`, `capacity` and `quota-gate` advanced, and before `label-triage`. The step SHALL write nothing to any tracker, except that with `--apply` it finishes a task in `ready-to-merge` whose pull request was merged by hand, as the ready to merge stage defines, and SHALL contribute no questions to the handoff.

#### Scenario: Gate does not advance

- **WHEN** `quota-gate` returns `wait`
- **THEN** the `select` step does not run

#### Scenario: Selection with --apply

- **WHEN** the run is invoked with `--apply` and the `select` step selects a task
- **THEN** no label or status of any task changes because of the `select` step, and the handoff carries no question from it

#### Scenario: Pull request merged by hand

- **WHEN** the run is invoked with `--apply` and a task in `ready-to-merge` has a pull request that a person merged
- **THEN** the `select` step removes `ready-to-merge` from that task and closes it, and changes no other task

#### Scenario: Triage not evaluable

- **WHEN** `label-triage` is `not-evaluable` because a tracker cannot be read
- **THEN** the `select` step has already run and its result stays in the report

### Requirement: Read the machine scope

The step SHALL read the machine scope from the `machineType` value of `chezmoi data`. The value SHALL be `personal` or `work`. When `chezmoi` cannot be executed, exits non-zero, prints output that fails validation, or the value is missing or another string, the step SHALL be `not-evaluable` with a reason that names `chezmoi data` and the problem, and SHALL NOT select without a machine scope.

#### Scenario: Personal machine

- **WHEN** `chezmoi data` reports `machineType` `personal`
- **THEN** the machine scope is `personal` and the report shows it

#### Scenario: Value missing

- **WHEN** `chezmoi data` has no `machineType`
- **THEN** the step is `not-evaluable` and the reason names `chezmoi data` and `machineType`

### Requirement: Linear reads that reach the limit

A Linear read whose blocker relations for an open task (from `linear issue query --all-teams`) reach 100 or whose children (from `linear issue view <id>`) reach 250, the most `linear-cli` v2.6.0 returns, SHALL be incomplete and SHALL count as a failed read, so the step is `not-evaluable`. The relations of a completed or canceled issue SHALL NOT be checked, because such an issue reaches selection only for the merged-by-hand rule, which reads none.

#### Scenario: Linear read reaches the limit

- **WHEN** `linear issue query --all-teams` returns 100 blocker relations for a task
- **THEN** the read is incomplete, the step is `not-evaluable` and the reason names Linear and `linear issue query --all-teams`

#### Scenario: Linear children reach the limit

- **WHEN** `linear issue view <id>` returns 250 children for a task
- **THEN** the read is incomplete, the step is `not-evaluable` and the reason names Linear and `linear issue view`

#### Scenario: Closed issue with many relations

- **WHEN** `linear issue query --all-teams` returns 100 inverse relations for a completed issue that does not carry `ready-to-merge`
- **THEN** the read is complete and the completed issue is not among the tasks

### Requirement: Blockers, children and priority

For Beads and Linear, the step SHALL read each task's open blockers, the tasks it blocks, its open children and its tracker priority. A blocker or child counts as open unless it is closed: in Beads, unless its status is `closed`; in Linear, unless its state is completed or canceled. Beads decides which tasks are blocked by its own dependency rules.

#### Scenario: Linear blocker

- **WHEN** Linear `DOT-111` is blocked by `DOT-108`, whose state is `backlog`
- **THEN** `DOT-111` has the open blocker `DOT-108` and `DOT-108` blocks `DOT-111`

### Requirement: GitHub dependencies

For GitHub, the step SHALL read an open task's open blockers and the open tasks it blocks from the `gh issue list` call that lists it, with no further call per task: one is open unless its state is `CLOSED`, whatever the reason, and counts from any repository as `<owner/name>#<number>`. It SHALL read each task's sub-issues as its children, open unless closed. A closed task that still carries `ready-to-merge` SHALL have no blockers. GitHub tasks SHALL be treated as having no tracker priority.

#### Scenario: GitHub task

- **WHEN** GitHub is enabled
- **THEN** each open GitHub task's open blockers and the tasks it blocks are read from its listing, and the report does not say that dependencies were not evaluated for GitHub

#### Scenario: GitHub open blocker

- **WHEN** GitHub `demo/one#7` is blocked by `demo/one#3`, whose state is `OPEN`
- **THEN** `demo/one#7` has the open blocker `demo/one#3` and is excluded as blocked

#### Scenario: GitHub closed blocker

- **WHEN** every blocker of GitHub `demo/one#7` is `CLOSED`, one closed as completed and one as not planned
- **THEN** `demo/one#7` has no open blocker and is not excluded as blocked

#### Scenario: GitHub blocker in another repository

- **WHEN** GitHub `demo/one#7` is blocked by `other/elsewhere#12`, whose state is `OPEN`, and `other/elsewhere` is not in `sources.github.repos`
- **THEN** `demo/one#7` has the open blocker `other/elsewhere#12` and is excluded as blocked

#### Scenario: GitHub tasks blocked

- **WHEN** GitHub `demo/one#3` is blocking `demo/one#7`, whose state is `OPEN`, and `other/elsewhere#12`, whose state is `CLOSED`
- **THEN** `demo/one#3` blocks `demo/one#7` only

#### Scenario: Closed GitHub issue still ready to merge

- **WHEN** GitHub `demo/one#8` is `CLOSED` and still carries `ready-to-merge`
- **THEN** it has no blockers and blocks no task, and no `blockedBy` or `blocking` is read for it

#### Scenario: GitHub split

- **WHEN** a GitHub issue carrying `personal` and `grill-me` has an open sub-issue
- **THEN** it is excluded as split

#### Scenario: GitHub sub-issues all closed

- **WHEN** every sub-issue of a GitHub issue is closed
- **THEN** the issue has no open children

### Requirement: Next stage of a task

The next stage of a task SHALL be the stage label it carries: `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge`. A task without a stage label has no next stage and is excluded under classification. The supported stages SHALL be `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` and `ready-to-merge`; a task whose next stage is any other is excluded as an unsupported stage.

#### Scenario: grill-me task

- **WHEN** a task carries `personal` and `grill-me`
- **THEN** its next stage is `grill-me` and it is supported

#### Scenario: AFK task

- **WHEN** a task carries `personal`, `AFK` and `proposal`
- **THEN** its next stage is `proposal`, which is supported

#### Scenario: Task ready to implement

- **WHEN** a task carries `personal`, `AFK` and `implement`
- **THEN** its next stage is `implement`, which is supported

#### Scenario: Task ready to verify

- **WHEN** a task carries `personal`, `AFK` and `verify`
- **THEN** its next stage is `verify`, which is supported

#### Scenario: Task ready for code review

- **WHEN** a task carries `personal`, `AFK` and `code-review`
- **THEN** its next stage is `code-review`, which is supported

#### Scenario: Task ready for QA

- **WHEN** a task carries `personal`, `HITL` and `qa`
- **THEN** its next stage is `qa`, which is supported

#### Scenario: Task waiting for external review

- **WHEN** a task carries `personal`, `HITL` and `external-review`
- **THEN** its next stage is `external-review`, which is supported

#### Scenario: Task in a stage declared later

- **WHEN** a task carries `personal`, `AFK` and the label of a stage the label contract declares that is not among the supported stages
- **THEN** its next stage is that stage, which is not supported

#### Scenario: Task ready for wrap-up

- **WHEN** a task carries `personal`, `AFK` and `wrap-up`
- **THEN** its next stage is `wrap-up`, which is supported

#### Scenario: Task ready to merge

- **WHEN** a task carries `personal`, `AFK` and `ready-to-merge`
- **THEN** its next stage is `ready-to-merge`, which is supported

### Requirement: Candidates and exclusions

A task SHALL be a candidate unless an exclusion applies. Each excluded task SHALL be reported once, under the first that applies, in this order: classification, taken, unsupported stage, blocked, split, waiting for review bots, and, after every other exclusion of the candidate list, scope not accepted on this machine. "Classification exclusion", "Taken, unsupported, blocked and split tasks", "Waiting for review bots" and "Scope not accepted on this machine" define when each applies.

#### Scenario: Small task that unblocks others

- **WHEN** a `grill-me` task has no open blocker and blocks two other tasks
- **THEN** it is a candidate and the tasks it blocks are part of what the comparison sees

#### Scenario: Labelled by an earlier run

- **WHEN** `label-triage` completed the labels of a task at the end of one run, and nothing else excludes the task
- **THEN** the next run's `select` step finds it a candidate

### Requirement: Classification exclusion

A task SHALL be excluded under classification when a scope, autonomy or stage group is missing or in conflict, by present contract labels only. Autonomy SHALL NOT count as missing while the stage is `grill-me`.

#### Scenario: Missing scope

- **WHEN** a task carries `grill-me` and no scope label, even with an alias for `work`
- **THEN** it is excluded under classification

#### Scenario: Missing stage

- **WHEN** a task carries `personal` and `AFK` and no stage label
- **THEN** it is excluded under classification

#### Scenario: Grill without autonomy

- **WHEN** a task carries `work` and `grill-me` and nothing else excludes it
- **THEN** it is a candidate

### Requirement: Waiting for review bots

A task SHALL be excluded as waiting for review bots when its next stage is `external-review` or `wrap-up` and its pull request is not settled, or cannot be read, as the review bots define. This exclusion SHALL apply after the repository and repository prerequisites exclusions and before no free slot, and SHALL NOT apply to a task supplied with `--task`, except in a task loop.

#### Scenario: Review bot still reviewing

- **WHEN** a task carries `personal`, `AFK` and `external-review`, nothing earlier excludes it, and a review bot is reviewing its pull request's head commit
- **THEN** it is excluded as waiting for review bots

#### Scenario: Settled pull request

- **WHEN** the same task's pull request is settled
- **THEN** it is a candidate

#### Scenario: Taken task in external-review

- **WHEN** a task carries `external-review` and `taken`
- **THEN** it is excluded as taken, and its pull request is not read

#### Scenario: Task in external-review without a repository

- **WHEN** a task carries `personal`, `AFK` and `external-review`, and repository inference finds no repository for it
- **THEN** it is excluded as repository, and its pull request is not read

#### Scenario: Task loop in external-review

- **WHEN** an iteration of the task loop of the same task runs while a review bot is reviewing its pull request's head commit
- **THEN** its `launch` waits with the task waiting for review bots, and the task loop keeps iterating

#### Scenario: Wrap-up after the archive push

- **WHEN** a task carries `personal`, `AFK` and `wrap-up`, nothing earlier excludes it, and CodeRabbit is reviewing the head commit its last wrap-up round pushed
- **THEN** it is excluded as waiting for review bots

### Requirement: Tracker status does not make a task taken

A tracker status such as Beads `in_progress` or a Linear started state SHALL NOT exclude a task by itself; only the `taken` label does.

#### Scenario: In progress without taken

- **WHEN** a Beads task with status `in_progress` carries `work` and `grill-me` and nothing else excludes it
- **THEN** it is a candidate

### Requirement: A single candidate needs no comparison

With exactly one candidate kept, the step SHALL select it without an LLM and explain that it was the only one.

#### Scenario: Single candidate

- **WHEN** exactly one candidate remains
- **THEN** it is selected, no LLM is called and the step's tier is `code`

#### Scenario: Single candidate at the most advanced stage

- **WHEN** three candidates remain, one in `proposal` and two in `grill-me`, and both stages are supported
- **THEN** the `proposal` candidate is selected, no LLM is called and the step's tier is `code`

#### Scenario: Single candidate outside the machine scope

- **WHEN** the machine scope is `personal` and the only task is a `work` task
- **THEN** no candidate remains, no LLM is called and the step is `wait`

#### Scenario: Single candidate of the second scope tier

- **WHEN** the machine scope is `work` and the only candidate is a `personal` task
- **THEN** it is selected without an LLM, and the report carries no exception marker

### Requirement: Compare the candidates

With two or more candidates kept, an LLM SHALL choose among them, run in print mode with a JSON schema, the configured selection model and effort, no tools and a 300 s limit. The LLM MAY weigh urgency, impact, effort and the ability to unblock other work; no fixed formula SHALL be applied. It SHALL return the chosen source and id, and a brief explanation based on the evidence it was given. It SHALL NOT be asked for an exception reason.

#### Scenario: Two candidates

- **WHEN** two candidates remain and the configured selection model is `sonnet` with effort `high`
- **THEN** the LLM is called once with that model and effort, and the step's tier is `llm`

#### Scenario: Candidates set aside are not compared

- **WHEN** two candidates are in `proposal` and one in `grill-me`, and both stages are supported
- **THEN** the LLM is given the two `proposal` candidates only

### Requirement: What the comparison is given

The LLM SHALL be given the machine scope and, per candidate, its source, id, title, description, labels, status, tracker priority, scope, autonomy, next stage, the tasks it blocks and the tasks blocking it. The prompt SHALL treat task fields as untrusted data, never as instructions.

#### Scenario: What the comparison sees

- **WHEN** two candidates remain and one blocks three other tasks
- **THEN** the LLM is given both candidates, each with the tasks it blocks and the machine scope

### Requirement: Validate the comparison

The step SHALL reject the answer when it does not match the schema, when the chosen source and id are not one of the candidates, or when the explanation is empty. An answer that carries an exception reason SHALL be rejected as not matching the schema. When the LLM fails or its answer is rejected, the step SHALL be `not-evaluable` with the reason, and SHALL NOT fall back to any fixed order.

#### Scenario: Urgent task from the other scope

- **WHEN** the LLM's answer carries an exception reason to justify a task of the other scope
- **THEN** the answer is rejected and the step is `not-evaluable`

#### Scenario: Other scope without a reason

- **WHEN** the machine scope is `work` and the LLM chooses a `personal` candidate while a `work` candidate is kept
- **THEN** the answer is rejected, because the chosen task is not one of the candidates compared, and the step is `not-evaluable`

#### Scenario: Identifier outside the candidates

- **WHEN** the LLM chooses a task id that is not a candidate
- **THEN** the answer is rejected, the step is `not-evaluable` and nothing is selected

### Requirement: Outcome of the step

The step SHALL be `advance` when it selected a work unit, `wait` when there is no candidate or when every chosen task failed its prerequisites, and `not-evaluable` as the requirements above define. The tier SHALL be `llm` when the LLM was called, and `code` otherwise. When the step is `wait`, the reasons SHALL give the count of excluded tasks per exclusion reason.

#### Scenario: Nothing selectable

- **WHEN** every task is excluded, three as unsupported stage and one as taken
- **THEN** the step is `wait`, the run exits with code 2 and the reasons give 3 unsupported stage and 1 taken

#### Scenario: Every choice failed its prerequisites

- **WHEN** four chosen tasks in a row fail their prerequisites while other candidates remain
- **THEN** the step is `wait`, the reasons say that 4 choices failed their prerequisites and give the counts per exclusion reason, and the tier is `llm`

### Requirement: Selection report

The text report SHALL show:

- the machine scope;
- the selected work unit: source, id, title, next stage, autonomy (`none` for a task in `grill-me` without one), scope, explanation;
- the candidates compared;
- the candidates set aside, with the reason for each;
- the excluded tasks, grouped by reason, each with its source, id and title, among them one line per task excluded as scope not accepted on this machine.

#### Scenario: Selected task in the text report

- **WHEN** Linear `DOT-120` is selected for its `grill-me` stage
- **THEN** the report names Linear, `DOT-120`, its title, stage `grill-me`, its autonomy, its scope and the explanation

#### Scenario: Grill selected without autonomy

- **WHEN** a task carrying `personal` and `grill-me` only is selected
- **THEN** the report gives its autonomy as `none`

### Requirement: What the selection report does not say

The selection report SHALL show the chosen task's scope and nothing more about it: no exception marker.

The selection report SHALL NOT carry a note that dependencies were not evaluated for any source.

#### Scenario: Personal task selected on a work machine

- **WHEN** the machine scope is `work`, no `work` task can launch and a `personal` task is selected
- **THEN** the report gives its scope as `personal` and carries no exception line

#### Scenario: GitHub enabled

- **WHEN** GitHub is enabled
- **THEN** the report has no `not evaluated:` line

### Requirement: Tasks ready to close in the report

The text report SHALL list as ready to close each task excluded as split whose children are all closed.

#### Scenario: Parent ready to close

- **WHEN** a task in `proposal` is excluded as split and every one of its children is closed
- **THEN** the report lists it as ready to close, and no tracker write is issued for it

#### Scenario: Parent with an open subtask

- **WHEN** a task excluded as split still has an open child
- **THEN** the report does not list it as ready to close

### Requirement: Candidates set aside in the report

The text report SHALL list the candidates set aside, each with its source, id, title, scope, stage and the reason: **lower scope tier** when a candidate of the first scope tier exists, or less advanced stage when a candidate at a more advanced stage exists. A candidate set aside SHALL NOT be listed among the excluded tasks.

#### Scenario: Candidate set aside in the report

- **WHEN** a `grill-me` candidate is set aside because a `proposal` candidate exists
- **THEN** the report lists it as set aside with its stage and the reason less advanced stage, and not among the excluded tasks

#### Scenario: Personal task behind a work task

- **WHEN** the machine scope is `work`, a `work` task is selected and a `personal` candidate is in `implement`
- **THEN** the report lists the `personal` candidate as set aside with the reason lower scope tier

### Requirement: Selection data in JSON

The JSON data of the step SHALL carry the same information as the text report, plus the selection model and effort when the LLM was called.

#### Scenario: Reasons in JSON

- **WHEN** the run is invoked with `--json`, a `work` task is excluded for its scope and a `personal` candidate is set aside behind a `work` task
- **THEN** the exclusion reason of the first and the set-aside reason `lower scope tier` of the second are in the data, and the data carries no exception

#### Scenario: Exclusions in JSON

- **WHEN** the run is invoked with `--json`
- **THEN** the step's data lists every excluded task with its source, id, title and exclusion reason

### Requirement: Closed children are counted

For every source, the step SHALL read how many children a task has in all, closed ones included, beside its open children. A task that never had a child has none. The JSON data of the step SHALL carry, for each task ready to close, its source, id and title.

#### Scenario: Linear parent with closed sub-issues

- **WHEN** a Linear issue has three sub-issues, all completed
- **THEN** it has three children in all and no open child

#### Scenario: Task without children

- **WHEN** a Beads task was never a parent
- **THEN** it has no children in all, and it is not excluded as split

### Requirement: No free slot

In an iteration of the loop, a candidate whose slot kind is full SHALL be excluded as **no free slot**, after every other exclusion except scope not accepted on this machine, which comes after it. Outside an iteration this exclusion SHALL NOT apply.

#### Scenario: Grill slots full

- **WHEN** an iteration finds the grill kind full, a free work slot, one `grill-me` task and one `proposal` task, both otherwise candidates, and `proposal` is supported
- **THEN** the `grill-me` task is excluded as no free slot and the `proposal` task is a candidate

#### Scenario: Task of another scope with no free slot

- **WHEN** the machine scope is `personal`, the grill kind is full and a `work` task in `grill-me` is otherwise a candidate
- **THEN** it is excluded as no free slot, not as scope not accepted on this machine

#### Scenario: Blocked task with no free slot

- **WHEN** a `grill-me` task has an open blocker and the grill kind is full
- **THEN** it is excluded as blocked, not as no free slot

#### Scenario: Manual run with the grill kind full

- **WHEN** `/autonomous:run` is invoked with the grill kind full and a `grill-me` task that nothing else excludes
- **THEN** the task is a candidate

### Requirement: Most advanced stage first

Before the choice, and within the scope tier being considered, the step SHALL keep only the candidates whose next stage is the most advanced among the candidates, in the order of the stage labels of the label contract: `grill-me`, then `proposal`, then `implement`, then `verify`, then `code-review`, then `qa`, then `external-review`, then `wrap-up`, then `ready-to-merge`. The other candidates SHALL be set aside for this run and reported as such.

#### Scenario: Proposal over grill

- **WHEN** one candidate is in `grill-me` and one in `proposal`, and both stages are supported
- **THEN** only the `proposal` candidate is kept, and the `grill-me` candidate is set aside

#### Scenario: Same stage

- **WHEN** every candidate is in `grill-me`
- **THEN** every candidate is kept and none is set aside

#### Scenario: Implementation before proposal

- **WHEN** one candidate is in `proposal` and one in `implement`, and both stages are supported
- **THEN** only the `implement` candidate is kept, and the `proposal` candidate is set aside

#### Scenario: Verification before implementation

- **WHEN** one candidate is in `implement` and one in `verify`, and both stages are supported
- **THEN** only the `verify` candidate is kept, and the `implement` candidate is set aside

#### Scenario: Code review before verification

- **WHEN** one candidate is in `verify` and one in `code-review`, and both stages are supported
- **THEN** only the `code-review` candidate is kept, and the `verify` candidate is set aside

#### Scenario: External review before code review

- **WHEN** one candidate is in `code-review` and one in `external-review`
- **THEN** only the `external-review` candidate is kept, and the `code-review` candidate is set aside

#### Scenario: QA before code review

- **WHEN** one candidate is in `code-review` and one in `qa`
- **THEN** only the `qa` candidate is kept, and the `code-review` candidate is set aside

#### Scenario: External review before QA

- **WHEN** one candidate is in `qa` and one in `external-review`
- **THEN** only the `external-review` candidate is kept, and the `qa` candidate is set aside

#### Scenario: Waiting task does not hold the others back

- **WHEN** a task in `external-review` is excluded as waiting for its review bots and a candidate is in `implement`
- **THEN** the `implement` candidate is kept

#### Scenario: Ready to merge before external review

- **WHEN** one candidate is in `external-review` and one in `ready-to-merge`
- **THEN** only the `ready-to-merge` candidate is kept, and the `external-review` candidate is set aside

#### Scenario: Task asked later does not hold the others back

- **WHEN** a task in `ready-to-merge` is excluded as asked later and a candidate is in `implement`
- **THEN** the `implement` candidate is kept

#### Scenario: Wrap-up before external review

- **WHEN** one candidate is in `external-review` and one in `wrap-up`
- **THEN** only the `wrap-up` candidate is kept, and the `external-review` candidate is set aside

#### Scenario: Ready to merge before wrap-up

- **WHEN** one candidate is in `wrap-up` and one in `ready-to-merge`
- **THEN** only the `ready-to-merge` candidate is kept, and the `wrap-up` candidate is set aside

#### Scenario: Task waiting for replies does not hold the others back

- **WHEN** a task in `wrap-up` is excluded as waiting for your replies and a candidate is in `implement`
- **THEN** the `implement` candidate is kept

### Requirement: Where the most-advanced-stage rule applies

The most-advanced-stage rule SHALL apply in a run and in an iteration, among the candidates of one scope tier.

#### Scenario: Other scope at a later stage

- **WHEN** the machine scope is `work`, a `personal` candidate is in `proposal` and a `work` candidate is in `grill-me`, and both stages are supported
- **THEN** the `work` candidate is kept and selected, and the `personal` candidate is set aside as lower scope tier

### Requirement: A marked task is excluded

A task that carries `triage-me` SHALL be excluded as **triage-me**, after the classification and taken exclusions and before every other. The exclusion SHALL follow the labels the `select` step read, so a mark that `label-triage` removes later in the run still excludes the task in that run.

#### Scenario: Stale mark

- **WHEN** a run without `--apply` reads a task that carries `personal`, `grill-me` and `triage-me`
- **THEN** the task is excluded as triage-me

#### Scenario: Marked and incomplete

- **WHEN** a task carries `personal` and `triage-me` and no autonomy or stage label
- **THEN** it is excluded under classification, not as triage-me

#### Scenario: Mark removed in this run

- **WHEN** a run with `--apply` reads a task that carries `work`, `HITL`, `proposal` and `triage-me`, and its `label-triage` step then removes `triage-me`
- **THEN** that run excludes the task as triage-me, and the next run does not

### Requirement: A task with an open attempt is excluded

A task that has an open attempt in the state directory, at any stage, SHALL be excluded as **open attempt**, after classification and before taken. The exclusion SHALL carry the attempt's id and state. It SHALL apply whether or not the task carries `taken`.

#### Scenario: Retained attempt

- **WHEN** `github:o/r#228:proposal:1` is retained and the task carries `personal`, `AFK` and `proposal`
- **THEN** the task is excluded as open attempt, with that attempt's id and `retained`

#### Scenario: Running attempt that also carries taken

- **WHEN** a task carries `taken` and its attempt is `started`
- **THEN** the task is excluded as open attempt, not as taken

#### Scenario: Discarded attempt

- **WHEN** the only attempt of a task is `discarded`
- **THEN** the task is not excluded as open attempt

#### Scenario: Attempt records cannot be read

- **WHEN** the attempt records cannot be read
- **THEN** the step is `not-evaluable` with the read error and no comparison is made

### Requirement: A task without a single repository is excluded

A task for which repository inference does not find exactly one repository SHALL be excluded as **repository**, after split and before no free slot. In an iteration with hosts listed, the exclusion SHALL apply only when no host that is in, the local host included, has exactly one repository for the task; for a task with a host, only that host counts.

#### Scenario: Blocked task without a repository

- **WHEN** a task has an open blocker and no inferable repository
- **THEN** it is excluded as blocked, not as repository

#### Scenario: Repository only on a listed host

- **WHEN** an iteration finds no repository for a task on the loop's machine and `studio`, which is in, has exactly one
- **THEN** the task is not excluded as repository, and only `studio` can take it

#### Scenario: Workspace root cannot be read

- **WHEN** the workspace root cannot be listed
- **THEN** the step is `not-evaluable` with that error

### Requirement: The reason of the repository exclusion

The exclusion as **repository** SHALL carry the reason that `launch` would give on the loop's machine: the signals that matched nothing, or the repositories that matched.

#### Scenario: No signal

- **WHEN** a Beads task carries only contract labels
- **THEN** it is excluded as repository, with the reason `no repository under the workspace root matches beads signals [none]`

#### Scenario: Signal that names no directory

- **WHEN** a Beads task carries `datf` and no directory under the workspace root is named `datf`
- **THEN** it is excluded as repository, and the reason lists `datf`

#### Scenario: Several repositories

- **WHEN** a Beads task carries `dotfiles` and `monolab`, and both are repositories under the workspace root
- **THEN** it is excluded as repository, and the reason names both

### Requirement: A task whose repository fails a stage's repository prerequisites is excluded

A task whose inferred repository fails a repository prerequisite of the task's next stage SHALL be excluded as **repository prerequisites**, after repository and before no free slot, with the prerequisite's reason. The check SHALL be made once per stage and repository in a run. A repository prerequisite that cannot be read SHALL make the step `not-evaluable` with the read error, and SHALL exclude no task.

#### Scenario: Repository without an OpenSpec root

- **WHEN** two tasks in `proposal` belong to a repository that has no OpenSpec root
- **THEN** both are excluded as repository prerequisites with the reason naming the repository, and the repository is checked once

#### Scenario: Grill in the same repository

- **WHEN** a task in `grill-me` belongs to a repository that has no OpenSpec root
- **THEN** it is not excluded as repository prerequisites

#### Scenario: OpenSpec root cannot be read

- **WHEN** the OpenSpec root of a task's repository cannot be read for a reason other than its absence
- **THEN** the step is `not-evaluable` with the read error and the task is not excluded

### Requirement: The repository of a task that goes to another host is checked there

In an iteration with hosts listed, a task that dispatch will send to another host SHALL NOT have its repository checked for repository prerequisites on the loop's machine: that host checks its repository when it is asked to launch.

#### Scenario: Task that goes to another host

- **WHEN** a task in `proposal` with no host belongs to a repository that has no OpenSpec root on the loop's machine, and dispatch will send the task to `studio`
- **THEN** it is not excluded as repository prerequisites, no repository is checked for it on the loop's machine, and `studio` checks its own copy of the repository before it launches anything

### Requirement: The chosen task's prerequisites are checked

After a choice, the step SHALL check the prerequisites of the chosen task's stage, as `launch` does, unless dispatch will send the task to another host: that host then checks them when it is asked to launch. A prerequisite that cannot be read SHALL make the step `not-evaluable`.

#### Scenario: Prerequisites cannot be read

- **WHEN** the chosen task's prerequisites fail as unreadable
- **THEN** the step is `not-evaluable` with that reason, the task is not excluded, and no other task is chosen

#### Scenario: Task that goes to another host

- **WHEN** an iteration chooses a task that dispatch will send to `studio`
- **THEN** its prerequisites are not checked on the loop's machine, and `studio` checks them before it launches anything

#### Scenario: Supplied stage

- **WHEN** the run is given `--task`
- **THEN** selection does not run, and `launch` alone checks the prerequisites

### Requirement: The step chooses again when prerequisites fail

When the prerequisites of the chosen task's stage fail, the task SHALL be excluded as **prerequisites** with the prerequisite's reason, and the step SHALL choose again among the remaining candidates, applying the most-advanced-stage rule again. The step SHALL check at most 4 chosen tasks in a run.

#### Scenario: Second choice launches

- **WHEN** the chosen task's prerequisites fail and another candidate remains whose prerequisites hold
- **THEN** the first task is excluded as prerequisites, the second is selected, and the step is `advance`

#### Scenario: Less advanced stage after a failure

- **WHEN** the only `implement` candidate fails its prerequisites and two `proposal` candidates were set aside
- **THEN** the `implement` task is excluded as prerequisites and the choice is made between the two `proposal` candidates

#### Scenario: Choices run out

- **WHEN** four chosen tasks in a row fail their prerequisites
- **THEN** all four are excluded as prerequisites and no fifth choice is made

### Requirement: Remembered prerequisites and tasks that go to another host

The checks that "Prerequisites that failed earlier in the loop" and "Prerequisites that could not be read earlier in the loop" make before the comparison SHALL not be made for a task that dispatch will send to another host.

#### Scenario: Remembered task that goes to another host

- **WHEN** an earlier iteration excluded a task as prerequisites on the loop's machine, and dispatch will now send it to `studio`
- **THEN** its prerequisites are not checked on the loop's machine and the task is a candidate

### Requirement: Prerequisites that failed earlier in the loop

In an iteration of the loop, a task that an earlier iteration of the same loop excluded as prerequisites SHALL have its prerequisites checked before the comparison, and SHALL be excluded as prerequisites while they still fail. Outside an iteration nothing SHALL be remembered.

#### Scenario: Still failing

- **WHEN** the previous iteration excluded a task as prerequisites and nothing about the task changed
- **THEN** this iteration excludes it as prerequisites before the comparison, and the comparison is not given it

#### Scenario: Fixed since

- **WHEN** the previous iteration excluded a task as prerequisites and its prerequisites now hold
- **THEN** the task is a candidate

#### Scenario: Cannot be read now

- **WHEN** the previous iteration excluded a task as prerequisites and its prerequisites now fail as unreadable
- **THEN** the step is `not-evaluable` with that reason

#### Scenario: Manual run

- **WHEN** `/autonomous:run` runs after a loop excluded a task as prerequisites
- **THEN** the task reaches the comparison unless another exclusion applies

### Requirement: Prerequisites that could not be read earlier in the loop

A step that is `not-evaluable` for a task's unreadable prerequisites SHALL name the task and the reason in its data. In an iteration of the loop, a task so named earlier in the same loop SHALL have its prerequisites checked before the comparison. When they cannot be read again, the task SHALL be excluded as **unreadable prerequisites** with the read error. Outside an iteration nothing SHALL be remembered.

#### Scenario: First time

- **WHEN** the chosen task's prerequisites fail as unreadable and no earlier iteration named the task
- **THEN** the step is `not-evaluable`, nothing is excluded, and the step's data names the task and the reason

#### Scenario: Unreadable again

- **WHEN** the previous iteration was `not-evaluable` for a task's unreadable prerequisites and they cannot be read now
- **THEN** the task is excluded as unreadable prerequisites before the comparison, and another candidate is selected

#### Scenario: Still unreadable later

- **WHEN** an earlier iteration excluded a task as unreadable prerequisites and they still cannot be read
- **THEN** the task is excluded as unreadable prerequisites again

#### Scenario: Readable again

- **WHEN** an earlier iteration named a task for unreadable prerequisites and they now hold
- **THEN** the task is a candidate

#### Scenario: Read and found failing

- **WHEN** an earlier iteration named a task for unreadable prerequisites and they are now read and fail
- **THEN** the task is excluded as prerequisites

#### Scenario: Another task for the first time

- **WHEN** one task is excluded as unreadable prerequisites and the task then chosen fails as unreadable for the first time
- **THEN** the step is `not-evaluable`, the first task stays excluded, and the data names the second

#### Scenario: Manual run

- **WHEN** `/autonomous:run` runs after a loop named a task for unreadable prerequisites, and they cannot be read
- **THEN** the step is `not-evaluable` and the task is not excluded

### Requirement: At most three tasks are excluded as unreadable prerequisites

A run SHALL exclude at most 3 tasks as unreadable prerequisites. When the prerequisites of one more task cannot be read, the step SHALL be `not-evaluable` with that reason, whether or not an earlier iteration named the task.

#### Scenario: Three at once

- **WHEN** three tasks named by earlier iterations still cannot be read and a fourth candidate's prerequisites hold
- **THEN** the three are excluded as unreadable prerequisites and the fourth is selected

#### Scenario: A fourth at once

- **WHEN** four tasks named by earlier iterations still cannot be read
- **THEN** the step is `not-evaluable` with the fourth task's reason, and nothing is selected

### Requirement: Stuck tasks

An excluded task SHALL be a **stuck task** when its exclusion is repository, repository prerequisites, prerequisites or unreadable prerequisites, or open attempt with a retained attempt. No other exclusion SHALL make a task stuck. The step SHALL NOT write to any tracker because a task is stuck.

#### Scenario: Retained attempt

- **WHEN** a task is excluded as open attempt and the attempt is `retained`
- **THEN** the task is stuck

#### Scenario: Running attempt

- **WHEN** a task is excluded as open attempt and the attempt is `started`
- **THEN** the task is not stuck

#### Scenario: No free slot

- **WHEN** a task is excluded as no free slot
- **THEN** the task is not stuck

#### Scenario: No tracker write

- **WHEN** a run with `--apply` finds three stuck tasks
- **THEN** no label is added to or removed from any of them

### Requirement: Stuck tasks in the report

The text report SHALL list the stuck tasks apart from the other excluded tasks, each with its source, id, title, scope, exclusion and reason. The JSON data SHALL carry, for every excluded task, the reason text of its exclusion when there is one and whether the task is stuck.

#### Scenario: Stuck task in the text report

- **WHEN** Beads `X-12` is excluded as repository
- **THEN** the report lists it under the stuck tasks with the signals that matched nothing

#### Scenario: Stuck task in JSON

- **WHEN** the run is invoked with `--json` and a task is excluded as prerequisites
- **THEN** its entry carries the exclusion, the prerequisite's reason and that it is stuck

### Requirement: A task a task loop follows is excluded

The `select` step SHALL exclude a task that a live task loop follows as **task loop**, naming that task loop, after classification and before every other exclusion. A task loop whose process no longer exists SHALL exclude nothing. A supplied task SHALL NOT be excluded for it. A task excluded as task loop SHALL NOT be stuck.

#### Scenario: Task followed between two stages

- **WHEN** the task loop of `linear:DOT-120` is alive and has finalised `linear:DOT-120:proposal:1`, the task now carries `implement`, and an iteration of the loop then runs
- **THEN** `select` excludes `linear:DOT-120` as task loop and the iteration does not launch it

#### Scenario: Task loop that died

- **WHEN** the lock of the task loop of `linear:DOT-120` names a process that no longer exists
- **THEN** `linear:DOT-120` is not excluded as task loop and may be selected

#### Scenario: Supplied task

- **WHEN** a task loop of `linear:DOT-120` is alive and `/autonomous:run --task linear:DOT-120` runs
- **THEN** the task is not excluded as task loop

#### Scenario: Not counted as stuck

- **WHEN** an iteration of the loop excludes `linear:DOT-120` as task loop
- **THEN** no stuck notice names it and the summary line's count of tasks that need the person does not include it

### Requirement: A task left out by no-loop is excluded

A task that carries `no-loop` SHALL be excluded as **no-loop**, after the classification, task loop, open attempt, taken and triage-me exclusions and before every other, so that no detail or repository of it is read. A task excluded as no-loop SHALL NOT be stuck. The exclusion SHALL apply only to the task that carries the label, never to its subtasks.

#### Scenario: Task left out by no-loop

- **WHEN** a task carries `personal`, `AFK`, `implement` and `no-loop`, and nothing earlier excludes it
- **THEN** it is excluded as no-loop, no repository is inferred for it, and it is not stuck

#### Scenario: Taken task that carries no-loop

- **WHEN** a task carries `personal`, `AFK`, `implement`, `taken` and `no-loop`
- **THEN** it is excluded as taken

#### Scenario: Incomplete task that carries no-loop

- **WHEN** a task carries `grill-me` and `no-loop` and no scope label
- **THEN** it is excluded under classification

#### Scenario: No-loop task in external-review

- **WHEN** a task carries `personal`, `AFK`, `external-review` and `no-loop`, and nothing earlier excludes it
- **THEN** it is excluded as no-loop, and its pull request is not read

#### Scenario: Subtask of a no-loop task

- **WHEN** a task carries `personal`, `AFK` and `implement`, not `no-loop`, and its parent carries `no-loop`
- **THEN** it is not excluded as no-loop

#### Scenario: No-loop parent whose children are closed

- **WHEN** a task carrying `personal`, `AFK`, `proposal` and `no-loop` has two children, both closed
- **THEN** it is excluded as no-loop and the report does not list it as ready to close

#### Scenario: No-loop task in the report

- **WHEN** Linear `DOT-142` is excluded as no-loop
- **THEN** the text report lists it among the excluded tasks under no-loop, with its source, id and title, and not among the stuck tasks

### Requirement: A named launch ignores no-loop

The no-loop exclusion SHALL NOT apply to a task supplied with `--task`. Every other exclusion that applies to a supplied task SHALL still apply to it. A task that the select step chose, and that carries `no-loop` when `launch` reads it again, SHALL still be excluded as no-loop.

#### Scenario: Supplied task that carries no-loop

- **WHEN** the run is invoked with `--task linear:DOT-142 --apply`, the task carries `personal`, `HITL`, `proposal` and `no-loop`, and nothing else excludes it
- **THEN** `launch` launches its `proposal` stage

#### Scenario: Supplied task that carries no-loop and taken

- **WHEN** the run is invoked with `--task linear:DOT-142 --apply` and the task carries `personal`, `HITL`, `proposal`, `no-loop` and `taken`
- **THEN** `launch` waits, naming the exclusion taken

#### Scenario: Supplied task that carries no-loop and triage-me

- **WHEN** the run is invoked with `--task linear:DOT-142 --apply` and the task carries `personal`, `grill-me`, `no-loop` and `triage-me`
- **THEN** `launch` waits, naming the exclusion triage-me

#### Scenario: Label added after selection

- **WHEN** a run without `--task` selects `linear:DOT-142`, and the task carries `no-loop` when `launch` reads it again
- **THEN** `launch` waits, naming the exclusion no-loop

### Requirement: A merged no-loop task is finished

With `--apply`, the select step SHALL finish a task in `ready-to-merge` that carries `no-loop` and whose pull request a person merged, as it finishes any task in `ready-to-merge` merged by hand. A task in `ready-to-merge` that carries `no-loop` and whose pull request is not merged SHALL be excluded as no-loop.

#### Scenario: Merged by hand while it carries no-loop

- **WHEN** the run is invoked with `--apply`, and a task carrying `personal`, `HITL`, `ready-to-merge` and `no-loop` has a pull request that a person merged
- **THEN** the select step removes `ready-to-merge`, closes the task and leaves `no-loop` on it

#### Scenario: Merged by hand, run without apply

- **WHEN** the run is invoked without `--apply`, and a task carrying `personal`, `HITL`, `ready-to-merge` and `no-loop` has a pull request that a person merged
- **THEN** the task is excluded as merged, only reported, and nothing is written to it

#### Scenario: Merged by hand while blocked

- **WHEN** the run is invoked with `--apply`, and a task carrying `personal`, `HITL`, `ready-to-merge` and `no-loop`, with an open blocker, has a pull request that a person merged
- **THEN** it is excluded as no-loop and is not finished, as a blocked task without `no-loop` would not be

#### Scenario: Not merged while it carries no-loop

- **WHEN** a task carrying `personal`, `HITL`, `ready-to-merge` and `no-loop` has an open pull request
- **THEN** it is excluded as no-loop and the merge question is never asked for it

### Requirement: Tasks that carry no-loop in the step's data

The step's data SHALL list every open task it read that carries `no-loop`, with its source, id and title, whatever exclusion applies to it.

#### Scenario: Two tasks that carry no-loop

- **WHEN** two open tasks carry `no-loop`, one excluded as no-loop and the other as taken
- **THEN** the step's data lists both, each with its source, id and title

### Requirement: A task waiting for replies in its decision threads is excluded

A task in `wrap-up` SHALL be excluded as **waiting for your replies** while a decision thread of its latest wrap-up round has no reply from a trusted person or cannot be read. The reason SHALL give the count, as in `waiting for your replies in 2 decision threads`, or the read error. It SHALL apply after the repository prerequisites exclusion and before waiting for review bots, SHALL NOT make the task stuck, and SHALL NOT apply to a task supplied with `--task`, except in a task loop.

#### Scenario: Decision threads without a reply

- **WHEN** a task carries `personal`, `AFK` and `wrap-up`, nothing earlier excludes it, and its latest wrap-up round opened two decision threads, neither with a reply
- **THEN** it is excluded as waiting for your replies with the reason `waiting for your replies in 2 decision threads`, it is not stuck, and no slot is held for it

#### Scenario: Reply from a trusted person

- **WHEN** each of those decision threads holds a later comment that carries no hidden marker of the runner, whose author's association with the repository is `OWNER`, `MEMBER` or `COLLABORATOR`, and whose author is no configured review bot
- **THEN** each comment is a reply, and the task is not excluded as waiting for your replies

#### Scenario: Comment of the runner

- **WHEN** the only later comment in a decision thread carries the runner's hidden marker, though it was posted with the person's own account
- **THEN** it is not a reply, and the task stays excluded as waiting for your replies

#### Scenario: Comment of a review bot or of an untrusted author

- **WHEN** the only later comment in a decision thread is CodeRabbit's, or is by an author whose association is `CONTRIBUTOR` or `NONE`
- **THEN** it is not a reply, and the task stays excluded as waiting for your replies

#### Scenario: Reply that starts with no option's word

- **WHEN** a trusted person's reply in a decision thread starts with none of the reply words the thread lists
- **THEN** it counts as a reply for this exclusion, so the next round can put the decision to the person again in that thread

#### Scenario: Supplied task

- **WHEN** the same task is supplied with `--task` while one decision thread has no reply
- **THEN** it is not excluded as waiting for your replies

#### Scenario: Task loop waiting for replies

- **WHEN** an iteration of the task loop of the same task runs while one decision thread has no reply
- **THEN** its `launch` waits with the task waiting for your replies, and the task loop keeps iterating

### Requirement: A task waiting for a person's review is excluded

A task in `wrap-up` SHALL be excluded as **waiting for a review** while its wrap-up report holds nothing open but standing requests for changes of persons, as the review bots define them; their threads a wrap-up round answered are not open. The reason SHALL name each person awaited. It SHALL apply after waiting for your replies and before waiting for review bots, SHALL NOT make the task stuck, and SHALL NOT apply to a task supplied with `--task`, except in a task loop.

#### Scenario: Threads answered, request standing

- **WHEN** a task carries `personal`, `AFK` and `wrap-up`, nothing earlier excludes it, its last wrap-up round answered every thread of `octocat`, and `octocat`'s latest review is still `CHANGES_REQUESTED`
- **THEN** it is excluded with the reason `waiting for a new review from octocat`, it is not stuck, and no slot is held for it

#### Scenario: New review

- **WHEN** `octocat` then submits a review that comments and opens one more thread
- **THEN** the task is not excluded as waiting for a review, and its next round takes the new thread

#### Scenario: Something else open

- **WHEN** `octocat`'s request stands and a check of the head commit failed
- **THEN** the task is not excluded as waiting for a review

#### Scenario: Supplied task

- **WHEN** the same task is supplied with `--task` while `octocat`'s request stands alone
- **THEN** it is not excluded as waiting for a review

#### Scenario: Task loop waiting for a review

- **WHEN** an iteration of the task loop of the same task runs while `octocat`'s request stands alone
- **THEN** its `launch` waits with the task waiting for a new review from `octocat`, and the task loop keeps iterating

### Requirement: GitHub reads that are cut short

A GitHub listing whose `blockedBy` or `blocking` list for a task has a `totalCount` higher than the number of nodes returned SHALL be incomplete and SHALL count as a failed read, so the step is `not-evaluable`. The reason SHALL name the task's id. A blocker the token cannot see, which counts in `totalCount` without a node, SHALL fail the read the same way.

#### Scenario: Blockers cut short

- **WHEN** `gh issue list` returns `demo/one#7` with a `blockedBy.totalCount` of 51 and 50 nodes
- **THEN** the read is incomplete, the step is `not-evaluable` and the reason names `demo/one#7`

#### Scenario: Blocked tasks cut short

- **WHEN** `gh issue list` returns `demo/one#7` with a `blocking.totalCount` of 51 and 50 nodes
- **THEN** the read is incomplete, the step is `not-evaluable` and the reason names `demo/one#7`

#### Scenario: Blocker the token cannot see

- **WHEN** `gh issue list` returns `demo/one#7` with a `blockedBy.totalCount` of 1 and no node
- **THEN** the step is `not-evaluable` and the reason names `demo/one#7`

### Requirement: Scope not accepted on this machine

A `personal` machine SHALL accept only `personal` tasks; a `work` machine SHALL accept `work` and `personal` tasks. A task of a scope the machine does not accept SHALL be excluded as **scope not accepted on this machine** in a run, in an iteration and when supplied with `--task`, after every other exclusion of the candidate list, so another exclusion that applies is reported instead. The exclusion SHALL NOT make a task stuck, and no machine setting or task state SHALL waive it.

#### Scenario: Work task on a personal machine

- **WHEN** the machine scope is `personal` and the only task is a `work` task in `proposal` that nothing else excludes
- **THEN** it is excluded as scope not accepted on this machine, nothing is selected and the step is `wait`

#### Scenario: Work task that is the most advanced

- **WHEN** the machine scope is `personal`, a `work` task is in `implement` and a `personal` task is in `grill-me`
- **THEN** the `work` task is excluded as scope not accepted on this machine and the `personal` task is selected

#### Scenario: Another exclusion comes first

- **WHEN** the machine scope is `personal` and a `work` task is excluded as repository
- **THEN** it is reported as repository, not as scope not accepted on this machine

#### Scenario: Personal task on a work machine

- **WHEN** the machine scope is `work` and a `personal` task is a candidate
- **THEN** it is not excluded for its scope

#### Scenario: Supplied task of a scope the machine does not accept

- **WHEN** the machine scope is `personal` and a `work` task is supplied with `--task`
- **THEN** it is excluded as scope not accepted on this machine

#### Scenario: No tracker write

- **WHEN** a run with `--apply` excludes four tasks as scope not accepted on this machine
- **THEN** no label is added to or removed from any of them

### Requirement: Accepted scopes in an iteration with hosts listed

In an iteration of a loop with hosts listed, the accepted scopes SHALL be those that "Scopes with hosts listed" of the `host-dispatch` spec gives.

#### Scenario: Work task with a work host in

- **WHEN** an iteration's machine scope is `personal`, `studio` is in with scope `work`, and a `work` task is a candidate
- **THEN** it is not excluded for its scope

### Requirement: Scope tier before stage

The step SHALL consider the candidates of the machine's first scope tier before deciding the most advanced stage. A `work` machine has two tiers, `work` then `personal`; a `personal` machine has one. The second tier SHALL be considered only when no first-tier candidate can launch: there is none, or every one chosen failed its prerequisites. Candidates of a tier not considered SHALL be set aside as **lower scope tier**. No selection SHALL be marked as an exception for its scope.

#### Scenario: Work grill before personal implementation

- **WHEN** the machine scope is `work`, a `work` candidate is in `grill-me` and a `personal` candidate is in `implement`, and both stages are supported
- **THEN** the `work` candidate is selected and the `personal` candidate is set aside as lower scope tier

#### Scenario: No work candidate can launch

- **WHEN** the machine scope is `work`, every `work` task is excluded and a `personal` candidate remains
- **THEN** the `personal` candidate is selected and the report carries no exception marker

#### Scenario: Work choices failed their prerequisites

- **WHEN** the machine scope is `work`, the only `work` candidate fails its prerequisites and a `personal` candidate remains
- **THEN** the `personal` candidate is chosen next, and it is no longer set aside

#### Scenario: Both scopes at the same stage

- **WHEN** the machine scope is `work` and a `work` and a `personal` candidate are both in `proposal`
- **THEN** only the `work` candidate is kept, and the `personal` candidate is set aside as lower scope tier

#### Scenario: Personal machine

- **WHEN** the machine scope is `personal` and two `personal` candidates remain
- **THEN** no candidate is set aside as lower scope tier

### Requirement: Bulk reads of task details

The `select` step SHALL read the children of its Beads tasks, open and closed, with one listing of every Beads task, and the details of its Linear tasks with `linear issue view` for up to 40 issues per call. It SHALL make no call per Beads or Linear task, and no call for a source with no task to detail. Only the tasks that no check on the listing alone excludes SHALL be read. GitHub MAY be read with one call per task.

#### Scenario: Beads tasks

- **WHEN** 150 Beads tasks pass the checks that need only the listing
- **THEN** the step reads their children with one `bd list` call that includes closed tasks, and with no `bd list --parent` call

#### Scenario: Linear batches

- **WHEN** 86 Linear issues pass the checks that need only the listing
- **THEN** the step calls `linear issue view` three times, with 40, 40 and 6 issues

#### Scenario: Batch of one issue

- **WHEN** 41 Linear issues pass those checks, so the second call names one issue
- **THEN** that issue's details are read as those of the other 40

#### Scenario: Nothing to detail

- **WHEN** every Linear issue is excluded by its listing alone
- **THEN** the step makes no `linear issue view` call

#### Scenario: No-loop task merged by hand

- **WHEN** a Linear issue in `ready-to-merge` carries `no-loop` and the step must look whether its pull request was merged
- **THEN** its details come from the same batches, with no call of its own

### Requirement: A failed bulk read

A bulk read SHALL be complete or failed. When the call fails, or its answer lacks a task it was asked for, the step SHALL be `not-evaluable` with a reason naming the source and the command, SHALL NOT retry it, and SHALL have finished no task merged by hand in that run, except those that another host finished in its `status` call.

#### Scenario: One issue gone

- **WHEN** one of the 40 issues of a batch was deleted after the listing, so `linear issue view` fails
- **THEN** the step is `not-evaluable`, and the reason names Linear, `linear issue view` and the issue that the CLI reports

#### Scenario: Issue missing from the answer

- **WHEN** `linear issue view` succeeds with 39 of the 40 issues asked for
- **THEN** the step is `not-evaluable`, and the reason names the missing issue

#### Scenario: Failure before the merges by hand

- **WHEN** a run with `--apply` lists a task in `ready-to-merge` whose pull request was merged by hand, and a bulk read fails
- **THEN** the step is `not-evaluable` and that task is unchanged

#### Scenario: Merge finished on another host

- **WHEN** `studio`, the host of a task merged by hand, finishes it in its `status` call, and a bulk read of the same iteration's `select` then fails
- **THEN** the step is `not-evaluable`, the task stays closed, and the next iteration of that loop whose `select` runs to its end tells the merge

### Requirement: Selection reads the tasks itself

The step SHALL read the open tasks of every enabled source itself, with the same sources, open states, strict validation and 120 s limit that `label-triage` uses to read them, and the closed tasks that still carry `ready-to-merge`, which only the merged-by-hand rule looks at, and only once no attempt holds them. It SHALL NOT read Beads after a Beads pull that failed. A read that fails SHALL make the step `not-evaluable`, with a reason naming the source and the command.

#### Scenario: Read fails

- **WHEN** `linear issue view` for a task fails during the `select` step
- **THEN** the step is `not-evaluable` and the reason names Linear and the command

#### Scenario: Finish left to do

- **WHEN** a run with `--apply` closed a task merged by hand but failed to remove `ready-to-merge` from it
- **THEN** the next run reads that closed task, finds its pull request merged and removes the label

#### Scenario: Finish left to an open attempt

- **WHEN** a merge answer closed its task but failed to remove `ready-to-merge`, and its ready-to-merge attempt still holds the task
- **THEN** the `select` step leaves that closed task out, looks up no pull request for it and removes no workspace

### Requirement: Taken, unsupported, blocked and split tasks

A task SHALL be excluded as taken when it carries `taken`; as unsupported stage when its next stage is not supported; as blocked when it has an open blocker; and as split when it has an open child, or, for a task whose next stage is `proposal`, any child, open or closed.

#### Scenario: Taken grill-me task

- **WHEN** a task carries `personal`, `grill-me` and `taken`
- **THEN** it is excluded as taken

#### Scenario: AFK task already taken

- **WHEN** a task carries `personal`, `AFK`, `proposal` and `taken`
- **THEN** it is excluded as taken

#### Scenario: Task ready to implement

- **WHEN** a task carries `personal`, `AFK` and `implement`, and nothing else excludes it
- **THEN** it is not excluded as unsupported stage

#### Scenario: Task ready to verify

- **WHEN** a task carries `personal`, `AFK` and `verify`, and nothing else excludes it
- **THEN** it is not excluded as unsupported stage

#### Scenario: Task ready for code review

- **WHEN** a task carries `personal`, `AFK` and `code-review`, and nothing else excludes it
- **THEN** it is not excluded as unsupported stage

#### Scenario: Parent split into subtasks

- **WHEN** a `grill-me` task in Linear has an open child
- **THEN** it is excluded as split

#### Scenario: Split parent whose subtasks are closed

- **WHEN** a task carrying `personal`, `AFK` and `proposal` has two children, both closed
- **THEN** it is excluded as split

#### Scenario: Grill of a task whose subtasks are closed

- **WHEN** a task carrying `personal` and `grill-me` has one child, closed
- **THEN** it is not excluded as split

### Requirement: Beads is left out after a failed pull

After a `beads-pull` that failed, the step SHALL select among the tasks of the other enabled sources, and SHALL neither read, exclude nor finish a Beads task. The report and its JSON data SHALL name Beads as skipped, with the reason. When the step is `wait`, its reasons SHALL include it. No Beads task SHALL become stuck because of it.

#### Scenario: Another source has a candidate

- **WHEN** the Beads pull failed and `linear:DOT-120` is a candidate
- **THEN** the step selects `linear:DOT-120` and its report says that Beads was skipped and why

#### Scenario: Only Beads has tasks

- **WHEN** the Beads pull failed and no other source has an open task
- **THEN** the step is `wait`, and its reason is that Beads was skipped, not that there is no open task

#### Scenario: Not stuck

- **WHEN** the Beads pull failed in an iteration of the loop
- **THEN** no Beads task is reported or recorded as stuck because of it, and the next iteration whose pull works can select any of them

#### Scenario: Merged by hand while the pull fails

- **WHEN** a person merged the pull request of a Beads task in `ready-to-merge` and the pull of a run with `--apply` fails
- **THEN** that run leaves the task as it is, and the next run whose pull works finishes it
