# Spec Delta

## MODIFIED Requirements

### Requirement: What occupies a slot

An open attempt that is neither blocked nor retained SHALL occupy exactly one slot when selection chose its task: an iteration of the loop, or a run without `--task`. An open attempt whose record does not say whether its launch was named SHALL occupy one too. An attempt of a named launch (`--task` or a task loop, alive or not) SHALL occupy none, and neither SHALL an attempt that is blocked, retained or not open, or a session that no attempt records.

#### Scenario: Retained attempt

- **WHEN** an attempt that an iteration of the loop launched is `retained`
- **THEN** it occupies no slot, whether or not it was blocked before, and it keeps its session and `taken` until it is discarded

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

#### Scenario: Blocked attempt

- **WHEN** `reconcile` reads for the first time that `linear:DOT-121:qa:1`, which an iteration of the loop launched, declared a block
- **THEN** it occupies no slot in that same run, nor in later ones until it is resumed

#### Scenario: Completed attempt with a pending cleanup

- **WHEN** an attempt that an iteration of the loop launched is `completed` and its session could not be removed
- **THEN** it occupies a slot until the cleanup is done

### Requirement: The slot of a dispatched attempt

An open attempt that the loop dispatched to another host SHALL occupy one slot of the loop, by its stage and by the same rules as a local one, and none on the host that holds it.

#### Scenario: Dispatched attempt in the loop

- **WHEN** the loop launched `linear:DOT-9:implement:1` on `studio` and it is still `started`
- **THEN** it occupies one work slot of the loop

#### Scenario: Dispatched attempt on its host

- **WHEN** a run on `studio` counts its slots while that attempt is `started` there
- **THEN** the attempt occupies no slot of `studio`

#### Scenario: Dispatched attempt that is blocked

- **WHEN** `studio` answers that `linear:DOT-9:implement:1`, which the loop launched there, is blocked
- **THEN** it occupies no slot of the loop and none of `studio`

### Requirement: Only the loop is bound

In an iteration of the loop, `capacity` SHALL be `wait` when every kind is full or the blocked limit is reached, and `advance` otherwise. In an iteration of a task loop, and outside an iteration, it SHALL be `advance` whatever the counts, and a launch SHALL NOT be refused because a kind is full or the blocked limit is reached.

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

#### Scenario: Task loop at the blocked limit

- **WHEN** an iteration of the task loop of `linear:DOT-120` finds the blocked limit reached and the task in `implement`
- **THEN** `capacity` is `advance` and the attempt is launched

#### Scenario: Run without a task at the blocked limit

- **WHEN** `/autonomous:run --apply`, without `--task`, finds the blocked limit reached
- **THEN** `capacity` is `advance`, and the run may launch

## ADDED Requirements

### Requirement: The blocked limit

The loop SHALL launch no session, of any kind and on any host, while the blocked and retained attempts together are equal to or above `runner.blockedLimit`. The attempts whose task selection chose SHALL count, those dispatched to other hosts included. Resumed attempts, attempts of named launches and attempts that another machine's loop launched here SHALL NOT count. The limit has no flag.

#### Scenario: Limit reached

- **WHEN** an iteration of the loop finds the limit at 5, three blocked and two retained attempts that count, and every kind of slot free
- **THEN** `capacity` is `wait` with the reason `blocked limit reached: 5 of 5 attempts wait for you; resume or discard them`, and no later step runs

#### Scenario: Attempts that complete at the limit

- **WHEN** the same iteration finds one more attempt whose stage completed
- **THEN** `reconcile` finalises it before `capacity` waits

#### Scenario: Person resumes one

- **WHEN** a person goes on in one of the five sessions and an iteration sees it working
- **THEN** four attempts count, and the iteration may launch into a kind that has a free slot

#### Scenario: Named attempts left out

- **WHEN** four attempts that count and two blocked attempts of named launches are open, and the limit is 5
- **THEN** the limit is not reached

#### Scenario: Attempt on another host

- **WHEN** four local attempts that count are blocked and one that the loop dispatched to `studio` is retained there
- **THEN** the limit of 5 is reached

#### Scenario: Attempt dispatched here

- **WHEN** five attempts that the loop of `laptop` launched on `studio` are blocked, and the loop of `studio` runs an iteration
- **THEN** they do not count for the limit of `studio`

### Requirement: The slot of a resumed attempt

A resumed attempt SHALL occupy a slot of its stage's kind, by the rules of any open attempt, even when that takes the kind above its limit. The loop SHALL stop no session because of it, and SHALL launch nothing of that kind until the occupied slots fall below the limit. The attempt SHALL keep its slot between the turns of the conversation.

#### Scenario: Resumed above the limit

- **WHEN** 3 of 3 work slots are occupied and an iteration sees the blocked `linear:DOT-121:qa:1` working again
- **THEN** `capacity` reports `4/3` work slots, no session is stopped, and no work stage is launched until fewer than 3 are occupied

#### Scenario: Between two turns

- **WHEN** the session of a resumed attempt is idle 10 minutes after an iteration saw it working
- **THEN** the attempt still occupies its slot

#### Scenario: Resumed attempt of a named launch

- **WHEN** a blocked attempt that `--task` launched is resumed
- **THEN** it occupies no slot

### Requirement: Waiting attempts in the capacity report

The text report of `capacity` SHALL show the blocked and retained attempts that count for the blocked limit over that limit, where the limit came from (`file` or `default`), and each attempt with its host when it is another one and whether it is blocked or retained. It SHALL say when the limit is reached. With `--json` the step's data SHALL carry the same information, apart from the kinds of slot.

#### Scenario: Two attempts waiting

- **WHEN** `linear:DOT-121:qa:1` is blocked, `linear:DOT-9:implement:1` is retained on `studio`, and the limit comes from the shipped default
- **THEN** the report shows `2/5` with `default`, lists the first as blocked and the second as retained on `studio`, and lists neither among the attempts that occupy slots

#### Scenario: Limit reached in the report

- **WHEN** five attempts that count are blocked
- **THEN** the report shows `5/5` and says that the limit is reached
