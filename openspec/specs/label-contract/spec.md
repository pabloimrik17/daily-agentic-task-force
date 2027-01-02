# label-contract Specification

## Purpose

The label vocabulary shared by every tracker the autonomous loop reads — which labels exist, what they mean, how they are spelled and coloured, which legacy labels count as evidence — the user configuration that carries its per-user parts, and the bootstrap that creates missing labels on a tracker.

## Requirements

### Requirement: Three label groups

Every task SHALL carry exactly one label from each of three groups: **scope** (`work`, `personal`), **autonomy** (`AFK`, `HITL`) and **stage** (`grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up`, `ready-to-merge`). Two labels of one group on a task are a conflict. A task without a label of a group is untagged for that group, except that a task whose stage is `grill-me` MAY lack autonomy.

#### Scenario: Complete task

- **WHEN** a task carries `personal`, `AFK` and `proposal`
- **THEN** it is complete for all three groups

#### Scenario: Task ready to implement

- **WHEN** a task carries `personal`, `AFK` and `implement`
- **THEN** it is complete for all three groups

#### Scenario: Task ready to verify

- **WHEN** a task carries `personal`, `HITL` and `verify`
- **THEN** it is complete for all three groups

#### Scenario: Task ready for code review

- **WHEN** a task carries `personal`, `AFK` and `code-review`
- **THEN** it is complete for all three groups

#### Scenario: Task waiting for external review

- **WHEN** a task carries `personal`, `HITL` and `external-review`
- **THEN** it is complete for all three groups

#### Scenario: Grill without autonomy

- **WHEN** a task carries `personal` and `grill-me`
- **THEN** it is complete, and its autonomy is not reported as missing

#### Scenario: Grill with a decided autonomy

- **WHEN** a task carries `work`, `HITL` and `grill-me`
- **THEN** it is complete for all three groups

#### Scenario: Task in a stage with no implementation

- **WHEN** a task carries `personal`, `AFK` and one of `qa`, `external-review`, `wrap-up` or `ready-to-merge`
- **THEN** it is complete for all three groups

### Requirement: Missing groups and conflicts are reported

Missing groups and conflicts SHALL be detected and reported per group, and SHALL NOT be resolved by the system removing or replacing a label.

#### Scenario: Both scopes

- **WHEN** a task carries `work` and `personal`
- **THEN** it is reported as a scope conflict and neither label is removed

#### Scenario: AFK with HITL

- **WHEN** a task carries `AFK` and `HITL`
- **THEN** it is reported as an autonomy conflict for a human to resolve

#### Scenario: Two stages

- **WHEN** a task carries `grill-me` and `proposal`
- **THEN** it is reported as a stage conflict for a human to resolve

#### Scenario: proposal with implement

- **WHEN** a task carries `proposal` and `implement`
- **THEN** it is reported as a stage conflict for a human to resolve

#### Scenario: implement with verify

- **WHEN** a task carries `implement` and `verify`
- **THEN** it is reported as a stage conflict for a human to resolve

#### Scenario: verify with code-review

- **WHEN** a task carries `verify` and `code-review`
- **THEN** it is reported as a stage conflict for a human to resolve

#### Scenario: code-review with external-review

- **WHEN** a task carries `code-review` and `external-review`
- **THEN** it is reported as a stage conflict for a human to resolve

#### Scenario: code-review with qa

- **WHEN** a task carries `code-review` and `qa`
- **THEN** it is reported as a stage conflict for a human to resolve

#### Scenario: Missing entry group

- **WHEN** a task carries `work` and none of the former entry labels `AFK`, `HITL` and `grill-me`
- **THEN** it is reported as untagged for the autonomy group and for the stage group

#### Scenario: Missing stage

- **WHEN** a task carries `work` and `AFK`
- **THEN** it is reported as untagged for the stage group only

#### Scenario: Missing autonomy outside a grill

- **WHEN** a task carries `personal` and `proposal`
- **THEN** it is reported as untagged for the autonomy group only

### Requirement: Meaning of the scope, autonomy and entry labels

The contract SHALL fix one meaning per label: `work` is Nazaries work; `personal` is the user's own work; `AFK` means an agent may advance the task without a human; `HITL` means an agent may advance the task but a human intervenes during or at the end of each stage; `grill-me` means the task must be refined with a human in a grill before anyone works on it; `proposal` means the task is ready for proposal preparation, its autonomy decided and any grill it needed over.

#### Scenario: proposal with HITL

- **WHEN** a task carries `HITL` and `proposal`
- **THEN** the contract reads it as ready for proposal preparation, with a human intervening in each stage

### Requirement: Meaning of the implement to qa labels

The contract SHALL fix these meanings: `implement` means the task has a proposal and is ready to implement; `verify` means the task is implemented and ready to verify against its proposal; `code-review` means the task is verified and ready for code review; `qa` means the task has passed code review and is ready for QA.

#### Scenario: implement with AFK

- **WHEN** a task carries `AFK` and `implement`
- **THEN** the contract reads it as having a proposal and being ready for an agent to implement without a human

#### Scenario: verify with HITL

- **WHEN** a task carries `HITL` and `verify`
- **THEN** the contract reads it as implemented and ready to verify against its proposal, with a human intervening in each stage

#### Scenario: code-review with AFK

- **WHEN** a task carries `AFK` and `code-review`
- **THEN** the contract reads it as verified against its proposal and ready for an agent to review its code without a human

### Requirement: Meaning of the closing stage labels

