## ADDED Requirements

### Requirement: The relay

Each time the command shows a runner's report, it SHALL put the runner's stdout and stderr in one code block, as-is: every line in full, however long, the `handoff:` and `mapping questions:` lines included. The line after the block SHALL give the runner's exit code and its meaning, and no sentence. Outside the block and that line, the reply SHALL hold at most one short sentence, which neither restates nor contradicts the report and is the only place for an explanation.

#### Scenario: Block and exit code

- **WHEN** the runner prints a report ending in a `handoff:` line and exits with code 2
- **THEN** the reply holds a code block whose lines are the runner's output, the `handoff:` line in full, and the line after the block gives exit code 2

#### Scenario: One sentence of the command's own

- **WHEN** the session cannot ask and the reply opens with "AskUserQuestion is not available, so no question was asked." before the block and the exit-code line
- **THEN** the reply follows the relay

#### Scenario: Two sentences

- **WHEN** the reply opens with "AskUserQuestion is not available. Full report:" before the block
- **THEN** the reply breaks the relay: "Full report:" is a second sentence

#### Scenario: A sentence on the exit-code line

- **WHEN** the reply holds the block and the line after it reads "Exit code: 2. Nothing was asked."
- **THEN** the reply breaks the relay: the exit-code line holds a sentence

#### Scenario: A line changed

- **WHEN** a line of the block differs from the runner's output, such as a `handoff:` line whose JSON was shortened, retyped or replaced by `[...]`
- **THEN** the reply breaks the relay, whatever text surrounds the block

#### Scenario: Exit code missing

- **WHEN** the reply holds the block and no line after it gives the exit code
- **THEN** the reply breaks the relay

#### Scenario: Every relay of the command

- **WHEN** the command shows the first report, the report of answer mode, the triage push's output in the last message, or a report of state mapping mode in the mapping round
- **THEN** each of them follows the relay

## MODIFIED Requirements

### Requirement: The command does not reinterpret the report

The command SHALL relay the runner's output as The relay says, as-is in its code block, and act only on a `handoff`, the mapping questions the report carries, or the triage push that follows answer mode; otherwise it takes no further action. When no answer is kept or it cannot ask, it SHALL end after the first report. Outside the mapping round it SHALL NOT ask a second round, compose a question, retry an answer, or pass an answer the user did not give.

#### Scenario: Report without handoff

- **WHEN** the runner finishes without a `handoff`
- **THEN** the agent shows the report and ends the command

#### Scenario: Nobody to ask

- **WHEN** the report carries a handoff and the session cannot ask the user
- **THEN** the agent shows the report and ends the command without running the answer mode

### Requirement: Single handoff round

When the report carries a `handoff` and the agent can ask the user, the agent SHALL run a single round. It SHALL ask every question of the handoff in one round, with the header, question text, option labels and descriptions, and multi-choice setting as given, never rewording, reordering or adding to them. When at least one answer was kept, it SHALL run the runner once with `--apply`, the kept answers, and `--json` when the user gave it, and relay its output as The relay says. It SHALL then run the triage push once and end. When the triage push runs, the command's last message SHALL relay the first report, answer mode's output and the triage push's output as The relay says, each in its own code block followed by its exit code (when the push reached the Bash tool's timeout, its one line stands in place of its code block), and SHALL hold at most one short sentence outside them.

#### Scenario: Handoff answered

- **WHEN** the report carries a handoff with two questions and the user picks an option for each
- **THEN** the agent runs the runner once in answer mode with both answers, relays that report, runs the triage push once and ends

#### Scenario: Last message after the triage push

- **WHEN** the triage push ends a run's handoff round
- **THEN** the last message holds the first report, answer mode's output and the triage push's output, each in its own code block followed by its exit code, and at most one short sentence outside them
