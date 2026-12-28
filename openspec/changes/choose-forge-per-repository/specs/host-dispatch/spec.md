# Spec Delta

## MODIFIED Requirements

### Requirement: A launch that waits on a host

After a `waits` answer, the iteration's `launch` SHALL be `wait` with the host and the reason, and no other task SHALL be launched. When a prerequisite is unmet, or could not be read in two launches in a row (at most 3 such tasks per host), that host SHALL NOT be able to take the task at that stage until the next inventory. A forge failure there SHALL count as a prerequisite that could not be read, but not among the 3. While no other host can take it, the task SHALL be excluded as prerequisites with the host's reason, and so be stuck.

#### Scenario: Prerequisite missing on one host

- **WHEN** `studio` answers that a prerequisite of `linear:DOT-9`, which has no host, fails, and the loop's machine can take the task
- **THEN** the next iteration can launch it on the loop's machine

#### Scenario: Prerequisite missing on the task's host

- **WHEN** the same answer comes from the task's host
- **THEN** the next iteration tells the task as stuck, naming `studio` and the prerequisite, and selects another candidate

#### Scenario: Forge failure twice on one host

- **WHEN** `studio` answers two launches in a row of `linear:DOT-9` with a forge failure, such as `twg` with no login there, and no other host can take the task
- **THEN** the first answer makes no task stuck, and after the second the next iteration tells the task as stuck, naming `studio` and the reason, and selects another candidate

#### Scenario: Forge failure twice and another host

- **WHEN** `studio` answers the same twice, the task has no host and `laptop` can take it
- **THEN** the task is not stuck, and the next iteration can launch it on `laptop`
