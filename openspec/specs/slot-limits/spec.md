# slot-limits Specification

## Purpose
Counts the managed sessions the runner has open as slots of two kinds, compares them with configurable limits, and keeps the loop from launching into a kind that is full.

## Requirements

### Requirement: What occupies a slot

An open attempt SHALL occupy exactly one slot, for as long as it is open, when selection chose its task: an iteration of the loop, or a run without `--task`. An open attempt whose record does not say whether its launch was named SHALL occupy one too. An attempt of a named launch, whether a run with `--task` or an iteration of a task loop, SHALL occupy none, whether or not its task loop is still alive. An attempt that is not open, and a session that no attempt records, SHALL occupy none.

#### Scenario: Retained attempt

- **WHEN** an attempt that an iteration of the loop launched is `retained`
- **THEN** it occupies a slot until it is discarded

#### Scenario: Session made by hand

- **WHEN** a session of the session manager exists that no attempt records
- **THEN** it occupies no slot

#### Scenario: Attempt launched with a supplied task

- **WHEN** `/autonomous:run --apply --task linear:DOT-120` launched an attempt that is still `started`
- **THEN** the attempt occupies no slot

#### Scenario: Attempt launched by a run without a task

- **WHEN** `/autonomous:run --apply`, without `--task`, launched an attempt that is still `started`
- **THEN** the attempt occupies a slot

#### Scenario: Attempt launched by a task loop

- **WHEN** an iteration of the task loop of `linear:DOT-199` launched `linear:DOT-199:qa:1`, which is still `started`
- **THEN** the attempt occupies no slot

#### Scenario: Task loop stopped while its attempt is open

- **WHEN** the task loop of `linear:DOT-199` stops while `linear:DOT-199:qa:1`, which it launched, is still `started`
- **THEN** the attempt occupies no slot in the loop's next iteration, nor until it is no longer open

#### Scenario: Retained attempt of a named launch

- **WHEN** an attempt that `/autonomous:run --apply --task linear:DOT-120` launched is `retained`
- **THEN** it occupies no slot, and it keeps its session and `taken` until it is discarded

#### Scenario: Loop's attempt of a task a task loop follows

- **WHEN** a task loop of `linear:DOT-120` starts while `linear:DOT-120:implement:1`, which an iteration of the loop launched, is `started`
- **THEN** that attempt occupies a work slot in the loop's next iteration, until it is no longer open

#### Scenario: Record written before the launch was recorded

- **WHEN** a `started` attempt's record does not say whether its launch was named
- **THEN** the attempt occupies a slot

### Requirement: The slot of a dispatched attempt

An open attempt that the loop dispatched to another host SHALL occupy one slot of the loop, by its stage like any other, and none on the host that holds it.

#### Scenario: Dispatched attempt in the loop

- **WHEN** the loop launched `linear:DOT-9:implement:1` on `studio` and it is still `started`
- **THEN** it occupies one work slot of the loop

#### Scenario: Dispatched attempt on its host

- **WHEN** a run on `studio` counts its slots while that attempt is `started` there
- **THEN** the attempt occupies no slot of `studio`

### Requirement: Kinds of slot

A slot SHALL be a grill slot when its attempt's stage is `grill-me`, a merge slot when it is `ready-to-merge`, and a work slot for any other stage. The three kinds SHALL be counted separately.

#### Scenario: Grill attempt

- **WHEN** the attempt `linear:DOT-120:grill-me:1` is open
- **THEN** one grill slot is occupied and no work slot is

#### Scenario: Test stage attempt

- **WHEN** the attempt `linear:DOT-109:test:1` is open
- **THEN** one work slot is occupied

#### Scenario: Ready to merge attempt

- **WHEN** the attempt `linear:DOT-121:ready-to-merge:1` is open
- **THEN** one merge slot is occupied and no work slot is

### Requirement: Slot limits

Each kind SHALL have a limit: `runner.grills` for grill slots, `runner.parallel` for work slots and `runner.merges` for merge slots, each an integer of 0 or more. In a loop, `--grills` and `--parallel` SHALL replace the configured value for that loop; the merge slot limit has no flag. A kind SHALL be full when its occupied slots are equal to or above its limit.

#### Scenario: Shipped defaults

- **WHEN** the configuration file has no `runner` block and no flag is given
- **THEN** the limits are 1 grill slot, 3 work slots and 2 merge slots

#### Scenario: File over default

- **WHEN** the file sets `runner.parallel` to 2 and no flag is given
- **THEN** the work slot limit is 2, from the file

#### Scenario: Flag over file

- **WHEN** the file sets `runner.parallel` to 2 and the loop is started with `--parallel 1`
- **THEN** the work slot limit of that loop is 1

#### Scenario: Limit of zero

- **WHEN** the grill slot limit is 0
- **THEN** the grill kind is full with no open attempt

### Requirement: The capacity step