The contract SHALL fix these meanings: `external-review` means the task has passed every review stage and is ready for external review; `wrap-up` means the task has passed external review and is ready for wrap-up; `ready-to-merge` means the task is wrapped up and waits for a person to merge its pull request.

#### Scenario: external-review with HITL

- **WHEN** a task carries `HITL` and `external-review`
- **THEN** the contract reads it as having passed every review stage and being ready for external review, with a human intervening in each stage

#### Scenario: ready-to-merge with AFK

- **WHEN** a task carries `AFK` and `ready-to-merge`
- **THEN** the contract reads it as waiting for a person to merge its pull request, with no stage for an agent to run

### Requirement: Properties and the stage

Scope and autonomy SHALL be properties, kept for the whole life of a task; the stage SHALL say where the task is and is replaced by each transition. While a task is in `grill-me`, its autonomy, when it has one, SHALL be provisional until the grill confirms it.

#### Scenario: grill-me with AFK

- **WHEN** a task carries `AFK` and `grill-me`
- **THEN** the contract reads it as needing refinement before any agent works on it, with a provisional autonomy that the grill confirms

### Requirement: No scope has priority

No scope SHALL have priority over the other in the contract. What each label implies for selecting work, including the preference for the machine's scope, is defined by the capability that selects work, not by this contract.

#### Scenario: Meaning of work in a triage question

- **WHEN** triage offers `work` as an option
- **THEN** its description says it is Nazaries work and does not claim priority over personal work

### Requirement: One spelling per label

Each label SHALL have exactly one spelling, used verbatim on every tracker: `work`, `personal`, `AFK`, `HITL`, `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up`, `ready-to-merge`, `taken`, `triage-me`, `no-loop`, `bug`, `by-autonomous`. On a task, matching SHALL be exact and case-sensitive; a label that differs only in case or spacing (for example `Grill Me`) is not the contract label. On a pull request, `pull-request-labels` says how names compare.

#### Scenario: Near-miss spelling

- **WHEN** a Linear task carries `Grill Me` and the configuration declares no alias for it
- **THEN** the task is untagged for the stage group

#### Scenario: Near-miss taken

- **WHEN** a task carries `Taken`
- **THEN** it is not taken

#### Scenario: Near-miss proposal

- **WHEN** a task carries `Proposal`
- **THEN** the task is untagged for the stage group

#### Scenario: Near-miss code-review

- **WHEN** a task carries `Code Review` and the configuration declares no alias for it
- **THEN** the task is untagged for the stage group

#### Scenario: Near-miss external-review

- **WHEN** a task carries `External Review` and the configuration declares no alias for it
- **THEN** the task is untagged for the stage group

#### Scenario: Near-miss no-loop

- **WHEN** a task carries `No-Loop`
- **THEN** it is not excluded as no-loop

#### Scenario: Near-miss bug

- **WHEN** a Linear task carries `Bug` and not `bug`
- **THEN** it is not a bug task

#### Scenario: Near-miss by-autonomous

- **WHEN** a launched task carries `By-Autonomous` and not `by-autonomous`
- **THEN** it does not count as carrying the label, and the launch tries to add `by-autonomous`

### Requirement: Colour of each label

Each label SHALL have one colour, applied on trackers that support colour: `AFK` `#5e6ad2`, `HITL` `#eb5757`, `grill-me` `#f2994a`, `proposal` `#bb87fc`, `implement` `#26b5ce`, `verify` `#d6409f`, `code-review` `#a3e635`, `qa` `#0d9488`, `external-review` `#8b5e3c`, `wrap-up` `#64748b`, `ready-to-merge` `#15803d`, `work` `#2f80ed`, `personal` `#27ae60`, `taken` `#95a2b3`, `bug` `#d73a4a`. A tracker without label colours SHALL carry the name only.

#### Scenario: Tracker without colours

- **WHEN** the contract is applied to Beads
- **THEN** labels are matched by name and no colour is involved

#### Scenario: implement bootstrapped

- **WHEN** Linear lacks `implement` and the bootstrap runs
- **THEN** `implement` is created at workspace level with colour `#26b5ce` and reported as created

#### Scenario: verify bootstrapped

- **WHEN** Linear lacks `verify` and the bootstrap runs
- **THEN** `verify` is created at workspace level with colour `#d6409f` and reported as created

#### Scenario: code-review bootstrapped

- **WHEN** Linear lacks `code-review` and the bootstrap runs
- **THEN** `code-review` is created at workspace level with colour `#a3e635` and reported as created

#### Scenario: external-review bootstrapped

- **WHEN** Linear lacks `external-review` and the bootstrap runs
- **THEN** `external-review` is created at workspace level with colour `#8b5e3c` and reported as created

#### Scenario: Declared stage labels bootstrapped

- **WHEN** Linear lacks `qa`, `external-review`, `wrap-up` and `ready-to-merge` and the bootstrap runs
- **THEN** each is created at workspace level with its colour and reported as created

#### Scenario: bug bootstrapped

- **WHEN** Linear lacks `bug` and the bootstrap runs
- **THEN** `bug` is created at workspace level with colour `#d73a4a` and reported as created

### Requirement: Aliases are evidence, never removed

The configuration MAY declare, per source, alias labels that count as evidence for one contract label (for example Beads `nazaries` for `work`, `human` for `HITL`). An alias SHALL NOT count as the contract label being present. The system SHALL NOT remove, rename or replace an alias or any other label outside the contract. On a task, apart from a transition, the removal of `taken` and the removal of `triage-me` by label triage, it only adds contract labels.

#### Scenario: Alias present

- **WHEN** a Beads task carries `nazaries` and no scope label
- **THEN** it is untagged for the scope group, with `nazaries` recorded as evidence for `work`

