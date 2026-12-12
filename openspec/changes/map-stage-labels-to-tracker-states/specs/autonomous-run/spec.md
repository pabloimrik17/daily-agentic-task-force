## MODIFIED Requirements

### Requirement: The command does not reinterpret the report

The command SHALL relay the runner's output as-is and SHALL act only on a `handoff` or the mapping questions the report carries. When the report carries neither, the agent SHALL take no further action. When no answer is kept, or the agent cannot ask the user, the agent SHALL end after relaying the first report. The agent SHALL NOT ask a second round, compose a question or an option, retry an answer, or pass an answer the user did not give.

#### Scenario: Report without handoff

- **WHEN** the runner finishes without a `handoff`
- **THEN** the agent shows the report and ends the command

#### Scenario: Nobody to ask

- **WHEN** the report carries a handoff and the session cannot ask the user
- **THEN** the agent shows the report and ends the command without running the answer mode

## ADDED Requirements

### Requirement: State mappings in the bootstrap report

The bootstrap report SHALL show, per Linear team and for the Beads directory, the states it could map to, its saved mapping, its Git automation warning, and its mapping question when it has one. Label bootstrap mode SHALL save no mapping. A team or directory whose states cannot be read SHALL make its source not evaluable, naming the command.

#### Scenario: Mapping section

- **WHEN** the run is invoked with `--bootstrap-labels --json` and Linear has teams `DOT` and `MON`
- **THEN** the document lists, for `DOT` and `MON`, the states offered, the saved mapping or none, and any warning or question

#### Scenario: States unreadable

- **WHEN** reading team `MON`'s states fails
- **THEN** Linear is reported not evaluable naming the command, Beads and GitHub are still processed, and the process exits with code 3

### Requirement: The mapping round

When the bootstrap report carries mapping questions and the agent can ask the user, the agent SHALL ask them all in one round, as given, and SHALL run the runner once with `--apply` and one `--state-mapping <id>=<answer>` per kept answer: the non-null option's value, or the text the user typed, passed verbatim, never corrected or completed. A null choice passes nothing.

#### Scenario: Mapping questions answered

- **WHEN** the report carries mapping questions for `DOT` and `MON` and the user types `implement=3` for `DOT` and chooses the null option for `MON`
- **THEN** the agent runs the runner once with `--apply --state-mapping <id of DOT>=implement=3` only, relays that report and ends
