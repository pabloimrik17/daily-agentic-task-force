# Spec Delta

## MODIFIED Requirements

### Requirement: Completion needs two proofs

An attempt's stage SHALL count as completed only when a valid result marker exists for that attempt and the stage's own check against the task's tracker holds. A marker is valid when it parses, names that attempt's id and reports outcome `completed`, or `round-ended` as an ended round defines, or `deferred` as a deferred merge defines. One that reports `blocked` is no proof. A marker that is missing, malformed, or names another attempt SHALL count as absent and be reported.

#### Scenario: Marker from another attempt

- **WHEN** the marker in attempt 2's directory names attempt 1
- **THEN** the marker counts as absent and attempt 2 is not completed

#### Scenario: Tracker changed by hand

- **WHEN** the stage's tracker check holds but no marker was written
- **THEN** the attempt is not completed

#### Scenario: Both proofs present

- **WHEN** the marker is valid and the stage's tracker check holds
- **THEN** the attempt is eligible for finalisation

#### Scenario: Round ended in a stage that has no rounds

- **WHEN** the marker of a `verify` attempt reports `round-ended`
- **THEN** the marker counts as absent and is reported

#### Scenario: Deferred in a stage that asks no merge

- **WHEN** the marker of a `verify` attempt reports `deferred`
- **THEN** the marker counts as absent and is reported

#### Scenario: Blocked marker while the tracker check holds

- **WHEN** the marker of `linear:DOT-121:qa:1` reports `blocked` and the stage's tracker check holds
- **THEN** the attempt is not completed

### Requirement: What the prompt file carries

The prompt file SHALL carry the attempt id, the task, the stage's instructions, and the absolute path and expected content of the result marker. When the stage's instructions have a path that ends blocked, it SHALL also carry the content of a marker that declares a block, and tell the agent to replace that marker when the stage completes after all, and to write a new one when it blocks again.

#### Scenario: Prompt file written

- **WHEN** the prompt file of an attempt is written
- **THEN** it holds the attempt id, the task, the stage's instructions, and the absolute path and expected content of the result marker

#### Scenario: Stage with a blocked path

- **WHEN** the prompt file of a `qa` attempt is written
- **THEN** it holds the content of a marker with the outcome `blocked` and the reason in one sentence, and says when to write it and when to replace it

#### Scenario: Stage with no blocked path

- **WHEN** the prompt file of a `grill-me` or `ready-to-merge` attempt is written
- **THEN** it names no `blocked` outcome

### Requirement: Supplied task

With `--task <source>:<id>`, the run SHALL skip `label-triage` and `select` and give that task to `launch` as the selected unit, with the task's next stage, or the stage named by `--stage`. `launch` SHALL apply every precondition as usual, except that a `retained` or blocked attempt of the task SHALL make it `wait` first, naming the attempt. `--stage` SHALL be accepted only together with `--task` and SHALL name a registered stage.

#### Scenario: Supplied task with the test stage

- **WHEN** the run is invoked with `--apply --task linear:DOT-109 --stage test`
- **THEN** `reconcile`, `quota-gate` and `launch` run, `label-triage` and `select` do not, and an attempt `linear:DOT-109:test:<n>` is launched

#### Scenario: Stage without task

- **WHEN** the run is invoked with `--stage test` and no `--task`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Supplied task excluded

- **WHEN** the supplied task carries no scope label
- **THEN** `launch` is `wait` with the exclusion reason

#### Scenario: Supplied task with a retained attempt

- **WHEN** the supplied task carries `taken` and its attempt `linear:DOT-109:implement:1` is `retained`
- **THEN** `launch` is `wait` with the reason `attempt linear:DOT-109:implement:1 is retained`, not the exclusion `taken`

#### Scenario: Supplied task with a blocked attempt

- **WHEN** the supplied task carries `taken` and its attempt `linear:DOT-109:implement:1` is blocked because `the tests need a credential`
- **THEN** `launch` is `wait` with the reason `attempt linear:DOT-109:implement:1 is blocked: the tests need a credential`, not the exclusion `taken`

### Requirement: Attempt report

The run report SHALL show, for `reconcile`, every attempt observed with its id, state, session state, whether it needs a person, and what was done to it; the blocked attempts, each with its reason; the retained attempts; the pending cleanups; and for `launch`, the attempt launched or the reason nothing was. With `--json` the steps' data SHALL carry the same information.

#### Scenario: Report of a run with one open attempt

- **WHEN** one started attempt is waiting for the person
- **THEN** the text report names the attempt, `waiting`, needs a person, and that nothing changed

#### Scenario: Report of a run with a blocked attempt

- **WHEN** `linear:DOT-121:qa:1` is blocked and another attempt is resumed
- **THEN** the text report and the `--json` data list the first as blocked with its reason and when it was declared, and give the second as resumed

## ADDED Requirements

### Requirement: Declaring a block

A result marker MAY report the outcome `blocked`, at any stage, with the reason in its `summary`. It SHALL count when it parses and names the attempt; an empty reason SHALL read as `no reason given`. It SHALL never complete the attempt. When the agent replaces it with a marker that completes the stage and the stage's check holds, the attempt SHALL no longer be blocked, and SHALL be finalised as any other.

#### Scenario: Block declared

- **WHEN** the marker of the started attempt `linear:DOT-121:qa:1` reports `blocked` with the summary `scenario s3 fails after two fixes`
- **THEN** the attempt is blocked with that reason and is not completed

#### Scenario: Passed after all

- **WHEN** a person goes on in the blocked session, the stage transitions, the agent replaces the marker with one that reports `completed`, and the session is idle
- **THEN** the attempt is finalised: its session is removed, it reads `completed` and `taken` is removed