#### Scenario: Alias kept by a transition

- **WHEN** a transition moves a Beads task carrying `nazaries`, `work` and `grill-me` to `proposal`
- **THEN** the task still carries `nazaries` and `work`

### Requirement: Structural rules

The configuration MAY declare that every task of a source has a given scope. A structural rule SHALL count as evidence for that scope for every task of that source.

#### Scenario: Whole source rule

- **WHEN** the configuration declares that every Linear task is `personal`
- **THEN** every Linear task without a scope label carries evidence for `personal`

### Requirement: User configuration file

The per-user parts of the contract SHALL live in one JSON file outside the plugin, at `~/.config/autonomous/config.json` unless the environment variable `AUTONOMOUS_CONFIG` names another path. It SHALL be identified by `schema: "autonomous.config.v1"` and SHALL carry no credentials. The plugin SHALL ship the format, the defaults and an example, and the error for a missing file SHALL point to the example.

#### Scenario: Missing file

- **WHEN** no configuration file exists at the resolved path
- **THEN** any behaviour that needs the contract reports it as not evaluable, naming the path and the example

### Requirement: Contents of the configuration file

The configuration file SHALL hold: per source, whether it is enabled, its aliases and structural rules, the Beads directory and the GitHub repository list, and, optionally, the state mappings of the Linear teams and of the Beads directory; the judgement settings — model, effort, confidence threshold, tasks judged per run, tasks per batch; the selection settings — model and effort; and the optional session, workspace, naming, runner, review, merge, obsolescence, hosts and advice settings.

#### Scenario: Settings read from the file

- **WHEN** the file sets the GitHub repository list and the judgement confidence threshold
- **THEN** both values are taken from the file

### Requirement: Strict validation of the configuration file

The configuration file SHALL be validated strictly: a missing file, a missing required field, a mistyped field or an unknown field is an error naming the path, never a corrected value; an optional block or key that is absent takes its shipped default, and the run reports it.

#### Scenario: Unknown field

- **WHEN** the file contains a field the schema does not define
- **THEN** it is rejected with the field's path

#### Scenario: Missing sessions settings

- **WHEN** the file has no `sessions` block
- **THEN** it is accepted and the `sessions` keys take the shipped defaults

#### Scenario: Missing selection settings

- **WHEN** the file has no `selection` block
- **THEN** it is rejected with the path `selection`

### Requirement: Optional configuration blocks with shipped defaults

The configuration file MAY omit the `sessions`, `workspace`, `naming`, `runner`, `review`, `merge`, `obsolescence`, `hosts` and `advice` blocks or any key inside them. The plugin SHALL ship a defaults file for those blocks, and a key absent from the user's file SHALL take the shipped value, key by key. A key present in the user's file SHALL still be validated strictly, and an unknown key is still an error. Every run SHALL report the keys that took a shipped default.

#### Scenario: Block omitted

- **WHEN** the file has no `sessions` block
- **THEN** every `sessions` key takes the shipped default and the report lists them

#### Scenario: One key set

- **WHEN** the file sets `sessions.tool` only
- **THEN** that value is used and the other `sessions` keys take the shipped defaults

#### Scenario: Mistyped optional key

- **WHEN** the file sets `naming.effort` to `"fast"`
- **THEN** the configuration is rejected with the path `naming.effort`

#### Scenario: Runner block omitted

- **WHEN** the file has no `runner` block
- **THEN** every `runner` key takes the shipped default and the report lists them

#### Scenario: Review block omitted

- **WHEN** the file has no `review` block
- **THEN** every `review` key takes the shipped default and the report lists them

#### Scenario: Merge block omitted

- **WHEN** the file has no `merge` block
- **THEN** every `merge` key takes the shipped default and the report lists them

#### Scenario: Obsolescence block omitted

- **WHEN** the file has no `obsolescence` block
- **THEN** `obsolescence.fullJudgementAfterDays` takes the shipped default of 30 and the report lists it

#### Scenario: Advice block omitted

- **WHEN** the file has no `advice` block
- **THEN** the advice is on, judged with `sonnet` at `medium`, every stage takes its shipped default pair unpinned, and the report lists the keys

#### Scenario: One stage pinned

- **WHEN** the file sets `advice.stages.implement.pin` to true and nothing else in `advice`
- **THEN** `implement` is pinned to its shipped default pair, and every other `advice` key takes its shipped default

#### Scenario: Advice for an unknown stage

- **WHEN** the file sets `advice.stages.test`
- **THEN** the configuration is rejected with the path `advice.stages.test`

#### Scenario: Hosts block omitted

- **WHEN** the file has no `hosts` block
- **THEN** `hosts` takes the shipped default `[]` and the report lists it

### Requirement: Session, workspace and naming settings

The configuration SHALL hold, under `sessions`: `manager` (`rex` or `aoe`), `tool` (`claude` or `codex`), `profile` (AoE's profile, or null for its default) and `binary` (the agent binary or wrapper to run, or null for the tool's own); under `workspace`: `root`, the directory whose git repositories are the launch targets; under `naming`: `model` and `effort` for the session name inference. The shipped defaults SHALL be `rex`, `claude`, null, null, `~/WebstormProjects`, `haiku` and `low`.

#### Scenario: Shipped defaults

- **WHEN** the file carries none of the three blocks
- **THEN** sessions run `claude` in Rex, repositories are looked up under `~/WebstormProjects`, and names are inferred with `haiku` at effort `low`

#### Scenario: Keeping Agent of Empires

