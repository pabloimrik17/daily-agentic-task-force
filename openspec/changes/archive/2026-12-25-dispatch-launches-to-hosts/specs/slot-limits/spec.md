# Spec Delta

## MODIFIED Requirements

### Requirement: What occupies a slot

An open attempt SHALL occupy exactly one slot, for as long as it is open, when selection chose its task: an iteration of the loop, or a run without `--task`. An open attempt whose record does not say whether its launch was named SHALL occupy one too. An attempt of a named launch, whether a run with `--task` or an iteration of a task loop, SHALL occupy none, whether or not its task loop is still alive. An open attempt that the loop dispatched to another host SHALL occupy one slot of the loop, by its stage like any other, and none on the host that holds it. An attempt that is not open, and a session that no attempt records, SHALL occupy none.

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

#### Scenario: Dispatched attempt in the loop

- **WHEN** the loop launched `linear:DOT-9:implement:1` on `studio` and it is still `started`
- **THEN** it occupies one work slot of the loop

#### Scenario: Dispatched attempt on its host

- **WHEN** a run on `studio` counts its slots while that attempt is `started` there
- **THEN** the attempt occupies no slot of `studio`

#### Scenario: Record written before the launch was recorded

- **WHEN** a `started` attempt's record does not say whether its launch was named
- **THEN** the attempt occupies a slot

### Requirement: Capacity report

The text report of `capacity` SHALL show, per kind, the occupied slots, the limit, where the limit came from (`flag`, `file` or `default`) and the attempts that occupy the slots, then the open attempts of named launches of that kind, each marked as not counted. An attempt the loop dispatched SHALL be listed among those that occupy its slots, with its host; on that host it SHALL be listed apart, as dispatched by another machine, with that machine's name, and not counted. It SHALL say when a kind is over its limit. With `--json` the step's data SHALL carry the same information, with the named attempts apart from the counted ones.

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

#### Scenario: Limits across hosts

- **WHEN** the work limit is 3, two work attempts are open on the loop's machine and one on `studio`
- **THEN** the loop's report shows `3/3` for work slots, names `studio` beside the third, and the iteration launches no work stage on any host

#### Scenario: Run on the host

- **WHEN** a person runs `/autonomous:run` on `studio` while that attempt is open
- **THEN** its report shows no work slot occupied by it and lists it as dispatched, not counted

#### Scenario: Machine that launched a dispatched attempt

- **WHEN** the loop of `laptop` launched `linear:DOT-9:implement:1` on `studio`, and a run on `studio` reports its capacity while that attempt is open
- **THEN** the text lists the attempt as `dispatched by another machine (laptop), not counted`, and with `--json` the work kind's data names the attempt and `laptop` among those dispatched there
