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