- **WHEN** the file sets `sessions.manager` to `aoe` and nothing else under `sessions`
- **THEN** sessions run `claude` in Agent of Empires on its default profile

#### Scenario: Profile with Rex

- **WHEN** the file sets `sessions.profile` to `work` and the session manager is Rex
- **THEN** the configuration is accepted and no Rex command carries the profile

### Requirement: Label bootstrap

On request, the system SHALL make every contract label exist on every enabled source with the contract's colour. It lists the source's labels, creates each missing contract label with its colour where the tracker supports colour, and recolours each existing contract label whose colour differs, reporting it as recoloured. It SHALL never touch a label outside the contract, rename a label or delete one.

#### Scenario: Label present with another colour

- **WHEN** GitHub repository `dotfiles` has `AFK` in colour `#000000`
- **THEN** its colour is changed to `#5e6ad2` and it is reported as recoloured

#### Scenario: Label outside the contract

- **WHEN** GitHub repository `dotfiles` has a label `enhancement` in any colour
- **THEN** the bootstrap leaves it untouched and does not report it

### Requirement: Bootstrap on each tracker

On Linear, the bootstrap SHALL create labels at workspace level, and a same-name label that already exists in a team SHALL count as present, so no workspace duplicate is created; a recolour applies to the label in each scope where it exists. On GitHub, it SHALL work per configured repository. On Beads, labels exist by use and it SHALL create or recolour nothing.

#### Scenario: Label missing on Linear

- **WHEN** Linear lacks `proposal` and the bootstrap runs
- **THEN** `proposal` is created at workspace level with colour `#bb87fc` and reported as created

#### Scenario: Label present in a Linear team

- **WHEN** Linear has `AFK` only in team `DOT`, with the contract's colour, and the bootstrap runs
- **THEN** no workspace `AFK` is created and `AFK` is reported as present in team `DOT`

#### Scenario: Team label with another colour

- **WHEN** Linear has `HITL` only in team `DOT`, in colour `#000000`
- **THEN** that team label is recoloured to `#eb5757` and no workspace `HITL` is created

#### Scenario: Beads

- **WHEN** the bootstrap processes Beads
- **THEN** it reports that Beads needs no label creation

### Requirement: Bootstrap report

The bootstrap SHALL report, per source, the labels created, recoloured, already present and any that could not be created or recoloured. A source whose CLI is missing, not authenticated or failing SHALL be reported as not evaluable with the command that failed, and the other sources SHALL still be processed.

#### Scenario: Recolour fails

- **WHEN** recolouring a Linear label fails
- **THEN** the label is reported as failed with the command that failed, and the other labels are still processed

#### Scenario: Unauthenticated CLI

- **WHEN** `linear` reports that no credentials are configured
- **THEN** Linear is reported as not evaluable, naming `linear auth login`, and GitHub and Beads are still processed

### Requirement: The taken label

The contract SHALL include a `taken` label that belongs to no group. It is never required, never missing and never in conflict, and label triage SHALL neither derive it nor ask about it. It SHALL mean that an agent or a person is advancing the task now and that it is not selected until the label is removed. It is the only evidence that a task is taken; a tracker status is not.

#### Scenario: Task without taken

- **WHEN** a task carries `work`, `AFK` and `proposal` and no `taken`
- **THEN** it is complete for every group and nothing reports `taken` as missing

### Requirement: The runner sets and clears taken

The runner SHALL add `taken` when it launches a managed session for the task and SHALL remove it only when the attempt is finalised and its session is gone, or when no session was created; a retained attempt keeps it. Removing `taken` this way is the second exception to the rule that the loop never removes a label.

#### Scenario: Taken added at launch

- **WHEN** the runner launches a managed session for a task
- **THEN** the task carries `taken` before the session exists

#### Scenario: Taken kept while retained

- **WHEN** an attempt is retained after its session exited without completing
- **THEN** the task still carries `taken` until the attempt is discarded

#### Scenario: Taken removed at finalisation

- **WHEN** an attempt is finalised and its session removed
- **THEN** `taken` is removed from the task and nothing else is removed

### Requirement: Taken has no aliases and is bootstrapped

The configuration SHALL NOT declare aliases for `taken`. The label bootstrap SHALL create `taken` like every other contract label.

#### Scenario: Alias for taken

- **WHEN** the configuration declares a Beads alias for `taken`
- **THEN** the configuration is rejected with the alias's path

#### Scenario: Bootstrap on GitHub

- **WHEN** a configured GitHub repository lacks `taken` and the bootstrap runs
- **THEN** `taken` is created with colour `#95a2b3` and reported as created

### Requirement: A transition replaces the stage

A transition SHALL move a task out of its stage. It adds the next stage, if any, and, when the stage decided it, the answered autonomy; then it removes the stage it leaves and, when an autonomy was answered, every other autonomy label; and it reads the task back. Labels SHALL be added before any is removed. It is the first exception to the rule that the loop never removes a label, and it removes nothing else.

#### Scenario: Grill ends with AFK

- **WHEN** a transition is applied with the answer `AFK` to a task carrying `work` and `grill-me`
- **THEN** the task carries `work`, `AFK` and `proposal`

#### Scenario: Autonomy replaced

- **WHEN** a transition is applied with the answer `AFK` to a task carrying `work`, `HITL` and `grill-me`
- **THEN** the task carries `work`, `AFK` and `proposal`, and `HITL` was removed

#### Scenario: Autonomy conflict resolved

- **WHEN** a transition is applied with the answer `HITL` to a task carrying `personal`, `AFK`, `HITL` and `grill-me`
- **THEN** the task carries `personal`, `HITL` and `proposal`

