# Spec Delta

## MODIFIED Requirements

### Requirement: An attempt

An attempt SHALL be one launch of a managed session for one stage of one task, identified as `<source>:<task>:<stage>:<n>`, where `n` counts from 1 the attempts of that task and stage on record in the state directory of the machine that launches it. Two machines can therefore each hold an attempt of the same id.

#### Scenario: Second attempt of a stage

- **WHEN** Linear `DOT-109` was attempted once for `grill-me` and is launched again for it
- **THEN** the new attempt is `linear:DOT-109:grill-me:2`

#### Scenario: First attempt on another host

- **WHEN** the loop's machine holds an ended `linear:DOT-9:implement:1` whose session was never created, and `studio` launches its first `implement` attempt of the task
- **THEN** that attempt too is `linear:DOT-9:implement:1`

### Requirement: Session title and group

A managed session SHALL be titled `auto <emoji> <name> (<task id>)`, where the emoji is the stage's, and the name is at most four English words inferred by an LLM from the task's title and description. When the LLM's answer is invalid (more or fewer than one to four words, characters outside letters, digits, apostrophes and hyphens, or an answer that does not match the schema), the runner SHALL ask the LLM once more, with the same prompt plus the rejected answer and its error inside the fenced untrusted-data block, and SHALL ask no more than once. The name SHALL fall back to the task title's first words when the inference fails or times out, without a second call, or when the second answer is also invalid or its call fails. The group SHALL be the project's, as the attempt's session manager places it. A session that a loop on another machine launched SHALL carry `⌂` right after `auto`, and SHALL be grouped like any other session of the project. The report SHALL say which of three paths the name took: the LLM's first answer (`llm`), the LLM's second answer (`llm-retry`) or the fallback (`fallback`), in text and in JSON, in the dry run and with `--apply`, and the attempt record SHALL keep that value as the title's source. A record saved with `llm` or `fallback` SHALL still load.

#### Scenario: Name inferred

- **WHEN** the LLM returns a valid name for Linear `DOT-109` at stage `test`
- **THEN** the session is titled `auto 🧪 <name> (DOT-109)`, the report says the name was inferred and the source is `llm`

#### Scenario: Inference times out

- **WHEN** the LLM does not answer within its time limit
- **THEN** the session is titled with the fallback name, no second call is made, the launch proceeds and the report says the fallback was used

#### Scenario: Failed call is not retried

- **WHEN** the first `claude` call exits with an error
- **THEN** exactly one call was made, the session is titled with the fallback name and the source is `fallback`

#### Scenario: Invalid first answer, valid second

- **WHEN** the LLM first answers with five words and, asked again with that answer and its error, answers with three
- **THEN** exactly two calls were made, the session is titled with the second answer, the source is `llm-retry` and the report says the name came from the second try

#### Scenario: Retry prompt carries the rejection

- **WHEN** the first answer is invalid
- **THEN** the second call's prompt holds the rejected answer and its error inside the fenced block that the prompt marks as untrusted data

#### Scenario: Two invalid answers

- **WHEN** both answers are invalid
- **THEN** exactly two calls were made, the session is titled with the fallback name, the source is `fallback` and the reported error is the second answer's

#### Scenario: Session launched by a loop on another machine

- **WHEN** the loop of another machine asks this host to launch Linear `DOT-109` at stage `test`
- **THEN** the session is titled `auto ⌂ 🧪 <name> (DOT-109)`, in the project's group on this host

#### Scenario: Earlier record

- **WHEN** an attempt record saved with title source `llm` or `fallback` is read
- **THEN** it loads without error

### Requirement: The launch step

`/autonomous:run` SHALL run a `launch` step after `select`. It SHALL take the selected work unit and first check that the stage has an implementation, a repository is inferred, the stage's prerequisites hold for the task and that repository, the task read again from its tracker carries no `taken`, and no attempt of the task is open. When dispatch chose another host, that host SHALL check them instead, except that no attempt of the task is open, which both check. A failed precondition SHALL make the step `wait` with that reason. Without `--apply` the step SHALL report what it would launch and `advance`.

#### Scenario: Stage without implementation

- **WHEN** the selected unit's stage has no stage implementation registered
- **THEN** the step is `wait` with a reason naming the stage

#### Scenario: Prerequisite not met

- **WHEN** the selected unit's stage is registered and one of its prerequisites fails
- **THEN** the step is `wait` with the prerequisite's reason, and no record, label, prompt or session is written

#### Scenario: Prerequisite about the repository

- **WHEN** a stage's prerequisite needs something in the task's repository and the repository lacks it
- **THEN** the step is `wait` with a reason naming the repository and what it lacks, and nothing is written

#### Scenario: No repository inferred

- **WHEN** no repository is inferred for the task
- **THEN** the step is `wait` with that reason, and the stage's prerequisites are not checked

#### Scenario: Taken since selection

- **WHEN** the task read again carries `taken`
- **THEN** the step is `wait` and nothing is launched

#### Scenario: Dry run

- **WHEN** the run is invoked without `--apply` and every precondition holds
- **THEN** the step reports the task, stage, repository and branch it would use, writes nothing and is `advance`

#### Scenario: Task dispatched to another host

- **WHEN** dispatch chose `studio` and the task's repository is not on the loop's machine
- **THEN** the step does not wait for it, and `studio` checks the repository and the prerequisites before it launches

### Requirement: Which attempts reconcile takes

