# autonomous-run Specification

## Purpose

The single entry point of the autonomous loop: runs the loop's steps in order and reports what happened, in a form both people and automation can check. Provisional — expected to change as further steps are added.

## Requirements

### Requirement: Single entry command

The `autonomous` plugin SHALL expose five commands: `/autonomous:run`, which advances one task by one stage, `/autonomous:loop`, the continuous mode, `/autonomous:loop-stop`, which stops a running loop, `/autonomous:loop-restart`, which restarts it, and `/autonomous:hit-and-loop`, which turns a prompt into one task and runs `/autonomous:loop`. Only the first four SHALL execute the same step runner directly. The arguments of `/autonomous:run` SHALL be passed through to the step runner unchanged.

#### Scenario: Command invocation

- **WHEN** the user runs `/autonomous:run --apply --json`
- **THEN** the step runner is executed with `--apply --json`

#### Scenario: Three commands

- **WHEN** the plugin is installed
- **THEN** it offers `/autonomous:run`, `/autonomous:loop`, `/autonomous:loop-stop`, `/autonomous:loop-restart` and `/autonomous:hit-and-loop` and no other command

### Requirement: Ordered steps stop at the first non-advance

The run SHALL execute its steps in a fixed order: `reconcile`, `capacity`, `quota-gate`, `select`, `launch`, `label-triage`. It SHALL also run `beads-pull` after `quota-gate` as "The Beads pull step" says and, in an iteration of a loop with hosts listed, `dispatch` between `select` and `launch`. The run SHALL stop at the first step whose outcome is not `advance`, except that `label-triage` SHALL still run when that step is `select`, `dispatch` or `launch`.

#### Scenario: Gate does not advance

- **WHEN** `quota-gate` returns `wait`
- **THEN** no later step runs and the run outcome is `wait`

#### Scenario: Reconcile runs before the gate

- **WHEN** a run starts
- **THEN** `reconcile` runs before `quota-gate`

#### Scenario: Capacity runs before the gate

- **WHEN** a run starts
- **THEN** `capacity` runs after `reconcile` and before `quota-gate`

#### Scenario: Supplied task

- **WHEN** the run is invoked with `--task beads:agentic-task-2x0` and without `--apply`
- **THEN** `reconcile`, `capacity`, `quota-gate` and `launch` run, in that order

#### Scenario: Launch before the triage

- **WHEN** a run without `--task` reaches `launch` and `launch` advances
- **THEN** `label-triage` starts only after `launch` has ended

#### Scenario: Nothing to launch

- **WHEN** `select` returns `wait`
- **THEN** `launch` does not run, `label-triage` runs, and the run outcome is `wait` whatever `label-triage` returned

#### Scenario: Selection not evaluable

- **WHEN** `select` returns `not-evaluable`
- **THEN** `launch` does not run, `label-triage` runs, and the run outcome is `not-evaluable`

#### Scenario: Questions after the launch

- **WHEN** a run with `--apply` and without `--no-handoff` launches a session and `label-triage` leaves a question for the human
- **THEN** the report carries the launch and a `handoff` with that question

#### Scenario: Iteration with hosts listed

- **WHEN** an iteration of a loop with one host listed runs and every step advances
- **THEN** `dispatch` runs after `select` and before `launch`

#### Scenario: Dispatch does not advance

- **WHEN** an iteration of a loop with hosts listed selects a task and `dispatch` returns `wait`
- **THEN** `launch` does not run, `label-triage` runs, and the run outcome is `wait`

#### Scenario: Run that pulls Beads

- **WHEN** a run with `--apply`, with Beads enabled, runs every step
- **THEN** `beads-pull` runs after `quota-gate` and before `select`

#### Scenario: Supplied Beads task with apply

- **WHEN** the run is invoked with `--apply --task beads:agentic-task-2x0`
- **THEN** `reconcile`, `capacity`, `quota-gate`, `beads-pull` and `launch` run, in that order

### Requirement: The outcome of a step and of the run

Each step of a run SHALL produce an outcome of `advance`, `wait` or `not-evaluable`, a list of human-checkable reasons, and step-specific data. The run outcome SHALL be the outcome of the first step that did not advance, or `advance` when every step advanced.

#### Scenario: All steps advance

- **WHEN** every step returns `advance`
- **THEN** the run outcome is `advance`

#### Scenario: Launch does not advance

- **WHEN** `launch` returns `wait` and `label-triage` returns `advance`
- **THEN** the run outcome is `wait` and the report holds the results of both steps

#### Scenario: Triage not evaluable after a launch

- **WHEN** `launch` advances with a session launched and `label-triage` returns `not-evaluable`
- **THEN** the run outcome is `not-evaluable`, the report holds the launch, and the launched session and its attempt stay as `launch` left them

### Requirement: Run report

With `--json`, the run SHALL print one JSON document identified by `schema: "autonomous.run.v2"`, holding the start time, the result of every executed step (step id, tier, outcome, reasons, data) and the run outcome. Step data SHALL name the label groups `scope`, `autonomy` and `stage`. Without `--json`, it SHALL print a pre-rendered text report of the same information. The report SHALL carry a `handoff` only as the handoff requirement defines; otherwise it carries none.

#### Scenario: JSON report

- **WHEN** the run is invoked with `--json` and without `--bootstrap-labels`, `--answer` or `--transition`
- **THEN** stdout contains exactly one JSON document with `schema` equal to `autonomous.run.v2`

#### Scenario: Text report

- **WHEN** the run is invoked without `--json`, `--bootstrap-labels`, `--answer` or `--transition`
- **THEN** stdout contains a readable report listing each executed step, its outcome and its reasons

#### Scenario: Triage data groups

- **WHEN** the run is invoked with `--json` and `label-triage` runs
- **THEN** the step's counts per group are keyed `scope`, `autonomy` and `stage`, and no key is named `entry`

### Requirement: Bootstrap mode report

With `--bootstrap-labels`, the run SHALL print the bootstrap report instead: with `--json`, one JSON document identified by `schema: "autonomous.bootstrap.v1"`, holding the start time, the outcome and, per source, the labels created, recoloured, present and failed; without it, a text report of the same information. When the configuration cannot be loaded, the JSON document SHALL hold the configuration path and the error in place of sources, and the text report SHALL report it on stderr only.

#### Scenario: Bootstrap JSON report

- **WHEN** the run is invoked with `--bootstrap-labels --json`
- **THEN** stdout contains exactly one JSON document with `schema` equal to `autonomous.bootstrap.v1`, listing per enabled source the labels created, recoloured, present and failed

#### Scenario: Bootstrap configuration unreadable

- **WHEN** the run is invoked with `--bootstrap-labels --json` and the configuration cannot be loaded
- **THEN** the JSON document holds no sources, and holds the configuration path and the error

### Requirement: Exit code reflects the outcome

The run SHALL exit with 0 for `advance`, 2 for `wait` and 3 for `not-evaluable`. Invalid arguments or an unexpected failure of the runner itself SHALL exit with 1.

#### Scenario: Waiting run

- **WHEN** the run outcome is `wait`
- **THEN** the process exits with code 2

#### Scenario: Unknown argument

- **WHEN** the run is invoked with an unrecognised flag
- **THEN** the process prints a usage message and exits with code 1

### Requirement: The command does not reinterpret the report

The command SHALL relay the runner's output as The relay says, as-is in its code block, and act only on a `handoff`, the mapping questions the report carries, or the triage push that follows answer mode; otherwise it takes no further action. When no answer is kept or it cannot ask, it SHALL end after the first report. Outside the mapping round it SHALL NOT ask a second round, compose a question, retry an answer, or pass an answer the user did not give.

#### Scenario: Report without handoff

- **WHEN** the runner finishes without a `handoff`
- **THEN** the agent shows the report and ends the command

#### Scenario: Nobody to ask

- **WHEN** the report carries a handoff and the session cannot ask the user
- **THEN** the agent shows the report and ends the command without running the answer mode

### Requirement: Single handoff round

When the report carries a `handoff` and the agent can ask the user, the agent SHALL run a single round. When at least one answer was kept, it SHALL run the runner once with `--apply`, the kept answers, and `--json` when the user gave it, and relay its output as The relay says. It SHALL then run the triage push once and end.

#### Scenario: Handoff answered

- **WHEN** the report carries a handoff with two questions and the user picks an option for each
- **THEN** the agent runs the runner once in answer mode with both answers, relays that report, runs the triage push once and ends

### Requirement: The questions of the handoff round

In the single handoff round, the agent SHALL ask every question of the handoff in one round, with the header, question text, option labels and descriptions, and multi-choice setting as given, never rewording, reordering or adding to them.

#### Scenario: Questions asked as given

- **WHEN** the report carries a handoff with two questions
- **THEN** the agent asks both in one round, in the order given, with the header, question text, option labels and descriptions, and multi-choice setting of each as given, and adds nothing to them

### Requirement: The last message of the handoff round

When the triage push of a handoff round runs, the command's last message SHALL relay the first report, answer mode's output and the triage push's output as The relay says, each in its own code block followed by its exit code (when the push reached the Bash tool's timeout, its one line stands in place of its code block), and SHALL hold at most one short sentence outside them.

#### Scenario: Last message after the triage push

- **WHEN** the triage push ends a run's handoff round
- **THEN** the last message holds the first report, answer mode's output and the triage push's output, each in its own code block followed by its exit code, and at most one short sentence outside them

### Requirement: Kept answers

The agent SHALL keep an answer only when every option chosen for it is one of that question's options with a non-null value, and SHALL turn each kept answer into `--answer <id>=<value>[,<value>]` from those values. An answer that chooses the null-valued option, or anything else, free text included, SHALL NOT be passed on.

#### Scenario: Free-text answer

- **WHEN** the user answers a question by typing text through "Other"
- **THEN** that question is not answered and no `--answer` is passed for it

#### Scenario: Answer left for later

- **WHEN** the user chooses the option whose value is null
- **THEN** no `--answer` is passed for that question

### Requirement: Label bootstrap mode

With `--bootstrap-labels`, the run SHALL execute only the label bootstrap of the label contract, print the bootstrap report and exit; no step runs. The flag MAY be combined with `--json` only; any other flag is a usage error. The exit code SHALL be 0 when every enabled source has every contract label present, created or recoloured; 3 when the configuration cannot be loaded, any source was not evaluable, or any label could not be created or recoloured; 1 for a usage error or a runner failure.

#### Scenario: Bootstrap only

- **WHEN** the run is invoked with `--bootstrap-labels`
- **THEN** no step runs and the bootstrap report is printed

#### Scenario: Bootstrap with apply

- **WHEN** the run is invoked with `--bootstrap-labels --apply`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Label creation fails

- **WHEN** a label cannot be created
- **THEN** it is reported as failed and the process exits with code 3

#### Scenario: Recolour only

- **WHEN** every contract label exists and one had another colour, which the bootstrap changed
- **THEN** that label is reported as recoloured and the process exits with code 0

### Requirement: Explicit apply flag

The run SHALL accept `--apply` and pass it to every step. Neither a step nor answer mode SHALL write to a tracker unless `--apply` was given; without it, a run has no side effects beyond the CLIs' own caches.

#### Scenario: Run without apply

- **WHEN** the run is invoked without `--apply`
- **THEN** no step issues a write to any tracker

#### Scenario: Run with apply

- **WHEN** the run is invoked with `--apply`
- **THEN** steps that write do so under their own rules

### Requirement: Handoff of questions for the human

A run SHALL emit the report's `handoff` only when it was invoked with `--apply`, without `--no-handoff`, and at least one executed step contributed a question. The `handoff` SHALL hold `questions`, at most 4 of them, and `remaining`, the number of contributed questions left out. Questions SHALL be taken in step order and, within a step, in that step's own order. A question left out of the handoff SHALL still appear in its step's own report.

#### Scenario: Apply run with questions

- **WHEN** a run with `--apply` leaves six questions for the human
- **THEN** the report carries a `handoff` with the first 4 questions and `remaining` equal to 2

#### Scenario: Run without apply

- **WHEN** a run without `--apply` leaves questions for the human
- **THEN** the report carries no `handoff` and the questions appear only in the step's report

#### Scenario: Unattended run

- **WHEN** a run is invoked with `--apply --no-handoff` and leaves questions for the human
- **THEN** the report carries no `handoff`

### Requirement: Handoff question fields

Each handoff question SHALL carry `id`, an identifier that names the step and the question's target and is unique within the handoff; `step`, the id of the step that contributed it; `header`, at most 12 characters; `question`, the question text; `options`, two to four entries, each a `label` shown to the human, a `value` passed back as the answer, and a `description`; and `multiSelect`, whether several options may be chosen.

#### Scenario: Question fields

- **WHEN** a step contributes a question to the handoff
- **THEN** the question carries `id`, `step`, a `header` of at most 12 characters, `question`, two to four `options` and `multiSelect`

### Requirement: No-answer option

