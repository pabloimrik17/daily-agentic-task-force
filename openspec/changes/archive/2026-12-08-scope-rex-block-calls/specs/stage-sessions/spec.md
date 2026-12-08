## MODIFIED Requirements

### Requirement: A managed session in Rex

A managed session in Rex SHALL be one tab that holds one terminal, titled with the session's title, and identified by the terminal's id. It SHALL be opened without taking the focus, and SHALL stay after the agent exits until the runner removes it. Removing it SHALL close that tab only; the runner SHALL never close a Rex session. The runner SHALL reach the terminal in whichever Rex session holds it, wherever the runner was started.

#### Scenario: Launch while the person works in Rex

- **WHEN** a session is launched in the Rex session the person is looking at
- **THEN** the tab the person had active is still the active one

#### Scenario: Agent exits

- **WHEN** the agent of a Rex managed session exits
- **THEN** its tab is still there, its screen can be captured, and the session is observed as `exited`

#### Scenario: Last managed tab removed

- **WHEN** the runner removes the only tab of a Rex session it created
- **THEN** the tab is closed and the runner asks Rex to close no session

#### Scenario: Tab moved to another Rex session

- **WHEN** the person moves the tab of a started attempt to another Rex session
- **THEN** the attempt is still observed by the terminal's id, and nothing changes

#### Scenario: Runner started from a pane of another Rex session

- **WHEN** the runner is started from a terminal of one Rex session, and an attempt's session is placed in another Rex session
- **THEN** the session is created and started, and the attempt is `started` with no "not found" error

#### Scenario: Live terminal in another Rex session

- **WHEN** the runner is started from a terminal of one Rex session, and a started attempt's agent still runs in a terminal of another Rex session
- **THEN** the session is observed as `open`, not `gone`, and its screen can be captured

#### Scenario: Tab removed from another Rex session

- **WHEN** the runner is started from a terminal of one Rex session, and it removes an attempt's tab in another Rex session
- **THEN** that tab is closed

#### Scenario: Closed terminal seen from another Rex session

- **WHEN** the runner is started from a terminal of one Rex session, and an attempt's terminal no longer exists in any Rex session
- **THEN** the session is observed as `gone`, and removing it counts as done
