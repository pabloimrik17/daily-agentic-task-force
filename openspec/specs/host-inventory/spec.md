# host-inventory Specification

## Purpose
Finds out which of the listed hosts the loop can dispatch to: it probes each host, brings the plugin there to the target version, and leaves a host out with one reason when a check fails. The inventory lives in the loop's memory and the loop records it as notice lines.

## Requirements

### Requirement: Listed hosts

The hosts the loop may dispatch to SHALL be the local host, which is never listed, and the hosts of the configuration's `hosts` block, in their order, except a label that is the local host itself. The loop SHALL never probe a host that Rex knows but the block does not list, nor use one, except to follow, discard or transition the attempts it already dispatched there. A label that Rex does not know SHALL be probed like any other and left out as unreachable.

#### Scenario: No hosts block

- **WHEN** the configuration has no `hosts` block, or `"hosts": []`, and no dispatched attempt is on record
- **THEN** the loop makes no host inventory, runs no host contract operation and records no host line, and behaves as before this change, except that, like any block the configuration leaves out, an absent `hosts` is named among the defaulted blocks on the report's defaults line

#### Scenario: Host known to Rex but not listed

- **WHEN** `rex hosts` lists `studio` and `laptop`, and the configuration lists only `studio`
- **THEN** the inventory probes `studio` and never `laptop`

#### Scenario: Host taken off the list with an open attempt

- **WHEN** a person removes `studio` from the block while an attempt dispatched to it is open
- **THEN** the loop still asks `studio` for that attempt in each iteration, launches nothing new there, and stops asking once the attempt is no longer open

### Requirement: The host status mode

`/autonomous:run --host-status` SHALL print one JSON object with: its schema, `autonomous.host-status.v1`; the plugin version of the copy that runs; the Claude login as the quota gate reads it, with its email address or why there is none; the machine scope as selection reads it, or why it cannot be read; and the quota gate's outcome for the active account with its first reason.

#### Scenario: Host ready for work

- **WHEN** a host runs 3.8.0, is logged in, has `machineType` `work`, and its quota gate would advance
- **THEN** `--host-status` prints `autonomous.host-status.v1`, `3.8.0`, the account's email address, `work` and `advance`, and exits 0

### Requirement: The host status mode changes nothing

`--host-status` SHALL take no run lock, run no update check, read no tracker and write nothing to the state directory. It SHALL exit 0 whenever it printed its object, whatever the login, scope and quota it reports.

#### Scenario: Loop running on the host's machine

- **WHEN** the run lock of the host's machine is held
- **THEN** `--host-status` still prints its object and exits 0

#### Scenario: Host with no login

- **WHEN** `claude auth status` on the host reports `loggedIn` false
- **THEN** `--host-status` reports the login as missing with that reason, still reports the scope and the quota outcome, and exits 0

### Requirement: When the inventory is made

The loop's process SHALL make the host inventory once when it starts, before the first step of its first iteration, and once after each update check that it runs between iterations, before its wait. It SHALL never make it during an iteration or per task. A dry iteration (`/autonomous:loop` without `--apply`), a task loop and every mode of `/autonomous:run` other than the loop SHALL make no inventory.

#### Scenario: Loop start

- **WHEN** `/autonomous:loop --apply` starts a loop with two hosts listed
- **THEN** the loop records its start line, probes both hosts, records the inventory lines and only then runs the `reconcile` step of its first iteration

#### Scenario: Update check due

- **WHEN** an iteration ends and the update check after it is due
- **THEN** the loop runs the update check, then makes the inventory, then records the iteration's, the check's and the inventory's lines together in one record, in that order, then waits for the next iteration

#### Scenario: Update check not due

- **WHEN** an iteration ends 30 minutes after the last update check and `runner.updateCheckMinutes` is 60
- **THEN** the loop makes no inventory and the hosts keep the state the last inventory gave them

#### Scenario: Update checks off

- **WHEN** `runner.updateCheckMinutes` is 0
- **THEN** the loop makes the inventory only when it starts

### Requirement: Hosts are probed in parallel

The inventory SHALL probe every listed host at the same time, so that it takes about as long as its slowest host and never the sum of all hosts. Each host's probe SHALL end within 5 minutes; when its limit passes, the step it was on fails, which gives the host's reason.

#### Scenario: Three hosts

- **WHEN** three hosts are listed and their probes take 2, 3 and 40 seconds
- **THEN** the inventory ends about 40 seconds after it started

#### Scenario: Host that hangs

- **WHEN** one of two hosts never answers
- **THEN** the inventory ends no later than 5 minutes after it started, with the other host's state and the hanging host out

### Requirement: The target version

The inventory SHALL bring every listed host to the target version: at the loop's start, the version of the copy the loop runs; after an update check that reports `current` or `installed`, the version that check reports as installed on the loop's machine; after any other check (`held`, `skipped`, `failed` or `off`), the version of the copy the loop runs. Holds SHALL never be asked or recorded for a host, and the hosts' own accepted holds SHALL be neither read nor changed.