Every handoff question SHALL include exactly one option whose `value` is null, meaning "no answer for now"; choosing it answers nothing. The run SHALL compose every part of a question itself; nothing in a question is left for the command to write.

#### Scenario: Null option

- **WHEN** a handoff question is emitted
- **THEN** exactly one of its options has a null `value`, and every label, value and description is already written

### Requirement: Handoff placement

With `--json` the handoff is the report's `handoff` field. Without `--json` the text report SHALL end with one line made of `handoff: ` and the same handoff as a single-line JSON document. A run that emits no handoff SHALL carry neither the field nor that line.

#### Scenario: Text report

- **WHEN** a run without `--json` emits a handoff
- **THEN** the last line of stdout begins with `handoff: ` followed by the handoff as one line of JSON

### Requirement: No-handoff flag

The run SHALL accept `--no-handoff`, which prevents the report from carrying a `handoff` and changes nothing else about the run, except that the `label-triage` step does not clear the record of unpushed answers. It is meant for invocations with no human present, such as a `/loop`. The flag MAY be combined with every run flag, and SHALL NOT be combined with `--bootstrap-labels`, `--answer` or `--transition`.

#### Scenario: Loop invocation

- **WHEN** `/loop` runs `/autonomous:run --apply --no-handoff`
- **THEN** the steps run and write as with `--apply`, and no question is asked

#### Scenario: Transition without a handoff

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110 --no-handoff`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Beads pulled without a handoff

- **WHEN** the run is invoked with `--apply --no-handoff` and Beads is enabled
- **THEN** `beads-pull` pulls Beads before `select` reads a task, as without the flag

### Requirement: Answer mode

With one or more `--answer <id>=<value>[,<value>]` arguments, the run SHALL apply those answers and exit; no step SHALL run. It needs neither quota nor a judgement. Answer mode SHALL require `--apply` and MAY be combined with `--json` only; `--answer` without `--apply`, with any other flag, with a value missing, or with the same id twice is a usage error. The run SHALL route each answer to the step or the transition its id names, which SHALL validate and apply it under its own rules.

#### Scenario: Answers applied

- **WHEN** the run is invoked with `--apply --answer <id>=HITL` for a question of the last run whose task still lacks that group
- **THEN** no step runs, the label is written, the answer is reported as `applied` and the process exits with code 0

#### Scenario: Answer without apply

- **WHEN** the run is invoked with `--answer <id>=HITL` and without `--apply`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Unknown step

- **WHEN** an answer's id names no step of the run and not the transition
- **THEN** that answer is reported as `rejected`, the other answers are still processed, and the process exits with code 3

#### Scenario: Transition answer

- **WHEN** the run is invoked with `--apply --answer transition:linear:DOT-110=AFK` and DOT-110 still carries `grill-me`
- **THEN** the transition is applied, the answer is reported as `applied` and the process exits with code 0

### Requirement: Answer statuses

Each answer SHALL be reported with its id, its labels, a status and a detail. The status SHALL be `applied` when the answer was written and confirmed; `skipped` when its target no longer needs it; `rejected` when it is not valid for its question: unknown step or target, or a value the question does not accept; `failed` when a read or write failed.

#### Scenario: Target no longer needs the answer

- **WHEN** an answer arrives whose target no longer needs it
- **THEN** that answer is reported as `skipped` with its id, its labels and a detail

### Requirement: Answer report

With `--json` the answer report SHALL be one JSON document identified by `schema: "autonomous.answers.v1"`, holding the start time, the outcome and one entry per answer. Without `--json` it is a text report of the same information. When the configuration cannot be loaded, the error SHALL be printed on stderr and, with `--json`, the document SHALL hold the configuration path and the error and no answers. The answer report SHALL never carry a `handoff`.

#### Scenario: Answer JSON report

- **WHEN** the run is invoked with `--apply --json` and one `--answer`
- **THEN** stdout contains exactly one JSON document with `schema` equal to `autonomous.answers.v1` and no `handoff`

### Requirement: Answer exit code

In answer mode the exit code SHALL be 0 when every answer is applied or skipped; 3 when any answer is rejected or failed, or the configuration cannot be loaded; 1 for a usage error or a failure of the runner itself.

#### Scenario: Answer configuration unreadable

- **WHEN** the run is invoked with `--apply --answer <id>=HITL` and the configuration cannot be loaded
- **THEN** the error is printed on stderr and the process exits with code 3

### Requirement: Supplied task flags

The run SHALL accept `--task <source>:<id>`, which skips `label-triage` and `select` and gives that task to `launch`, and `--stage <stage>`, which names the stage to launch. `--stage` without `--task` is a usage error. Both MAY be combined with `--force`, `--json`, `--apply` and `--no-handoff`, and SHALL NOT be combined with `--bootstrap-labels`, `--answer`, `--discard` or `--transition`.

#### Scenario: Task supplied

- **WHEN** the run is invoked with `--task beads:agentic-task-2x0`
- **THEN** `reconcile`, `quota-gate` and `launch` run and `label-triage` and `select` do not

#### Scenario: Stage alone

- **WHEN** the run is invoked with `--stage test` and no `--task`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Malformed task

- **WHEN** `--task` is given a value without `:` or with an unknown source
- **THEN** the run prints a usage message and exits with code 1

### Requirement: Discard mode

With `--discard <attempt-id>`, the run SHALL discard that attempt and exit, and no step SHALL run. Discard mode SHALL require `--apply` and MAY be combined with `--json` and `--release-workspace` only. With `--json` the report SHALL be one JSON document identified by `schema: "autonomous.discard.v1"`, holding the start time, the outcome, the attempt id, the task, and what was removed. The exit code SHALL be 0 when the attempt was discarded, 3 when it could not be, and 1 for a usage error.

#### Scenario: Discard without apply

- **WHEN** the run is invoked with `--discard linear:DOT-109:test:1` and without `--apply`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Discard JSON report

- **WHEN** the run is invoked with `--apply --discard linear:DOT-109:test:1 --json`
- **THEN** stdout contains exactly one JSON document with `schema` equal to `autonomous.discard.v1`

#### Scenario: Unknown attempt

- **WHEN** `--discard` names an attempt that does not exist
- **THEN** the run reports it and exits with code 3

### Requirement: Transition mode

With `--transition <source>:<task>`, the run SHALL run no step: it reads the task and acts by the stage label it carries, as the requirements that follow define. The mode SHALL require `--apply` and MAY be combined with `--from` and `--json` only. Any other combination, or a value without `:` or with an unknown source, is a usage error.

#### Scenario: Transition without apply

- **WHEN** the run is invoked with `--transition linear:DOT-110` and without `--apply`
- **THEN** the run prints a usage message and exits with code 1

### Requirement: Transition by stage

For `grill-me`, transition mode SHALL emit a handoff with the transition question and exit 0. For `proposal`, `implement`, `verify`, `code-review`, `qa` or `external-review` with `HITL`, it SHALL emit a handoff with the approval question and exit 0. For those stages with `AFK`, it SHALL apply the transition to the next stage, `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up`, itself, read it back, emit no handoff, and exit 0 when applied and 3 otherwise.

#### Scenario: Task in grill-me

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110` and DOT-110 carries `personal` and `grill-me`
- **THEN** no step runs, the report carries a handoff with one question, and the process exits with code 0

#### Scenario: HITL task in proposal

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` and DOT-121 carries `personal`, `HITL` and `proposal`
- **THEN** no step runs, the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: AFK task in proposal

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110` and DOT-110 carries `personal`, `AFK` and `proposal`
- **THEN** DOT-110 carries `personal`, `AFK` and `implement`, the report says the transition was applied and carries no handoff, and the process exits with code 0

#### Scenario: AFK task in implement

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `AFK` and `implement`, and its work is finished
- **THEN** DOT-121 carries `personal`, `AFK` and `verify`, the report says the transition was applied and carries no handoff, and the process exits with code 0

#### Scenario: HITL task in implement

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `HITL` and `implement`, and its work is finished
- **THEN** no step runs, the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: AFK task in verify

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `AFK` and `verify`, and its work is finished
- **THEN** DOT-121 carries `personal`, `AFK` and `code-review`, the report says the transition was applied and carries no handoff, and the process exits with code 0

#### Scenario: HITL task in verify

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `HITL` and `verify`, and its work is finished
- **THEN** no step runs, the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: AFK task in code-review

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `AFK` and `code-review`, its work is finished and its findings are published
- **THEN** DOT-121 carries `personal`, `AFK` and `qa`, its pull request is still a draft, the report says the transition was applied and carries no handoff, and the process exits with code 0

#### Scenario: HITL task in code-review

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `HITL` and `code-review`, its work is finished and its findings are published
- **THEN** no step runs, the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: implement not bootstrapped

- **WHEN** the mode would apply the transition of an `AFK` task whose tracker has no `implement` label
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

#### Scenario: verify not bootstrapped

- **WHEN** the mode would apply the transition of an `AFK` task in `implement` whose tracker has no `verify` label
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

#### Scenario: code-review not bootstrapped

- **WHEN** the mode would apply the transition of an `AFK` task in `verify` whose tracker has no `code-review` label
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

#### Scenario: external-review not bootstrapped

- **WHEN** the mode would apply the transition of an `AFK` task in `qa` whose tracker has no `external-review` label
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

#### Scenario: AFK task in external-review

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` for a task carrying `personal`, `AFK` and `external-review` whose open attempt holds a current, quiet publish receipt
- **THEN** the task carries `personal`, `AFK` and `wrap-up`, the report carries no handoff, and the process exits with code 0

#### Scenario: HITL task in external-review

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` for a task carrying `personal`, `HITL` and `external-review`
- **THEN** the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: wrap-up not bootstrapped

- **WHEN** an `AFK` task in `external-review` is transitioned and its tracker lacks the label `wrap-up`
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

#### Scenario: AFK task in qa

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `AFK` and `qa`, its work is finished, its findings are published and its QA comment is published
- **THEN** DOT-121 carries `personal`, `AFK` and `external-review`, its pull request is ready for review, the report says the transition was applied and carries no handoff, and the process exits with code 0

#### Scenario: HITL task in qa

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121`, DOT-121 carries `personal`, `HITL` and `qa`, its work is finished, its findings are published and its QA comment is published
- **THEN** no step runs, the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: qa not bootstrapped

- **WHEN** the mode would apply the transition of an `AFK` task in `code-review` whose tracker has no `qa` label
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

### Requirement: Transition from ready-to-merge

For a task in `ready-to-merge`, whatever the autonomy, transition mode SHALL check the ready to merge prerequisites again and either emit a handoff with the merge question and exit 0, or report the one that failed, with no handoff, and exit 3.

#### Scenario: Task in ready-to-merge

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` for a task carrying `personal`, `HITL` and `ready-to-merge` whose merge guards hold and whose branch adds at most one OpenSpec change
- **THEN** no step runs, the report carries a handoff with the merge question, nothing is written, and the process exits with code 0

#### Scenario: AFK task in ready-to-merge

- **WHEN** the same run is invoked for a task carrying `personal`, `AFK` and `ready-to-merge` whose merge guards hold and whose branch adds at most one OpenSpec change
- **THEN** the report carries a handoff with the merge question, nothing is merged, and the process exits with code 0

#### Scenario: Task in ready-to-merge that cannot be merged

- **WHEN** the same run is invoked for a task in `ready-to-merge` whose pull request has an unresolved thread
- **THEN** the report names the unresolved thread, carries no handoff, and the process exits with code 3

### Requirement: Expected stage

`--from <stage>` names the stage the caller expects the task to leave: `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge`. A task in another stage SHALL be reported with its labels, with no handoff and nothing written, and exit code 3. `--from` without `--transition`, with any other value, or given twice SHALL be a usage error.

#### Scenario: Second run after a lost read-back

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121 --from implement` and DOT-121 carries `personal`, `AFK` and `verify`
- **THEN** nothing is written, the report says DOT-121 is in `verify`, not `implement`, with its labels, carries no handoff, and the process exits with code 3

#### Scenario: From names the stage the task is in

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121 --from verify`, DOT-121 carries `personal`, `AFK` and `verify`, and its work is finished
- **THEN** DOT-121 carries `personal`, `AFK` and `code-review`, as without `--from`, and the process exits with code 0

#### Scenario: From without transition

- **WHEN** the run is invoked with `--apply --from verify` and without `--transition`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: From names qa

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121 --from qa` and DOT-121 carries `personal`, `AFK` and `external-review`
- **THEN** nothing is written, the report says DOT-121 is in `external-review`, not `qa`, with its labels, carries no handoff, and the process exits with code 3

#### Scenario: From names wrap-up

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121 --from wrap-up` and DOT-121 carries `personal`, `AFK` and `ready-to-merge`
- **THEN** nothing is written, the report says DOT-121 is in `ready-to-merge`, not `wrap-up`, with its labels, carries no handoff, and the process exits with code 3

### Requirement: Task the transition cannot act on

