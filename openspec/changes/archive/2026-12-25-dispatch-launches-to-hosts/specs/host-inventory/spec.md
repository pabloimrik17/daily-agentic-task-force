# Spec Delta

## MODIFIED Requirements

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

### Requirement: How long a host stays out

A host left out SHALL stay out until the next inventory, which probes it again, except one out for `no quota`, which SHALL be in again once an iteration's `status` call finds that its quota gate advances. A host on which a launch failed SHALL be out as `launch failed`, a reason no probe gives, until the next inventory. A host whose status answer carries a schema the loop does not read SHALL stay out until the loop's process ends: later inventories of that process SHALL not probe it, but SHALL report it again.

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

#### Scenario: Host on a status schema the loop cannot read

- **WHEN** a host is left out at an inventory because its status answer carries `autonomous.host-status.v2`
- **THEN** every later inventory of the same loop process reports it out with `version unreadable` without probing it, and a restarted loop probes it again

#### Scenario: Release that changes the status schema

- **WHEN** the loop runs 3.8.0, which reads `autonomous.host-status.v1`, and the inventory after an update check brings a host to 3.9.0, whose status answer is `autonomous.host-status.v2`
- **THEN** the host is out with `version unreadable` until the loop restarts on 3.9.0, whose inventory at its start reads the host and puts it in

### Requirement: The reasons a host is left out

The inventory SHALL take a host through these checks in this order and stop at the first that fails, which gives the host's one reason: it is reached (`unreachable`); its plugin is brought to the target version (`plugin install failed`); its host status answer is read with a schema the loop knows (`version unreadable`); its login has an email address (`not logged in`); its machine scope is read (`scope unreadable`); its quota gate advances (`no quota`). Between inventories, a failed launch SHALL also leave a host out, as `launch failed`, which no check gives.

#### Scenario: Unreachable host

- **WHEN** Rex cannot reach the host `laptop`
- **THEN** `laptop` is out with `unreachable` and Rex's message, and no other check runs for it

#### Scenario: Status command that fails

- **WHEN** the host status command exits non-zero, or prints no valid object
- **THEN** the host is out with `version unreadable` and the command's message, and the next inventory probes it again

#### Scenario: Status from a newer schema

- **WHEN** the host's status answer carries the schema `autonomous.host-status.v2`, which the loop does not read
- **THEN** the host is out with `version unreadable`, naming that schema
