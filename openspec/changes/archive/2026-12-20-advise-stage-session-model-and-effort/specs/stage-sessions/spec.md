## MODIFIED Requirements

### Requirement: Session creation arguments

The session SHALL be created with the configured tool, in the workspace path, with the agent arguments the launch settled, and with an initial instruction that tells the agent to read the attempt's prompt file and follow it. The agent arguments SHALL be the stage's fixed arguments, or, for the Claude session of an advised stage, its session advice's pair. The prompt file SHALL carry the attempt id, the task, the stage's instructions, and the absolute path and expected content of the result marker. The session SHALL never be created with the tool's permission bypass.

#### Scenario: Prompt as a file

- **WHEN** a session is created for an attempt
- **THEN** the prompt file exists in the attempt directory before the session is created, and the initial instruction names its absolute path

#### Scenario: Advised arguments

- **WHEN** a `verify` attempt's session advice reads `sonnet` and `high`
- **THEN** its session is created with `--model sonnet --effort high`

### Requirement: Stage contract

A stage SHALL declare: its id, its emoji, its prerequisites, its prompt for a task, either fixed agent arguments or that its Claude session is advised, and its completion check against the task's tracker. A stage MAY also declare a check for a round that ended without a transition; a stage that declares none never accepts the result marker outcome `round-ended`. A stage's prerequisites SHALL be checked by `launch` before anything is written, and what they read at launch MAY be given to its prompt.

#### Scenario: Stage without prerequisites

- **WHEN** the `test` stage is launched
- **THEN** its prerequisites hold without any check

#### Scenario: Stage with rounds

- **WHEN** the `external-review` stage is registered
- **THEN** its contract declares both the completion check and the check of an ended round

#### Scenario: Fixed arguments

- **WHEN** the `test` stage is registered
- **THEN** its contract declares the fixed arguments `--model haiku --effort low`

### Requirement: The attempt keeps its agent arguments

The attempt's record SHALL hold the agent arguments its session was created with, as the launch settled them, so a later change to a stage or to the configuration does not change what an attempt reports. A record written before this requirement holds none and SHALL still be read.

#### Scenario: Grill-me attempt launched

- **WHEN** a grill-me attempt is launched with the `claude` tool and the advice switched off
- **THEN** its record holds `--model opus --effort high`

#### Scenario: Advised attempt launched

- **WHEN** a proposal attempt is launched and its advice reads `opus` and `xhigh`
- **THEN** its record holds `--model opus --effort xhigh`

#### Scenario: Older record

- **WHEN** a record without agent arguments is read
- **THEN** it parses, and its agent arguments read as not recorded
