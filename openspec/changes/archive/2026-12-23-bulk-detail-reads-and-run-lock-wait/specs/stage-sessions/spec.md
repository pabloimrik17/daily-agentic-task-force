# Spec Delta

## MODIFIED Requirements

### Requirement: Run lock

A run that reads or writes attempts SHALL hold a lock in the state directory for its duration. A run that finds the lock held by a live process SHALL wait for it, and SHALL be `not-evaluable`, naming the other run, only when it is still held once the wait has run out. A lock left by a process that no longer exists SHALL be reclaimed. A lock with no readable owner, because it is empty or unparsable, SHALL be treated as held until it is older than a grace period of 10 s, and reclaimed after that.

#### Scenario: Overlapping runs

- **WHEN** a run starts while another run holds the lock, and that run is alive and still holds it 5 minutes later
- **THEN** the new run is `not-evaluable` with a reason naming the active run and writes nothing

#### Scenario: Stale lock

- **WHEN** the lock names a process id that no longer exists
- **THEN** the run reclaims the lock and proceeds

#### Scenario: Lock being written

- **WHEN** the lock exists but holds no readable owner and is younger than the grace period
- **THEN** the run waits as for a live holder and writes nothing meanwhile

#### Scenario: Abandoned empty lock

- **WHEN** the lock holds no readable owner and is older than the grace period
- **THEN** the run reclaims the lock and proceeds

## ADDED Requirements

### Requirement: The wait for the run lock

A run that finds the run lock held SHALL wait for it up to 5 minutes, trying at least twice a second, and SHALL proceed as soon as it gets it. This SHALL apply to an iteration of the loop or of a task loop, to a run started by hand, with or without `--apply`, and to a discard. A lock file that cannot be read or written SHALL be reported at once, without a wait.

#### Scenario: Lock released during the wait

- **WHEN** a run starts while another run holds the lock, and that run ends 3 minutes later
- **THEN** the waiting run takes the lock, runs its steps and reports their outcome

#### Scenario: Holder dies during the wait

- **WHEN** a run waits and the process that holds the lock disappears
- **THEN** the waiting run reclaims the lock and proceeds

#### Scenario: Discard during an iteration

- **WHEN** `--apply --discard <attempt>` is invoked while the loop's iteration holds the lock, and the iteration ends within 5 minutes
- **THEN** the discard waits, then discards the attempt and exits with code 0

#### Scenario: Discard refused

- **WHEN** a discard has waited 5 minutes and the lock is still held
- **THEN** it changes nothing, reports `not-evaluable` with a reason naming the active run, and exits with code 3

#### Scenario: Dry run during an iteration

- **WHEN** a dry run starts while the loop's iteration holds the lock
- **THEN** the dry run waits and then runs, and neither of the two is `not-evaluable` because of the other

#### Scenario: State directory not writable

- **WHEN** the lock file cannot be created because the state directory is not writable
- **THEN** the run is `not-evaluable` at once, naming the file and the error

### Requirement: Update checks and the run lock

The wait for the run lock SHALL NOT apply to the loop's update check between iterations nor to the restart's update checks: a lock they find held still puts the check off. The update check mode SHALL keep its own wait.

#### Scenario: Update check between iterations

- **WHEN** the loop's update check is due and a task loop's iteration holds the lock
- **THEN** the check does not wait, and the loop tries it again after its next iteration

### Requirement: The run lock names its holder

The run lock SHALL say who holds it, beside its process id and start time: the loop, the task loop of a named task, a run started by hand, a discard or an update check. A lock that names no holder SHALL be as valid as one that does.

#### Scenario: Task loop

- **WHEN** an iteration of the task loop of `linear:DOT-120` holds the run lock
- **THEN** the lock names the task loop of `linear:DOT-120` as its holder

#### Scenario: Lock of an earlier version

- **WHEN** a run finds a lock with a live process id and a start time but no holder
- **THEN** it waits for that lock as for any other, and names its holder by its process id

### Requirement: The clock of a run that waited

The steps of a run SHALL take the time at which the run got the run lock as the present, for the attempts they record and for every age or deadline they judge. The report's start time SHALL stay the time at which the run was started.

#### Scenario: Launch after a wait

- **WHEN** a run is started at 10:00, gets the lock at 10:04 and launches an attempt
- **THEN** the report starts at 10:00, and no time in the attempt's record is earlier than 10:04

### Requirement: Time limit of a run started by hand that waited

A run started by hand that waited for the run lock SHALL have a deadline 9 minutes after its start, inside the Bash tool's 10-minute limit. Each model call of its triage and selection, and each call of its update check, SHALL get at most the time left before the deadline, and SHALL NOT start after it. A run that got the lock at its first try, and an iteration of a loop, SHALL have no such deadline.

#### Scenario: Comparison after a long wait

- **WHEN** a run started by hand gets the lock after 4 minutes and starts its comparison 6 minutes after its start
- **THEN** the comparison gets at most 3 minutes, and when it does not end in them the `select` step is `not-evaluable`

#### Scenario: No wait

- **WHEN** a run started by hand from a shell gets the lock at once and its triage needs three judgement batches
- **THEN** every batch gets its usual time limit

### Requirement: No launch without enough time

When a run started by hand has a deadline and less than 2 minutes are left before it, the `launch` step SHALL NOT start its launch sequence. It SHALL be `wait`, with a reason that says how long the run waited for the run lock and that it can be run again, and SHALL have written nothing: no workspace, no attempt and no `taken`. A launch sequence that has started SHALL NOT be cut by the deadline.

#### Scenario: Too little time left

- **WHEN** a run started by hand with `--apply` gets the lock after 5 minutes and reaches the launch 7 minutes and 30 seconds after its start
- **THEN** it launches nothing, no attempt is recorded, the task does not carry `taken`, and the run exits with code 2 with that reason

#### Scenario: Enough time left

- **WHEN** the same run reaches the launch 6 minutes after its start
- **THEN** it launches the session

#### Scenario: Dry run

- **WHEN** a dry run reaches the launch with less than 2 minutes left
- **THEN** it reports what it would launch
