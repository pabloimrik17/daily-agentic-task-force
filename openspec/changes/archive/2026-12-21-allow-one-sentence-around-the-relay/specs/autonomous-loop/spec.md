## ADDED Requirements

### Requirement: The dry iteration's relay

`/autonomous:loop` without `--apply` SHALL show the dry iteration's report as the requirement The relay of `autonomous-run` says: the runner's output as-is in one code block, the exit-code line after it, and at most one short sentence outside them. The relay of notices with `--apply` keeps its own rules.

#### Scenario: Dry iteration relayed

- **WHEN** `/autonomous:loop` runs without `--apply` and the dry iteration exits with code 2
- **THEN** the reply holds the report as-is in a code block, then a line that gives exit code 2, and at most one short sentence besides

#### Scenario: Notices unchanged

- **WHEN** `/autonomous:loop --apply` relays a batch of notices
- **THEN** the batch is shown with no text of the command's own, as before
