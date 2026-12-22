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
