## ADDED Requirements

### Requirement: Supported session managers

The session manager SHALL be `rex` or `aoe`. A launch SHALL use the one the run selects: the `--session-manager` flag, else `sessions.manager` of the user's file, else the shipped default. Any other value of the setting SHALL be rejected by the configuration with its path.

#### Scenario: Unsupported manager

- **WHEN** the configuration sets `sessions.manager` to `tmux`
- **THEN** the configuration is rejected with the path of that key

#### Scenario: Neither flag nor setting

- **WHEN** the file has no `sessions.manager`, the run has no `--session-manager`, and a session is launched
- **THEN** the session is created in Rex, and the report lists `sessions.manager` among the keys that took a shipped default

#### Scenario: Flag over the file

- **WHEN** the file sets `sessions.manager` to `rex` and the run is given `--session-manager aoe`
- **THEN** the session is created in Agent of Empires

### Requirement: An attempt keeps its session manager

The attempt record SHALL hold the session manager that launched the attempt, written before the session is created. Every later action on the attempt's session (recovering, starting, observing, capturing and removing it) SHALL use that manager, whichever one the run selects.

#### Scenario: Attempt opened in Agent of Empires before the default changed

- **WHEN** `reconcile` runs with Rex selected and a started attempt's record names Agent of Empires
- **THEN** the attempt is observed through Agent of Empires, and no Rex command is run for it

#### Scenario: Attempts of both managers

- **WHEN** `reconcile` runs with one open attempt recorded in Rex and one recorded in Agent of Empires
- **THEN** each is observed through its own manager, and the report shows both

#### Scenario: Discard with the other manager selected

- **WHEN** an attempt recorded in Agent of Empires is discarded while the user's file selects Rex
- **THEN** its session is captured and removed through Agent of Empires

### Requirement: No fallback between session managers

When the selected session manager cannot be reached, `launch` SHALL create no session, in that manager or in the other, and the step SHALL be `not-evaluable` with a reason naming the command that failed. In `reconcile`, a manager that cannot be reached SHALL be an error of the attempts recorded in it only.

#### Scenario: Rex is not installed

- **WHEN** Rex is selected, the `rex` command is not found and a unit is selected for launch
- **THEN** the step is `not-evaluable` naming the `rex` command, no record, label or session is written, and nothing is created in Agent of Empires

#### Scenario: One manager down during reconcile

- **WHEN** `reconcile` runs, Agent of Empires cannot be reached, and open attempts are recorded in both managers
- **THEN** the attempts recorded in Agent of Empires are reported with the failed command and left unchanged, and the attempts recorded in Rex are reconciled

### Requirement: Session placement

The group of a managed session SHALL be decided by its session manager from the repository directory's name, compared case-insensitively with `/`, `_` and `-` read as spaces. Each manager SHALL use the existing group that matches, or else a new one named with the directory's name in sentence case. Without `--apply` nothing SHALL be created.

#### Scenario: Rex session of the project exists

- **WHEN** a session is launched in Rex for the repository `daily-agentic-task-force` and a Rex session is labelled `Daily agentic task force`
- **THEN** the managed session is a tab of that Rex session, and no Rex session is created

#### Scenario: No Rex session of the project

- **WHEN** a session is launched in Rex for the repository `daily-agentic-task-force` and no Rex session's label matches
- **THEN** a Rex session labelled `Daily agentic task force` is created, and the managed session is its tab

#### Scenario: Two Rex sessions match

- **WHEN** two Rex sessions have a label that matches the repository's name
- **THEN** the first in Rex's own order is used

#### Scenario: Dry run with no Rex session

- **WHEN** the run is invoked without `--apply`, Rex is selected and no Rex session's label matches
- **THEN** the step reports the label of the Rex session it would create, and Rex holds no new session

#### Scenario: Agent of Empires group of the project exists

- **WHEN** a session is launched in Agent of Empires for the repository `someNewRepo` and exactly one existing group's last segment matches
- **THEN** the session is created in that group

#### Scenario: No matching group in Agent of Empires

- **WHEN** a session is launched in Agent of Empires for the repository `someNewRepo` and no group's last segment matches
- **THEN** the session is created in a group named `Some new repo`, which Agent of Empires creates with the session

#### Scenario: Several matching groups in Agent of Empires

- **WHEN** a session is launched in Agent of Empires and more than one group's last segment matches the repository's name
- **THEN** the session is created in a group named with the repository's name in sentence case, as when none matches

#### Scenario: Dry run with no Agent of Empires group

- **WHEN** the run is invoked without `--apply`, Agent of Empires is selected and no single group matches
- **THEN** the step reports the name of the group it would create, and Agent of Empires holds no new group

### Requirement: A managed session in Rex

A managed session in Rex SHALL be one tab that holds one terminal, titled with the session's title, and identified by the terminal's id. It SHALL be opened without taking the focus, and SHALL stay after the agent exits until the runner removes it. Removing it SHALL close that tab only; the runner SHALL never close a Rex session.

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

### Requirement: Observed session state in Rex

For Rex, a terminal that no longer exists SHALL be `gone`; one whose agent exited, or no longer runs the agent, SHALL be `exited`; any other SHALL be `open`. An open session SHALL need a person when any status the agent reported is `blocked`, and SHALL be busy when any is `working` or when the agent reported none. `idle`, `done`, `error` and an unknown status SHALL be open and neither.

#### Scenario: Blocked on a permission

