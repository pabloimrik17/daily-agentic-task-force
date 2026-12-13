## MODIFIED Requirements

### Requirement: Contents of the configuration file

The configuration file SHALL hold: per source, whether it is enabled, its aliases and structural rules, the Beads directory and the GitHub repository list, and, optionally, the state mappings of the Linear teams and of the Beads directory; the judgement settings — model, effort, confidence threshold, tasks judged per run, tasks per batch; the selection settings — model and effort; and the optional session, workspace, naming, runner and review settings.

#### Scenario: Settings read from the file

- **WHEN** the file sets the GitHub repository list and the judgement confidence threshold
- **THEN** both values are taken from the file
