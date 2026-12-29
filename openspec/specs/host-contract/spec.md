# host-contract Specification

## Purpose
Defines the only way the plugin reaches a host other than the local one: running a command there and getting its answer, and copying files to and from it through Rex, without a visible block, within a time limit, and with a clear reason when the host cannot be reached.

## Requirements

### Requirement: The host contract

The plugin SHALL reach a host other than the local host only through the host contract, which offers three operations on a host named by its Rex label: run a command and return its exit code and its answer; copy a file from the loop's machine to the host, or back. The host contract SHALL be separate from the session manager's contract and SHALL NOT create, observe or remove the sessions that contract launches. Its Rex implementation SHALL address a host as `rex -S <label>`.

#### Scenario: Command on a host

- **WHEN** the inventory runs `claude plugin list --json` on the host `studio`
- **THEN** it goes through the host contract, which runs it on `studio` through Rex and returns its exit code and its output

#### Scenario: Session manager unchanged

- **WHEN** a host is listed in the configuration
- **THEN** the session manager's contract and its Rex implementation are unchanged, and a session the loop launches on another host is created there by that host's own runner, through its own session manager

### Requirement: No visible block on a host

A command run through the host contract SHALL run in a Rex terminal block that is never placed in a window, in a temporary Rex session that the host contract creates for that call, with no window, labelled `⌂ autonomous · desde <the loop's machine>`. The host contract SHALL remove that session, and with it the block, when the call ends, on every path: success, failure and time limit. No session the host contract created SHALL stay on the host.

#### Scenario: Probe of a host

- **WHEN** the inventory probes the host `studio`
- **THEN** no window of any Rex session on `studio` gains a block, and no block the probe created is left open after it

#### Scenario: Temporary session created for the call

- **WHEN** the host contract runs a command on `studio` from the machine `mac-mini`
- **THEN** it creates a session on `studio` with no window, labelled `⌂ autonomous · desde mac-mini`, and runs the command in a block of that session

#### Scenario: Session removed when the call ends

- **WHEN** a command on `studio` ends with exit code 0, ends with exit code 1, or hits its time limit
- **THEN** the host contract removes the session it created, and the host's session list holds no session the host contract created

### Requirement: The command finds bun

A command run through the host contract SHALL find `bun` in `~/.bun/bin` of the host's home directory when the `PATH` of the shell Rex starts lacks it, by adding that directory to the `PATH` of the command.

#### Scenario: Shell without bun on its PATH

- **WHEN** the host contract runs `bun --version` on `studio` and Rex's shell there does not have `~/.bun/bin` on its `PATH`
- **THEN** the command finds `bun` and returns its version with exit code 0

### Requirement: The answer of a command

The host contract SHALL return the command's exit code, standard output and standard error, which it keeps in files on the host and copies back, never read from the terminal's screen or from Rex's report of the block's end. A command whose exit code file is missing once its block has ended SHALL fail with a reason that says so. The host contract SHALL keep those files under `~/.cache/autonomous-hosts/` in the host's home and remove them once copied.

#### Scenario: Long answer

- **WHEN** a command on a host prints one JSON line longer than the terminal's width
- **THEN** the host contract returns that line whole

#### Scenario: Block gone before the loop reads it

- **WHEN** a command on a host exits at once and its block closes before the host contract waits for it
- **THEN** the host contract still returns the command's exit code and output from the files

#### Scenario: Failed command

- **WHEN** a command on a host prints a message to standard error and exits with code 1
- **THEN** the host contract returns exit code 1 and that message

### Requirement: Time limits

Every operation of the host contract SHALL have a time limit that its caller sets. An operation that does not end within it SHALL fail with a reason that names the host, the operation and the limit, and SHALL close the block it created, when it created one.

#### Scenario: Host that does not answer

- **WHEN** a command on `studio` has not ended 60 seconds after it started and its limit is 60 seconds
- **THEN** the operation fails with a reason that names `studio` and the 60-second limit, and the block is closed

### Requirement: An unreachable host

When Rex cannot reach the host, or the host's Rex server does not answer, the operation SHALL fail with a reason that says the host could not be reached and gives Rex's own message as one plain line.

#### Scenario: Host asleep

- **WHEN** the machine of the host `laptop` is asleep and the inventory probes it
- **THEN** the operation fails with a reason that says `laptop` could not be reached, followed by Rex's message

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
