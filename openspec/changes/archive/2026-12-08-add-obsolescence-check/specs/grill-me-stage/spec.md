## MODIFIED Requirements

### Requirement: Grill-me prerequisites

Before launch writes anything, the stage SHALL check five things. The configured session tool is `claude`. Claude Code's plugin registry lists the `mattpocock-skills` plugin. Its `grill-with-docs` and `handoff` skills are found by name under the plugin's install path, whatever their version or category directory. The task's stage label does not lag, and its last definition can be read, as the obsolescence check defines both. A failed check SHALL be a reason naming what is missing.

#### Scenario: Codex configured

- **WHEN** `sessions.tool` is `codex` and a grill-me unit is launched
- **THEN** `launch` waits with a reason saying that grill-me runs only with `claude`, and nothing is written

#### Scenario: Plugin not installed

- **WHEN** the plugin registry has no `mattpocock-skills` entry
- **THEN** `launch` waits with a reason naming the plugin

#### Scenario: Skill missing

- **WHEN** the installed plugin has `grill-with-docs` but no `handoff` skill
- **THEN** `launch` waits with a reason naming `handoff`

#### Scenario: New plugin version

- **WHEN** the plugin is updated and its skills move to another version directory
- **THEN** the skills are still found through the install path the registry gives

#### Scenario: Lagging stage label

- **WHEN** a task in `grill-me` has a pull request from its branch that is merged
- **THEN** `launch` waits with a reason naming `grill-me` and the merged pull request, and nothing is written

### Requirement: A closed task ends the grill

When the human decides to close the task instead of defining it, whether or not the obsolescence check proposed it, the prompt SHALL tell the agent to close it with close mode, as done or by cancellation. It SHALL then skip persist mode, the transition, pull-request mode and log mode, write the result marker with a summary saying the task was closed, and stop.

#### Scenario: Task closed in the grill

- **WHEN** a grill-me prompt is written
- **THEN** it tells the agent, when the human closes the task, to run close mode, skip persist mode, the transition, the pull request and the logbook entry, and write the result marker

#### Scenario: Close mode fails

- **WHEN** close mode exits 3 after the human confirmed the close
- **THEN** the prompt's instructions have the agent tell the human what failed and write no result marker