In transition mode, a task in none of `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` and `ready-to-merge`, a task in `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up` whose autonomy is missing or in conflict, a task from a disabled source, or one that cannot be read SHALL be reported with the reason, with no handoff, and exit code 3.

#### Scenario: Task not in grill-me

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110` and DOT-110 carries `personal` and `AFK` and no stage label
- **THEN** the report says DOT-110 is in none of `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` and `ready-to-merge`, carries no handoff, and the process exits with code 3

#### Scenario: Task in wrap-up without autonomy

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110` and DOT-110 carries `personal` and `wrap-up` and no autonomy label
- **THEN** nothing is written, the report gives the missing autonomy as the reason, carries no handoff, and the process exits with code 3

### Requirement: Transition question

The transition question SHALL have an id that names the transition, the source and the task, and `transition` as its step. Its header SHALL be the task id when it has at most 12 characters, and `autonomy` otherwise. Its text names the source, task id, title and labels. Its options SHALL be `AFK` and `HITL` with their meanings, each prefixed `current ·` when the task carries it, plus `Later` with a null value, and it SHALL accept a single choice. It SHALL NOT ask for scope.

#### Scenario: Autonomy decided before the grill

- **WHEN** the transition question is composed for a task carrying `HITL` and `grill-me`
- **THEN** it offers `AFK`, `HITL` and `Later`, and only the description of `HITL` begins with `current ·`

#### Scenario: No autonomy yet

- **WHEN** the transition question is composed for a task carrying `work` and `grill-me`
- **THEN** no option is marked `current`

### Requirement: Transition answers

Answer mode SHALL route an answer whose id names the transition to it and read the task again to know which transition it answers. A malformed id or a disabled source is `rejected`. A task in none of `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` and `ready-to-merge`, or no longer in the one the value answers, is `skipped`.

#### Scenario: Transition applied

- **WHEN** the answer `AFK` arrives for a Linear task carrying `work`, `HITL` and `grill-me`
- **THEN** the task carries `work`, `AFK` and `proposal`, and the answer is `applied`

#### Scenario: Proposal approved

- **WHEN** the answer `implement` arrives for a task carrying `personal`, `HITL` and `proposal`
- **THEN** the task carries `personal`, `HITL` and `implement`, and the answer is `applied`

#### Scenario: Implementation approved

- **WHEN** the answer `verify` arrives for a task carrying `personal`, `HITL` and `implement` whose work is finished
- **THEN** the task carries `personal`, `HITL` and `verify`, and the answer is `applied`

#### Scenario: Verification approved

- **WHEN** the answer `code-review` arrives for a task carrying `personal`, `HITL` and `verify` whose work is finished
- **THEN** the task carries `personal`, `HITL` and `code-review`, and the answer is `applied`

#### Scenario: Code review approved

- **WHEN** the answer `qa` arrives for a task carrying `personal`, `HITL` and `code-review` whose work is finished and whose findings are published
- **THEN** the task carries `personal`, `HITL` and `qa`, and the answer is `applied`

#### Scenario: Already moved on

- **WHEN** the answer `AFK` arrives for a task that no longer carries `grill-me`
- **THEN** the answer is `skipped` and nothing is written

#### Scenario: Autonomy answered for a task in proposal

- **WHEN** the answer `AFK` arrives for a task carrying `HITL` and `proposal`
- **THEN** it is `skipped` and nothing is written

#### Scenario: External review approved

- **WHEN** the answer `wrap-up` arrives for a task carrying `personal`, `HITL` and `external-review` whose guards hold
- **THEN** the answer is `applied` and the task carries `personal`, `HITL` and `wrap-up`

#### Scenario: Merge answered

- **WHEN** the answer `merge@4f2a9c1` arrives for a task carrying `personal`, `AFK` and `ready-to-merge` whose merge guards hold and whose pull request's head commit is `4f2a9c1`
- **THEN** the answer is `applied`, the pull request is merged, and the task is closed and carries no `ready-to-merge`

#### Scenario: Later answered for a merge

- **WHEN** the answer `later` arrives for a task carrying `ready-to-merge`
- **THEN** the answer is `applied`, nothing is merged, and the task keeps `ready-to-merge`

#### Scenario: QA approved

- **WHEN** the answer `external-review` arrives for a task carrying `personal`, `HITL` and `qa` whose guards hold
- **THEN** the answer is `applied` and the task carries `personal`, `HITL` and `external-review`

#### Scenario: External review answered for a task in code-review

- **WHEN** the answer `external-review` arrives for a task carrying `personal`, `HITL` and `code-review`
- **THEN** it is `skipped` and nothing is written

#### Scenario: Wrap-up approved

- **WHEN** the answer `ready-to-merge` arrives for a task carrying `personal`, `HITL` and `wrap-up` whose guards hold
- **THEN** the answer is `applied` and the task carries `personal`, `HITL` and `ready-to-merge`

#### Scenario: Ready to merge answered for a task in external-review

- **WHEN** the answer `ready-to-merge` arrives for a task carrying `personal`, `HITL` and `external-review`
- **THEN** it is `skipped` and nothing is written

### Requirement: Transition answer writes

For an answer neither `rejected` nor `skipped`, a tracker lacking a label the transition adds SHALL make it `failed`, naming `--bootstrap-labels`, before any write; otherwise the transition SHALL be applied and read back, and a failed write or read-back is `failed`.

#### Scenario: proposal not bootstrapped

- **WHEN** the answer `HITL` arrives for a GitHub task whose repository has no `proposal` label
- **THEN** the answer is `failed`, naming `--bootstrap-labels`, and the task's labels are unchanged

### Requirement: Valid transition answers

A transition answer SHALL be valid only as a single value: `AFK` or `HITL` for a task in `grill-me`; `implement` in `proposal`; `verify` in `implement`; `code-review` in `verify`; `qa` in `code-review`; `external-review` in `qa`; `wrap-up` in `external-review`; `ready-to-merge` in `wrap-up`; `merge@<head>` or `later` in `ready-to-merge`, as the ready to merge stage defines. Any other value SHALL be `rejected`.

#### Scenario: Value outside the options

- **WHEN** the answer to the transition question is `grill-me`
- **THEN** it is `rejected` and nothing is written

#### Scenario: Stage value answered for a merge

- **WHEN** the answer `wrap-up` arrives for a task carrying `ready-to-merge`
- **THEN** it is `rejected` and nothing is written

#### Scenario: Merge value answered in wrap-up

- **WHEN** the answer `merge@4f2a9c1` arrives for a task carrying `wrap-up`
- **THEN** it is `rejected` and nothing is written

### Requirement: Transition report

With `--json`, transition mode SHALL print one JSON document identified by `schema: "autonomous.transition.v1"`, holding the start time, the outcome, the task (source, id, title, labels; null when unreadable), the reasons and any handoff. Without `--json` it prints the same as text, ending, when a handoff is emitted, with `handoff: ` and the handoff as one line of JSON. A configuration that cannot be loaded is reported as in answer mode.

#### Scenario: Transition JSON report

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110 --json` for a task in `grill-me`
- **THEN** stdout contains exactly one JSON document with `schema` equal to `autonomous.transition.v1` and a `handoff` with one question

#### Scenario: Transition text report

- **WHEN** the run is invoked with `--apply --transition linear:DOT-110` for a task in `grill-me`
- **THEN** the last line of stdout begins with `handoff: ` followed by the handoff as one line of JSON

### Requirement: Persist mode

With `--persist <attempt-id>`, the run SHALL run no step and SHALL persist what that attempt's stage defines: for `grill-me`, the definition and the stage summary; for `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` and `wrap-up`, the stage summary only. The stage summary's comment SHALL also show a valid recommendation the attempt left, for `grill-me` too, as the session-recommendation spec says.

#### Scenario: Persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:grill-me:1` for a started attempt whose directory holds `definition.md` and `stage-summary.md`
- **THEN** no step runs, the definition and the comment are written and read back, the receipt is written and the process exits with code 0

#### Scenario: Proposal attempt persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:proposal:1` for a started attempt whose directory holds `stage-summary.md`
- **THEN** the comment is written and read back, the task's description is unchanged, the receipt is written and the process exits with code 0

#### Scenario: Implementation attempt persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:implement:1` for a started attempt whose directory holds `stage-summary.md`
- **THEN** the comment is written and read back, the task's description is unchanged, the receipt is written and the process exits with code 0

#### Scenario: Verification attempt persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:verify:1` for a started attempt whose directory holds `stage-summary.md`
- **THEN** the comment is written and read back, the task's description is unchanged, the receipt is written and the process exits with code 0

#### Scenario: Code review attempt persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:code-review:1` for a started attempt whose directory holds `stage-summary.md`
- **THEN** the comment is written and read back, the task's description is unchanged, the receipt is written and the process exits with code 0

#### Scenario: External review attempt persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:external-review:2` for a started attempt whose directory holds `stage-summary.md`
- **THEN** the comment is written and read back, the task's description is unchanged, the receipt is written and the process exits with code 0

#### Scenario: QA attempt persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:qa:1` for a started attempt whose directory holds `stage-summary.md`
- **THEN** the task has a new comment whose first line is `autonomous · qa · linear:DOT-121:qa:1 · stage summary saved`, the comment is read back, the task's description is unchanged, the receipt is written and the process exits with code 0

#### Scenario: Wrap-up attempt persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:wrap-up:2` for a started attempt whose directory holds `stage-summary.md`
- **THEN** the comment is written and read back, the task's description is unchanged, the receipt is written and the process exits with code 0

#### Scenario: Attempt with a recommendation persisted

- **WHEN** the run is invoked with `--apply --persist linear:DOT-121:implement:1` for a started attempt whose directory holds `stage-summary.md` and a valid `recommendation.json`
- **THEN** the comment shows the recommendation after the stage summary and is read back, the task's description is unchanged, the receipt is written and the process exits with code 0

### Requirement: The flags, exit code and lock of persist mode

Persist mode SHALL require `--apply` and MAY be combined with `--json` only; any other flag with it, or a malformed attempt id, is a usage error. It SHALL exit 0 when the receipt is written and 3 otherwise. It takes no run lock.

#### Scenario: Persist without apply

- **WHEN** the run is invoked with `--persist linear:DOT-121:grill-me:1` and without `--apply`
- **THEN** the run prints a usage message and exits with code 1

### Requirement: Persist preconditions

Persist mode SHALL write nothing when the attempt is unknown, is not open, or belongs to a stage other than `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` and `wrap-up`, or when its directory lacks a file its stage persists, or that file is empty: `definition.md` and `stage-summary.md` for `grill-me`, `stage-summary.md` for `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` and `wrap-up`. It SHALL report the reason and exit 3.

#### Scenario: Missing stage summary

- **WHEN** the attempt directory holds `definition.md` but no `stage-summary.md`
- **THEN** nothing is written to the tracker, the report names the missing file and the process exits with code 3

#### Scenario: Attempt already completed

- **WHEN** the attempt named is `completed`
- **THEN** nothing is written and the process exits with code 3

#### Scenario: Proposal attempt without a definition file

- **WHEN** a `proposal` attempt's directory holds `stage-summary.md` and no `definition.md`
- **THEN** persist mode does not report the definition as missing

#### Scenario: Test stage

- **WHEN** the attempt named belongs to the `test` stage
- **THEN** nothing is written and the process exits with code 3

#### Scenario: Verification attempt without a stage summary

- **WHEN** a `verify` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

#### Scenario: Code review attempt without a stage summary

- **WHEN** a `code-review` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

#### Scenario: External review attempt without a stage summary

- **WHEN** an `external-review` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

#### Scenario: QA attempt without a stage summary

- **WHEN** a `qa` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

#### Scenario: Wrap-up attempt without a stage summary

- **WHEN** a `wrap-up` attempt's directory holds no `stage-summary.md`
- **THEN** nothing is written, the report names the missing file and the process exits with code 3

### Requirement: Persist mode refuses an invalid recommendation

Persist mode SHALL also write nothing when the attempt's directory holds a `recommendation.json` that the session-recommendation spec refuses; a missing one refuses nothing.

It SHALL report the reason and exit 3.

#### Scenario: Invalid recommendation

- **WHEN** an `implement` attempt's directory holds `stage-summary.md` and a `recommendation.json` that names the model `gpt-5`
- **THEN** nothing is written, the report names the model and the accepted ones, and the process exits with code 3

#### Scenario: No recommendation

- **WHEN** an `implement` attempt's directory holds `stage-summary.md` and no `recommendation.json`
- **THEN** persist mode goes on, and does not report the file as a reason

### Requirement: Persist report

With `--json`, persist mode SHALL print one JSON document identified by `schema: "autonomous.persist.v1"`. It holds the start time, the outcome, the attempt id, the task, what was written and read back, the attempt's recommendation or `null`, the reasons, the notes, and the receipt's path when one was written. Without `--json`, it is a text report of the same information. A configuration that cannot be loaded is reported as in answer mode.

#### Scenario: Persist JSON report

