## MODIFIED Requirements

### Requirement: The command does not reinterpret the report

The command SHALL relay the runner's output as-is and act only on a `handoff` or the mapping questions the report carries; otherwise it takes no further action. When no answer is kept or it cannot ask, it SHALL end after the first report. Outside the mapping round it SHALL NOT ask a second round, compose a question, retry an answer, or pass an answer the user did not give.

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

When the bootstrap report carries mapping questions and the agent can ask, it SHALL ask them in rounds of at most four, as given, and run the runner with `--apply` and one `--state-mapping <id>=<answer>` per kept answer, passed verbatim; a null choice passes nothing. When that report carries stage questions, it SHALL ask them the same way, collect every answer, and run the runner once more with all of them.

#### Scenario: Mapping questions answered

- **WHEN** the report carries mapping questions for `DOT` and `MON` and the user types `implement=3` for `DOT` and chooses the null option for `MON`
- **THEN** the agent runs the runner with `--apply --state-mapping <id of DOT>=implement=3` only, relays that report and ends

#### Scenario: Use this mapping

- **WHEN** the user chooses "Use this mapping" for `DOT`
- **THEN** the agent passes `--state-mapping <id of DOT>=proposed`

#### Scenario: Customize leads to stage questions

- **WHEN** the user chooses "Customize" for `DOT` and the runner's report carries the nine stage questions of `DOT`
- **THEN** the agent asks them in rounds of four (three rounds), then runs the runner once with every answer given

#### Scenario: Rounds of four

- **WHEN** a report carries nine stage questions
- **THEN** the agent asks four, four and one, and does not run the runner until all three rounds are answered
