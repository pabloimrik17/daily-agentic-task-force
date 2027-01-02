# Spec Delta

## MODIFIED Requirements

### Requirement: Observed session state in Rex

For Rex, a terminal that no longer exists SHALL be `gone`; one whose agent exited, or no longer runs the agent, SHALL be `exited`; any other SHALL be `open`. When Rex holds a status of the agent, an open session SHALL need a person when any status is `blocked`, and SHALL be busy when any is `working`. `idle`, `done`, `error` and an unknown status SHALL be open and neither. An agent without one is a silent agent, whose state the title of its terminal gives.

#### Scenario: Blocked on a permission

- **WHEN** the agent of a started attempt reports `blocked`
- **THEN** the attempt is reported as open and needing a person, and nothing changes

#### Scenario: Working

- **WHEN** the agent reports `working` and its result marker exists
- **THEN** the attempt is not finalised

#### Scenario: Agent that reports no status

- **WHEN** the agent runs in the terminal, has reported no status, and the title of its terminal does not show its state
- **THEN** the session is open and busy

#### Scenario: Reported status and a title that differs

- **WHEN** the agent reports `working` and its terminal's title starts with `✳`
- **THEN** the session is open and busy, and the title is not read

#### Scenario: Terminal reset after a report

- **WHEN** the agent reported `done`, its terminal is then reset and has no title, and both proofs of its attempt hold
- **THEN** the agent is a silent agent whose state is unknown, and the attempt is reported as completing and as needing a person until the agent reports again

#### Scenario: Idle without a result

- **WHEN** the agent reports `idle` and no result marker exists
- **THEN** the attempt stays `started` and the report lists it as idle without a result

#### Scenario: Tab closed by hand

- **WHEN** the person closes the tab of a started attempt
- **THEN** the session is observed as `gone`

#### Scenario: Rex restarted and the agent resumed

- **WHEN** the Rex server restarts and brings the agent back in the same terminal
- **THEN** the session is observed as `open` under the same id

#### Scenario: Rex restarted and the agent did not resume

- **WHEN** the Rex server restarts and the terminal comes back as a plain shell
- **THEN** the session is observed as `exited`

## ADDED Requirements

### Requirement: State of a silent agent in Rex

For a silent Claude Code in an open Rex session, each observation SHALL read the terminal's title once. A title that starts with `◐` or `◑` SHALL mean that the agent works, and one that starts with `✳` that it does not. Any other title SHALL leave its state unknown. The session SHALL be busy when the agent works or its state is unknown, and not busy when it does not work.

#### Scenario: Silent agent that finished

- **WHEN** a silent agent's title starts with `✳` and both proofs of its attempt hold
- **THEN** the attempt is finalised in that run, and is not listed as needing a person

#### Scenario: Silent agent that works

- **WHEN** a silent agent's title starts with `◐` or `◑` and both proofs of its attempt hold
- **THEN** the attempt is reported as completing, and not as needing a person

#### Scenario: Silent agent with another title

- **WHEN** a silent agent's title is empty or starts with any other text, and a proof of its attempt is missing
- **THEN** the session is open and busy, and does not need a person

### Requirement: When the title of a silent agent counts

The title SHALL count only when Rex names the process that set it and that process is the agent in the terminal's foreground. A title that does not count, or that cannot be read, SHALL leave the agent's state unknown; it SHALL never finalise an attempt and SHALL NOT be an error of the run. The title of a silent Codex SHALL NOT be read, and its state SHALL be unknown.

#### Scenario: Title set by another process

- **WHEN** a silent agent's terminal has a title that starts with `✳`, set by the shell that started the agent, and both proofs hold
- **THEN** the attempt is not finalised and is reported as completing

#### Scenario: Title with no known owner

- **WHEN** Rex answers a title that starts with `✳` and names no process that set it
- **THEN** the agent's state is unknown and the session is busy

#### Scenario: Title cannot be read

- **WHEN** both proofs of a silent agent's attempt hold and reading the title fails
- **THEN** the attempt is reported as completing, its session is not removed, and the run reports no error for it

#### Scenario: Silent Codex

- **WHEN** a Codex agent has reported no status
- **THEN** its title is not read and the session is open and busy

### Requirement: Silent agent that needs a person

An open attempt of a silent agent SHALL be reported as needing a person when the agent does not work and a proof is missing, or when its state is unknown and both proofs hold. The attempt SHALL NOT change for it. The report SHALL give a reason that says the agent reports no status, on the attempt and where it lists who needs a person. An attempt whose task cannot be read, or whose stage this build does not implement, SHALL NOT be reported so.

#### Scenario: Stopped without a result

- **WHEN** a silent agent's title starts with `✳` and its attempt has no valid result marker
- **THEN** the attempt stays `started`, is not retained, and is listed under `needs a person` with a reason that says the agent reports no status

#### Scenario: Finished with an unknown state

- **WHEN** both proofs of a silent agent's attempt hold and its title starts with none of the known symbols
- **THEN** the attempt is reported as completing and as needing a person, with a reason that says the agent reports no status

#### Scenario: Task that cannot be read

- **WHEN** a silent agent's title starts with `✳`, its marker is valid and reading the task fails
- **THEN** the run reports the failure, and the attempt is not reported as needing a person

#### Scenario: Stage this build does not implement

- **WHEN** a silent agent's title starts with `✳` and the running build has no implementation of its attempt's stage
- **THEN** the attempt is reported as observed, and not as needing a person

#### Scenario: Same result in every form

- **WHEN** a host answers a `status` request for an attempt whose silent agent does not work and which has no valid marker
- **THEN** the answer and the `--json` report give the attempt as `started`, needing a person, with the same reason as the text report