In an iteration of a task loop, `reconcile` SHALL take only the attempts of that task loop's task. A `status` request of another machine's loop SHALL take only the attempts of the launches it names. Every other run SHALL take every attempt except those of a task that a live task loop follows. The attempts that the loop dispatched to other hosts SHALL be followed by the loop's iterations, as "Dispatched attempts in reconcile" says, also when a live task loop follows their task, because a task loop asks no host. When the task loop's process no longer exists, its task's attempts SHALL be taken by the next run like any other.

#### Scenario: Attempt of a followed task

- **WHEN** an iteration of the loop runs while the task loop of `linear:DOT-120` is alive and `linear:DOT-120:proposal:1` has completed its stage
- **THEN** the loop's `reconcile` leaves that attempt alone, and the task loop's next iteration finalises it and tells it

#### Scenario: Dispatched attempt of a followed task

- **WHEN** an iteration of the loop runs while the task loop of `linear:DOT-9` is alive and `linear:DOT-9:proposal:1`, which the loop dispatched to `studio`, has completed its stage
- **THEN** the iteration asks `studio` for that attempt, and tells it as finalised on `studio`

#### Scenario: Task loop that died

- **WHEN** the task loop of `linear:DOT-120` died while `linear:DOT-120:proposal:1` was started, and that attempt has since completed
- **THEN** the loop's next iteration finalises it

#### Scenario: Status request on a host

- **WHEN** a loop's `status` request names one launch and the host also holds an open attempt of its own
- **THEN** only the attempt of that launch is reconciled, and the host's own attempt is left for its next run

#### Scenario: Run on a host with a dispatched attempt

- **WHEN** a person's run on the host finds a dispatched attempt that completed its stage
- **THEN** it finalises it like any other

### Requirement: Discard mode

With `--apply --discard <attempt-id>`, the run SHALL run no step and SHALL, in order: remove the attempt's session when it still exists, remove `taken` from the task, and mark the attempt `discarded`, keeping its directory. A pending cleanup of the attempt SHALL be cleared when it is discarded. An attempt that another host holds SHALL be discarded by that host, in the same order, as "Discarding a dispatched attempt" says. With `--release-workspace` it SHALL also release the workspace, keeping the branch.

#### Scenario: Discard a retained attempt

- **WHEN** the run is invoked with `--apply --discard linear:DOT-109:test:1` for a retained attempt
- **THEN** its session is removed, `taken` is removed from `DOT-109`, the attempt reads `discarded` and its worktree still exists

#### Scenario: Discard an attempt with a pending cleanup

- **WHEN** the run is invoked with `--apply --discard` for a `completed` attempt carrying a pending cleanup
- **THEN** the attempt reads `discarded`, its cleanup is cleared, and a later launch for the task is not blocked by it

#### Scenario: Session removal fails on discard

- **WHEN** removing the session fails
- **THEN** the attempt stays as it was, `taken` stays, and the run exits with code 3 naming the error

#### Scenario: Release the workspace

- **WHEN** `--discard … --release-workspace` is given
- **THEN** the worktree is removed after the session, and the branch is kept

#### Scenario: Attempt on another host

- **WHEN** the run is invoked on the loop's machine with `--apply --discard linear:DOT-9:implement:1` and that attempt is open on `studio`
- **THEN** `studio` removes its session and `taken` and marks it `discarded`

### Requirement: Discard by task id

`--discard` MAY name a task as `<source>:<task>` instead of an attempt. It SHALL resolve to the task's single attempt that still holds the task: one that is not `aborted`, not `discarded`, and not `completed` unless it carries a pending cleanup. An open dispatched attempt SHALL count as one of them, with its host. This is the rule that applies to a discard by attempt id. When there are none or several, nothing SHALL change and the run SHALL report the attempt ids found.

#### Scenario: Discard by task

- **WHEN** `--discard linear:DOT-109` names a task with exactly one attempt that still holds it
- **THEN** that attempt is discarded

#### Scenario: Completed attempt with a pending cleanup

- **WHEN** `--discard linear:DOT-109` names a task whose only attempt that still holds it is `completed` with a pending cleanup
- **THEN** that attempt is discarded

#### Scenario: Ambiguous task

- **WHEN** `--discard linear:DOT-109` names a task with two attempts that still hold it
- **THEN** nothing changes and the run reports both attempt ids

#### Scenario: One attempt here and one on another host

- **WHEN** `--discard linear:DOT-9` finds an attempt that still holds the task on the loop's machine and an open one on `studio`
- **THEN** nothing changes and the run reports both, each with its host

### Requirement: The run lock names its holder

The run lock SHALL say who holds it, beside its process id and start time: the loop, the task loop of a named task, a run started by hand, a discard or an update check. On a host, a `status` or `launch` request SHALL hold it as the loop of another machine, and a `discard` request as a discard. A lock that names no holder SHALL be as valid as one that does.

#### Scenario: Task loop

- **WHEN** an iteration of the task loop of `linear:DOT-120` holds the run lock
- **THEN** the lock names the task loop of `linear:DOT-120` as its holder

#### Scenario: Lock of an earlier version

- **WHEN** a run finds a lock with a live process id and a start time but no holder
- **THEN** it waits for that lock as for any other, and names its holder by its process id

#### Scenario: Launch asked by another machine

- **WHEN** a person starts a run by hand on `studio` while a launch that the loop of `laptop` asked for holds the run lock there
- **THEN** the lock names the loop of another machine as its holder, and the run waits for it as for any other

#### Scenario: Waiting line on the host

- **WHEN** an iteration of a task loop on `studio` has waited one minute for the lock that the same launch holds
- **THEN** its waiting line says `run lock held by the loop of another machine`