- **WHEN** the run is invoked with `--apply --persist <attempt-id> --json`
- **THEN** stdout contains exactly one JSON document with `schema` equal to `autonomous.persist.v1` and `notes` equal to an empty array when nothing was noted

#### Scenario: Recommendation in the report

- **WHEN** persist mode saves an attempt whose recommendation is for `verify`, `sonnet` and `high`
- **THEN** the JSON report's `recommendation` holds the stage, the model, the effort and the reason, and the text report shows them in a `recommendation:` line

#### Scenario: No recommendation in the report

- **WHEN** persist mode saves an attempt that left no recommendation
- **THEN** the JSON report's `recommendation` is `null`, the text report's `recommendation:` line reads `none`, and `notes` gains nothing for it

### Requirement: The notes of the persist report

The persist report's `notes` SHALL always be present, empty by default, and list what did not stop the persistence.

#### Scenario: Note in the report

- **WHEN** the tracker returns the description re-serialised, with the same text as the one written
- **THEN** the JSON report lists one note in `notes`, and the text report prints it in a `notes:` block after the `receipt:` line

#### Scenario: No note in the text report

- **WHEN** persist mode writes the receipt and has no note
- **THEN** the text report has no `notes:` line

### Requirement: The transition waits for the persistence receipt

Transition mode and a transition answer SHALL refuse a task that has an open attempt of the stage it is leaving, `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up`, whose directory holds no persistence receipt. Transition mode reports it with no handoff and exit code 3, and applies nothing. The answer is `rejected`, naming the attempt. A task with no open attempt of that stage SHALL be transitioned as before.

#### Scenario: Definition not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs while attempt `linear:DOT-121:grill-me:1` is started and has no receipt
- **THEN** the report names the attempt and the missing receipt, carries no handoff, and the process exits with code 3

#### Scenario: Definition persisted

- **WHEN** the same attempt holds a receipt
- **THEN** transition mode emits its question as before

#### Scenario: Stage summary not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `proposal` while attempt `linear:DOT-121:proposal:1` is started and has no receipt
- **THEN** nothing is written, the report names the attempt and the missing receipt, and the process exits with code 3

#### Scenario: Manual transition

- **WHEN** a task in `grill-me` has no open attempt
- **THEN** transition mode emits its question without checking any receipt

#### Scenario: Implementation summary not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `implement` while attempt `linear:DOT-121:implement:1` is started and has no receipt
- **THEN** the report names the attempt and the missing receipt, nothing is written, and the process exits with code 3

#### Scenario: Verification summary not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `verify` while attempt `linear:DOT-121:verify:1` is started and has no receipt
- **THEN** the report names the attempt and the missing receipt, nothing is written, and the process exits with code 3

#### Scenario: Code review summary not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `code-review` while attempt `linear:DOT-121:code-review:1` is started and has no receipt
- **THEN** the report names the attempt and the missing receipt, nothing is written, and the process exits with code 3

#### Scenario: External review summary not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `external-review` while attempt `linear:DOT-121:external-review:2` is started and has no receipt
- **THEN** the report names the attempt and the missing receipt, nothing is written, and the process exits with code 3

#### Scenario: QA summary not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `qa` while attempt `linear:DOT-121:qa:1` is started and has no receipt
- **THEN** the report names the attempt and the missing receipt, nothing is written, the pull request stays a draft, and the process exits with code 3

#### Scenario: Wrap-up summary not persisted

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `wrap-up` while attempt `linear:DOT-121:wrap-up:2` is started and has no receipt
- **THEN** the report names the attempt and the missing receipt, nothing is written, and the process exits with code 3

### Requirement: Read-backs allow for a tracker's read lag

A read-back that follows a tracker write and does not show the write yet SHALL be repeated after 1, 2, 4, 8 and 15 s: six reads over 30 s. Only a read that shows the write counts, and a failed read is not repeated. A mismatch after the last read SHALL keep its message and add `(read 6 times over 30 s)` to it. This covers the transition's answer, persist mode's description and comment, the `taken` label and the writes of label triage.

#### Scenario: A lagging read settles

- **WHEN** a transition answer adds `AFK` and `proposal` and the first two reads still lack `proposal`
- **THEN** the third read, after waits of 1 s and 2 s, shows both labels, the removals follow and the answer is `applied`

#### Scenario: A read settles at once

- **WHEN** the first read after a write shows it
- **THEN** no wait happens

#### Scenario: A read never settles

- **WHEN** every one of the six reads after the additions lacks `proposal`
- **THEN** the answer is `failed`, the detail holds the read-back mismatch with its label sets and `(read 6 times over 30 s)`, and nothing was removed

#### Scenario: A failed read

- **WHEN** the tracker command of a read-back fails
- **THEN** the read is not repeated and the failure is reported as before, without the read count

#### Scenario: Every read-back waits

- **WHEN** the `taken` label is added at launch or removed on reconcile, or label triage adds a label, and the tracker is slow to show the write
- **THEN** the read-back repeats on the same schedule and settles on the first read that shows the write

### Requirement: Pull-request mode

With `--pull-request <attempt-id>`, the run SHALL run no step and SHALL find or open the pull request of that attempt's workspace branch as the stage logbook defines. It SHALL require `--apply` and MAY be combined with `--title <text>` and `--json` only. It SHALL exit 0 when a pull request is reported or the task needs none, and 3 otherwise. It takes no run lock.

#### Scenario: Pull request opened

- **WHEN** the run is invoked with `--apply --pull-request linear:DOT-121:grill-me:1 --title "feat(autonomous): read GitHub blockers"` for a started attempt
- **THEN** no step runs, the draft pull request is opened, its URL is reported and the process exits with code 0

#### Scenario: Pull-request mode without apply

- **WHEN** the run is invoked with `--pull-request linear:DOT-121:grill-me:1` and without `--apply`
- **THEN** the run prints a usage message and exits with code 1

### Requirement: Pull-request mode preconditions

Any other flag with `--pull-request`, a malformed attempt id, or `--title` without `--pull-request` SHALL be a usage error. Pull-request mode SHALL write nothing, and exit 3, when the attempt is unknown or not open.

#### Scenario: Title without the mode

- **WHEN** the run is invoked with `--apply --title "feat: x"` and no `--pull-request`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Completed attempt

- **WHEN** the attempt named is `completed`
- **THEN** nothing is pushed or opened and the process exits with code 3

### Requirement: Pull-request report

With `--json`, pull-request mode SHALL print one JSON document identified by `schema: "autonomous.pull-request.v1"`. It holds the start time, the outcome, the attempt id, the task, the branch, the pull request's number and URL or null, whether it was opened or reused, whether an empty commit was added, the pull request labels it ends with, and the reasons. Without `--json`, it is a text report of the same information. A configuration that cannot be loaded is reported as in answer mode.

#### Scenario: Pull-request JSON report

- **WHEN** the run is invoked with `--apply --pull-request <attempt-id> --json` for a branch whose pull request is already open
- **THEN** stdout contains exactly one JSON document with `schema` equal to `autonomous.pull-request.v1`, the pull request's URL, and the pull request marked as reused

#### Scenario: Bug label in the report

- **WHEN** pull-request mode opens or reuses the pull request of a bug task that carries `AFK` and `proposal`, with `--json`, and brings it in line
- **THEN** the document lists `AFK`, `proposal`, `by-autonomous` and `bug` as its labels, whether this run added them or the pull request had them

#### Scenario: Labels that could not be read

- **WHEN** the labels of the pull request cannot be read
- **THEN** the document lists no label, and its reasons hold the warning

### Requirement: Log mode

With `--log <attempt-id>`, the run SHALL run no step and SHALL publish that attempt's logbook entry as the stage logbook defines. It SHALL require `--apply` and MAY be combined with `--json` only; any other flag with it, or a malformed attempt id, is a usage error. It SHALL write nothing when the attempt is unknown or not open, or its directory lacks `logbook-entry.md`. It SHALL exit 0 when the receipt is written and 3 otherwise. It takes no run lock.

#### Scenario: Entry logged

- **WHEN** the run is invoked with `--apply --log linear:DOT-121:grill-me:1` for a started attempt with a valid body and an open pull request
- **THEN** no step runs, the entry is published and read back, the receipt is written and the process exits with code 0

#### Scenario: Log mode without apply

- **WHEN** the run is invoked with `--log linear:DOT-121:grill-me:1` and without `--apply`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Body file missing

- **WHEN** the attempt's directory holds no `logbook-entry.md`
- **THEN** nothing is published, the report names the missing file and the process exits with code 3

#### Scenario: QA entry logged

- **WHEN** the run is invoked with `--apply --log linear:DOT-121:qa:1` for a started attempt with an open pull request, a published QA comment and a valid body that links to it
- **THEN** no step runs, the entry is published and read back, the receipt is written and the process exits with code 0

### Requirement: Log report

With `--json`, log mode SHALL print one JSON document identified by `schema: "autonomous.log.v1"`. It holds the start time, the outcome, the attempt id, the task, the pull request, whether the entry was published now or was already there, the word count of the body, the reasons, and the receipt's path when one was written. Without `--json`, it is a text report of the same information.

#### Scenario: Log JSON report

- **WHEN** the run is invoked with `--apply --log <attempt-id> --json` and the body is rejected for its length
- **THEN** stdout contains exactly one JSON document with `schema` equal to `autonomous.log.v1`, the word count, a reason naming the limit, and no receipt

### Requirement: An applied transition leaves a record in the open attempt

When a transition is applied to a task that has an open attempt of the stage it leaves, the run SHALL write, in that attempt's directory, a record of the transition: the labels it set, the time, and whether the human or the agent decided it. The record SHALL be written only after the transition is applied and read back, and a failure to write it SHALL NOT change the status of the answer. A task with no open attempt of the stage it leaves gets no record.

#### Scenario: Autonomy answered in a grill

- **WHEN** the human answers `HITL` to the transition question of a task whose grill-me attempt is started, and the transition is applied
- **THEN** that attempt's directory holds a record of the answer `HITL`, its time, and that the human decided it

#### Scenario: AFK task leaves proposal

- **WHEN** transition mode moves an `AFK` task from `proposal` to `implement` while its proposal attempt is open
- **THEN** that attempt's directory holds a record of `implement`, its time, and that the agent decided it

#### Scenario: Manual transition

- **WHEN** a transition answer is applied to a task with no open attempt
- **THEN** no record is written and the answer is `applied`

#### Scenario: Later

- **WHEN** the human answers "Later"
- **THEN** no record is written

### Requirement: Approval question

The question for an `HITL` task in `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up` SHALL have the same id shape and step as the transition question, and the same header rule with `approval` in place of `autonomy`. Its text names the source, task id, title and labels, and says that the proposal, implementation, verification, code review, QA, external review or wrap-up is ready, for a task in each of those stages in that order.

#### Scenario: Implementation ready

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `implement`
- **THEN** it says the implementation is ready

#### Scenario: Verification ready

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `verify`
- **THEN** it says the verification is ready

#### Scenario: Code review ready

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `code-review`
- **THEN** it says the code review is ready

#### Scenario: External review ready

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `external-review`
- **THEN** it says the external review is ready

#### Scenario: QA ready

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `qa`
- **THEN** it says the QA is ready

#### Scenario: Wrap-up ready

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `wrap-up`
- **THEN** it says the wrap-up is ready

### Requirement: Approval options

The approval question's options SHALL be `Approve`, with the value of the next stage, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge`, and `Later`, with a null value, and it SHALL accept a single choice. It SHALL NOT ask for autonomy or scope.

#### Scenario: Options

- **WHEN** the approval question is composed for a task carrying `personal`, `HITL` and `proposal`
- **THEN** it offers `Approve` and `Later` only

#### Scenario: Later

- **WHEN** the human answers `Later`
- **THEN** no answer is applied and the task keeps `proposal`

#### Scenario: Approve value per stage

- **WHEN** the approval question is composed for a task in `proposal`, `implement`, `verify`, `code-review`, `qa` or `external-review`
- **THEN** `Approve` carries the value `implement`, `verify`, `code-review`, `qa`, `external-review` or `wrap-up` respectively

#### Scenario: Approve value in wrap-up

- **WHEN** the approval question is composed for a task in `wrap-up`
- **THEN** `Approve` carries the value `ready-to-merge`

### Requirement: Triage questions mode

With `--triage-questions`, the run SHALL read the open tasks of every enabled source as `label-triage` does, compose the questions of the marked tasks as that step does, print them and exit. For a marked task with a question whose listing carries no description, it SHALL read the task for its description; a read that fails SHALL leave the question without one. No step SHALL run, no judgement SHALL be requested and no task SHALL be written. It needs no quota and takes no lock.

#### Scenario: Marked tasks waiting

- **WHEN** the run is invoked with `--triage-questions` and six marked tasks each lack one group
- **THEN** no step runs, no task is written and the report lists six questions

#### Scenario: Nothing marked

