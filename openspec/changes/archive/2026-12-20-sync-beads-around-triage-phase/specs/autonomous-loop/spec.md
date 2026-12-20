# Spec Delta

## MODIFIED Requirements

### Requirement: The command relays only notices

`/autonomous:loop --apply` SHALL start the loop in the background, wait for notices in the background, show each notice verbatim, the start line and the step lines included, and wait again from the new count. Once the loop has started it SHALL NOT read the iteration log or add any text of its own, and SHALL stop waiting after a stop notice. The update check, the rounds of questions and the triage push before the loop starts, and the restart that answers a restart line, are the only other things the command does. The restart runs the triage push after its own rounds of questions, unless it was given `--no-handoff`.

#### Scenario: Quiet day

- **WHEN** the loop runs for a day and no iteration launches, finalises, retains, marks or tells anything
- **THEN** the agent that started it receives the start line, the step lines of the first iteration, one summary line per iteration and nothing else

#### Scenario: Notice relayed

- **WHEN** the wait prints the detail line `✔ linear:DOT-98 grill-me → proposal`, indented by two spaces, and `next: 4`
- **THEN** the agent shows that line, with its indentation, and waits again with `--notices 4`

#### Scenario: Restart after a release

- **WHEN** the wait prints a restart line
- **THEN** the agent shows it and runs `/autonomous:loop-restart --no-handoff` instead of waiting again

#### Scenario: Start and step lines relayed

- **WHEN** the wait prints `10:37 ▷ loop started · first iteration running` and `next: 1`, and the next wait prints `10:37 ⋯ reconcile · 4 open attempts` and `next: 2`
- **THEN** the agent shows each line verbatim, adds no text of its own, and waits again with `--notices 1`, then `--notices 2`

#### Scenario: Triage push before the loop starts

- **WHEN** the user answered triage questions before the loop started
- **THEN** the agent runs the triage push once, before it starts the loop
