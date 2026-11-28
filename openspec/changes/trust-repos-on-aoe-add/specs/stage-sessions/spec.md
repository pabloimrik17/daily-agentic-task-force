## ADDED Requirements

### Requirement: Session creation trusts the workspace

The session SHALL be created trusting the workspace's session manager hooks and project MCP servers, so creating it never asks for that trust. This trust SHALL NOT be the tool's permission bypass, which the session is still never created with.

#### Scenario: Workspace with a project MCP configuration not yet trusted

- **WHEN** a session is created in a workspace that has a project MCP configuration and whose path the session manager has never trusted
- **THEN** the session is created without asking anything, and the attempt reads `created`

#### Scenario: Trust is not the permission bypass

- **WHEN** a session is created for an attempt
- **THEN** the creation command trusts the workspace's hooks and project MCP servers and does not carry the tool's permission bypass

## MODIFIED Requirements

### Requirement: Session and workspace commands are bounded

Every session manager command SHALL be bounded by the plugin's CLI time limit, and workspace preparation by 120 s. A command that exceeds its limit SHALL count as failed. No session manager or workspace command SHALL wait for input: a command given no input SHALL read end of input, so a command that asks a question fails at once rather than at its limit.

#### Scenario: Worktree preparation hangs

- **WHEN** preparing the worktree takes longer than 120 s
- **THEN** the launch fails with a reason naming the workspace command, and no `taken` is written

#### Scenario: The session manager asks a question

- **WHEN** a session manager command asks a question on its standard input
- **THEN** it reads end of input, the command fails without waiting for the CLI time limit, and the failure reason carries the command's own message rather than a timeout