#### Scenario: New release at an update check

- **WHEN** the loop runs 3.8.0, and its update check installs 3.9.0, which declares no hold
- **THEN** the inventory after that check brings every listed host to 3.9.0, while the loop keeps running 3.8.0 until it restarts

#### Scenario: Held release

- **WHEN** the loop runs 3.8.0, and its update check installs 3.9.0, which declares a hold nobody accepted
- **THEN** the target is 3.8.0, and no host is updated to 3.9.0

#### Scenario: Hold accepted on the loop's machine

- **WHEN** the person accepted the hold of 3.9.0 at `/autonomous:loop-restart`, and the restarted loop runs 3.9.0
- **THEN** the inventory at its start brings the hosts to 3.9.0 without asking that hold on any host

### Requirement: Bringing a host to the target version

The inventory SHALL read the host's user-scope install of the plugin from the marketplace the loop's own install comes from, and install nothing when its version is the target. Otherwise it SHALL refresh that marketplace on the host, and only when it then offers the target run `claude plugin update` there at user scope, never with `-y` or `--accept-command`. The host passes only when its install is then the target.

#### Scenario: Host one release behind

- **WHEN** the target is 3.9.0, the host has 3.8.0 installed, and its refreshed marketplace offers 3.9.0
- **THEN** the inventory updates the host's install to 3.9.0 and goes on with its checks

### Requirement: A loop that does not run from an installed copy

A loop that does not run from an installed copy SHALL install nothing on any host. A host SHALL pass the install check then only when it already has a user-scope install of the plugin whose version is the target, from any marketplace, and SHALL otherwise be left out with `plugin install failed`, saying the loop does not run from an installed copy.

#### Scenario: Loop from a checkout

- **WHEN** the loop runs from a repository checkout whose plugin version is 3.9.0, and a host has 3.8.0 installed
- **THEN** the inventory installs nothing and leaves the host out with `plugin install failed`, saying the loop does not run from an installed copy

### Requirement: Host runner from a checkout, for tests

When the environment variable `AUTONOMOUS_HOST_RUNNER` is set in the loop's process, the inventory SHALL install nothing on any host and SHALL run the host status mode on each host from the step runner at that path, a path on the host where `~` is the host's home directory. It SHALL then pass every host's install check, and SHALL say on the inventory line that the hosts run from that path. The variable is meant for testing a branch before its release; the shipped commands never set it.

#### Scenario: QA of a branch

- **WHEN** the loop runs with `AUTONOMOUS_HOST_RUNNER` set to `~/src/autonomous/plugins/autonomous/src/run.ts`, and each listed host has that checkout
- **THEN** the inventory installs nothing, runs `--host-status` from that file on each host, and its line says the hosts run from that path

#### Scenario: Path missing on a host

- **WHEN** `AUTONOMOUS_HOST_RUNNER` is set and one host has no file at that path
- **THEN** that host is out with `version unreadable` and the command's message, and the next inventory probes it again

### Requirement: The inventory prepares no host

The inventory SHALL never add a marketplace on a host, install the plugin where it is missing, or install a version other than the target. A host it cannot bring to the target version SHALL be left out with `plugin install failed`.

#### Scenario: Release published between the two checks

- **WHEN** the target is 3.9.0, the host has 3.8.0 installed, and its refreshed marketplace already offers 3.10.0
- **THEN** the inventory installs nothing on the host and leaves it out with `plugin install failed`, naming 3.10.0 offered and 3.9.0 wanted

#### Scenario: Plugin missing on the host

- **WHEN** the host has no user-scope install of the plugin from that marketplace
- **THEN** the inventory installs nothing and leaves the host out with `plugin install failed`, saying the plugin is not installed there

### Requirement: The reasons a host is left out

The inventory SHALL take a host through these checks in this order and stop at the first that fails, which gives the host's one reason: it is reached (`unreachable`); its plugin is brought to the target version (`plugin install failed`); its host status answer is read with a schema the loop knows (`version unreadable`); its login has an email address (`not logged in`); its machine scope is read (`scope unreadable`); its quota gate advances (`no quota`).

#### Scenario: Unreachable host

- **WHEN** Rex cannot reach the host `laptop`
- **THEN** `laptop` is out with `unreachable` and Rex's message, and no other check runs for it

#### Scenario: Status command that fails

- **WHEN** the host status command exits non-zero, or prints no valid object
- **THEN** the host is out with `version unreadable` and the command's message, and the next inventory probes it again

#### Scenario: Status from a newer schema

- **WHEN** the host's status answer carries the schema `autonomous.host-status.v2`, which the loop does not read
- **THEN** the host is out with `version unreadable`, naming that schema

### Requirement: A failed launch leaves the host out

Between inventories, a failed launch SHALL also leave a host out, as `launch failed`, which no check gives.

#### Scenario: Launch that fails between inventories