#### Scenario: Passed before any run saw it resume

- **WHEN** the same happens between two runs, so no run saw the session working
- **THEN** the next run finalises the attempt

#### Scenario: Passed and still busy

- **WHEN** a run finds both proofs of a blocked attempt while its agent is still busy, and no run saw it resume
- **THEN** the attempt is reported as completing and not as blocked, and it occupies a slot until it is finalised, when it is of a kind that occupies one

#### Scenario: Completed marker whose check does not hold

- **WHEN** a blocked attempt's marker is replaced with one that reports `completed` while the task still carries the stage
- **THEN** the attempt is not completed and stays blocked

### Requirement: Blocked attempts

A `started` attempt whose session is open SHALL be blocked from the first run that reads its declared block, whether or not its agent is still busy. It SHALL stay `started` and open, and SHALL keep `taken` and its session. No run SHALL retry it, relaunch it, discard it or end its session because it is blocked. A marker that is later missing or cannot be read SHALL NOT undo the block.

#### Scenario: Agent still busy when it declares

- **WHEN** a run reads the `blocked` marker while the agent reports that it works
- **THEN** the attempt is blocked from that run on, and it is not resumed for that work

#### Scenario: Later runs

- **WHEN** a run reconciles a blocked attempt whose session is idle
- **THEN** it is listed as blocked with its reason, and nothing changes

#### Scenario: Session closed while blocked

- **WHEN** a person closes the session of a blocked attempt whose reason is `the push is rejected`
- **THEN** the attempt becomes `retained`, its reason names the session's end and `the push is rejected`, and it is told as any retained attempt

#### Scenario: Dry run

- **WHEN** a run without `--apply` reads a `blocked` marker that no run recorded
- **THEN** it reports the attempt as blocked, counts no slot for it and writes nothing

#### Scenario: Stage this build does not implement

- **WHEN** a `blocked` marker exists for an attempt of a stage the running build registers no implementation for
- **THEN** the attempt is only observed and is not blocked by that build

### Requirement: Resumed attempts

A blocked attempt SHALL be resumed when a run sees its agent working after an earlier run, since that block, saw the session open and the agent not busy. Only a state that the session manager reports as working SHALL count: an agent that reports no status SHALL be neither idle nor working, so its attempt stays blocked. A resumed attempt SHALL stay resumed until it blocks again or is no longer open.

#### Scenario: Person goes on

- **WHEN** a run saw the blocked session idle, a person then writes in it, and the next run sees the agent working
- **THEN** the attempt is resumed

#### Scenario: Never seen idle

- **WHEN** the agent was busy when a run read its block, and the next run still sees it working
- **THEN** the attempt stays blocked

#### Scenario: Session that waits for a person

- **WHEN** a run sees the session of a blocked attempt waiting for a person's answer, and the next one sees its agent working
- **THEN** the attempt is resumed

#### Scenario: Agent that reports no status

- **WHEN** the agent of a blocked attempt reports no status in Rex
- **THEN** the attempt stays blocked, whatever the person does in the session

#### Scenario: Status lost after idle

- **WHEN** a run saw the blocked session idle, and the next finds that the agent reports no status
- **THEN** the attempt stays blocked

### Requirement: A resumed attempt that blocks again

A resumed attempt SHALL be blocked again when its agent writes a new `blocked` marker, with the new reason, or when 30 minutes have passed since a run last saw its agent working and it does not work now, with the reason it had. A marker written again SHALL be a new block even when its reason is the same, and also when no run saw the attempt resumed.

#### Scenario: New block

- **WHEN** the agent of a resumed attempt writes a `blocked` marker with another reason
- **THEN** the attempt is blocked with the new reason from the next run on, and has to be seen idle again before it can be resumed

#### Scenario: Idle for 30 minutes

- **WHEN** a run sees a resumed attempt idle 31 minutes after the last run that saw it working, and its stage is not completed
- **THEN** the attempt is blocked again with its earlier reason

#### Scenario: Working again after that

- **WHEN** a later run sees that session working
- **THEN** the attempt is resumed again

#### Scenario: The same marker

- **WHEN** a run reads the marker of a resumed attempt, unchanged since the block was recorded
- **THEN** the attempt stays resumed

#### Scenario: Two blocks between two runs

- **WHEN** a person goes on in a blocked session and the agent blocks again before any run sees it working
- **THEN** the next run reads a new block, with its reason

### Requirement: A block is kept apart from the record

What a run knows of an attempt's block SHALL be kept in the attempt's directory, in a file apart from the record, so that an earlier version still reads the record and treats the attempt as open and not blocked. A file that belongs to an earlier record of the same directory SHALL be ignored.

#### Scenario: Earlier version on the same state

- **WHEN** a version that knows no block runs while `linear:DOT-121:qa:1` is blocked
- **THEN** it reads every record, reports that attempt as observed and counts its slot as it did before

#### Scenario: File that cannot be read

- **WHEN** the file of an open attempt's block is not valid
- **THEN** the run fails as for an attempt record that cannot be read, naming the file

### Requirement: Discarding a blocked attempt

A blocked or resumed attempt SHALL be discarded as any open attempt is, by attempt or by task, with or without `--release-workspace`.

#### Scenario: Discard a blocked attempt

- **WHEN** the run is invoked with `--apply --discard linear:DOT-121:qa:1` for a blocked attempt whose session is open
- **THEN** its session is removed, `taken` is removed from `DOT-121`, the attempt reads `discarded`, and it no longer counts for the blocked limit