#### Scenario: Write cut short

- **WHEN** adding `proposal` fails after `AFK` was added to a task carrying `work` and `grill-me`
- **THEN** nothing is removed and the task still carries `grill-me`

### Requirement: The nine forward transitions

There SHALL be nine forward transitions: `grill-me` to `proposal`, on a human's answer that sets the autonomy; `proposal` to `implement`; `implement` to `verify`; `verify` to `code-review`; `code-review` to `qa`; `qa` to `external-review`; `external-review` to `wrap-up`; `wrap-up` to `ready-to-merge`; and out of `ready-to-merge`, the merge. The last eight SHALL change no autonomy. The merge SHALL add no label: it removes `ready-to-merge`, only once the task's pull request reads as merged.

#### Scenario: Proposal ready

- **WHEN** the transition out of `proposal` is applied to a task carrying `personal`, `HITL` and `proposal`
- **THEN** the task carries `personal`, `HITL` and `implement`, and `proposal` was removed

#### Scenario: Implementation done

- **WHEN** the transition out of `implement` is applied to a task carrying `personal`, `HITL` and `implement`
- **THEN** the task carries `personal`, `HITL` and `verify`, and `implement` was removed

#### Scenario: Verification done

- **WHEN** the transition out of `verify` is applied to a task carrying `personal`, `HITL` and `verify`
- **THEN** the task carries `personal`, `HITL` and `code-review`, and `verify` was removed

#### Scenario: Code review done

- **WHEN** the transition out of `code-review` is applied to a task carrying `personal`, `HITL` and `code-review`
- **THEN** the task carries `personal`, `HITL` and `qa`, and `code-review` was removed

#### Scenario: External review done

- **WHEN** the transition out of `external-review` is applied to a task carrying `personal`, `HITL` and `external-review`
- **THEN** the task carries `personal`, `HITL` and `wrap-up`, and `external-review` was removed

#### Scenario: Merged

- **WHEN** the transition out of `ready-to-merge` is applied to a task carrying `personal`, `AFK` and `ready-to-merge` and its pull request reads as merged
- **THEN** the task carries `personal` and `AFK`, no stage label was added, and `ready-to-merge` was removed

#### Scenario: Merge refused

- **WHEN** the merge of the pull request fails
- **THEN** the task still carries `ready-to-merge`

#### Scenario: QA done

- **WHEN** the transition out of `qa` is applied to a task carrying `personal`, `HITL` and `qa`
- **THEN** the task carries `personal`, `HITL` and `external-review`, and `qa` was removed

#### Scenario: Wrap-up done

- **WHEN** the transition out of `wrap-up` is applied to a task carrying `personal`, `HITL` and `wrap-up`
- **THEN** the task carries `personal`, `HITL` and `ready-to-merge`, and `wrap-up` was removed

### Requirement: The autonomy decides whether leaving proposal needs an answer

The transition from `proposal` to `implement` SHALL be applied without a human's answer for a task carrying `AFK`, and only on a human's approval for a task carrying `HITL`. A task in `proposal` whose autonomy is missing or in conflict SHALL NOT be transitioned.

#### Scenario: AFK task

- **WHEN** the transition out of `proposal` is requested for a task carrying `work`, `AFK` and `proposal`
- **THEN** it is applied with no question, and the task carries `work`, `AFK` and `implement`

#### Scenario: HITL task not approved

- **WHEN** the human answers "Later" for a task carrying `HITL` and `proposal`
- **THEN** the task keeps `proposal` and nothing is written

#### Scenario: Autonomy missing

- **WHEN** the transition out of `proposal` is requested for a task carrying `personal` and `proposal` only
- **THEN** nothing is written and the reason names the missing autonomy

### Requirement: Runner settings

The configuration SHALL hold, under `runner`: `grills`, the limit of grill slots; `parallel`, the limit of work slots; `merges`, the limit of merge slots; and `intervalMinutes`, the time between two iterations of the loop. `grills`, `parallel` and `merges` SHALL be integers of 0 or more and `intervalMinutes` an integer of 1 or more. The shipped defaults SHALL be 1, 3, 2 and 10.

#### Scenario: Shipped defaults

- **WHEN** the file carries no `runner` block
- **THEN** the limits are 1 grill slot, 3 work slots and 2 merge slots, and the interval is 10 minutes

#### Scenario: Negative limit

- **WHEN** the file sets `runner.parallel` to `-1`
- **THEN** the configuration is rejected with the path `runner.parallel`

#### Scenario: Fractional interval

- **WHEN** the file sets `runner.intervalMinutes` to `2.5`
- **THEN** the configuration is rejected with the path `runner.intervalMinutes`

#### Scenario: Negative merge limit

- **WHEN** the file sets `runner.merges` to `-1`
- **THEN** the configuration is rejected with the path `runner.merges`

### Requirement: The triage label

The contract SHALL include a `triage-me` label that belongs to no group. It is never required, never missing and never in conflict. It SHALL mean that the task's scope or autonomy could not be decided without the human, and that the task is neither judged again nor selected until the label is removed. The label names no group: the group in doubt SHALL be the scope or autonomy group that has no label on the task.

#### Scenario: Task without the label

- **WHEN** a task carries `work`, `AFK` and `proposal` and no `triage-me`
- **THEN** it is complete for every group and nothing reports `triage-me` as missing

#### Scenario: Group in doubt

- **WHEN** a task carries `personal` and `triage-me` and no autonomy or stage label
- **THEN** its group in doubt is autonomy

### Requirement: Who sets the triage label