`/autonomous:run` and every iteration SHALL run a `capacity` step after `reconcile`. It SHALL count, per kind, the open attempts that occupy slots, from the attempts as `reconcile` left them, those of tasks a task loop follows included, and SHALL write nothing. It SHALL be `not-evaluable` when the configuration cannot be loaded.

#### Scenario: Count after finalisation

- **WHEN** `reconcile` finalises the only open grill attempt in a run with `--apply`
- **THEN** `capacity` reports 0 occupied grill slots

#### Scenario: Configuration missing

- **WHEN** the configuration file does not exist
- **THEN** `capacity` is `not-evaluable` and names the path

#### Scenario: Named attempt left out of the count

- **WHEN** an iteration of the loop finds the work limit at 2, `linear:DOT-121:implement:1` launched by the loop and `linear:DOT-199:qa:1` launched by the task loop of `linear:DOT-199` open, and no other work attempt open
- **THEN** `capacity` reports 1 of 2 work slots occupied and the work kind is not full

### Requirement: Only the loop is bound

In an iteration of the loop, `capacity` SHALL be `wait` when every kind is full, and `advance` otherwise. In an iteration of a task loop, and outside an iteration, it SHALL be `advance` whatever the counts, and a launch SHALL NOT be refused because a kind is full.

#### Scenario: Iteration with every kind full

- **WHEN** an iteration finds 1 of 1 grill slots, 2 of 2 work slots and 2 of 2 merge slots occupied
- **THEN** `capacity` is `wait` with a reason naming the three kinds, and no later step runs

#### Scenario: Iteration with one kind free

- **WHEN** an iteration finds 1 of 1 grill slots and 1 of 2 work slots occupied
- **THEN** `capacity` is `advance`

#### Scenario: Manual run over the limit

- **WHEN** `/autonomous:run --apply --task linear:DOT-120` runs with 1 of 1 grill slots occupied and the task is in `grill-me`
- **THEN** `capacity` is `advance`, the attempt is launched, and 1 grill slot is still occupied

#### Scenario: Iteration with only merge slots free

- **WHEN** an iteration finds 1 of 1 grill slots, 2 of 2 work slots and 1 of 2 merge slots occupied
- **THEN** `capacity` is `advance`

#### Scenario: Task loop over the limit

- **WHEN** an iteration of the task loop of `linear:DOT-120` finds every kind full and the task in `implement`
- **THEN** `capacity` is `advance`, the attempt is launched, and 2 of 2 work slots are still occupied

### Requirement: Capacity report

The text report of `capacity` SHALL show, per kind, the occupied slots, the limit, where the limit came from (`flag`, `file` or `default`) and the attempts that occupy the slots, then the open attempts of named launches of that kind, each marked as not counted. It SHALL say when a kind is over its limit. With `--json` the step's data SHALL carry the same information, with the named attempts apart from the counted ones.

#### Scenario: Over the limit

- **WHEN** 3 work slots are occupied and the limit is 2
- **THEN** the report shows `3/2` for work slots and says the kind is over its limit

#### Scenario: Source of a limit

- **WHEN** the grill limit comes from `--grills 2` and the work limit from the shipped default
- **THEN** the report names `flag` for grill slots and `default` for work slots

#### Scenario: Named attempts listed apart

- **WHEN** `linear:DOT-121:implement:1`, launched by the loop, and `linear:DOT-199:qa:1`, launched by a task loop, are open and the work limit is 2
- **THEN** the text report shows `1/2` for work slots, lists `linear:DOT-121:implement:1` among the attempts that occupy them, and lists `linear:DOT-199:qa:1` after them, marked as not counted

#### Scenario: Named attempts in JSON

- **WHEN** the same attempts are open and the run is given `--json`
- **THEN** the work kind's data counts 1 occupied slot, names `linear:DOT-121:implement:1` among the attempts that occupy them, and names `linear:DOT-199:qa:1` only among the named attempts

### Requirement: Dispatched attempts in the capacity report

In the report of `capacity`, an attempt the loop dispatched SHALL be listed among those that occupy its slots, with its host; on that host it SHALL be listed apart, as dispatched by another machine, with that machine's name, and not counted.

#### Scenario: Limits across hosts

- **WHEN** the work limit is 3, two work attempts are open on the loop's machine and one on `studio`
- **THEN** the loop's report shows `3/3` for work slots, names `studio` beside the third, and the iteration launches no work stage on any host

#### Scenario: Run on the host

- **WHEN** a person runs `/autonomous:run` on `studio` while that attempt is open
- **THEN** its report shows no work slot occupied by it and lists it as dispatched, not counted

#### Scenario: Machine that launched a dispatched attempt

- **WHEN** the loop of `laptop` launched `linear:DOT-9:implement:1` on `studio`, and a run on `studio` reports its capacity while that attempt is open
- **THEN** the text lists the attempt as `dispatched by another machine (laptop), not counted`, and with `--json` the work kind's data names the attempt and `laptop` among those dispatched there
