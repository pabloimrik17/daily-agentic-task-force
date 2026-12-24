# Spec Delta

## ADDED Requirements

### Requirement: A failure of one attempt fails only that attempt

Except as "Captures are never fatal", "Created attempts are started" and "Pending cleanup" define, when a session manager or tracker command fails in `reconcile`, its attempt SHALL keep its state, be reported as failed and named in the reasons with its error. Once both proofs hold, a failed `taken` removal SHALL leave a pending cleanup too. `reconcile` SHALL go on with the other attempts, and the failure SHALL NOT change the step's outcome. An attempt that failed SHALL still count as open.

#### Scenario: One start fails and another attempt is ready

- **WHEN** `reconcile` runs with `--apply`, starting the session of `created` attempt A fails while that session is open, and `started` attempt B has both proofs and an idle session
- **THEN** B reads `completed`, A stays `created`, the reasons name A and its error, the step is `advance`, and the run goes on to `capacity`

#### Scenario: Observation fails

- **WHEN** observing the session of a `started` attempt fails
- **THEN** the attempt stays `started`, only it is reported as failed, and the step is `advance`

#### Scenario: Tracker read for the proofs fails

- **WHEN** a `started` attempt has a valid marker and reading its task fails
- **THEN** the attempt stays `started`, only it is reported as failed, nothing is captured or removed, and the step is `advance`

#### Scenario: Session search of a pending attempt fails

- **WHEN** the session manager cannot search for the sessions of a `pending` attempt
- **THEN** the attempt stays `pending`, only it is reported as failed, and the step is `advance`

#### Scenario: Removal of taken on abort fails

- **WHEN** no session matches a `pending` attempt and removing `taken` from its task fails
- **THEN** the attempt stays `pending`, only it is reported as failed, and the step is `advance`

#### Scenario: Observation for a pending cleanup fails

- **WHEN** observing the session of a `completed` attempt with a pending cleanup fails
- **THEN** the attempt keeps its pending cleanup, only it is reported as failed, and the step is `advance`

#### Scenario: Task of an attempt that failed

- **WHEN** an attempt of `beads:X-12` stays `created` because its start failed, and the run reaches `select`
- **THEN** `beads:X-12` is excluded for its open attempt and is not stuck, and the attempt occupies its slot

### Requirement: Failures that make reconcile not evaluable

`reconcile` SHALL be `not-evaluable` only when the configuration cannot be loaded or the attempt records cannot be listed or read.

#### Scenario: No configuration

- **WHEN** `reconcile` runs and the configuration file is missing
- **THEN** the step is `not-evaluable` with the configuration's error, and no attempt is read

#### Scenario: Records cannot be listed

- **WHEN** `reconcile` runs and the directory of the attempt records cannot be listed
- **THEN** the step is `not-evaluable` with that error, and no attempt changes state

## MODIFIED Requirements

### Requirement: The reconcile step

`/autonomous:run` SHALL run a `reconcile` step first, before `quota-gate`, so a completed stage is recorded and its session removed even when no quota is left. The step SHALL resolve `pending` attempts, start every `created` attempt and observe every `started` attempt it takes, finalise, retain or report each as the requirements below define, retry pending cleanups, and SHALL NOT return `wait`. Without `--apply` it SHALL observe and report what it would do, writing nothing.

#### Scenario: Quota exhausted

- **WHEN** a started attempt has completed its stage and the Claude account has no quota left
- **THEN** `reconcile` finalises the attempt and `quota-gate` then returns `wait`

#### Scenario: Nothing to reconcile

- **WHEN** the state directory holds no attempt
- **THEN** the step is `advance` with the reason that there is nothing to reconcile, and no session manager command is run

#### Scenario: Session manager unreadable

- **WHEN** a started attempt exists and the session manager cannot list sessions
- **THEN** the step is `advance` with a reason naming the attempt and the command, and that attempt does not change state

### Requirement: Retained attempts

Except as "Attempts of unimplemented stages" defines, when a `started` attempt's session is `exited` or `gone`, or a `created` one's is `gone`, and the stage is not completed, it SHALL be marked `retained`, with the reason and the time, and the session's last lines captured into the attempt directory when the session still exists. A retained attempt SHALL keep `taken` and its session, and SHALL NOT be retried, relaunched or removed by any run. Every run SHALL list it until the user discards it.

#### Scenario: Session exited without result

- **WHEN** the session of a started attempt reports `stopped` and no valid marker exists
- **THEN** the attempt reads `retained`, its capture file exists, and the task still carries `taken`

#### Scenario: Retained attempt on later runs

- **WHEN** a run reconciles a retained attempt
- **THEN** it is listed in the report and nothing changes

#### Scenario: Created attempt whose session is gone

- **WHEN** `reconcile` runs with `--apply`, starting the session of a `created` attempt fails, the session is then observed as `gone`, and no valid marker exists
- **THEN** the attempt reads `retained` with the reason, and the task still carries `taken`

### Requirement: Attempts of unimplemented stages

An attempt of a stage the running build registers no implementation for SHALL NOT be retained or finalised by that build, whatever its session reports: it is only observed, so the build that implements the stage can still finish it.

#### Scenario: Ended session of a stage this build does not implement

- **WHEN** the session of the started attempt `linear:DOT-121:code-review:1` reports `stopped` or is gone, a valid marker exists, and the running build registers no implementation for `code-review`
- **THEN** the attempt stays `started` and is reported as observed, nothing is captured or removed, and the task still carries `taken`

#### Scenario: Created attempt of a stage this build does not implement

- **WHEN** starting the session of a `created` `code-review` attempt fails, the session is then observed as `gone`, and the running build registers no implementation for `code-review`
- **THEN** the attempt stays `created` and is reported as failed with the start's error, and the task still carries `taken`

### Requirement: Created attempts are started

A `created` attempt SHALL be started by `reconcile` with `--apply`. Its session SHALL be observed only when the start fails. When that session is `gone`, the attempt SHALL be finalised or retained as a `started` attempt whose session is `gone`. In any other case, a failed observation included, the attempt SHALL stay `created` and be reported as failed with the start's error, and every later `reconcile` with `--apply` SHALL try the start again, with no limit.

#### Scenario: Created attempt started

- **WHEN** `reconcile` runs with `--apply` and an attempt reads `created`
- **THEN** its session is started and the attempt reads `started`

#### Scenario: Start fails and the stage had completed

- **WHEN** starting a `created` attempt's session fails, the session is then observed as `gone`, and both proofs are present
- **THEN** the attempt reads `completed` and `taken` is removed from the task

#### Scenario: Start fails and the session is still there

- **WHEN** starting a `created` attempt's session fails and the session is then observed as `open` or `exited`
- **THEN** the attempt stays `created` and is reported as failed with the start's error, and the next `reconcile` with `--apply` tries the start again

#### Scenario: Start and observation both fail

- **WHEN** starting a `created` attempt's session fails and observing it fails too
- **THEN** the attempt stays `created` and is reported as failed with both errors, the start's first, and the next `reconcile` with `--apply` tries the start again

#### Scenario: Session gone and the task cannot be read

- **WHEN** starting a `created` attempt's session fails, the session is then observed as `gone`, a valid marker exists, and reading the task fails
- **THEN** the attempt stays `created` and is reported as failed with both errors, the start's first, and the task keeps `taken`

#### Scenario: Dry run

- **WHEN** `reconcile` runs without `--apply` and an attempt reads `created`
- **THEN** the report says the attempt would be started, its session is neither started nor observed, and nothing is written