Only `label-triage` and the answers to its questions SHALL add or remove `triage-me` on behalf of the runner. A person MAY add or remove it in the tracker, and the runner SHALL treat the label the same whoever set it.

#### Scenario: Label set by a person

- **WHEN** a person adds `triage-me` in the tracker to a task that lacks a scope label
- **THEN** the task is treated as marked, as if a run had added the label

### Requirement: The triage label has no aliases and is bootstrapped

The configuration SHALL NOT declare aliases for `triage-me`. The label bootstrap SHALL create `triage-me` like every other contract label, with colour `#f2c94c`.

#### Scenario: Alias for the triage label

- **WHEN** the configuration declares a Beads alias for `triage-me`
- **THEN** the configuration is rejected with the alias's path

#### Scenario: Bootstrap on Linear

- **WHEN** Linear lacks `triage-me` and the bootstrap runs
- **THEN** `triage-me` is created at workspace level with colour `#f2c94c` and reported as created

### Requirement: The autonomy decides whether leaving implement needs an answer

The transition from `implement` to `verify` SHALL be applied without a human's answer for a task carrying `AFK`, and only on a human's approval for a task carrying `HITL`. A task in `implement` whose autonomy is missing or in conflict SHALL NOT be transitioned.

#### Scenario: AFK task

- **WHEN** the transition out of `implement` is requested for a task carrying `work`, `AFK` and `implement`, and its work is finished
- **THEN** it is applied with no question, and the task carries `work`, `AFK` and `verify`

#### Scenario: HITL task not approved

- **WHEN** the human answers "Later" for a task carrying `HITL` and `implement`
- **THEN** the task keeps `implement` and nothing is written

#### Scenario: Autonomy missing

- **WHEN** the transition out of `implement` is requested for a task carrying `personal` and `implement` only
- **THEN** nothing is written and the reason names the missing autonomy

### Requirement: The autonomy decides whether leaving verify needs an answer

The transition from `verify` to `code-review` SHALL be applied without a human's answer for a task carrying `AFK`, and only on a human's approval for a task carrying `HITL`. A task in `verify` whose autonomy is missing or in conflict SHALL NOT be transitioned.

#### Scenario: AFK task

- **WHEN** the transition out of `verify` is requested for a task carrying `work`, `AFK` and `verify`, and its work is finished
- **THEN** it is applied with no question, and the task carries `work`, `AFK` and `code-review`

#### Scenario: HITL task not approved

- **WHEN** the human answers "Later" for a task carrying `HITL` and `verify`
- **THEN** the task keeps `verify` and nothing is written

#### Scenario: Autonomy missing

- **WHEN** the transition out of `verify` is requested for a task carrying `personal` and `verify` only
- **THEN** nothing is written and the reason names the missing autonomy

### Requirement: The autonomy decides whether leaving code-review needs an answer

The transition from `code-review` to `qa` SHALL be applied without a human's answer for a task carrying `AFK`, and only on a human's approval for a task carrying `HITL`. A task in `code-review` whose autonomy is missing or in conflict SHALL NOT be transitioned.

#### Scenario: AFK task

- **WHEN** the transition out of `code-review` is requested for a task carrying `work`, `AFK` and `code-review`, its work is finished and its findings are published
- **THEN** it is applied with no question, and the task carries `work`, `AFK` and `qa`

#### Scenario: HITL task not approved

- **WHEN** the human answers "Later" for a task carrying `HITL` and `code-review`
- **THEN** the task keeps `code-review` and nothing is written

#### Scenario: Autonomy missing

- **WHEN** the transition out of `code-review` is requested for a task carrying `personal` and `code-review` only
- **THEN** nothing is written and the reason names the missing autonomy

### Requirement: The autonomy decides whether leaving external-review needs an answer

The transition from `external-review` to `wrap-up` SHALL be applied without a human's answer for a task carrying `AFK`, and only on a human's approval for a task carrying `HITL`. A task in `external-review` whose autonomy is missing or in conflict SHALL NOT be transitioned.

#### Scenario: AFK task

- **WHEN** the transition out of `external-review` is requested for a task carrying `work`, `AFK` and `external-review`, its work is finished and its findings are published
- **THEN** it is applied with no question, and the task carries `work`, `AFK` and `wrap-up`

#### Scenario: HITL task not approved

- **WHEN** the human answers "Later" for a task carrying `HITL` and `external-review`
- **THEN** the task keeps `external-review` and nothing is written

#### Scenario: Autonomy missing

- **WHEN** the transition out of `external-review` is requested for a task carrying `personal` and `external-review` only
- **THEN** nothing is written and the reason names the missing autonomy

### Requirement: Leaving ready-to-merge always needs an answer

The transition out of `ready-to-merge` SHALL be applied only on a human's answer to the merge question, whatever the task's autonomy. It SHALL NOT be applied without an answer for a task carrying `AFK`.

#### Scenario: AFK task

- **WHEN** the transition out of `ready-to-merge` is requested for a task carrying `work`, `AFK` and `ready-to-merge`
- **THEN** nothing is merged and the merge question is handed off

#### Scenario: HITL task not merged

- **WHEN** the human answers `Later` for a task carrying `HITL` and `ready-to-merge`
- **THEN** the task keeps `ready-to-merge` and nothing is merged

### Requirement: The autonomy decides whether leaving qa needs an answer

The transition from `qa` to `external-review` SHALL be applied without a human's answer for a task carrying `AFK`, and only on a human's approval for a task carrying `HITL`. A task in `qa` whose autonomy is missing or in conflict SHALL NOT be transitioned.

#### Scenario: AFK task