- **WHEN** the run is invoked with `--triage-questions` and no task carries `triage-me`
- **THEN** the report says there is no marked task and the process exits with code 0

#### Scenario: Description not listed

- **WHEN** the run is invoked with `--triage-questions` and a marked Linear task lacks an autonomy label
- **THEN** the task is read and its question includes the first 300 characters of its description

#### Scenario: Description unreadable

- **WHEN** the description of a marked Linear task cannot be read
- **THEN** its question is listed without a description and the exit code is 0

### Requirement: Beads is pulled before the triage questions

With `--triage-questions`, before the run reads Beads, it SHALL pull Beads as the `triage-sync` capability defines; when that sync fails, it SHALL leave Beads out of the sources read and give the reason in the report.

#### Scenario: Beads pulled first

- **WHEN** the run is invoked with `--triage-questions`, Beads is enabled and its database has a remote
- **THEN** the Beads database is pulled and checked for conflicts before the Beads tasks are listed

#### Scenario: Beads sync failed

- **WHEN** the run is invoked with `--triage-questions` and the Beads pull fails
- **THEN** no Beads task is listed, the report gives the reason, and the questions of the other sources are listed

### Requirement: Triage questions report

The report of `--triage-questions` SHALL carry the count of marked tasks, every question, and a `handoff` in the form of "Handoff of questions for the human": at most 4 questions and `remaining`. The `handoff` SHALL be emitted without `--apply` and SHALL be absent when there is no question. With `--json` the report SHALL be one JSON document identified by `schema: "autonomous.triage-questions.v1"`. The answers SHALL be applied by answer mode.

#### Scenario: More questions than a round holds

- **WHEN** six marked tasks each lack one group
- **THEN** the `handoff` carries the first 4 questions and `remaining` equal to 2

#### Scenario: No question

- **WHEN** no task carries `triage-me`
- **THEN** the report carries no `handoff`

#### Scenario: Answer to a question of the mode

- **WHEN** the user answers `AFK` to a question handed off by `--triage-questions` and the run is invoked with `--apply --answer <id>=AFK`
- **THEN** the answer is applied under the rules of `label-triage`

### Requirement: Triage questions flags and exit code

