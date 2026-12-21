# Spec Delta

## ADDED Requirements

### Requirement: Scope not accepted on this machine

A `personal` machine SHALL accept only `personal` tasks, and a `work` machine SHALL accept `work` and `personal` tasks. A task of a scope the machine does not accept SHALL be excluded as **scope not accepted on this machine**, after every other exclusion of the candidate list, so a task that another exclusion applies to is reported under that one. The exclusion SHALL apply in a run and in an iteration, and to a task supplied with `--task`. It SHALL NOT make a task stuck, and no machine setting or task state SHALL waive it.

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

### Requirement: Scope tier before stage

Among the candidates, the step SHALL consider first the candidates of the machine's first scope tier, before the most advanced stage is decided. On a `work` machine the first tier is the `work` candidates and the second is the `personal` candidates; a `personal` machine has one tier. The second tier SHALL be considered only when no candidate of the first tier can launch: when there is none, or when every one chosen failed its prerequisites. The candidates of a tier not considered SHALL be set aside as **lower scope tier**. No selection SHALL be marked as an exception because of its scope.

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

## MODIFIED Requirements

### Requirement: Candidates and exclusions

A task SHALL be a candidate unless an exclusion applies. Each excluded task SHALL be reported once, under the first that applies, in this order: classification, taken, labelled this run, unsupported stage, blocked, split, waiting for review bots, and, after every other exclusion of the candidate list, scope not accepted on this machine. "Classification exclusion", "Exclusions from taken to split", "Waiting for review bots" and "Scope not accepted on this machine" define when each applies.

#### Scenario: Small task that unblocks others

- **WHEN** a `grill-me` task has no open blocker and blocks two other tasks
- **THEN** it is a candidate and the tasks it blocks are part of what the comparison sees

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

### Requirement: Selection report

The text report SHALL show:

- the machine scope;
- the selected work unit: source, id, title, next stage, autonomy (`none` for a task in `grill-me` without one), scope, explanation;
- the candidates compared;
- the candidates set aside, with the reason for each;
- the excluded tasks, grouped by reason, each with its source, id and title, among them one line per task excluded as scope not accepted on this machine.

The report SHALL show the chosen task's scope and nothing more about it: no exception marker.

The report SHALL NOT carry a note that dependencies were not evaluated for any source.

#### Scenario: Selected task in the text report

- **WHEN** Linear `DOT-120` is selected for its `grill-me` stage
- **THEN** the report names Linear, `DOT-120`, its title, stage `grill-me`, its autonomy, its scope and the explanation

#### Scenario: Personal task selected on a work machine

- **WHEN** the machine scope is `work`, no `work` task can launch and a `personal` task is selected
- **THEN** the report gives its scope as `personal` and carries no exception line

#### Scenario: Grill selected without autonomy

- **WHEN** a task carrying `personal` and `grill-me` only is selected
- **THEN** the report gives its autonomy as `none`

#### Scenario: GitHub enabled

- **WHEN** GitHub is enabled
- **THEN** the report has no `not evaluated:` line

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

### Requirement: Most advanced stage first

Before the choice, and within the scope tier being considered, the step SHALL keep only the candidates whose next stage is the most advanced among the candidates, in the order of the stage labels of the label contract: `grill-me`, then `proposal`, then `implement`, then `verify`, then `code-review`, then `qa`, then `external-review`, then `wrap-up`, then `ready-to-merge`. The other candidates SHALL be set aside for this run and reported as such. The rule SHALL apply in a run and in an iteration, among the candidates of one scope tier.

#### Scenario: Proposal over grill

- **WHEN** one candidate is in `grill-me` and one in `proposal`, and both stages are supported
- **THEN** only the `proposal` candidate is kept, and the `grill-me` candidate is set aside

#### Scenario: Other scope at a later stage

- **WHEN** the machine scope is `work`, a `personal` candidate is in `proposal` and a `work` candidate is in `grill-me`, and both stages are supported
- **THEN** the `work` candidate is kept and selected, and the `personal` candidate is set aside as lower scope tier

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
