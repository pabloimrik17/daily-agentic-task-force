# Spec Delta

## MODIFIED Requirements

### Requirement: Hosts that can take a task

A host SHALL be able to take a task when all of these hold: it is the local host, or it is another machine, in the inventory, that answered this iteration's `status` call; its quota gate advances; its scope is `work`, or the task is `personal`; exactly one of its repositories is inferred for the task; the task has no host, or this is it; and, for a Beads task on another machine, its Beads is in step.

#### Scenario: Personal task on a work host

- **WHEN** a `personal` task with no host is a candidate and `studio`, in the inventory with quota and the repository, has the scope `work`
- **THEN** `studio` can take it

#### Scenario: Work task on a personal loop machine

- **WHEN** the loop's machine is `personal`, `studio` is `work` and a `work` task has no host
- **THEN** `studio` can take it and the loop's machine cannot

#### Scenario: Repository only on the other host

- **WHEN** a task's repository is under `studio`'s workspace root and not under the loop machine's
- **THEN** `studio` can take it and the loop's machine cannot

#### Scenario: Beads task

- **WHEN** a Beads task with no host is a candidate and `studio` is in the inventory
- **THEN** `studio` can take it when its Beads database is in step, by the same rules as a task of another source

#### Scenario: Beads not in step on the host

- **WHEN** a Beads task with no host is a candidate and `studio` answered that its Beads pull failed
- **THEN** only the loop's machine can take it, and the reason for `studio` names Beads and the failure

### Requirement: A task whose host is out is excluded

A task whose host is out, did not answer, has no quota or is no longer listed SHALL be excluded as **its host is out**. Unless Beads makes it no host, so SHALL one whose host is in but could not check it, its run lock held or a read failed, or, unless the reason is the repository, left it out of its answer or checked it for another stage. The exclusion SHALL name the host and the reason, apply after blocked and split and before every check of a repository or a wait, and not make the task stuck.

#### Scenario: Host unreachable

- **WHEN** `linear:DOT-9`'s host is `studio` and `studio` does not answer
- **THEN** the task is excluded as its host is out, with `studio` and `unreachable`, and another candidate can be selected in the same iteration

#### Scenario: Host back

- **WHEN** `studio` answers in a later iteration and nothing else excludes the task
- **THEN** the task is a candidate, and dispatch sends it to `studio`

#### Scenario: Host in that could not check the task

- **WHEN** `linear:DOT-9`'s host is `studio`, which is in with quota, and another run holds the run lock of `studio` when it answers the `status` call
- **THEN** the task is excluded as its host is out, with `studio` and the run lock held there, is not stuck, and another candidate can be selected in the same iteration

### Requirement: A task no host can take is excluded

In an iteration of a loop with hosts listed, a task SHALL be excluded as **no host**, with each host's reason, when it has no host and none can take it, or its host is in with quota but refuses its scope or, for a Beads task, is not in step for a reason other than a held run lock. This comes after every other exclusion but no free slot and scope not accepted, and SHALL NOT make the task stuck. When the task's host lacks its repository, the exclusion SHALL be repository, from that host's answer.

#### Scenario: No work host

- **WHEN** the loop's machine is `personal`, `studio` is `work` and out as `not logged in`, and a `work` task is otherwise a candidate
- **THEN** the task is excluded as no host, saying that this machine is `personal` and that `studio` is out: not logged in

#### Scenario: The task's host no longer accepts its scope

- **WHEN** the loop's machine is `personal`, a task's host is `studio`, which is in with quota and is now `personal`, and the task was relabelled `work`
- **THEN** the task is excluded as no host, with each host's reason, and is not stuck

#### Scenario: Another candidate goes on

- **WHEN** one candidate is excluded as no host and another can go to the loop's machine
- **THEN** the second is selected and launched in the same iteration

#### Scenario: Beads not in step on the task's host

- **WHEN** the host of `beads:X-12` is `studio`, which is in with quota and answered that its Beads pull failed
- **THEN** the task is excluded as no host, with `studio` and that failure, is not stuck, and is a candidate again once `studio` answers that Beads is in step

## ADDED Requirements

### Requirement: A Beads task its own host cannot take

Unless another run holds the run lock of its host, a Beads task whose host is in with quota SHALL be excluded as **no host**, and not as its host is out, when Beads is not in step there or that host reads the task differently, as `host-beads-sync` says. Every other exclusion but its host is out, no free slot and scope not accepted SHALL come first, repository included.

#### Scenario: Run lock held on the host of a Beads task

- **WHEN** the host of `beads:X-12` is `studio`, which is in with quota, and another run holds the run lock of `studio` when it answers the `status` call
- **THEN** the task is excluded as its host is out, with the run lock held there, and not as no host

#### Scenario: Read differently on the task's host

- **WHEN** the host of `beads:X-12` is `studio`, which answered that `beads:X-12` is not an open task, and whose `status` answer leaves the task out
- **THEN** the task is excluded as no host, with `studio` and that answer, and is not stuck
