## MODIFIED Requirements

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
