## MODIFIED Requirements

### Requirement: The attempt record

An attempt's record SHALL hold the task, the stage, the attempt number, its state, the time of each state change, the workspace, the session, whether `taken` was added and removed, the last observation, any retention or pending cleanup, and whether its launch was named. The launch SHALL be recorded when the record is first written and SHALL NOT change afterwards. The record SHALL be kept outside every tracker and outside the workspace.

#### Scenario: Record outside the workspace

- **WHEN** an attempt is launched for a task whose worktree is `/w/repo-worktrees/feature-DOT-109`
- **THEN** no file of the attempt is written under that worktree

#### Scenario: Launch of a task loop

- **WHEN** an iteration of the task loop of `linear:DOT-120` launches `linear:DOT-120:implement:1`
- **THEN** the attempt's record says that its launch was named

#### Scenario: Launch with a supplied task

- **WHEN** `/autonomous:run --apply --task linear:DOT-120` launches an attempt
- **THEN** the attempt's record says that its launch was named

#### Scenario: Launch chosen by selection

- **WHEN** an iteration of the loop, or `/autonomous:run --apply` without `--task`, launches `beads:X-12:proposal:1`
- **THEN** the attempt's record says that its launch was not named

#### Scenario: Record written before the launch was recorded

- **WHEN** the state holds a record that does not say whether its launch was named
- **THEN** the record is read, and the run goes on as for any other record

## ADDED Requirements

### Requirement: Records readable by an earlier version

The launch of an attempt SHALL be kept apart from the record's other fields, so that a version that does not record the launch still reads the record of every attempt this version launched, whatever its state.

#### Scenario: Record read by an earlier version

- **WHEN** a version that does not record the launch reads the state after this version launched `linear:DOT-120:implement:1` from a task loop, whether the attempt is open, finished or discarded
- **THEN** it reads the attempt's record and goes on, counting the attempt as it counts every attempt
