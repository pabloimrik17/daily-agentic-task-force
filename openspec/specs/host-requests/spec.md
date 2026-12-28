# host-requests Specification

## Purpose
The versioned exchange by which the loop's machine asks the runner of another host for something: which operations there are, what each answers, how long it may take and what a failure means.

## Requirements

### Requirement: The host request mode

`run.ts --host-request <json>`, run on a host, SHALL carry out one request and print one JSON answer. The request SHALL carry the schema `autonomous.host-request.v1` and one operation: `status`, `launch`, `discard`, `transition` or `compare`. The answer SHALL carry `autonomous.host-answer.v1` and, when the request named one, the same operation. The mode SHALL exit 0 whenever it printed an answer, and SHALL be combinable with no other flag.

#### Scenario: Status asked

- **WHEN** the loop runs `--host-request` on `studio` with a `status` request
- **THEN** the host prints one `autonomous.host-answer.v1` object for `status` and exits 0

#### Scenario: Combined with another flag

- **WHEN** `--host-request` is given with `--apply`
- **THEN** the run prints a usage message and exits with code 1

### Requirement: A schema the other side does not read

A host given a request of a schema it does not read SHALL carry out nothing and SHALL answer that it does not read it, naming the schema. A loop whose request is not read, or which gets an answer of a schema it does not read, SHALL keep that host out with `version unreadable` until the loop's process ends, and SHALL keep that host's dispatched attempts and their slots.

#### Scenario: Host updated before the loop restarts

- **WHEN** an update check brings `studio` to a version that answers `autonomous.host-answer.v2`, and the loop still runs the version before it
- **THEN** `studio` is out with `version unreadable`, its attempts stay open in the loop with their slots, and the restarted loop reads them again

### Requirement: One status call per host in an iteration

An iteration of the loop SHALL make exactly one `status` call to each host in the inventory or out only for `no quota`, except the loop's own machine, and to each host that holds an open dispatched attempt, whatever the number of attempts. The calls SHALL start once the iteration holds the run lock, run in parallel with each other and with the local part of `reconcile`, and go through the host contract, so none opens a visible block.

#### Scenario: Several attempts on one host

- **WHEN** an iteration runs with five open attempts on `studio` and none on `laptop`, both in the inventory
- **THEN** it makes one `status` call to `studio` and one to `laptop`

#### Scenario: Host out with nothing on it

- **WHEN** `laptop` is out as `unreachable` and holds no open dispatched attempt
- **THEN** the iteration makes no call to it

### Requirement: Which runs call hosts

Only an iteration of the loop with `--apply` SHALL make `status`, `launch` and `compare` calls. A dry iteration, a task loop and a run outside the loop SHALL make none, and SHALL report the open dispatched attempts from the loop's own pointers, saying that their hosts were not asked.

#### Scenario: Dry iteration

- **WHEN** `/autonomous:loop` runs without `--apply` while `linear:DOT-9:implement:1` is open on `studio`
- **THEN** no host is called, and the report names that attempt on `studio` and says its host was not asked

### Requirement: Time limits of host requests

Each request SHALL have a time limit: 120 seconds for `status`, 10 minutes for `launch`, 330 seconds for `compare`, 3 minutes for `discard` and 5 minutes for `transition`. A host that does not answer a `status` call within its limit SHALL count as unreachable for that iteration only.

#### Scenario: Slow host

- **WHEN** `studio` has not answered its `status` call after 120 seconds and `laptop` answered in 4
- **THEN** the iteration goes on with `laptop`'s answer, treats `studio` as unreachable, and asks `studio` again in the next iteration

### Requirement: The status answer

The `status` answer SHALL hold: the plugin version; the machine scope and the quota gate's outcome, as the host status mode reads them; the names of the repositories under the host's workspace root; the attempt of each launch the request names, as `reconcile` left it, or that the host has none; and, for each open task the host holds attempts of with none open, its stage and why it cannot be launched now, if anything stops it.

#### Scenario: Attempt still running

- **WHEN** the request names the launch of `linear:DOT-9:implement:1`, whose session is open
- **THEN** the answer gives that attempt as `started`, with its session's state and whether it needs a person

#### Scenario: Launch the host never carried out

- **WHEN** the request names a launch of which the host has no attempt
- **THEN** the answer says so for that launch

#### Scenario: Task waiting for review bots

- **WHEN** a task in `external-review` whose attempts are on the host waits for its review bots
- **THEN** the answer gives the task, `external-review` and the review bots' wait, as `select` would report it there

### Requirement: The status call reconciles on the host

A `status` request SHALL make the host reconcile the attempts of the launches it names, as `reconcile` with `--apply` does for a local attempt: finalisation, capture, removal of the session and of `taken`, retention and pending cleanups. For its waiting tasks it SHALL do what `select` with `--apply` does: mark a draft pull request in `external-review` ready, and finish a task merged by hand.

#### Scenario: Stage completed on the host

- **WHEN** `linear:DOT-9:implement:1` on `studio` has a valid result marker, its task carries `verify` and its session is idle
- **THEN** the `status` call saves the capture, removes the session, marks the attempt `completed` and removes `taken`, and the answer says it was finalised and that the task carries `verify`

#### Scenario: Merged by hand

- **WHEN** a person merged the pull request of a task in `ready-to-merge` whose attempts are on `studio`
- **THEN** the `status` call closes the task, removes `ready-to-merge` and removes its workspace on `studio`

### Requirement: The host's run lock

`status`, `launch` and `discard` SHALL hold the host's run lock while they read or write attempts, and SHALL NOT wait for it, a `discard` included. When another run holds it, `status` SHALL still answer the scope, the quota, the repositories and the attempts as their records stand, changing nothing, and `launch` and `discard` SHALL do nothing and answer that the host is busy. A busy host SHALL NOT count as a host that failed.

#### Scenario: Launch still running on the host

- **WHEN** a `status` call finds the run lock of `studio` held and no attempt for a launch the request names
- **THEN** the answer says that it cannot tell yet, not that the host has none, and the loop keeps that pointer open

#### Scenario: Person's run on the host

- **WHEN** a person's `/autonomous:run` holds the run lock of `studio` when the loop asks it to launch
- **THEN** nothing is launched, the iteration's `launch` is `wait` saying `studio` is busy, and `studio` stays in the inventory

### Requirement: A launch request is carried out once

Each `launch` request SHALL carry an identifier that the host keeps beside the attempt's record. A host asked again with an identifier it already has an attempt for SHALL launch nothing and SHALL answer that attempt. The file that holds it SHALL be separate from the record, so an earlier version still reads the record.

#### Scenario: Same request twice

- **WHEN** a host receives a second `launch` request with the identifier of `linear:DOT-9:implement:1`
- **THEN** no attempt is created and the answer names `linear:DOT-9:implement:1`