- **WHEN** the transition out of `qa` is requested for a task carrying `work`, `AFK` and `qa`, its work is finished, its findings are published and its QA comment is published
- **THEN** it is applied with no question, and the task carries `work`, `AFK` and `external-review`

#### Scenario: HITL task not approved

- **WHEN** the human answers "Later" for a task carrying `HITL` and `qa`
- **THEN** the task keeps `qa` and nothing is written

#### Scenario: Autonomy missing

- **WHEN** the transition out of `qa` is requested for a task carrying `personal` and `qa` only
- **THEN** nothing is written and the reason names the missing autonomy

#### Scenario: Autonomy in conflict

- **WHEN** the transition out of `qa` is requested for a task carrying `personal`, `AFK`, `HITL` and `qa`
- **THEN** nothing is written and the reason names the autonomy conflict

### Requirement: The no-loop label

The contract SHALL include a `no-loop` label that belongs to no group. It is never required, never missing and never in conflict, and label triage SHALL neither derive it nor ask about it. It SHALL mean that a person has chosen that only a named launch, one that gives the task by name, starts the task's stages, and that selection never chooses the task while it carries the label.

#### Scenario: Task without no-loop

- **WHEN** a task carries `work`, `AFK` and `proposal` and no `no-loop`
- **THEN** it is complete for every group and nothing reports `no-loop` as missing

#### Scenario: Triage of a task that carries no-loop

- **WHEN** label triage judges a task that carries `personal` and `no-loop` and no autonomy or stage label
- **THEN** it judges the autonomy and stage groups as for any task, and neither proposes nor asks about `no-loop`

### Requirement: Who sets the no-loop label

Only a person SHALL add or remove `no-loop`. The runner SHALL NOT add or remove it, whether it launches a session, applies a transition, finalises an attempt, answers a question or closes a task.

#### Scenario: Transition of a task that carries no-loop

- **WHEN** a transition moves a task that carries `personal`, `HITL`, `implement` and `no-loop` to `verify`
- **THEN** the task still carries `no-loop`

#### Scenario: Launch by name

- **WHEN** the runner launches a managed session for a supplied task that carries `no-loop`, and the attempt is later finalised
- **THEN** the task carries `no-loop` throughout, and the runner never adds or removes it

### Requirement: The no-loop label has no aliases and is bootstrapped

The configuration SHALL NOT declare aliases for `no-loop`. The label bootstrap SHALL create `no-loop` like every other contract label, with colour `#374151`.

#### Scenario: Alias for no-loop

- **WHEN** the configuration declares a Beads alias for `no-loop`
- **THEN** the configuration is rejected with the alias's path

#### Scenario: Bootstrap of no-loop on Linear

- **WHEN** Linear lacks `no-loop` and the bootstrap runs
- **THEN** `no-loop` is created at workspace level with colour `#374151` and reported as created

#### Scenario: Bootstrap of no-loop on GitHub

- **WHEN** a configured GitHub repository lacks `no-loop` and the bootstrap runs
- **THEN** `no-loop` is created with colour `#374151` and reported as created

### Requirement: The autonomy decides whether leaving wrap-up needs an answer

The transition from `wrap-up` to `ready-to-merge` SHALL be applied without a human's answer for a task carrying `AFK`, and only on a human's approval for a task carrying `HITL`. A task in `wrap-up` whose autonomy is missing or in conflict SHALL NOT be transitioned.

#### Scenario: AFK task

- **WHEN** the transition out of `wrap-up` is requested for a task carrying `work`, `AFK` and `wrap-up`, its round is quiet and its change is archived
- **THEN** it is applied with no question, and the task carries `work`, `AFK` and `ready-to-merge`

#### Scenario: HITL task not approved

- **WHEN** the human answers "Later" for a task carrying `HITL` and `wrap-up`
- **THEN** the task keeps `wrap-up` and nothing is written

#### Scenario: Autonomy missing

- **WHEN** the transition out of `wrap-up` is requested for a task carrying `personal` and `wrap-up` only
- **THEN** nothing is written and the reason names the missing autonomy

#### Scenario: Autonomy in conflict

- **WHEN** the transition out of `wrap-up` is requested for a task carrying `personal`, `AFK`, `HITL` and `wrap-up`
- **THEN** nothing is written and the reason names the autonomy conflict

### Requirement: The return to the grill

Besides the transitions that move a task forward, there SHALL be one that moves it back: from `proposal` to `grill-me`, the return to the grill, which return mode applies. It SHALL change no autonomy and need no answer, whatever the autonomy. A task returned to `grill-me` SHALL keep its autonomy label for the grill to confirm.

#### Scenario: HITL task returned

- **WHEN** the return to the grill is applied to a task carrying `personal`, `HITL` and `proposal`
- **THEN** the task carries `personal`, `HITL` and `grill-me`, `proposal` was removed, and no question was asked

#### Scenario: AFK task returned

- **WHEN** the return to the grill is applied to a task carrying `work`, `AFK` and `proposal`
- **THEN** the task carries `work`, `AFK` and `grill-me`

### Requirement: The bug label

The contract SHALL include a `bug` label that belongs to no group. It is never required, never missing and never in conflict. It SHALL mean that the pull request, or on Linear the task, belongs to a bug task. A task that carries it SHALL keep every other contract label it carries.

#### Scenario: Bug task with its usual labels

- **WHEN** a Linear task carries `work`, `AFK`, `proposal` and `bug`
- **THEN** it is complete for every group and nothing reports `bug` as missing or in conflict

#### Scenario: Task without bug