`--triage-questions` MAY be combined with `--json` and `--task` only; any other flag SHALL be a usage error with exit code 1. The exit code SHALL be 0 when every enabled source was read (with `--task`, when that task's source was read or is not enabled), or when only Beads was left out because its sync failed, and 3 when a source or the configuration could not be read; in that case the report SHALL give the reason and print no question.

#### Scenario: Source unreachable

- **WHEN** the run is invoked with `--triage-questions` and Linear cannot be read
- **THEN** the reason names Linear and the command, no question is printed, and the process exits with code 3

#### Scenario: Combined with apply

- **WHEN** the run is invoked with `--triage-questions --apply`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Combined with a task

- **WHEN** the run is invoked with `--triage-questions --task linear:DOT-120 --json`
- **THEN** the flags are accepted and the report is one JSON document

#### Scenario: Beads left out after a failed sync

- **WHEN** the run is invoked with `--triage-questions`, the Beads pull fails and Linear is read
- **THEN** the report gives the Beads reason, lists the Linear questions, and the process exits with code 0

### Requirement: No account flag

The run SHALL NOT accept `--account`, in any mode. Passing it SHALL be a usage error with exit code 1, and the message SHALL say that the run evaluates the account Claude Code is logged in as.

#### Scenario: Account given to a run

- **WHEN** the run is invoked with `--account ana@example.com`
- **THEN** it runs no step, prints a message that says the run evaluates the account Claude Code is logged in as, and exits with code 1

#### Scenario: Account given to the loop

- **WHEN** the step runner is invoked with `--loop --apply --account claude@1a2b3c4d`
- **THEN** it starts no loop, prints the same message, and exits with code 1

### Requirement: Leaving implement needs the work finished

Transition mode and a transition answer SHALL refuse a task in `implement` while, in the task's workspace, the working tree has uncommitted changes, the branch has commits its remote branch lacks, or, for an `AFK` task, the change the stage implements has an unchecked task. The change SHALL be found as the stage's prerequisites find it. Transition mode reports every reason that holds, with no handoff and exit code 3; the answer is `rejected`, naming them. Nothing SHALL be written.

#### Scenario: Unchecked task

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `implement` whose change has 11 of 12 tasks checked
- **THEN** the report names the change and the count of unchecked tasks, nothing is written, and the process exits with code 3

#### Scenario: Uncommitted changes

- **WHEN** the workspace of an `HITL` task in `implement` has an uncommitted change
- **THEN** transition mode emits no approval question, names the uncommitted changes, and exits with code 3

#### Scenario: Unpushed commits

- **WHEN** the answer `verify` arrives for a task in `implement` whose branch has two commits its remote branch lacks
- **THEN** the answer is `rejected`, naming the unpushed commits, and the task keeps `implement`

#### Scenario: No workspace

- **WHEN** the transition out of `implement` is requested for a task that has no workspace
- **THEN** nothing is written and the reason says there is no workspace to check

#### Scenario: Work finished

- **WHEN** every task of the change is checked, the working tree is clean and the branch is pushed
- **THEN** the guards pass and the transition proceeds by the task's autonomy

### Requirement: Leaving verify needs the work finished

Transition mode and a transition answer SHALL refuse a task in `verify` on the same guards as a task in `implement`: an unchecked task of the change for an `AFK` task, uncommitted changes in the working tree, or commits the remote branch lacks, with the change found as the stage's prerequisites find it. Every reason that holds SHALL be reported, and nothing SHALL be written.

#### Scenario: Uncommitted fix

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `verify` whose workspace has an uncommitted change
- **THEN** the report names the uncommitted changes, nothing is written, and the process exits with code 3

#### Scenario: Unpushed fix

- **WHEN** the answer `code-review` arrives for a task in `verify` whose branch has a commit its remote branch lacks
- **THEN** the answer is `rejected`, naming the unpushed commit, and the task keeps `verify`

#### Scenario: Work finished

- **WHEN** every task of the change is checked, the working tree is clean and the branch is pushed
- **THEN** the guards pass and the transition proceeds by the task's autonomy

### Requirement: Leaving code-review needs the work finished

Transition mode and a transition answer SHALL refuse a task in `code-review` on the guards of a task in `verify`: an unchecked task of the change for an `AFK` task, uncommitted changes in the working tree, or commits the remote branch lacks, with the change found as the stage's prerequisites find it. Every reason that holds SHALL be reported, and nothing SHALL be written.

#### Scenario: Uncommitted fix

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `code-review` whose workspace has an uncommitted change
- **THEN** the report names the uncommitted changes, nothing is written, and the process exits with code 3

#### Scenario: Unpushed fix

- **WHEN** the answer `qa` arrives for a task in `code-review` whose branch has a commit its remote branch lacks
- **THEN** the answer is `rejected`, naming the unpushed commit, and the task keeps `code-review`

### Requirement: The transition waits for the publish receipt

Transition mode and a transition answer SHALL refuse a task in `code-review` or `qa` that has an open attempt of that stage whose directory holds no `published.json`, or one whose digest differs from the attempt's current `findings.json`. Transition mode reports it with no handoff and exit code 3; the answer is `rejected`, naming the attempt. A task with no open attempt of the stage SHALL be transitioned without this check.

#### Scenario: Never published

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `code-review` while attempt `linear:DOT-121:code-review:1` holds a persistence receipt and no `published.json`
- **THEN** nothing is written, the report names the attempt and the missing publish receipt, and the process exits with code 3

#### Scenario: Record changed after publishing

- **WHEN** a human round changed `findings.json` after the last publish of a `code-review` attempt, and the answer `qa` arrives
- **THEN** the answer is `rejected`, naming the attempt and saying its record is not published

#### Scenario: Published

- **WHEN** the attempt's `published.json` holds the digest of its current `findings.json`, the persistence receipt exists and the guards pass
- **THEN** the transition proceeds by the task's autonomy

#### Scenario: QA never published

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `qa` while attempt `linear:DOT-121:qa:1` holds a persistence receipt and no `published.json`
- **THEN** nothing is written, the report names the attempt and the missing publish receipt, and the process exits with code 3

### Requirement: Publish mode

With `--publish <attempt-id>`, the run SHALL run no step and SHALL publish that attempt's findings and walkthrough as the finding threads and the walkthrough define. It SHALL require `--apply` and MAY be combined with `--json` only; any other flag with it, or a malformed attempt id, is a usage error. It SHALL exit 0 when the publish receipt is written and 3 otherwise. It takes no run lock.

#### Scenario: Published

- **WHEN** the run is invoked with `--apply --publish linear:DOT-121:code-review:1` for a started attempt with a valid `findings.json` and an open pull request
- **THEN** no step runs, the threads are posted and read back, the receipt is written and the process exits with code 0

#### Scenario: Publish without apply

- **WHEN** the run is invoked with `--publish linear:DOT-121:code-review:1` and without `--apply`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: External review attempt published

- **WHEN** the run is invoked with `--apply --publish linear:DOT-121:external-review:1` for a started attempt with a valid `findings.json` and an open pull request
- **THEN** no step runs, the replies are posted and read back, the receipt is written and the process exits with code 0

#### Scenario: QA attempt published

- **WHEN** the run is invoked with `--apply --publish linear:DOT-121:qa:1` for a started attempt with a valid `findings.json` and an open pull request
- **THEN** no step runs, the threads and replies are posted and read back, the receipt is written and the process exits with code 0

### Requirement: Publish preconditions

Publish mode SHALL write nothing, and exit 3, when the attempt is unknown or not open, belongs to a stage other than `code-review`, `qa`, `external-review` and `wrap-up`, its directory lacks `findings.json`, the workspace branch has no open pull request, or the branch has commits its remote branch lacks, since a thread can only be anchored to pushed lines. It SHALL report the reason.

#### Scenario: Verification attempt

- **WHEN** the attempt named belongs to the `verify` stage
- **THEN** nothing is posted and the process exits with code 3

#### Scenario: Record missing

- **WHEN** a `code-review` attempt's directory holds no `findings.json`
- **THEN** nothing is posted, the report names the missing file and the process exits with code 3

#### Scenario: Fix not pushed

- **WHEN** the workspace branch has a commit its remote branch lacks
- **THEN** nothing is posted, the report names the unpushed commit and the process exits with code 3

#### Scenario: External review attempt

- **WHEN** the attempt named belongs to the `external-review` stage, holds a valid `findings.json`, and its branch is pushed
- **THEN** publish mode does not refuse it for its stage

#### Scenario: QA attempt

- **WHEN** the attempt named belongs to the `qa` stage, holds a valid `findings.json`, and its branch is pushed
- **THEN** publish mode does not refuse it for its stage

#### Scenario: Wrap-up attempt

- **WHEN** the attempt named belongs to the `wrap-up` stage, holds a valid `findings.json`, and its branch is pushed
- **THEN** publish mode does not refuse it for its stage

### Requirement: Publish report

With `--json`, publish mode SHALL print one JSON document identified by `schema: "autonomous.publish.v1"`. It holds the start time, the outcome, the attempt id, the task, the pull request, the threads opened, answered, resolved and unresolved, the exact matches, the review posted if any, the walkthrough's outcome and its reason, the reasons, and the receipt's path when one was written. Without `--json`, it is a text report of the same information.

#### Scenario: Publish JSON report

- **WHEN** the run is invoked with `--apply --publish <attempt-id> --json` and Plannotator is not available
- **THEN** stdout contains exactly one JSON document with `schema` equal to `autonomous.publish.v1`, the threads posted, and a walkthrough outcome saying Plannotator is not available

### Requirement: The transition into external-review marks the pull request ready

A transition whose next stage is `external-review` SHALL mark the task's pull request ready for review, unless it already is, before it writes any label, whichever stage the task leaves; no other transition SHALL mark it. When the marking fails, nothing SHALL be written and the transition is reported as not applied, so running it again repeats the marking. A task whose workspace this machine does not hold SHALL be transitioned without the marking, and the report SHALL say so.

#### Scenario: Code review approved

- **WHEN** the answer `qa` is applied to an `HITL` task in `code-review` whose pull request is a draft
- **THEN** the pull request is still a draft and the task carries `qa`

#### Scenario: Marking fails

- **WHEN** an `AFK` task in `qa` is transitioned and marking its pull request ready fails
- **THEN** the task keeps `qa`, the report names the failure, and the process exits with code 3

#### Scenario: Already ready

- **WHEN** the transition out of `qa` runs for a task whose pull request is not a draft
- **THEN** the pull request is unchanged and the transition is applied

#### Scenario: No workspace on this machine

- **WHEN** the transition out of `qa` runs for a task with no attempt record in the state directory
- **THEN** the labels are written, and the report says the pull request was not marked

#### Scenario: QA approved

- **WHEN** the answer `external-review` is applied to an `HITL` task in `qa` whose pull request is a draft and whose guards hold
- **THEN** the pull request is ready for review and the task carries `external-review`

### Requirement: Entering external-review needs no failed check

Transition mode and a transition answer SHALL refuse a task whose next stage is `external-review` when a check of its pull request's head commit has failed, naming each failed check. A check that has not ended SHALL NOT refuse it. A check run of a review bot is not a check of the pull request. The transition from `code-review` to `qa` SHALL NOT be refused for a check.

#### Scenario: Failed check

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `qa` whose head commit has the check `main` with the conclusion `failure`
- **THEN** the report names `main`, the pull request stays a draft, nothing is written, and the process exits with code 3

#### Scenario: Check still running

- **WHEN** the same transition runs while `main` is in progress and no check has failed
- **THEN** the transition is applied

#### Scenario: Failed check on the way to qa

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `code-review` whose head commit has the check `main` with the conclusion `failure` and whose other guards hold
- **THEN** the transition is applied, the task carries `qa` and the pull request stays a draft

### Requirement: Leaving external-review needs a quiet round

Transition mode and a transition answer SHALL refuse a task in `external-review` on the guards of a task in `code-review`, and also when an open attempt of the stage has no publish receipt, has one whose digest is not its record's, or has one that is not a quiet round's, and when a check of the head commit has failed or has not ended. Every reason that holds SHALL be reported, and nothing SHALL be written.

#### Scenario: Round not quiet

- **WHEN** the answer `wrap-up` arrives for a task in `external-review` whose open attempt's publish receipt is not a quiet round's
- **THEN** the answer is `rejected`, naming the receipt, and the task keeps `external-review`

#### Scenario: Check running

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `external-review` while the check `audit` is in progress
- **THEN** the report names `audit`, nothing is written, and the process exits with code 3

#### Scenario: Quiet and green

- **WHEN** the open attempt holds a current, quiet publish receipt, a persistence receipt, a clean and pushed workspace, and every check has passed
- **THEN** the transition is applied

### Requirement: Update check at the start of a run

A run in its pipeline mode, with or without `--task`, SHALL run one update check before its steps, with `--apply` when the run has it, and its steps SHALL run on the copy it runs from whatever the check finds. Answer mode, the loop's iterations, `--discard`, `--bootstrap-labels`, `--triage-questions`, `--transition`, `--persist`, `--pull-request`, `--log`, `--publish` and `--qa-comment` SHALL NOT run one.

#### Scenario: Run after a release

- **WHEN** the session runs 2.7.0, 2.8.0 is released, and the user runs `/autonomous:run --apply`
- **THEN** the run installs 2.8.0, its steps run on 2.7.0, and its report shows `autonomous 2.8.0 installed (this session runs 2.7.0) · /reload-plugins to load it here`

#### Scenario: Dry run after a release

- **WHEN** 2.8.0 is released and the user runs `/autonomous:run` without `--apply` from 2.7.0
- **THEN** nothing is installed and the report shows `update available: 2.7.0 → 2.8.0`

#### Scenario: Answer mode

- **WHEN** the agent runs the runner with `--apply --answer` after a round of questions
- **THEN** no update check runs

#### Scenario: Mode of a stage session

- **WHEN** a stage session runs the runner with `--apply --persist <attempt>`
- **THEN** no update check runs

#### Scenario: Iteration of the loop

- **WHEN** the loop runs an iteration
- **THEN** the iteration runs no update check of its own; the loop runs its own between iterations

### Requirement: The update in the run report

A run report SHALL carry the outcome of its update check as `update`, with the running and installed versions, the holds and the outcome line, or null when no check ran and no hold is pending. The text report SHALL show the outcome line unless the version that runs is current. A failed check SHALL NOT change the run's outcome or exit code.

#### Scenario: Current version

- **WHEN** a run's update check finds that the version that runs is the latest
- **THEN** the JSON report's `update` holds outcome `current`, and the text report shows no update line

#### Scenario: Failed check

- **WHEN** a run's update check fails and every step advances
- **THEN** the text report shows `update check failed:` followed by the reason, and the run exits with code 0

#### Scenario: Pending hold

- **WHEN** a run's update check reports the pending hold `qa-stage`
- **THEN** the text report shows the held update's reason, the run asks nothing about it, and its steps run on the copy it runs from

#### Scenario: Checks turned off

- **WHEN** `runner.updateCheckMinutes` is `0` and no hold is pending
- **THEN** the JSON report's `update` is null and the text report shows no update line

### Requirement: A hold on an unsettled check in the run report

When a run's update check is off, skipped or failed and carries a pending hold, its `update` SHALL also carry `held`, the text `autonomous <version> waits for you: <reasons>` with the version of the copy at its root, and the text report SHALL show it before the outcome line.

#### Scenario: Pending hold on a failed check

- **WHEN** a run's update check fails, and the copy at its root declares the pending hold `qa-stage`
- **THEN** the text report shows `autonomous <version> waits for you:` with that hold's reason, then `update check failed:` followed by the reason

### Requirement: Leaving qa needs the work finished and a current QA comment

Transition mode and a transition answer SHALL refuse a task in `qa` on the guards of a task in `code-review`, and also when an open attempt of the stage has no `qa-published.json`, or one whose digest differs from the attempt's current `qa.json`. Every reason that holds SHALL be reported, nothing SHALL be written, and the pull request SHALL stay a draft. A task with no open attempt of the stage SHALL be transitioned without the receipt checks.

#### Scenario: Uncommitted fix

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `qa` whose workspace has an uncommitted change
- **THEN** the report names the uncommitted changes, nothing is written, and the process exits with code 3

#### Scenario: QA comment never published

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `qa` while attempt `linear:DOT-121:qa:1` holds a persistence receipt and a current publish receipt, and no `qa-published.json`
- **THEN** nothing is written, the pull request stays a draft, the report names the attempt and the missing QA comment receipt, and the process exits with code 3

#### Scenario: QA comment out of date

- **WHEN** the answer `external-review` arrives for a task in `qa` whose open attempt changed `qa.json` after its QA comment was published
- **THEN** the answer is `rejected`, naming the attempt and saying its QA comment is not current, and the task keeps `qa`

#### Scenario: HITL task with a guard that fails

- **WHEN** `--apply --transition linear:DOT-121` runs for an `HITL` task in `qa` whose open attempt has no QA comment receipt
- **THEN** no approval question is emitted, the report names the missing QA comment receipt, and the process exits with code 3

#### Scenario: QA skip

- **WHEN** the open attempt ended in a QA skip and holds a persistence receipt, a current publish receipt and a current receipt of its short QA comment, and the workspace is clean and pushed
- **THEN** the guards pass as for a QA that ran its scenarios

#### Scenario: Everything in place

- **WHEN** the open attempt holds a persistence receipt, a current publish receipt and a current QA comment receipt, every task of the change is checked, the working tree is clean, the branch is pushed and no check has failed
- **THEN** the transition proceeds by the task's autonomy

### Requirement: Leaving qa needs no failed scenario

Transition mode and a transition answer SHALL refuse a task in `qa`, whatever its autonomy, when an open attempt of the stage has a current QA comment receipt and its `qa.json` holds a scenario whose verdict is `failed`, or cannot be read as a valid record. The reason SHALL name the attempt and each failed scenario. Nothing SHALL be written, and the pull request SHALL stay a draft.

#### Scenario: Failed scenario

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `qa` whose open attempt's current `qa.json` holds the scenario `s6` with the verdict `failed`
- **THEN** nothing is written, the pull request stays a draft, the report names the attempt and `s6`, and the process exits with code 3

#### Scenario: HITL task with a failed scenario

- **WHEN** `--apply --transition linear:DOT-121` runs for an `HITL` task in `qa` whose open attempt's current `qa.json` holds the scenario `s6` with the verdict `failed`
- **THEN** no approval question is emitted, the report names `s6`, and the process exits with code 3

#### Scenario: Flaky scenario

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `qa` whose open attempt's current `qa.json` holds the scenario `s4` with the verdict `flaky` and no failed scenario
- **THEN** the scenario is no reason to refuse the transition, and the task leaves `qa`

#### Scenario: Record that cannot be read

- **WHEN** the open attempt's QA comment receipt is current and its `qa.json` is not a valid record
- **THEN** the transition is refused, and the reason names the attempt and says its verdicts cannot be read

### Requirement: QA comment mode

With `--qa-comment <attempt-id>`, the run SHALL run no step and SHALL publish that attempt's QA comment on its pull request as the QA evidence defines. It SHALL require `--apply` and MAY be combined with `--json` only; any other flag with it, or a malformed attempt id, is a usage error. It SHALL exit 0 when the QA comment receipt is written and 3 otherwise. It takes no run lock.

#### Scenario: QA comment published

- **WHEN** the run is invoked with `--apply --qa-comment linear:DOT-121:qa:1` for a started attempt with a valid `qa.json`, an open pull request and a pushed branch
- **THEN** no step runs, the QA comment is published and read back, the receipt is written and the process exits with code 0

#### Scenario: QA comment already published

- **WHEN** the same command runs again and the pull request already holds the attempt's QA comment for the current `qa.json`
- **THEN** nothing is posted, the receipt is there and the process exits with code 0

#### Scenario: QA comment mode without apply

- **WHEN** the run is invoked with `--qa-comment linear:DOT-121:qa:1` and without `--apply`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Combined with another mode

- **WHEN** the run is invoked with `--apply --qa-comment linear:DOT-121:qa:1 --publish linear:DOT-121:qa:1`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Malformed attempt id

- **WHEN** the run is invoked with `--apply --qa-comment DOT-121`
- **THEN** the run prints a usage message and exits with code 1

### Requirement: QA comment preconditions

QA comment mode SHALL write nothing, and exit 3, when the attempt is unknown or not open, belongs to a stage other than `qa` and `wrap-up`, its directory lacks `qa.json`, the workspace branch has no open pull request, or the branch has commits its remote branch lacks, since the comment names the commit tested. It SHALL report the reason.

#### Scenario: Code review attempt

- **WHEN** the attempt named belongs to the `code-review` stage
- **THEN** nothing is uploaded or posted and the process exits with code 3

#### Scenario: Completed attempt

- **WHEN** the attempt named is `completed`
- **THEN** nothing is uploaded or posted and the process exits with code 3

#### Scenario: Record missing

- **WHEN** a `qa` attempt's directory holds no `qa.json`
- **THEN** nothing is uploaded or posted, the report names the missing file and the process exits with code 3

#### Scenario: No pull request

- **WHEN** the workspace branch of a `qa` attempt has no open pull request
- **THEN** nothing is uploaded or posted, the report says there is no pull request and the process exits with code 3

#### Scenario: Fix not pushed

- **WHEN** the workspace branch has a commit its remote branch lacks
- **THEN** nothing is uploaded or posted, the report names the unpushed commit and the process exits with code 3

#### Scenario: Wrap-up attempt

- **WHEN** the run is invoked with `--apply --qa-comment linear:DOT-121:wrap-up:1` for a started attempt whose directory holds the `qa.json` of its replay, with an open pull request and a pushed branch
- **THEN** the QA comment is published and read back, and its receipt `qa-published.json` is written in the directory of `linear:DOT-121:wrap-up:1`, not in that of a `qa` attempt

### Requirement: QA comment report

With `--json`, QA comment mode SHALL print one JSON document identified by `schema: "autonomous.qa-comment.v1"`. It holds the start time, the outcome, the attempt id, the task, the pull request, the comment's URL or null, whether the comment was published now or was already there, the commit tested, the attachments uploaded, the reasons, and the receipt's path when one was written. Without `--json`, it is a text report of the same information.

#### Scenario: QA comment JSON report

- **WHEN** the run is invoked with `--apply --qa-comment <attempt-id> --json` and the comment is published
- **THEN** stdout contains exactly one JSON document with `schema` equal to `autonomous.qa-comment.v1`, the comment's URL, the commit tested and the receipt's path

#### Scenario: Refused attempt

- **WHEN** the run is invoked with `--apply --qa-comment <attempt-id> --json` for an attempt of the `verify` stage
- **THEN** the JSON document carries a reason naming the stage, a null comment URL and no receipt

### Requirement: Triage questions of one task

With `--task <source>:<id>`, `--triage-questions` SHALL read only that task's source and list only that task's questions: its questions when it carries `triage-me`, and none otherwise. A task that is not open, or whose source is not enabled, SHALL have no question.

#### Scenario: One marked task among several

- **WHEN** the run is invoked with `--triage-questions --task linear:DOT-120`, that task lacks its autonomy and two other tasks are marked
- **THEN** the report lists one question, for `linear:DOT-120`

#### Scenario: Task not marked

- **WHEN** the run is invoked with `--triage-questions --task linear:DOT-120` and the task does not carry `triage-me`
- **THEN** the report lists no question, carries no `handoff`, and the process exits with code 0

#### Scenario: Task of a disabled source

- **WHEN** the run is invoked with `--triage-questions --task linear:DOT-120` and Linear is not enabled
- **THEN** no source is read, the report lists no question, and the process exits with code 0

### Requirement: Transition from wrap-up

For a task in `wrap-up` with `HITL`, transition mode SHALL emit a handoff with the approval question and exit 0. When tasks of its change remain unchecked, that question SHALL list them, and `Approve` vouches that they are for after the merge. With `AFK`, it SHALL apply the transition to `ready-to-merge` itself, read it back, emit no handoff, and exit 0 when applied and 3 otherwise.

#### Scenario: HITL task in wrap-up

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` for a task carrying `personal`, `HITL` and `wrap-up` whose guards hold
- **THEN** no step runs, the report carries a handoff with the approval question, nothing is written, and the process exits with code 0

#### Scenario: AFK task in wrap-up

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` for a task carrying `personal`, `AFK` and `wrap-up` whose open attempt holds a current, quiet publish receipt, whose merge guards hold and whose change is archived
- **THEN** the task carries `personal`, `AFK` and `ready-to-merge`, the report says the transition was applied and carries no handoff, and the process exits with code 0

#### Scenario: ready-to-merge not bootstrapped

- **WHEN** an `AFK` task in `wrap-up` is transitioned and its tracker lacks the label `ready-to-merge`
- **THEN** nothing is written, the report names `--bootstrap-labels`, and the process exits with code 3

#### Scenario: HITL task in wrap-up with unchecked tasks

- **WHEN** the run is invoked with `--apply --transition linear:DOT-121` for a task carrying `personal`, `HITL` and `wrap-up` whose guards hold and whose change is not archived and has two unchecked tasks
- **THEN** the report carries a handoff with the approval question, which lists the two tasks, nothing is written, and the process exits with code 0

### Requirement: An unchecked task does not refuse an HITL task

Leaving `implement`, `verify`, `code-review`, `qa` or `external-review`, an `HITL` task SHALL NOT be refused for an unchecked task of its change. When its other guards hold, transition mode SHALL emit the approval question, which SHALL list each unchecked task of the change, and a transition answer SHALL NOT be rejected for them: `Approve` vouches that they are for after the merge. An `AFK` task with an unchecked task SHALL still be refused.

#### Scenario: HITL task with an unchecked task

- **WHEN** `--apply --transition linear:DOT-121` runs for an `HITL` task in `implement` whose change has 11 of 12 tasks checked, whose working tree is clean and whose branch is pushed
- **THEN** the report carries a handoff with the approval question, which lists the unchecked task, nothing is written, and the process exits with code 0

#### Scenario: Approved with an unchecked task

- **WHEN** the answer `verify` arrives for an `HITL` task in `implement` whose change has an unchecked task and whose other guards hold
- **THEN** the answer is `applied` and the task carries `personal`, `HITL` and `verify`

#### Scenario: AFK task with an unchecked task

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `external-review` whose change has an unchecked task and whose other guards hold
- **THEN** nothing is written, the report names the change and the count of unchecked tasks, and the process exits with code 3

#### Scenario: HITL task with an unchecked task and a guard that fails

- **WHEN** `--apply --transition linear:DOT-121` runs for an `HITL` task in `code-review` whose change has an unchecked task and whose branch has a commit its remote branch lacks
- **THEN** no approval question is emitted, the report names the unpushed commit and not the unchecked task, and the process exits with code 3

#### Scenario: Every task checked

- **WHEN** the approval question is composed for an `HITL` task in `verify` whose change has every task checked
- **THEN** it lists no task

### Requirement: Leaving wrap-up needs a quiet round and the merge guards

Transition mode and a transition answer SHALL refuse a task in `wrap-up` when its working tree has uncommitted changes, its branch has commits its remote branch lacks, an open attempt of the stage has no publish receipt or has one whose digest is not its record's or that is not a quiet round's, the merge guards of ready to merge fail or cannot be read, or its change is not archived while every task of it is checked. Every reason that holds SHALL be reported, and nothing SHALL be written.

#### Scenario: Round not quiet

- **WHEN** the answer `ready-to-merge` arrives for a task in `wrap-up` whose open attempt's publish receipt is not a quiet round's
- **THEN** the answer is `rejected`, naming the receipt, and the task keeps `wrap-up`

#### Scenario: Thread open

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `wrap-up` whose open attempt holds a current, quiet publish receipt and whose pull request has one unresolved review thread
- **THEN** the report names the thread, nothing is written, and the process exits with code 3

#### Scenario: Conflict with the default branch

- **WHEN** the same transition runs and GitHub reports the pull request's merge state `DIRTY`
- **THEN** the report names the merge state, nothing is written, and the process exits with code 3

#### Scenario: Check failed after the archive push

- **WHEN** the same transition runs and the head commit, which holds the archive of the change, has the check `main` with the conclusion `failure`
- **THEN** the report names `main`, nothing is written, the task keeps `wrap-up`, and the process exits with code 3

#### Scenario: Merge guards unreadable

- **WHEN** the same transition runs and reading the pull request fails
- **THEN** nothing is written, and the report says the merge guards cannot be read, with the error

#### Scenario: HITL task with a guard that fails

- **WHEN** `--apply --transition linear:DOT-121` runs for an `HITL` task in `wrap-up` whose pull request has one unresolved review thread
- **THEN** no approval question is emitted, the report names the thread, and the process exits with code 3

#### Scenario: Change not archived

- **WHEN** every task of the branch's change is checked, the change is not archived, and the other guards hold
- **THEN** the report says the change is not archived, nothing is written, and the process exits with code 3

#### Scenario: Unchecked tasks remain

- **WHEN** the branch's change is not archived and has two unchecked tasks, and the other guards hold
- **THEN** the guards pass and the transition proceeds by the task's autonomy

#### Scenario: Quiet and archived

- **WHEN** the open attempt holds a current, quiet publish receipt and a persistence receipt, the workspace is clean and pushed, the merge guards hold and the branch's change is archived
- **THEN** the guards pass and the transition proceeds by the task's autonomy

#### Scenario: No open attempt

- **WHEN** a task in `wrap-up` has no open attempt of the stage, its merge guards hold and its change is archived
- **THEN** it is transitioned without the receipt checks

### Requirement: Leaving wrap-up needs a current replay QA comment

Transition mode and a transition answer SHALL refuse a task in `wrap-up` when an open attempt of the stage holds the `qa.json` of its replay and has no `qa-published.json`, or one whose digest differs from that `qa.json`, or when that `qa.json` holds a scenario whose verdict is `failed` or cannot be read as a valid record. The reason SHALL name the attempt and each failed scenario, and nothing SHALL be written. An attempt that wrote no `qa.json` SHALL be transitioned without these checks.

#### Scenario: Replay comment never published

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `wrap-up` while attempt `linear:DOT-121:wrap-up:1` holds the `qa.json` of its replay, a current, quiet publish receipt and a persistence receipt, and no `qa-published.json`
- **THEN** nothing is written, the report names the attempt and the missing QA comment receipt, and the process exits with code 3

#### Scenario: Replay comment out of date

- **WHEN** the answer `ready-to-merge` arrives for a task in `wrap-up` whose open attempt changed its `qa.json` after its QA comment was published
- **THEN** the answer is `rejected`, naming the attempt and saying its QA comment is not current, and the task keeps `wrap-up`

#### Scenario: Failed replayed scenario

- **WHEN** `--apply --transition linear:DOT-121` runs for an `AFK` task in `wrap-up` whose open attempt's current `qa.json` holds the replayed scenario `s3` with the verdict `failed`
- **THEN** nothing is written, the report names the attempt and `s3`, and the process exits with code 3

#### Scenario: Replay record that cannot be read

- **WHEN** the open attempt's QA comment receipt is current and its `qa.json` is not a valid record
- **THEN** the transition is refused, and the reason names the attempt and says its verdicts cannot be read

#### Scenario: Replay skipped

- **WHEN** the open attempt skipped the replay, since no commit after the one QA tested changed behaviour, and wrote no `qa.json`, and its other guards hold
- **THEN** the transition proceeds by the task's autonomy

#### Scenario: Receipt of the qa attempt

- **WHEN** a task in `wrap-up` has a replay `qa.json` in its open wrap-up attempt and a current `qa-published.json` only in the directory of its earlier `qa` attempt
- **THEN** the transition is refused for the missing QA comment receipt of the wrap-up attempt

### Requirement: Wrap-up reads the branch's change archived or not

The guard on leaving `wrap-up`, and publish mode for a `wrap-up` attempt, SHALL read the branch's OpenSpec change as the ready to merge prerequisites read it: the one change the branch adds, active or archived, with its unchecked tasks. A branch that adds no OpenSpec change, or more than one, SHALL be refused with that reason. An unchecked task of the change SHALL NOT refuse a task in `wrap-up`, whatever its autonomy.

#### Scenario: Change archived by the branch

- **WHEN** the last commit of the branch of an `AFK` task in `wrap-up` archived its change `add-export`, whose tasks are all checked
- **THEN** the guard reads `add-export` as the branch's change, archived, and does not refuse the task for it

#### Scenario: Publish after the archive

- **WHEN** the run is invoked with `--apply --publish linear:DOT-121:wrap-up:2` for a started attempt with a valid `findings.json` and an open pull request, on a pushed branch whose last commit archived its change
- **THEN** publish mode does not refuse it for its change, and the replies are posted and read back as before the archive

#### Scenario: Branch without a change

- **WHEN** the branch of a task in `wrap-up` adds no OpenSpec change, active or archived
- **THEN** the transition is refused, the reason says the branch adds no OpenSpec change, and nothing is written

#### Scenario: Branch adding more than one change

- **WHEN** the branch of a task in `wrap-up` adds the changes `one` and `two`, one of them archived
- **THEN** the transition is refused, and the reason names `one` and `two`

#### Scenario: AFK task with an unchecked task

- **WHEN** the branch's change of an `AFK` task in `wrap-up` is not archived and has one unchecked task, and the other guards hold
- **THEN** the task is not refused for the unchecked task

### Requirement: Session manager flag

The run SHALL accept `--session-manager <rex|aoe>`, with or without `--task`, which selects the session manager of the session the run launches, over the user's file. It SHALL change nothing for the attempts already open. Any other value SHALL be a usage error with exit code 1, and so SHALL the flag in a mode that runs no step.

#### Scenario: Flag on a run

- **WHEN** `/autonomous:run --apply --session-manager aoe` is invoked, the file selects Rex and a unit is launched
- **THEN** its session is created in Agent of Empires, and the open attempts recorded in Rex are reconciled through Rex

#### Scenario: Flag with a supplied task

- **WHEN** `/autonomous:run --apply --task linear:DOT-120 --session-manager rex` is invoked
- **THEN** the session of `linear:DOT-120` is created in Rex

#### Scenario: Unknown manager

- **WHEN** the run is invoked with `--session-manager tmux`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Flag in discard mode

- **WHEN** the run is invoked with `--apply --discard linear:DOT-120:implement:1 --session-manager rex`
- **THEN** the run prints a usage message and exits with code 1

### Requirement: Return mode

`--return <attempt-id>` SHALL apply the return to the grill to the task of a `proposal` attempt: add `grill-me`, read it back, remove `proposal`, read the task back, and record the return as the attempt's transition. It SHALL change no autonomy label, emit no handoff whatever the autonomy, run no step, and exit 0 when the task carries `grill-me` and no `proposal`, 3 otherwise. It SHALL require `--apply` and MAY be combined with `--json` only.

#### Scenario: AFK task returned

- **WHEN** the run is invoked with `--apply --return linear:DOT-121:proposal:1`, DOT-121 carries `personal`, `AFK` and `proposal`, and the attempt's persistence receipt exists
- **THEN** DOT-121 carries `personal`, `AFK` and `grill-me`, the report says the task was returned to the grill and carries no handoff, and the process exits with code 0

#### Scenario: HITL task returned

- **WHEN** the same is run for a task carrying `HITL`
- **THEN** the task is returned the same way, and the report carries no handoff

#### Scenario: Second run after a cut-short return

- **WHEN** an earlier return added `grill-me` and failed to remove `proposal`, and return mode runs again for the same attempt
- **THEN** `proposal` is removed, the task carries `grill-me` only as its stage label, and the process exits with code 0

#### Scenario: Transition record cannot be written

- **WHEN** the run is invoked with `--apply --return linear:DOT-121:proposal:1`, the labels move, and writing the attempt's `transition.json` fails
- **THEN** DOT-121 carries `grill-me` and no `proposal`, the report lists the failure among its reasons, and the process exits with code 0

#### Scenario: Return with another mode

- **WHEN** the run is invoked with `--apply --return linear:DOT-121:proposal:1 --transition linear:DOT-121`
- **THEN** the run prints a usage message and exits with code 1

### Requirement: Return preconditions

Return mode SHALL write nothing and exit 3, with the reason, when the attempt is unknown or not open, when its stage is not `proposal`, when its task is closed or carries neither `proposal` nor `grill-me` as its stage label, or when the attempt's directory holds no persistence receipt, so the reason for the return is on the task before the task moves.

#### Scenario: Not a proposal attempt

- **WHEN** the run is invoked with `--apply --return linear:DOT-121:implement:1`
- **THEN** nothing is written, the reason names the attempt's stage, and the process exits with code 3

#### Scenario: Task already moved on

- **WHEN** the task of the attempt carries `implement`
- **THEN** nothing is written, the reason names `implement`, and the process exits with code 3

#### Scenario: No persistence receipt

- **WHEN** the attempt's directory holds no persistence receipt
- **THEN** nothing is written, the reason says to run persist mode first, and the process exits with code 3

### Requirement: Close mode

`--close <attempt-id> --as <done|cancelled> --reason <text>`, with `--link <ref>`, SHALL close the task of a `grill-me` attempt. It SHALL post a comment whose first line is `autonomous · grill-me · <attempt-id> · closed as <done|cancelled>`, followed by a blank line, the reason and the link, then close the task, read both back, and exit 0 when the comment is found and the task reads as closed, and 3 otherwise.

#### Scenario: Closed as done

- **WHEN** the run is invoked with `--apply --close beads:agentic-task-x1:grill-me:1 --as done --reason "Done in the release flow" --link https://github.com/o/r/pull/7`
- **THEN** the task has a comment whose first line is `autonomous · grill-me · beads:agentic-task-x1:grill-me:1 · closed as done` and that links the pull request, the task reads as closed, and the process exits with code 0

#### Scenario: Cancelled

- **WHEN** close mode runs with `--as cancelled --reason "The loop no longer uses this flag"` and no `--link`
- **THEN** the task is closed by cancellation, its comment holds the reason, and the process exits with code 0

#### Scenario: Close fails

- **WHEN** posting the comment succeeds and closing the task fails
- **THEN** the process exits with code 3, naming the command that failed, and a second run posts no second comment

### Requirement: Close preconditions

Close mode SHALL write nothing and exit 3 when the attempt is unknown or not open, its stage is not `grill-me`, its task does not carry `grill-me`, or it already has a close comment with the other outcome. Without `--apply`, `--as` or `--reason`, with `--as done` and no `--link`, or with a flag other than `--json`, it SHALL be a usage error. It SHALL post no comment twice and close no task twice.

#### Scenario: Proposal attempt

- **WHEN** the run is invoked with `--apply --close linear:DOT-121:proposal:1 --as cancelled --reason "x"`
- **THEN** nothing is written, the reason says that only a grill closes a task, and the process exits with code 3

#### Scenario: Done without a link

- **WHEN** the run is invoked with `--apply --close linear:DOT-121:grill-me:1 --as done --reason "x"`
- **THEN** the run prints a usage message naming `--link` and exits with code 1

#### Scenario: Run twice

- **WHEN** close mode already closed the task and posted its comment, and runs again for the same attempt
- **THEN** nothing is written and the process exits with code 0

#### Scenario: Other outcome already recorded

- **WHEN** close mode runs with `--as cancelled` for an attempt whose task already has its `closed as done` comment
- **THEN** nothing is written, the reason names the recorded outcome, and the process exits with code 3

### Requirement: Return and close reports

With `--json`, return mode SHALL print one JSON document with `schema: "autonomous.return.v1"` and close mode one with `schema: "autonomous.close.v1"`. Each holds the start time, the outcome, the attempt id, the task (source, id, title, labels; null when unreadable) and the reasons; close mode's also holds how it closed the task and the comment. Without `--json`, each prints the same as text. A configuration that cannot be loaded is reported as in answer mode.

#### Scenario: Return report

- **WHEN** the run is invoked with `--apply --return linear:DOT-121:proposal:1 --json` and the return is applied
- **THEN** stdout is one JSON document with `schema` `autonomous.return.v1`, the outcome, the attempt id and the task's labels after the return

#### Scenario: Close report

- **WHEN** the run is invoked with `--apply --close linear:DOT-121:grill-me:1 --as cancelled --reason "x" --json` and the task is closed
- **THEN** stdout is one JSON document with `schema` `autonomous.close.v1`, the outcome, `cancelled` and the comment

### Requirement: Closing as done or by cancellation in each tracker

Closing as done SHALL be the close the merge uses. Closing by cancellation SHALL move a Linear issue to its team's state of type canceled, close a GitHub issue with the reason `not planned`, and close a Beads task with `bd close` and the reason. A Linear team with no state of type canceled SHALL make close mode exit 3, naming the team, with nothing closed.

#### Scenario: Linear cancellation

- **WHEN** close mode cancels Linear `DOT-121` and the DOT team has the state `Canceled` of type canceled
- **THEN** DOT-121 is in `Canceled` and the process exits with code 0

#### Scenario: GitHub cancellation

- **WHEN** close mode cancels a GitHub issue
- **THEN** the issue is closed with the reason `not planned`

#### Scenario: Beads cancellation

- **WHEN** close mode cancels a Beads task with the reason "Covered by agentic-task-x2"
- **THEN** the task is closed and its close reason is that text

#### Scenario: No canceled state

- **WHEN** the Linear team of the task has no state of type canceled
- **THEN** nothing is closed, the reason names the team, and the process exits with code 3

### Requirement: State mappings in the bootstrap report

The bootstrap report SHALL show, per Linear team and for the Beads directory, the states it could map to, its saved mapping, its Git automation warning, and its mapping question when it has one. Label bootstrap mode SHALL save no mapping. A team or directory whose states cannot be read SHALL make its source not evaluable, naming the command.

#### Scenario: Mapping section

- **WHEN** the run is invoked with `--bootstrap-labels --json` and Linear has teams `DOT` and `MON`
- **THEN** the document lists, for `DOT` and `MON`, the states offered, the saved mapping or none, and any warning or question

#### Scenario: States unreadable

- **WHEN** reading team `MON`'s states fails
- **THEN** Linear is reported not evaluable naming the command, Beads and GitHub are still processed, and the process exits with code 3

### Requirement: The mapping round

When the bootstrap report carries mapping questions and the agent can ask, it SHALL ask them in rounds of at most four, as given, and run the runner with `--apply` and one `--state-mapping <id>=<answer>` per kept answer, passed verbatim; a null choice passes nothing. When that report carries stage questions, it SHALL ask them the same way, collect every answer, and run the runner once more with all of them.

#### Scenario: Mapping questions answered

- **WHEN** the report carries mapping questions for `DOT` and `MON` and the user types `implement=3` for `DOT` and chooses the null option for `MON`
- **THEN** the agent runs the runner with `--apply --state-mapping <id of DOT>=implement=3` only, relays that report and ends

#### Scenario: Use this mapping

- **WHEN** the user chooses "Use this mapping" for `DOT`
- **THEN** the agent passes `--state-mapping <id of DOT>=proposed`

#### Scenario: Customize leads to stage questions

- **WHEN** the user chooses "Customize" for `DOT` and the runner's report carries the nine stage questions of `DOT`
- **THEN** the agent asks them in rounds of four (three rounds), then runs the runner once with every answer given

#### Scenario: Rounds of four

- **WHEN** a report carries nine stage questions
- **THEN** the agent asks four, four and one, and does not run the runner until all three rounds are answered

### Requirement: The relay

Each time the command shows a runner's report, it SHALL put the runner's stdout and stderr in one code block, as-is: every line in full, however long, the `handoff:` and `mapping questions:` lines included. The line after the block SHALL give the runner's exit code and its meaning, and no sentence. Outside the block and that line, the reply SHALL hold at most one short sentence, which neither restates nor contradicts the report and is the only place for an explanation.

#### Scenario: Block and exit code

- **WHEN** the runner prints a report ending in a `handoff:` line and exits with code 2
- **THEN** the reply holds a code block whose lines are the runner's output, the `handoff:` line in full, and the line after the block gives exit code 2

#### Scenario: One sentence of the command's own

- **WHEN** the session cannot ask and the reply opens with "AskUserQuestion is not available, so no question was asked." before the block and the exit-code line
- **THEN** the reply follows the relay

#### Scenario: Two sentences

- **WHEN** the reply opens with "AskUserQuestion is not available. Full report:" before the block
- **THEN** the reply breaks the relay: "Full report:" is a second sentence

#### Scenario: A sentence on the exit-code line

- **WHEN** the reply holds the block and the line after it reads "Exit code: 2. Nothing was asked."
- **THEN** the reply breaks the relay: the exit-code line holds a sentence

#### Scenario: A line changed

- **WHEN** a line of the block differs from the runner's output, such as a `handoff:` line whose JSON was shortened, retyped or replaced by `[...]`
- **THEN** the reply breaks the relay, whatever text surrounds the block

#### Scenario: Exit code missing

- **WHEN** the reply holds the block and no line after it gives the exit code
- **THEN** the reply breaks the relay

#### Scenario: Every relay of the command

- **WHEN** the command shows the first report, the report of answer mode, the triage push's output in the last message, or a report of state mapping mode in the mapping round
- **THEN** each of them follows the relay

### Requirement: The Beads pull step

With `--apply` and the Beads source enabled, a run without `--task`, or whose `--task` names a Beads task, SHALL run the `beads-pull` step once, after `quota-gate`. The step SHALL list the remotes of the Beads database, pull from its remote and check that no conflict is unresolved, and SHALL end before any Beads task is read for selection or launch. No other step SHALL pull. An iteration of the loop or of a task loop SHALL follow the same rule.

#### Scenario: Task taken on another machine

- **WHEN** another machine added `taken` to `beads:X-12` and pushed, the local database still has it as a candidate, and a run with `--apply` starts
- **THEN** the pull brings the label, `select` excludes `beads:X-12` as taken, and no session starts for it

#### Scenario: Task closed on another machine

- **WHEN** the pull of a run with `--apply` brings the only Beads candidate as closed
- **THEN** no session starts for it

#### Scenario: Task marked no-loop on another machine

- **WHEN** the pull of an iteration of the loop brings its only Beads candidate with `no-loop`
- **THEN** `select` excludes it as no-loop and no session starts for it

#### Scenario: Named task taken on another machine

- **WHEN** the run is invoked with `--apply --task beads:X-12` and the pull brings the task with `taken`
- **THEN** `launch` waits, naming the exclusion taken, and no session starts

#### Scenario: Named task marked no-loop on another machine

- **WHEN** the run is invoked with `--apply --task beads:X-12`, the pull brings the task with `no-loop`, and nothing else excludes it
- **THEN** its next stage is launched

#### Scenario: One pull in a run that asks

- **WHEN** a run with `--apply` launches a session and `label-triage` then hands off a question about a Beads task
- **THEN** Beads was pulled exactly once, before `select`

### Requirement: Runs that do not pull Beads

A run without `--apply`, a run whose `--task` names a task of another source, a run with Beads not enabled, and a run that an earlier step stopped SHALL run no `beads-pull` step and no `bd` sync command. When the Beads database has no remote, the step SHALL pull nothing, give no warning and be `advance`.

#### Scenario: Dry run

- **WHEN** the run is invoked without `--apply` and the Beads database has a remote
- **THEN** no `bd` sync command runs and the report has no `beads-pull` step

#### Scenario: Task of another source

- **WHEN** the run is invoked with `--apply --task linear:DOT-120`
- **THEN** no `bd` sync command runs

#### Scenario: Stopped by the quota

- **WHEN** a run with `--apply` waits at `quota-gate`
- **THEN** no `bd` sync command runs

#### Scenario: Database with no remote

- **WHEN** a run with `--apply` starts and the Beads database has no remote
- **THEN** nothing is pulled, no warning appears, and a Beads task can be selected and launched

### Requirement: A failed Beads pull

The pull SHALL count as failed when the remotes cannot be listed, when the pull fails, when a conflict is unresolved after it, or when the check for conflicts cannot be made. The step SHALL give the reason, saying whether it is a conflict, with a check that cannot be made given as one, and SHALL NOT resolve one. Without `--task` it SHALL still be `advance`, and no Beads task SHALL be launched. With `--task` it SHALL be `not-evaluable`, so nothing is launched.

#### Scenario: Other trackers go on

- **WHEN** the pull of a run with `--apply` fails and a Linear task is a candidate
- **THEN** the Linear task is selected and launched, and the run's exit code is 0

#### Scenario: Unresolved conflict

- **WHEN** the pull succeeds but leaves an unresolved conflict
- **THEN** no Beads task is launched, the reason says that a conflict is unresolved, and the database keeps the conflict

#### Scenario: Named task

- **WHEN** the run is invoked with `--apply --task beads:X-12` and the pull fails
- **THEN** nothing is launched, the report gives the reason under `beads-pull`, and the exit code is 3

### Requirement: Time limit of the Beads pull step

The `beads-pull` step SHALL end within 120 seconds, and a pull stopped by its time limit SHALL count as failed.

#### Scenario: Remote that does not answer

- **WHEN** the remote of the Beads database accepts the connection and never answers
- **THEN** the step ends within 120 seconds with the failure as its reason, and the run goes on to `select`
