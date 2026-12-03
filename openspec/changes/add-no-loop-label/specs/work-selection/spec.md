## ADDED Requirements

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
