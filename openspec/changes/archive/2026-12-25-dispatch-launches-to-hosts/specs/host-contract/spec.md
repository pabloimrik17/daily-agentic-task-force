# Spec Delta

## MODIFIED Requirements

### Requirement: The host contract

The plugin SHALL reach a host other than the local host only through the host contract, which offers three operations on a host named by its Rex label: run a command and return its exit code and its answer; copy a file from the loop's machine to the host, or back. The host contract SHALL be separate from the session manager's contract and SHALL NOT create, observe or remove the sessions that contract launches. Its Rex implementation SHALL address a host as `rex -S <label>`.

#### Scenario: Command on a host

- **WHEN** the inventory runs `claude plugin list --json` on the host `studio`
- **THEN** it goes through the host contract, which runs it on `studio` through Rex and returns its exit code and its output

#### Scenario: Session manager unchanged

- **WHEN** a host is listed in the configuration
- **THEN** the session manager's contract and its Rex implementation are unchanged, and a session the loop launches on another host is created there by that host's own runner, through its own session manager

## ADDED Requirements

### Requirement: The command runs as in the person's terminal

The block that runs a command SHALL be an interactive one, as a terminal the person opens in Rex on that host, so that the command finds what that terminal finds. A host whose startup files end the shell or wait for input SHALL make the operation fail.

#### Scenario: Tool that only an interactive shell finds

- **WHEN** the host contract runs `openspec --version` on `studio`, where only the person's interactive startup files add `openspec` to the `PATH`
- **THEN** the command finds `openspec` and returns its version with exit code 0

#### Scenario: Startup file that ends the shell

- **WHEN** a startup file on `studio` ends the shell before the command runs
- **THEN** the operation fails with a reason that names `studio`, which the inventory shows as that host's reason

#### Scenario: Startup file that waits for input

- **WHEN** a startup file on `studio` waits for input
- **THEN** the operation fails at its time limit

### Requirement: A closed cleanup block keeps the answer

When the host contract cleans up and Rex says that a block is already closed, it SHALL take the block as gone, and SHALL NOT replace the command's answer with that failure.

#### Scenario: Block that closes while the contract waits for it

- **WHEN** a command on `studio` has answered and Rex says that the block which removes its files is closed
- **THEN** the host contract returns the command's exit code and output