- **WHEN** the agent of a started attempt reports `blocked`
- **THEN** the attempt is reported as open and needing a person, and nothing changes

#### Scenario: Working

- **WHEN** the agent reports `working` and its result marker exists
- **THEN** the attempt is not finalised

#### Scenario: Agent that reports no status

- **WHEN** the agent runs in the terminal and has reported no status
- **THEN** the session is open and busy, and does not need a person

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

### Requirement: Recovery candidates of each session manager

The candidates of a `pending` attempt SHALL be, in Agent of Empires, the sessions at the attempt's workspace path whose title equals the recorded title, where the title narrows the path match; and in Rex, the terminals labelled with the attempt's id, a label the runner sets when it creates the session.

#### Scenario: Candidate in Agent of Empires

- **WHEN** a pending attempt is recorded in Agent of Empires and one session has its workspace path and its recorded title
- **THEN** that session is the only candidate

#### Scenario: Candidate in Rex

- **WHEN** a pending attempt is recorded in Rex, one terminal is labelled with its id and another terminal runs in the same workspace path
- **THEN** the labelled terminal is the only candidate

### Requirement: The report names the session manager

The run report SHALL name, for `launch`, the session manager and the group of the session launched or that it would launch, and for `reconcile`, the session manager of every attempt observed. With `--json` the steps' data SHALL carry the same information.

#### Scenario: Dry run names the manager

- **WHEN** the run is invoked without `--apply`, Rex is selected and every precondition holds
- **THEN** the `launch` step names Rex and the Rex session the tab would go to

#### Scenario: Reconcile names each manager

- **WHEN** `reconcile` observes one attempt recorded in Rex and one recorded in Agent of Empires
- **THEN** the report names the session manager beside each attempt

## MODIFIED Requirements

### Requirement: Session title and group

A managed session SHALL be titled `auto <emoji> <name> (<task id>)`, where the emoji is the stage's, and the name is at most four English words inferred by an LLM from the task's title and description, falling back to the task title's first words when the inference fails, times out or returns something invalid. The group SHALL be the project's, as the attempt's session manager places it. The report SHALL say whether the name came from the LLM or the fallback.

#### Scenario: Name inferred

- **WHEN** the LLM returns a valid name for Linear `DOT-109` at stage `test`
- **THEN** the session is titled `auto 🧪 <name> (DOT-109)` and the report says the name was inferred

#### Scenario: Inference times out

- **WHEN** the LLM does not answer within its time limit
- **THEN** the session is titled with the fallback name, the launch proceeds and the report says the fallback was used

### Requirement: Recovery of a pending attempt

A `pending` attempt SHALL be resolved before anything else, adopting only a session the runner created. The title of the session SHALL be recorded before it is created. A candidate is a session the attempt's session manager finds for the attempt; a title SHALL never identify a session on its own. One candidate is adopted and the attempt becomes `created`; none aborts the attempt; several retain it for the user with that reason.

#### Scenario: Session was created before the crash

- **WHEN** the attempt's session manager is Agent of Empires and exactly one session has the pending attempt's workspace path and the attempt's recorded title
- **THEN** the attempt reads `created` with that session's id, and nothing is created again

#### Scenario: Manual session with the same path

- **WHEN** a session the user created by hand has the pending attempt's workspace path and a different title
- **THEN** it is not adopted, and the attempt is resolved as if no session matched

#### Scenario: Ambiguous recovery

- **WHEN** the attempt's session manager is Agent of Empires and two sessions have the pending attempt's workspace path and recorded title
- **THEN** the attempt is retained with that reason and neither session is touched

#### Scenario: Rex terminal was created before the crash

- **WHEN** the attempt's session manager is Rex and exactly one terminal is labelled with the pending attempt's id
- **THEN** the attempt reads `created` with that terminal's id, and nothing is created again

#### Scenario: Rex terminal at the same path without the label

- **WHEN** the attempt's session manager is Rex and a terminal the user opened by hand runs in the pending attempt's workspace path
- **THEN** it is not adopted, and the attempt is resolved as if no session matched

#### Scenario: Creation repeated after a timeout

- **WHEN** creating the Rex session of an attempt times out after Rex created it, and the creation is asked again for the same attempt
- **THEN** Rex holds one tab for the attempt, not two

### Requirement: Session creation trusts the workspace

The session SHALL be created trusting the workspace's hooks and project MCP servers, whichever session manager creates it, so creating it never asks for that trust. In Rex, which has no trust switch, this SHALL apply to Claude Code when it already trusts `workspace.root`, and the creation command SHALL enable the project's MCP servers. This trust SHALL NOT be the tool's permission bypass, which the session is still never created with.

#### Scenario: Workspace with a project MCP configuration not yet trusted

- **WHEN** a session is created in a workspace that has a project MCP configuration and whose path has never been trusted, and, in Rex, Claude Code trusts `workspace.root`
- **THEN** the session is created without asking anything, and the attempt reads `created`

#### Scenario: Trust is not the permission bypass

- **WHEN** a session is created for an attempt
- **THEN** the creation command carries the session manager's trust of the workspace (in Agent of Empires its hooks and project MCP servers, in Rex for Claude Code the project MCP servers) and does not carry the tool's permission bypass

#### Scenario: Rex session in a workspace never trusted

- **WHEN** the session manager is Rex, Claude Code trusts `workspace.root`, and a session is created in a new worktree under it that has a project MCP configuration
- **THEN** the agent starts on the attempt's prompt file without asking to trust the folder or its MCP servers
