## MODIFIED Requirements

### Requirement: Read the open tasks of every enabled source

The step SHALL read every task that is not closed, through each tracker's own CLI: Linear across all teams, excluding completed, canceled and duplicate states; Beads from the configured directory, status open or in progress, or any status the Beads state mapping names; GitHub, open issues of each configured repository. Each CLI's output SHALL be validated strictly before use.

#### Scenario: All sources readable

- **WHEN** the three CLIs return valid output
- **THEN** every open task of every enabled source is considered
