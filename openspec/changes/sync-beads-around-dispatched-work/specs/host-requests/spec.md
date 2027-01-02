# Spec Delta

## MODIFIED Requirements

### Requirement: The host request mode

`run.ts --host-request <json>`, run on a host, SHALL carry out one request and print one JSON answer. The request SHALL carry the schema `autonomous.host-request.v2` and one operation: `status`, `launch`, `discard`, `transition`, `compare` or `push`. The answer SHALL carry `autonomous.host-answer.v2` and, when the request named one, the same operation. The mode SHALL exit 0 whenever it printed an answer, and SHALL be combinable with no other flag.

#### Scenario: Status asked

- **WHEN** the loop runs `--host-request` on `studio` with a `status` request
- **THEN** the host prints one `autonomous.host-answer.v2` object for `status` and exits 0

#### Scenario: Combined with another flag

- **WHEN** `--host-request` is given with `--apply`
- **THEN** the run prints a usage message and exits with code 1

### Requirement: Which runs call hosts

Only an iteration of the loop with `--apply` SHALL make `status`, `launch` and `compare` calls. A dry iteration, a task loop and a run outside the loop SHALL make none of these, and SHALL report the open dispatched attempts from the loop's own pointers, saying that their hosts were not asked. A `push` call SHALL only follow an answer of the same host that says it has Beads writes to push: in such an iteration, or in a run that sent a `discard` or a `transition`.

#### Scenario: Dry iteration

- **WHEN** `/autonomous:loop` runs without `--apply` while `linear:DOT-9:implement:1` is open on `studio`
- **THEN** no host is called, and the report names that attempt on `studio` and says its host was not asked

### Requirement: Time limits of host requests

Each request SHALL have a time limit: 120 seconds for `status`, 10 minutes for `launch`, 330 seconds for `compare`, 3 minutes for `discard`, and 5 minutes for `transition` and for `push`. A host that does not answer a `status` call within its limit SHALL count as unreachable for that iteration only.

#### Scenario: Slow host

- **WHEN** `studio` has not answered its `status` call after 120 seconds and `laptop` answered in 4
- **THEN** the iteration goes on with `laptop`'s answer, treats `studio` as unreachable, and asks `studio` again in the next iteration

#### Scenario: Slow push

- **WHEN** `studio` answered `status` in 6 seconds and the `push` request that follows takes 70
- **THEN** the push is not stopped, and `studio` does not count as unreachable

### Requirement: The status answer

The `status` answer SHALL hold: the plugin version; the machine scope and the quota gate's outcome, as the host status mode reads them; whether its Beads is in step and has writes to push; the names of the repositories under the host's workspace root; the attempt of each launch the request names, as `reconcile` left it, or that the host has none; and, for each open task the host holds attempts of with none open, its stage and why it cannot be launched now, if anything stops it.

#### Scenario: Attempt still running

- **WHEN** the request names the launch of `linear:DOT-9:implement:1`, whose session is open
- **THEN** the answer gives that attempt as `started`, with its session's state and whether it needs a person

#### Scenario: Launch the host never carried out

- **WHEN** the request names a launch of which the host has no attempt
- **THEN** the answer says so for that launch

#### Scenario: Task waiting for review bots

- **WHEN** a task in `external-review` whose attempts are on the host waits for its review bots
- **THEN** the answer gives the task, `external-review` and the review bots' wait, as `select` would report it there

#### Scenario: Beads writes to push

- **WHEN** the `status` call removed `taken` from `beads:X-12` on the host
- **THEN** the answer says that Beads is in step there and that the host has Beads writes to push
