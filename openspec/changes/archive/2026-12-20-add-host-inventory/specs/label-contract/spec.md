## MODIFIED Requirements

### Requirement: Optional configuration blocks with shipped defaults

The configuration file MAY omit the `sessions`, `workspace`, `naming`, `runner`, `review`, `merge`, `obsolescence`, `hosts` and `advice` blocks or any key inside them. The plugin SHALL ship a defaults file for those blocks, and a key absent from the user's file SHALL take the shipped value, key by key. A key present in the user's file SHALL still be validated strictly, and an unknown key is still an error. Every run SHALL report the keys that took a shipped default.

#### Scenario: Block omitted

- **WHEN** the file has no `sessions` block
- **THEN** every `sessions` key takes the shipped default and the report lists them

#### Scenario: One key set

- **WHEN** the file sets `sessions.tool` only
- **THEN** that value is used and the other `sessions` keys take the shipped defaults

#### Scenario: Mistyped optional key

- **WHEN** the file sets `naming.effort` to `"fast"`
- **THEN** the configuration is rejected with the path `naming.effort`

#### Scenario: Runner block omitted

- **WHEN** the file has no `runner` block
- **THEN** every `runner` key takes the shipped default and the report lists them

#### Scenario: Review block omitted

- **WHEN** the file has no `review` block
- **THEN** every `review` key takes the shipped default and the report lists them

#### Scenario: Merge block omitted

- **WHEN** the file has no `merge` block
- **THEN** every `merge` key takes the shipped default and the report lists them

#### Scenario: Obsolescence block omitted

- **WHEN** the file has no `obsolescence` block
- **THEN** `obsolescence.fullJudgementAfterDays` takes the shipped default of 30 and the report lists it

#### Scenario: Advice block omitted

- **WHEN** the file has no `advice` block
- **THEN** the advice is on, judged with `sonnet` at `medium`, every stage takes its shipped default pair unpinned, and the report lists the keys

#### Scenario: One stage pinned

- **WHEN** the file sets `advice.stages.implement.pin` to true and nothing else in `advice`
- **THEN** `implement` is pinned to its shipped default pair, and every other `advice` key takes its shipped default

#### Scenario: Advice for an unknown stage

- **WHEN** the file sets `advice.stages.test`
- **THEN** the configuration is rejected with the path `advice.stages.test`

#### Scenario: Hosts block omitted

- **WHEN** the file has no `hosts` block
- **THEN** `hosts` takes the shipped default `[]` and the report lists it

### Requirement: Contents of the configuration file

The configuration file SHALL hold: per source, whether it is enabled, its aliases and structural rules, the Beads directory and the GitHub repository list, and, optionally, the state mappings of the Linear teams and of the Beads directory; the judgement settings — model, effort, confidence threshold, tasks judged per run, tasks per batch; the selection settings — model and effort; and the optional session, workspace, naming, runner, review, merge, obsolescence, hosts and advice settings.

#### Scenario: Settings read from the file

- **WHEN** the file sets the GitHub repository list and the judgement confidence threshold
- **THEN** both values are taken from the file

## ADDED Requirements

### Requirement: Hosts setting

The configuration MAY hold `hosts`, a list of objects, each with exactly one key, `label`: a non-empty Rex host label. Its shipped default SHALL be `[]`. A label SHALL appear at most once, compared without regard to case, as Rex compares host labels. A `hosts` list in the user's file replaces the shipped one whole.

#### Scenario: Two hosts

- **WHEN** the file sets `"hosts": [{ "label": "studio" }, { "label": "laptop" }]`
- **THEN** the configuration is accepted, with the two hosts in that order

### Requirement: Invalid hosts setting

Any other key in a `hosts` entry, an entry that is not an object, a missing, empty or non-string `label`, or a repeated label SHALL reject the configuration with the path of the offending value.

#### Scenario: Unknown key in an entry

- **WHEN** the file sets `"hosts": [{ "label": "studio", "enabled": true }]`
- **THEN** the configuration is rejected with the path `hosts[0].enabled`

#### Scenario: Repeated label

- **WHEN** the file sets `"hosts": [{ "label": "studio" }, { "label": "Studio" }]`
- **THEN** the configuration is rejected with the path `hosts[1].label`

#### Scenario: Empty label

- **WHEN** the file sets `"hosts": [{ "label": "" }]`
- **THEN** the configuration is rejected with the path `hosts[0].label`