- **WHEN** a launch on `studio` fails between two inventories
- **THEN** `studio` is out as `launch failed`

### Requirement: A host in the inventory

A host that passes every check SHALL be in the inventory, with its version, its scope and its account. A host left out SHALL carry exactly one reason, with its detail as one plain line.

#### Scenario: Quota exhausted

- **WHEN** the host's quota gate reports `wait` because its weekly window is exhausted
- **THEN** the host is out with `no quota` and the gate's reason

#### Scenario: Quota not evaluable

- **WHEN** the host's quota gate reports `not-evaluable` because OpenUsage cannot be run there
- **THEN** the host is out with `no quota` and the gate's reason

#### Scenario: Scope unreadable

- **WHEN** `chezmoi data` on the host has no `machineType`
- **THEN** the host is out with `scope unreadable` and the reason, since no task could be dispatched to it safely

### Requirement: How long a host stays out

A host left out SHALL stay out until the next inventory, which probes it again, except one out for `no quota`, which SHALL be in again once an iteration's `status` call finds that its quota gate advances. A host on which a launch failed SHALL be out as `launch failed`, a reason no probe gives, until the next inventory.

#### Scenario: Host back after a reboot

- **WHEN** `laptop` was unreachable at the loop's start and answers at the next update check
- **THEN** the inventory after that check probes it and puts it in

#### Scenario: Quota back between inventories

- **WHEN** `studio` was left out for `no quota` at the loop's start, update checks are off, and the `status` call of a later iteration finds its quota gate advancing
- **THEN** `studio` is in from that iteration on

#### Scenario: Quota spent between inventories

- **WHEN** `studio` is in and the `status` call of an iteration finds its weekly window exhausted
- **THEN** that iteration dispatches nothing to `studio`, and a later one can once the window resets

#### Scenario: Launch that failed

- **WHEN** a launch on `studio` fails 20 minutes before the next inventory
- **THEN** `studio` is out as `launch failed` for those 20 minutes, and that inventory probes it

### Requirement: A host whose status schema the loop does not read stays out

A host whose status answer carries a schema the loop does not read SHALL stay out until the loop's process ends: later inventories of that process SHALL not probe it, but SHALL report it again.

#### Scenario: Host on a status schema the loop cannot read

- **WHEN** a host is left out at an inventory because its status answer carries `autonomous.host-status.v2`
- **THEN** every later inventory of the same loop process reports it out with `version unreadable` without probing it, and a restarted loop probes it again

#### Scenario: Release that changes the status schema

- **WHEN** the loop runs 3.8.0, which reads `autonomous.host-status.v1`, and the inventory after an update check brings a host to 3.9.0, whose status answer is `autonomous.host-status.v2`
- **THEN** the host is out with `version unreadable` until the loop restarts on 3.9.0, whose inventory at its start reads the host and puts it in

### Requirement: The inventory lives in the loop's memory

The inventory SHALL be kept only in the memory of the loop's process and SHALL never be read back from disk. No state file and no tracker SHALL hold it; only its report reaches `loop.log`, as its lines or, with JSON output, as one record holding each host's state, as the requirement "When the inventory lines are recorded" says. A restarted loop SHALL make the inventory again at its start.

#### Scenario: Restart

- **WHEN** the loop restarts after an update
- **THEN** the new process holds no inventory until it makes one at its start

### Requirement: Inventory lines

After each inventory, the loop SHALL record the line `<time> ⌂ hosts: <in> of <listed> in`, then one detail line per listed host in configuration order, indented by two spaces: `⌂ <label> in · autonomous <version> · <scope> · <email>` for a host that is in, and `⚠ <label> out: <reason>: <detail>` for a host that is out.

#### Scenario: One host in, one out

- **WHEN** the inventory ends at 10:38 with `studio` in, on 3.9.0, scope `work`, and `laptop` unreachable
- **THEN** the loop records `10:38 ⌂ hosts: 1 of 2 in`, then `  ⌂ studio in · autonomous 3.9.0 · work · ` and the account's email address, then `  ⚠ laptop out: unreachable:` and Rex's message

### Requirement: When the inventory lines are recorded

The inventory's lines SHALL be recorded together: at the start, in a record of their own after the start line; after an update check, in the record of that iteration, after the check's lines. Their time SHALL be when the inventory ended. They SHALL also go to the loop's standard output and log as every notice does.

#### Scenario: Inventory at the start

- **WHEN** a loop with one host listed starts at 10:37 and its inventory ends at 10:38
- **THEN** its notices hold the start line, then the inventory's lines at 10:38, then the step lines of its first iteration

### Requirement: A stop during the inventory

When a stop is requested while the inventory runs, the loop SHALL record none of the inventory's lines and stop as the stop requires, without waiting for the hosts' probes to end.

#### Scenario: Stop while a host updates

- **WHEN** `/autonomous:loop-stop` signals the loop while the inventory updates a host's plugin
- **THEN** the loop records its stop line and no inventory line
