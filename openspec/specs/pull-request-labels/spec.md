# pull-request-labels Specification

## Purpose

Lets a person read and filter pull requests by what their tasks are and where they stand, by keeping a few labels of each task on its pull request. The labels are for people only: nothing in the loop depends on them.

## Requirements

### Requirement: The pull request labels

The pull request labels of a task SHALL be its autonomy label, its stage label, `by-autonomous` and, for a bug task, `bug`. Bringing a pull request in line SHALL add those it lacks and remove every other autonomy label, every other stage label, and `bug` when the task is not a bug task. It SHALL NOT add or remove any other label.

#### Scenario: Task that is not a bug

- **WHEN** the pull request of a task that carries `personal`, `AFK`, `implement`, `taken` and `by-autonomous` is brought in line
- **THEN** it carries `AFK`, `implement` and `by-autonomous`, and none of `personal`, `taken` and `bug`

#### Scenario: Changed by hand on the pull request

- **WHEN** a person replaced `AFK` with `HITL` and removed `implement` on the pull request of a task that carries `AFK` and `implement`, and it is brought in line
- **THEN** the pull request carries `AFK` and `implement`, and not `HITL`

#### Scenario: Labels of others

- **WHEN** a pull request that carries `dependencies` and `work`, both added by hand, is brought in line
- **THEN** it still carries both

#### Scenario: Already in line

- **WHEN** a pull request already carries exactly its task's pull request labels
- **THEN** nothing is written to it or to its repository

### Requirement: Bug follows the task on the pull request

Whether a pull request shows `bug` SHALL follow whether its task is a bug task at that moment, by the task's own tracker mark, in both directions.

#### Scenario: Task becomes a bug task

- **WHEN** a Beads task's type changes from `task` to `bug` and its pull request is next brought in line
- **THEN** the pull request carries `bug`

#### Scenario: Task stops being a bug task

- **WHEN** a person removes `bug` from a Linear task whose pull request carries `bug`, and the pull request is next brought in line
- **THEN** the pull request no longer carries `bug`

#### Scenario: GitHub issue of type Bug at a stage change

- **WHEN** a transition moves a GitHub issue of type `Bug` to its next stage
- **THEN** its pull request carries `bug`

### Requirement: Labels of a task without a single value

The pull request SHALL show an autonomy or stage label only when the task has exactly one of that group. With none or several, the pull request SHALL show none of the group. A task without an autonomy label that carries configured aliases of exactly one autonomy label SHALL show that label, never the alias.

#### Scenario: Alias of a tracker

- **WHEN** a Beads task carries `human`, a configured alias of `HITL`, and no autonomy label
- **THEN** its pull request carries `HITL` and not `human`

#### Scenario: Autonomy in conflict

- **WHEN** a task carries both `AFK` and `HITL`
- **THEN** its pull request carries neither

#### Scenario: Autonomy not decided

- **WHEN** a task carries `personal` and `grill-me`, and no autonomy label or alias
- **THEN** its pull request carries `grill-me` and `by-autonomous`, and no autonomy label

### Requirement: Pull-request mode sets the pull request labels

Once pull-request mode has opened or reused a pull request, it SHALL bring it in line with the task as its tracker holds it then.

#### Scenario: Opened

- **WHEN** pull-request mode opens the pull request of a Beads task of type `bug` that carries `work`, `HITL` and `proposal`
- **THEN** the draft pull request carries `HITL`, `proposal`, `by-autonomous` and `bug`, and not `work`

#### Scenario: Reused

- **WHEN** pull-request mode reuses the pull request of the same task, opened earlier with no label
- **THEN** it ends with the same labels as an opened one

#### Scenario: Opened after the transition out of the grill

- **WHEN** a grill's transition moved the task to `proposal` with `AFK`, and pull-request mode then opens the pull request
- **THEN** the pull request carries `AFK` and `proposal`, and not `grill-me`

### Requirement: A stage change updates the pull request labels

After a transition or a return to the grill is applied and read back, whether an agent or a person's answer caused it, the run SHALL bring the task's open pull request in line with the task's labels as they then are. A transition or return that was not applied SHALL change nothing on the pull request.

#### Scenario: AFK transition

- **WHEN** transition mode moves an `AFK` task from `implement` to `verify`
- **THEN** its pull request carries `verify` and no other stage label

#### Scenario: Approved transition

- **WHEN** the answer `verify` is applied to a `HITL` task in `implement`
- **THEN** its pull request carries `verify` and no other stage label

#### Scenario: Return to the grill

- **WHEN** return mode moves an `AFK` task from `proposal` back to `grill-me`
- **THEN** its pull request carries `AFK` and `grill-me`, and not `proposal`

#### Scenario: Autonomy changed by a second grill

- **WHEN** the answer `HITL` moves a returned task that carried `AFK` from `grill-me` to `proposal`
- **THEN** its pull request carries `HITL` and `proposal`, and neither `AFK` nor `grill-me`

#### Scenario: Transition not applied

- **WHEN** a transition is refused or fails
- **THEN** the pull request's labels are unchanged

### Requirement: A launch corrects the pull request labels

Once the session has started, `launch` SHALL bring the task's open pull request in line with the task as the launch read it, at every stage and for a selected and a supplied task alike. A dry run SHALL NOT. An attempt that `reconcile` adopts, starts or finalises after its launch was cut short SHALL leave the pull request to the task's next launch.

#### Scenario: Stage changed by hand on the task

- **WHEN** a person moved a task from `verify` back to `implement` in its tracker, and the task is launched
- **THEN** its pull request carries `implement` and not `verify`

#### Scenario: Pull request from before the labels

- **WHEN** a task whose pull request was opened by an earlier version, with no label, is launched
- **THEN** the pull request carries the task's pull request labels