- **WHEN** a task carries `personal`, `HITL` and `implement` and no `bug`
- **THEN** it is complete for every group and nothing reports `bug` as missing

### Requirement: Each tracker marks a bug task by its own means

A task SHALL be a bug task when its tracker marks it as one: on Beads its type is `bug`, on GitHub its issue type is `Bug`, and on Linear it carries the label `bug`, matched exactly. No other label or field SHALL make a task a bug task.

#### Scenario: Beads task typed bug

- **WHEN** a Beads task has type `bug` and carries no `bug` label
- **THEN** it is a bug task

#### Scenario: Beads task labelled bug

- **WHEN** a Beads task has type `task` and carries the label `bug`
- **THEN** it is not a bug task

#### Scenario: GitHub issue of type Bug

- **WHEN** a GitHub issue has issue type `Bug` and no `bug` label
- **THEN** it is a bug task

#### Scenario: GitHub issue labelled bug without a type

- **WHEN** a GitHub issue has no issue type and carries the label `bug`
- **THEN** it is not a bug task

#### Scenario: Linear issue labelled bug

- **WHEN** a Linear issue carries the label `bug`
- **THEN** it is a bug task

### Requirement: Triage and selection ignore whether a task is a bug

Label triage SHALL neither derive, propose nor ask about `bug`, and SHALL NOT use whether a task is a bug. Selection SHALL NOT choose, exclude or order a task by whether it is a bug, and stage sessions SHALL advance a bug task like any other.

#### Scenario: Triage of a Linear bug task

- **WHEN** label triage judges a Linear task that carries `personal` and `bug` and no autonomy or stage label
- **THEN** it judges the autonomy and stage groups as for any task, and neither proposes nor asks about `bug`

#### Scenario: Selection of a Beads bug task

- **WHEN** two Beads tasks in `proposal` differ only in that one has type `bug`
- **THEN** selection judges and orders them as it would two tasks of the same type

### Requirement: Who sets the bug label

The runner SHALL add and remove `bug` only on pull requests, where it follows whether the task is a bug task. It SHALL NOT add or remove `bug` on a task, nor change a task's type, whether it launches a session, applies a transition, finalises an attempt, answers a question or closes a task.

#### Scenario: Transition of a Linear bug task

- **WHEN** a transition moves a Linear task that carries `work`, `HITL`, `implement` and `bug` to `verify`
- **THEN** the task still carries `bug`

#### Scenario: Pull request of a task that is no longer a bug

- **WHEN** a Linear task whose `bug` a person removed is launched, and its open pull request carries `bug`
- **THEN** `bug` is removed from the pull request, and the runner writes no `bug` to the task

### Requirement: The bug label has no aliases and is bootstrapped

The configuration SHALL NOT declare aliases for `bug`. The label bootstrap SHALL create or recolour `bug` on Linear at workspace level and on each configured GitHub repository, with colour `#d73a4a`, and SHALL do nothing for it on Beads. It SHALL NOT read, create or change GitHub issue types.

#### Scenario: Alias for bug

- **WHEN** the configuration declares a Linear alias for `bug`
- **THEN** the configuration is rejected with the alias's path

#### Scenario: Bootstrap of bug on GitHub

- **WHEN** a configured GitHub repository has `bug` in colour `#ee0701`
- **THEN** `bug` is recoloured to `#d73a4a` and reported as recoloured

#### Scenario: Bootstrap on Beads

- **WHEN** the bootstrap processes Beads
- **THEN** it reports that Beads needs no label creation, and no Beads task's type or labels change

### Requirement: The bootstrap never duplicates a case variant

When a contract label is missing but a label whose name differs from it only in case exists where the bootstrap would look for it, the bootstrap SHALL create nothing for that label and SHALL report it as failed, naming the variant for a person to rename. It SHALL leave the variant untouched.

#### Scenario: Case variant on Linear

- **WHEN** Linear has a workspace label `Bug` and no `bug`, and the bootstrap runs
- **THEN** no `bug` is created, `Bug` is left untouched, and `bug` is reported as failed with a note naming `Bug` to rename by hand

#### Scenario: Case variant renamed

- **WHEN** a person has renamed Linear's `Bug` to `bug`, in colour `#eb5757`, and the bootstrap runs
- **THEN** `bug` is recoloured to `#d73a4a` and reported as recoloured

### Requirement: Hosts setting

The configuration MAY hold `hosts`, a list of objects, each with exactly one key, `label`: a non-empty Rex host label. Its shipped default SHALL be `[]`. A label SHALL appear at most once, compared without regard to case, as Rex compares host labels. A `hosts` list in the user's file replaces the shipped one whole.

#### Scenario: Two hosts

- **WHEN** the file sets `"hosts": [{ "label": "studio" }, { "label": "laptop" }]`
- **THEN** the configuration is accepted, with the two hosts in that order

### Requirement: Invalid hosts setting

Any other key in a `hosts` entry, an entry that is not an object, a missing, empty or non-string `label`, or a repeated label SHALL reject the configuration with the path of the offending value.

#### Scenario: Unknown key in an entry

- **WHEN** the file sets `"hosts": [{ "label": "studio", "enabled": true }]`
- **THEN** the configuration is rejected with the path `hosts[0].enabled`

#### Scenario: Repeated label

- **WHEN** the file sets `"hosts": [{ "label": "studio" }, { "label": "Studio" }]`
- **THEN** the configuration is rejected with the path `hosts[1].label`

#### Scenario: Empty label

- **WHEN** the file sets `"hosts": [{ "label": "" }]`
- **THEN** the configuration is rejected with the path `hosts[0].label`