#### Scenario: Earlier failure

- **WHEN** the last stage change could not update the pull request, and the task is launched
- **THEN** the launch brings the pull request in line

#### Scenario: Launch on another host

- **WHEN** the loop launches the task on another host
- **THEN** that host brings the pull request in line, and a warning of it reaches the loop's report naming the host

#### Scenario: Dry run

- **WHEN** a run without `--apply` would launch the task
- **THEN** the pull request is neither read nor changed for its labels

### Requirement: A merged pull request keeps no stage label

After the plugin finishes a merged task, by the merge answer or because a person merged its pull request by hand, it SHALL bring the merged pull request in line with the task, with no stage label. An answer of `later` and a run without `--apply` SHALL change no label.

#### Scenario: Merged by the answer

- **WHEN** a merge answer is applied to a bug task that carries `AFK` and `ready-to-merge`
- **THEN** the merged pull request carries `AFK`, `by-autonomous` and `bug`, and no stage label

#### Scenario: Merged by hand

- **WHEN** a run with `--apply` finishes a task in `ready-to-merge` whose pull request a person merged
- **THEN** the merged pull request has no stage label and keeps its task's autonomy label and `by-autonomous`

#### Scenario: Later

- **WHEN** the answer to the merge question is `later`
- **THEN** the pull request still carries `ready-to-merge`

### Requirement: Task without an open pull request

When the lookup finds no open pull request for the task's branch, a transition, a return or a launch SHALL write no label and SHALL give no warning.

#### Scenario: Grill before its pull request

- **WHEN** the transition out of `grill-me` is applied and the branch has no pull request yet
- **THEN** no label is written to any pull request, no label is created, and the report has no warning about it

#### Scenario: First launch

- **WHEN** a task whose branch has no pull request is launched
- **THEN** the launch gives no warning about the pull request

#### Scenario: Closed pull request

- **WHEN** the only pull request of the branch was closed without a merge, and the task is launched
- **THEN** its labels are left as they are and the launch gives no warning about it

### Requirement: Labels are created on demand

When a pull request needs a label its repository lacks, the run SHALL create it there with the contract's colour and no description, and then add it. It SHALL create only labels that pull request needs, in any GitHub repository the loop works in, listed in the configuration or not. A label the repository has, in any letter case, SHALL be used as it is: never recoloured, renamed or created again.

#### Scenario: Missing label

- **WHEN** a pull request needs `verify` in a repository that lacks it
- **THEN** `verify` is created there with colour `#d6409f`, the pull request carries it, and no other label is created

#### Scenario: Repository outside the configuration

- **WHEN** the repository of a Linear task is not listed in the GitHub source of the configuration
- **THEN** its missing labels are created and its pull request is labelled like any other

#### Scenario: Another colour

- **WHEN** the repository has `bug` in colour `#ee0701` and the pull request of a bug task needs it
- **THEN** the pull request carries `bug`, and the label's colour stays `#ee0701`

#### Scenario: Another letter case

- **WHEN** the repository has `afk` and no `AFK`, and the pull request needs `AFK`
- **THEN** the pull request carries `afk`, no label is created, and the next update sees nothing to change for it

### Requirement: A label failure is only a warning

A failure to find the pull request, or to read, create, add or remove a label, SHALL be a warning in the report of that run, naming what failed. It SHALL NOT stop, delay with a retry or undo the launch, stage change, merge or opening of the pull request, nor change the outcome or exit code. The next launch or stage change of the task SHALL try again.

#### Scenario: Launch

- **WHEN** a session has started and the lookup of the pull request fails
- **THEN** the step is `advance`, its first reason names the launch, and a later one is the warning

#### Scenario: Transition

- **WHEN** a transition is applied and changing the pull request's labels fails
- **THEN** the task keeps its new stage, the report gives the warning, and the process exits with code 0

#### Scenario: Opening

- **WHEN** pull-request mode opens a pull request and its labels cannot be changed
- **THEN** the pull request is reported as opened with the warning among the reasons, and the mode exits with code 0

#### Scenario: Merge

- **WHEN** a pull request is merged by the answer or by hand, its task is finished, and removing `ready-to-merge` from the pull request fails
- **THEN** the task stays finished, the report gives the warning, and no later run tries the task again for it

#### Scenario: Task with no attempt here

- **WHEN** a transition is applied on a machine that holds no attempt record of the task
- **THEN** the report warns that the pull request could not be found, and the task's next launch brings it in line

### Requirement: One label that fails does not hold back the others

When a missing label cannot be created, or the repository's labels cannot be listed, the run SHALL still make the changes to the pull request that do not need it, the removal of labels that no longer hold included.

#### Scenario: Label that cannot be created

- **WHEN** a transition moves a task to `verify`, the repository lacks `verify` and creating it fails
- **THEN** the pull request no longer carries `implement`, keeps its other pull request labels, and the report warns that `verify` could not be created

### Requirement: Pull requests on a forge without labels

Where the forge of a task's pull request has no labels, as on Bitbucket, the run SHALL create, add and remove none, and its report SHALL say why the pull request has no labels.

#### Scenario: Bitbucket

- **WHEN** a transition is applied to a task whose repository is on Bitbucket and whose branch has an open pull request
- **THEN** no label is created, added or removed, the report says why, and the process exits with code 0

### Requirement: Nothing reads the labels of a pull request

No stage, triage, selection or merge rule SHALL read a label of a pull request. They SHALL be read only to bring them in line.

#### Scenario: Stage label changed on the pull request

- **WHEN** a person puts `ready-to-merge` on the pull request of a task that carries `implement`
- **THEN** the task's next stage is still `implement`, and nothing is merged or asked for it
