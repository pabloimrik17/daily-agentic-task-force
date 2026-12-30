# stage-sessions Specification

## Purpose

Runs one fresh agent session per attempt to advance a task's stage, through replaceable session and workspace integrations, and decides from evidence whether the stage completed, failed or still needs a person.

## Requirements

### Requirement: An attempt

An attempt SHALL be one launch of a managed session for one stage of one task, identified as `<source>:<task>:<stage>:<n>`, where `n` counts from 1 the attempts of that task and stage on record in the state directory of the machine that launches it. Two machines can therefore each hold an attempt of the same id.

#### Scenario: Second attempt of a stage

- **WHEN** Linear `DOT-109` was attempted once for `grill-me` and is launched again for it
- **THEN** the new attempt is `linear:DOT-109:grill-me:2`

#### Scenario: First attempt on another host

- **WHEN** the loop's machine holds an ended `linear:DOT-9:implement:1` whose session was never created, and `studio` launches its first `implement` attempt of the task
- **THEN** that attempt too is `linear:DOT-9:implement:1`

### Requirement: The attempt record

An attempt's record SHALL hold the task, the stage, the attempt number, its state, the time of each state change, the workspace, the session, whether `taken` was added and removed, the last observation, any retention or pending cleanup, and whether its launch was named. The launch SHALL be recorded when the record is first written and SHALL NOT change afterwards. The record SHALL be kept outside every tracker and outside the workspace.

#### Scenario: Record outside the workspace

- **WHEN** an attempt is launched for a task whose worktree is `/w/repo-worktrees/feature-DOT-109`
- **THEN** no file of the attempt is written under that worktree

#### Scenario: Launch of a task loop

- **WHEN** an iteration of the task loop of `linear:DOT-120` launches `linear:DOT-120:implement:1`
- **THEN** the attempt's record says that its launch was named

#### Scenario: Launch with a supplied task

- **WHEN** `/autonomous:run --apply --task linear:DOT-120` launches an attempt
- **THEN** the attempt's record says that its launch was named

#### Scenario: Launch chosen by selection

- **WHEN** an iteration of the loop, or `/autonomous:run --apply` without `--task`, launches `beads:X-12:proposal:1`
- **THEN** the attempt's record says that its launch was not named

#### Scenario: Record written before the launch was recorded

- **WHEN** the state holds a record that does not say whether its launch was named
- **THEN** the record is read, and the run goes on as for any other record

### Requirement: Stages an attempt names

The stages an attempt MAY name SHALL be `test` and every stage the system declares, registered or not: `grill-me`, `proposal`, `implement`, `verify`, `code-review`, `qa`, `external-review`, `wrap-up` and `ready-to-merge`. A record of a declared stage SHALL be read whether or not the running build registers an implementation for it.

#### Scenario: Record of a stage this build does not implement

- **WHEN** the state holds the record `linear:DOT-121:code-review:1`, written by a build that implements code review, and a build that only declares `code-review` reads the attempts
- **THEN** the record is read and the run goes on

#### Scenario: Record naming ready-to-merge

- **WHEN** a record names the stage `ready-to-merge`
- **THEN** it matches the attempt schema and is read

### Requirement: Attempt states

An attempt SHALL be in exactly one of: `pending` (record written, no session yet), `created` (session exists, not started), `started`, `completed`, `retained` (its session exited without completing), `aborted` (no session was ever created) or `discarded`. A `completed` attempt MAY additionally carry a pending cleanup. Every state change SHALL be written to the record before the next action that depends on it.

#### Scenario: Interrupted between creation and start

- **WHEN** the runner is killed after the session was created and before it was started
- **THEN** the record reads `created` and names the session id

### Requirement: Local state directory

Attempt records and their files SHALL live under a state directory, `$XDG_STATE_HOME/autonomous` by default (`~/.local/state/autonomous` when `XDG_STATE_HOME` is unset), overridable with the environment variable `AUTONOMOUS_STATE`. Each attempt SHALL have its own directory, nested by source, task, stage and attempt number, holding the record, the prompt, the result marker when written and the capture when retained. Writes SHALL be atomic: a reader never sees a partial record.

#### Scenario: GitHub task directory

- **WHEN** an attempt is launched for GitHub `owner/name#12` at stage `test`
- **THEN** its files live under `<state>/attempts/github/owner/name#12/test/1/`

#### Scenario: Override for tests

- **WHEN** `AUTONOMOUS_STATE` names a directory
- **THEN** every attempt record is read from and written to that directory

### Requirement: Run lock

A run that reads or writes attempts SHALL hold a lock in the state directory for its duration. A run that finds the lock held by a live process SHALL wait for it, and SHALL be `not-evaluable`, naming the other run, only when it is still held once the wait has run out. A lock left by a process that no longer exists SHALL be reclaimed. A lock with no readable owner, because it is empty or unparsable, SHALL be treated as held until it is older than a grace period of 10 s, and reclaimed after that.

#### Scenario: Overlapping runs

- **WHEN** a run starts while another run holds the lock, and that run is alive and still holds it 5 minutes later
- **THEN** the new run is `not-evaluable` with a reason naming the active run and writes nothing

#### Scenario: Stale lock

- **WHEN** the lock names a process id that no longer exists
- **THEN** the run reclaims the lock and proceeds

#### Scenario: Lock being written

- **WHEN** the lock exists but holds no readable owner and is younger than the grace period
- **THEN** the run waits as for a live holder and writes nothing meanwhile

#### Scenario: Abandoned empty lock

- **WHEN** the lock holds no readable owner and is older than the grace period
- **THEN** the run reclaims the lock and proceeds

### Requirement: The reconcile step

`/autonomous:run` SHALL run a `reconcile` step first, before `quota-gate`, so a completed stage is recorded and its session removed even when no quota is left. The step SHALL resolve `pending` attempts, observe every `created` or `started` attempt it takes, finalise, retain or report each as the requirements below define, retry pending cleanups, and SHALL NOT return `wait`. Without `--apply` it SHALL observe and report what it would do, writing nothing.

#### Scenario: Quota exhausted

- **WHEN** a started attempt has completed its stage and the Claude account has no quota left
- **THEN** `reconcile` finalises the attempt and `quota-gate` then returns `wait`

#### Scenario: Nothing to reconcile

- **WHEN** the state directory holds no attempt
- **THEN** the step is `advance` with the reason that there is nothing to reconcile, and no session manager command is run

#### Scenario: Session manager unreadable

- **WHEN** a started attempt exists and the session manager cannot list sessions
- **THEN** the step is `not-evaluable` with a reason naming the command, and no attempt changes state

### Requirement: Observed session state

The session integration SHALL reduce what it observes to `open`, `exited` or `gone`, and for `open` whether the session needs a person. For Agent of Empires: `running`, `starting`, `creating`, `idle` and `unknown` are `open`; `waiting` is `open` and needs a person; `stopped`, `error` and `deleting` are `exited`; a session absent from the listing is `gone`. An observed state SHALL never by itself make an attempt completed.

#### Scenario: Waiting for the person

- **WHEN** the session of a started attempt reports `waiting`
- **THEN** the attempt is reported as open and needing a person, and nothing changes

#### Scenario: Idle without a result

- **WHEN** the session reports `idle` and no result marker exists
- **THEN** the attempt stays `started` and the report lists it as idle without a result

#### Scenario: Unknown state

- **WHEN** the session reports `unknown`
- **THEN** the attempt is treated as open and nothing changes

### Requirement: Completion needs two proofs

An attempt's stage SHALL count as completed only when a valid result marker exists for that attempt and the stage's own check against the task's tracker holds. A marker is valid when it parses, names that attempt's id and reports outcome `completed`, or `round-ended` as an ended round defines, or `deferred` as a deferred merge defines. A marker that is missing, malformed, or names another attempt SHALL count as absent and be reported.

#### Scenario: Marker from another attempt

- **WHEN** the marker in attempt 2's directory names attempt 1
- **THEN** the marker counts as absent and attempt 2 is not completed

#### Scenario: Tracker changed by hand

- **WHEN** the stage's tracker check holds but no marker was written
- **THEN** the attempt is not completed

#### Scenario: Both proofs present

- **WHEN** the marker is valid and the stage's tracker check holds
- **THEN** the attempt is eligible for finalisation

#### Scenario: Round ended in a stage that has no rounds

- **WHEN** the marker of a `verify` attempt reports `round-ended`
- **THEN** the marker counts as absent and is reported

#### Scenario: Deferred in a stage that asks no merge

- **WHEN** the marker of a `verify` attempt reports `deferred`
- **THEN** the marker counts as absent and is reported

### Requirement: Finalisation

An eligible attempt SHALL be finalised only when its session is `open` without being running, `exited` or `gone`; a session reporting `running`, `starting` or `creating` SHALL be left alone. Finalisation SHALL, in order: save the agent's conversation id and a capture of the session in the attempt directory, remove the session, mark the attempt `completed`, then remove `taken` from the task. The attempt directory SHALL be kept, and the workspace too, except after a merge.

#### Scenario: Agent still running

- **WHEN** both proofs are present and the session reports `running`
- **THEN** nothing is removed and the attempt is reported as completing

#### Scenario: Successful finalisation

- **WHEN** both proofs are present and the session reports `idle`
- **THEN** the session is removed, the attempt reads `completed`, `taken` is removed from the task and the worktree still exists

#### Scenario: Finalisation after a merge

- **WHEN** a `ready-to-merge` attempt whose marker reports `completed` is finalised and its worktree has no uncommitted change
- **THEN** the session is removed, the attempt reads `completed`, `taken` is removed from the task, the worktree is removed and its branch still exists

### Requirement: Captures are never fatal

A capture of a session that cannot be read, or whose file cannot be written, SHALL NOT stop a finalisation, a retention or a discard. It SHALL be reported as a note and the operation SHALL go on.

#### Scenario: Capture file cannot be written on finalisation

- **WHEN** both proofs are present and the session reports `idle` and writing the capture file fails
- **THEN** the failure is reported as a note, the session is removed and the attempt reads `completed`

#### Scenario: Capture file cannot be written on retention

- **WHEN** a started attempt's session reports `stopped` with no valid marker and writing the capture file fails
- **THEN** the failure is reported as a note and the attempt reads `retained`

### Requirement: Pending cleanup

When the session cannot be removed after both proofs are present, the attempt SHALL be marked `completed` with a pending cleanup naming the error, `taken` SHALL stay on the task, and every later `reconcile` SHALL retry the removal and then remove `taken`. The stage SHALL NOT run again for that task while the cleanup is pending.

#### Scenario: Removal fails

- **WHEN** both proofs are present and removing the session fails
- **THEN** the attempt reads `completed` with the cleanup error, the task still carries `taken`, and the report lists the pending cleanup

#### Scenario: Cleanup retried

- **WHEN** a later run removes the session of an attempt with pending cleanup
- **THEN** the cleanup is cleared and `taken` is removed from the task

### Requirement: Retained attempts

Except as "Attempts of unimplemented stages" defines, when a `started` attempt's session is `exited` or `gone` and the stage is not completed, the attempt SHALL be marked `retained`, with the reason and the time, and the session's last lines captured into the attempt directory when the session still exists. A retained attempt SHALL keep `taken` and its session, and SHALL NOT be retried, relaunched or removed by any run. Every run SHALL list it until the user discards it.

#### Scenario: Session exited without result

- **WHEN** the session of a started attempt reports `stopped` and no valid marker exists
- **THEN** the attempt reads `retained`, its capture file exists, and the task still carries `taken`

#### Scenario: Retained attempt on later runs

- **WHEN** a run reconciles a retained attempt
- **THEN** it is listed in the report and nothing changes

### Requirement: Attempts of unimplemented stages

An attempt of a stage the running build registers no implementation for SHALL NOT be retained or finalised by that build, whatever its session reports: it is only observed, so the build that implements the stage can still finish it.

#### Scenario: Ended session of a stage this build does not implement

- **WHEN** the session of the started attempt `linear:DOT-121:code-review:1` reports `stopped` or is gone, a valid marker exists, and the running build registers no implementation for `code-review`
- **THEN** the attempt stays `started` and is reported as observed, nothing is captured or removed, and the task still carries `taken`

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

### Requirement: Created attempts are started

A `created` attempt SHALL be started by `reconcile` with `--apply`.

#### Scenario: Created attempt started

- **WHEN** `reconcile` runs with `--apply` and an attempt reads `created`
- **THEN** its session is started and the attempt reads `started`

### Requirement: Abort of a pending attempt

When no session is a candidate for a `pending` attempt, the attempt SHALL become `aborted`. `taken` SHALL be removed from the task whenever the task carries it, whatever the record shows: an add may have reached the tracker without being recorded, and the label carries no owner. A task that does not carry `taken` SHALL be only read. A removal that fails SHALL leave the attempt `pending` and be reported.

#### Scenario: No session was created

- **WHEN** no session has the pending attempt's workspace path and recorded title, and the record shows `taken` was added
- **THEN** `taken` is removed from the task and the attempt reads `aborted`

#### Scenario: Aborted before taken was recorded

- **WHEN** no session matches, the record shows `taken` was never added, and the task carries `taken`
- **THEN** `taken` is removed from the task and the attempt reads `aborted`

#### Scenario: Aborted before taken was recorded and not carried

- **WHEN** no session matches, the record shows `taken` was never added, and the task does not carry `taken`
- **THEN** nothing is removed and the attempt reads `aborted`

#### Scenario: Task cannot be read on abort

- **WHEN** no session matches and reading the task, or removing `taken` from it, fails
- **THEN** the failure is reported and the attempt stays `pending`

### Requirement: Open attempts

An attempt SHALL be open when it is `pending`, `created`, `started` or `retained`, or `completed` with a pending cleanup. An attempt that is `aborted` or `discarded` SHALL NOT be open, even when its record still names a cleanup.

#### Scenario: Discarded attempt with a stale cleanup

- **WHEN** an attempt is `discarded` and its record still names a cleanup
- **THEN** it is not open and does not block a launch

### Requirement: The launch step

`/autonomous:run` SHALL run a `launch` step after `select`. It SHALL take the selected work unit and first check that the stage has an implementation, a repository is inferred, the stage's prerequisites hold for the task and that repository, the task read again from its tracker carries no `taken`, and no attempt of the task is open. A failed precondition SHALL make the step `wait` with that reason. Without `--apply` the step SHALL report what it would launch and `advance`.

#### Scenario: Stage without implementation

- **WHEN** the selected unit's stage has no stage implementation registered
- **THEN** the step is `wait` with a reason naming the stage

#### Scenario: Prerequisite not met

- **WHEN** the selected unit's stage is registered and one of its prerequisites fails
- **THEN** the step is `wait` with the prerequisite's reason, and no record, label, prompt or session is written

#### Scenario: Prerequisite about the repository

- **WHEN** a stage's prerequisite needs something in the task's repository and the repository lacks it
- **THEN** the step is `wait` with a reason naming the repository and what it lacks, and nothing is written

#### Scenario: No repository inferred

- **WHEN** no repository is inferred for the task
- **THEN** the step is `wait` with that reason, and the stage's prerequisites are not checked

#### Scenario: Taken since selection

- **WHEN** the task read again carries `taken`
- **THEN** the step is `wait` and nothing is launched

#### Scenario: Dry run

- **WHEN** the run is invoked without `--apply` and every precondition holds
- **THEN** the step reports the task, stage, repository and branch it would use, writes nothing and is `advance`

### Requirement: The host that dispatch chose checks the launch

When dispatch chose another host, that host SHALL make the first checks of the `launch` step instead, except that no attempt of the task is open, which both check.

#### Scenario: Task dispatched to another host

- **WHEN** dispatch chose `studio` and the task's repository is not on the loop's machine
- **THEN** the step does not wait for it, and `studio` checks the repository and the prerequisites before it launches

### Requirement: Launch sequence

With `--apply`, `launch` SHALL, in order: prepare the workspace; write the attempt record as `pending` with the workspace path and the title of the session; add `taken` to the task and record it; write the prompt; create the session; record its id and mark `created`; start the session and mark `started`. A failure at any point SHALL leave the record in the last state reached and make the step `not-evaluable` with the reason; a failure to add `taken` SHALL create no session.

#### Scenario: Taken cannot be written

- **WHEN** adding `taken` to the task fails
- **THEN** no session is created, the attempt reads `pending`, and the step is `not-evaluable` naming the write

#### Scenario: Launched

- **WHEN** every step of the sequence succeeds
- **THEN** the task carries `taken`, the record reads `started` with the session id, and the step is `advance`

#### Scenario: Creation fails

- **WHEN** creating the session fails after `taken` was added
- **THEN** the attempt stays `pending` and the next `reconcile` resolves it

### Requirement: Session identity

A managed session SHALL be identified by the id the session manager assigns at creation, read from the creation command's output and confirmed by reading the session back. The title SHALL never identify a session on its own. The workspace path SHALL be used only to recover a pending attempt, and there the recorded title SHALL narrow it.

#### Scenario: Id parsed and confirmed

- **WHEN** the session manager reports the new session's id
- **THEN** the record holds that id and reading the session by it succeeds

#### Scenario: Id not parsed

- **WHEN** the creation command succeeds but its output carries no id
- **THEN** the attempt stays `pending` and is resolved by recovery on the next run

### Requirement: Session title and group

A managed session SHALL be titled `🦾|<autonomy><stage> <name> (<task id>)`, with the task's autonomy emoji at launch and the stage's emoji, and no space between them. The name is at most four English words inferred by an LLM from the task's title and description. The group SHALL be the project's, as the attempt's session manager places it. A session that a loop on another machine launched SHALL carry 📡 instead of 🦾, and SHALL be grouped like any other session of the project.

#### Scenario: Name inferred

- **WHEN** the LLM returns a valid name for Linear `DOT-109`, which carries `AFK`, at stage `test`
- **THEN** the session is titled `🦾|🌴🧪 <name> (DOT-109)`, the report says the name was inferred and the source is `llm`

#### Scenario: Session launched by a loop on another machine

- **WHEN** the loop of another machine asks this host to launch Linear `DOT-109`, which carries `HITL`, at stage `qa`
- **THEN** the session is titled `📡|🙋🧪 <name> (DOT-109)`, in the project's group on this host

#### Scenario: Grill with a provisional label

- **WHEN** Linear `DOT-121` is launched for `grill-me` carrying the provisional label `AFK`
- **THEN** the session is titled `🦾|🌴🔥 <name> (DOT-121)`

#### Scenario: No autonomy label

- **WHEN** Linear `DOT-121` is launched for `grill-me` with no autonomy label
- **THEN** the session is titled `🦾|❔🔥 <name> (DOT-121)`

#### Scenario: Session opened with the former title

- **WHEN** a run reconciles open attempts whose records hold the title `auto 🔥 <name> (DOT-121)`
- **THEN** a `started` attempt's session is observed by its recorded id, a `pending` Agent of Empires attempt's session is matched by its workspace path and that title, and no session is renamed

### Requirement: One more try for an invalid session name

When the LLM's answer for a session's name is invalid (more or fewer than one to four words, characters outside letters, digits, apostrophes and hyphens, or an answer that does not match the schema), the runner SHALL ask the LLM once more, with the same prompt plus the rejected answer and its error inside the fenced untrusted-data block, and SHALL ask no more than once.

#### Scenario: Invalid first answer, valid second

- **WHEN** the LLM first answers with five words and, asked again with that answer and its error, answers with three
- **THEN** exactly two calls were made, the session is titled with the second answer, the source is `llm-retry` and the report says the name came from the second try

#### Scenario: Retry prompt carries the rejection

- **WHEN** the first answer is invalid
- **THEN** the second call's prompt holds the rejected answer and its error inside the fenced block that the prompt marks as untrusted data

### Requirement: The fallback name of a session

A managed session's name SHALL fall back to the task title's first words when the inference fails or times out, without a second call, or when the second answer is also invalid or its call fails.

#### Scenario: Inference times out

- **WHEN** the LLM does not answer within its time limit
- **THEN** the session is titled with the fallback name, no second call is made, the launch proceeds and the report says the fallback was used

#### Scenario: Failed call is not retried

- **WHEN** the first `claude` call exits with an error
- **THEN** exactly one call was made, the session is titled with the fallback name and the source is `fallback`

#### Scenario: Two invalid answers

- **WHEN** both answers are invalid
- **THEN** exactly two calls were made, the session is titled with the fallback name, the source is `fallback` and the reported error is the second answer's

### Requirement: The source of a session's name

The report SHALL say which of three paths a managed session's name took: the LLM's first answer (`llm`), the LLM's second answer (`llm-retry`) or the fallback (`fallback`), in text and in JSON, in the dry run and with `--apply`, and the attempt record SHALL keep that value as the title's source. A record saved with `llm` or `fallback` SHALL still load.

#### Scenario: Earlier record

- **WHEN** an attempt record saved with title source `llm` or `fallback` is read
- **THEN** it loads without error

### Requirement: Session creation arguments

The session SHALL be created with the configured tool, in the workspace path, with the agent arguments the launch settled, and with an initial instruction that tells the agent to read the attempt's prompt file and follow it. The agent arguments SHALL be the stage's fixed arguments, or, for the Claude session of an advised stage, its session advice's pair. The session SHALL never be created with the tool's permission bypass.

#### Scenario: Prompt as a file

- **WHEN** a session is created for an attempt
- **THEN** the prompt file exists in the attempt directory before the session is created, and the initial instruction names its absolute path

#### Scenario: Advised arguments

- **WHEN** a `verify` attempt's session advice reads `sonnet` and `high`
- **THEN** its session is created with `--model sonnet --effort high`

### Requirement: What the prompt file carries

The prompt file SHALL carry the attempt id, the task, the stage's instructions, and the absolute path and expected content of the result marker.

#### Scenario: Prompt file written

- **WHEN** the prompt file of an attempt is written
- **THEN** it holds the attempt id, the task, the stage's instructions, and the absolute path and expected content of the result marker

### Requirement: Supported session tools

The configured session tool SHALL be `claude` or `codex`. Any other value SHALL be rejected by the configuration with its path.

#### Scenario: Unsupported tool

- **WHEN** the configuration sets the session tool to `opencode`
- **THEN** the configuration is rejected with the path of that key

### Requirement: Session removal

The runner SHALL remove a managed session permanently, never to a trash, and SHALL never ask the session manager to delete the workspace. Before removal it SHALL save the agent's conversation id and a capture of the session into the attempt directory.

#### Scenario: Removed session is gone

- **WHEN** a session is removed by the runner
- **THEN** it no longer appears in the session manager's listing and its worktree still exists

### Requirement: Manual sessions are untouched

The runner SHALL act only on sessions whose id is recorded in an attempt. It SHALL never remove, start, stop or rename any other session.

#### Scenario: Manual session with the same path

- **WHEN** a session the user created by hand shares a worktree path with a completed attempt
- **THEN** that session is not touched by any run

### Requirement: Stage contract

A stage SHALL declare: its id, its emoji, its prerequisites, its prompt for a task, either fixed agent arguments or that its Claude session is advised, and its completion check against the task's tracker. A stage MAY also declare a check for a round that ended without a transition; a stage that declares none never accepts the result marker outcome `round-ended`.

#### Scenario: Stage with rounds

- **WHEN** the `external-review` stage is registered
- **THEN** its contract declares both the completion check and the check of an ended round

#### Scenario: Fixed arguments

- **WHEN** the `test` stage is registered
- **THEN** its contract declares the fixed arguments `--model haiku --effort low`

### Requirement: When a stage's prerequisites are checked

A stage's prerequisites SHALL be checked by `launch` before anything is written, and what they read at launch MAY be given to its prompt.

#### Scenario: Stage without prerequisites

- **WHEN** the `test` stage is launched
- **THEN** its prerequisites hold without any check

### Requirement: Registered stage implementations

A stage SHALL be launchable only when an implementation is registered for its id: a declared stage with none makes `launch` wait, saying the stage has no implementation. Registering a stage SHALL require no change to `reconcile` or `launch`.

#### Scenario: Stage registered later

- **WHEN** an implementation for `grill-me` is registered
- **THEN** `launch` can launch `grill-me` units without any change to the steps

#### Scenario: Supplied task in a stage with no implementation

- **WHEN** a task is supplied with `--task` and carries the label of a stage that is declared and has no implementation
- **THEN** `launch` waits with `<source>:<id> is excluded: unsupported stage` and writes nothing

#### Scenario: Declared stage without implementation reaches launch

- **WHEN** `launch` is reached with a declared stage `<stage>` that has no implementation
- **THEN** `launch` waits with `stage <stage> has no implementation` and writes nothing

### Requirement: The test stage

A stage `test` with emoji 🧪 SHALL exist whose prompt asks the agent only to write the result marker and stop, and whose tracker check always holds. It SHALL never be a task's next stage and SHALL be launchable only through `--task … --stage test`.

#### Scenario: Test stage never selected

- **WHEN** `select` runs
- **THEN** no work unit has stage `test`

#### Scenario: Test stage completes

- **WHEN** an attempt at stage `test` has a valid marker and its session is idle
- **THEN** the attempt is finalised

### Requirement: Supplied task

With `--task <source>:<id>`, the run SHALL skip `label-triage` and `select` and give that task to `launch` as the selected unit, with the task's next stage, or the stage named by `--stage`. `launch` SHALL apply every precondition as usual, except that a `retained` attempt of the task SHALL make it `wait` first, naming the attempt. `--stage` SHALL be accepted only together with `--task` and SHALL name a registered stage.

#### Scenario: Supplied task with the test stage

- **WHEN** the run is invoked with `--apply --task linear:DOT-109 --stage test`
- **THEN** `reconcile`, `quota-gate` and `launch` run, `label-triage` and `select` do not, and an attempt `linear:DOT-109:test:<n>` is launched

#### Scenario: Stage without task

- **WHEN** the run is invoked with `--stage test` and no `--task`
- **THEN** the run prints a usage message and exits with code 1

#### Scenario: Supplied task excluded

- **WHEN** the supplied task carries no scope label
- **THEN** `launch` is `wait` with the exclusion reason

#### Scenario: Supplied task with a retained attempt

- **WHEN** the supplied task carries `taken` and its attempt `linear:DOT-109:implement:1` is `retained`
- **THEN** `launch` is `wait` with the reason `attempt linear:DOT-109:implement:1 is retained`, not the exclusion `taken`

### Requirement: Discard mode

With `--apply --discard <attempt-id>`, the run SHALL run no step and SHALL, in order: remove the attempt's session when it still exists, remove `taken` from the task, and mark the attempt `discarded`, keeping its directory. An attempt that another host holds SHALL be discarded by that host, in the same order, as "Discarding a dispatched attempt" says. With `--release-workspace` it SHALL also release the workspace, keeping the branch.

#### Scenario: Discard a retained attempt

- **WHEN** the run is invoked with `--apply --discard linear:DOT-109:test:1` for a retained attempt
- **THEN** its session is removed, `taken` is removed from `DOT-109`, the attempt reads `discarded` and its worktree still exists

#### Scenario: Session removal fails on discard

- **WHEN** removing the session fails
- **THEN** the attempt stays as it was, `taken` stays, and the run exits with code 3 naming the error

#### Scenario: Release the workspace

- **WHEN** `--discard … --release-workspace` is given
- **THEN** the worktree is removed after the session, and the branch is kept

#### Scenario: Attempt on another host

- **WHEN** the run is invoked on the loop's machine with `--apply --discard linear:DOT-9:implement:1` and that attempt is open on `studio`
- **THEN** `studio` removes its session and `taken` and marks it `discarded`

### Requirement: Discard clears a pending cleanup

A pending cleanup of an attempt SHALL be cleared when the attempt is discarded.

#### Scenario: Discard an attempt with a pending cleanup

- **WHEN** the run is invoked with `--apply --discard` for a `completed` attempt carrying a pending cleanup
- **THEN** the attempt reads `discarded`, its cleanup is cleared, and a later launch for the task is not blocked by it

### Requirement: Discard by task id

`--discard` MAY name a task as `<source>:<task>` instead of an attempt. It SHALL resolve to the task's single attempt that still holds the task: one that is not `aborted`, not `discarded`, and not `completed` unless it carries a pending cleanup. An open dispatched attempt SHALL count as one of them, with its host. This is the rule that applies to a discard by attempt id. When there are none or several, nothing SHALL change and the run SHALL report the attempt ids found.

#### Scenario: Discard by task

- **WHEN** `--discard linear:DOT-109` names a task with exactly one attempt that still holds it
- **THEN** that attempt is discarded

#### Scenario: Completed attempt with a pending cleanup

- **WHEN** `--discard linear:DOT-109` names a task whose only attempt that still holds it is `completed` with a pending cleanup
- **THEN** that attempt is discarded

#### Scenario: Ambiguous task

- **WHEN** `--discard linear:DOT-109` names a task with two attempts that still hold it
- **THEN** nothing changes and the run reports both attempt ids

#### Scenario: One attempt here and one on another host

- **WHEN** `--discard linear:DOT-9` finds an attempt that still holds the task on the loop's machine and an open one on `studio`
- **THEN** nothing changes and the run reports both, each with its host

### Requirement: Workspace preparation

A workspace SHALL be a git worktree of the task's repository on the branch `feature/<task id>-<slug>`, where the slug is derived from the task title. When the branch exists, its worktree SHALL be reused; otherwise the branch SHALL be created from the repository's default branch. The runner SHALL never remove a worktree except on `--discard --release-workspace`, and SHALL never delete a branch. The runner SHALL NOT wait for background hooks of the workspace tool.

#### Scenario: Branch exists

- **WHEN** `feature/DOT-109-stage-session-manager` already has a worktree
- **THEN** the attempt uses that worktree and no branch is created

#### Scenario: Worktree reused across attempts

- **WHEN** attempt 2 of a task is launched after attempt 1 was discarded with the workspace kept
- **THEN** attempt 2 uses the same worktree

### Requirement: Repository inference

The repository SHALL be inferred from the task against the git repositories directly under the configured workspace root: for GitHub, the repository name of the task id; for Linear, the project name; for Beads, every label that is not a contract label. Names SHALL be compared case-insensitively with separators normalised. Exactly one match SHALL be required; zero or several matches SHALL prevent the launch with the reason.

#### Scenario: Beads label names the repository

- **WHEN** a Beads task carries `work`, `AFK` and `monolab`, and `<root>/monolab` is a git repository
- **THEN** the repository is `<root>/monolab`

#### Scenario: Two matches

- **WHEN** a Beads task carries two labels that both name repositories
- **THEN** the task is not launched and the reason names both

#### Scenario: Linear project

- **WHEN** a Linear task belongs to project `Dotfiles` and `<root>/dotfiles` is a git repository
- **THEN** the repository is `<root>/dotfiles`

### Requirement: Attempt report

The run report SHALL show, for `reconcile`, every attempt observed with its id, state, session state, whether it needs a person, and what was done to it; the retained attempts; the pending cleanups; and for `launch`, the attempt launched or the reason nothing was. With `--json` the steps' data SHALL carry the same information.

#### Scenario: Report of a run with one open attempt

- **WHEN** one started attempt is waiting for the person
- **THEN** the text report names the attempt, `waiting`, needs a person, and that nothing changed

### Requirement: Session and workspace commands are bounded

Every session manager command SHALL be bounded by the plugin's CLI time limit, and workspace preparation by 120 s. A command that exceeds its limit SHALL count as failed. No session manager or workspace command SHALL wait for input: a command given no input SHALL read end of input, so it never waits on input until its limit.

#### Scenario: Worktree preparation hangs

- **WHEN** preparing the worktree takes longer than 120 s
- **THEN** the launch fails with a reason naming the workspace command, and no `taken` is written

#### Scenario: The session manager asks a question

- **WHEN** a session manager command asks a question on its standard input
- **THEN** it reads end of input and finishes, whatever it does with it, without waiting for the CLI time limit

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

### Requirement: A completed attempt without a logbook entry is noted

When `reconcile` finalises an attempt whose directory holds no logbook receipt, it SHALL finalise it as any other and report a note naming the attempt and the missing entry. The note SHALL NOT change the step's outcome.

#### Scenario: Task closed in the grill

- **WHEN** a grill-me attempt completes because the human closed the task, with no logbook receipt
- **THEN** the attempt is finalised and the report notes that it left no logbook entry

#### Scenario: Entry published

- **WHEN** a completed attempt's directory holds a logbook receipt
- **THEN** the attempt is finalised and no note is reported

### Requirement: Repository prerequisites of a stage

A stage MAY declare repository prerequisites: checks that read only the repository, never the task or its tracker. `select` SHALL use them to exclude tasks, and they SHALL also hold as part of the stage's prerequisites that `launch` checks. A stage that declares none SHALL have none checked.

#### Scenario: OpenSpec stages

- **WHEN** the repository of a task in `proposal`, `implement`, `verify`, `code-review`, `qa` or `external-review` has no OpenSpec root
- **THEN** the stage's repository prerequisites fail with a reason naming the repository and the missing OpenSpec root

#### Scenario: Stage with no repository prerequisites

- **WHEN** the `test` or the `grill-me` stage is asked for its repository prerequisites
- **THEN** they hold without any check

#### Scenario: Supplied task in a repository that fails them

- **WHEN** a task is supplied with `--task` for `proposal` and its repository has no OpenSpec root
- **THEN** `launch` waits with the same reason, and nothing is written

### Requirement: Prerequisites that cannot be read

A stage's prerequisites SHALL tell a check that cannot read what it needs (a file that cannot be read or parsed, a command that cannot run, a tracker, pull request or git read that fails) apart from a check that read and found the prerequisite missing. `launch` SHALL wait with the reason in both cases.

#### Scenario: Plugin registry cannot be read

- **WHEN** the plugin registry under the home of a `grill-me` task's session cannot be read
- **THEN** the prerequisites fail as unreadable with the read error, and `launch` waits with that reason

#### Scenario: Skill missing from a readable registry

- **WHEN** the plugin registry is read and the plugin that holds a required skill is not installed
- **THEN** the prerequisites fail, not as unreadable

#### Scenario: OpenSpec CLI cannot run

- **WHEN** `openspec --version` cannot run for a task in `proposal`
- **THEN** the prerequisites fail as unreadable

#### Scenario: OpenSpec root cannot be read

- **WHEN** reading the OpenSpec root of a `proposal` task's repository fails for a reason other than its absence
- **THEN** the prerequisites fail as unreadable, and `launch` waits with the read error

### Requirement: Launch never tries another task

When a precondition of `launch` fails, the step SHALL wait with that reason and SHALL NOT choose, read or launch any other task. Every precondition of `launch` SHALL stay in force whatever `select` checked.

#### Scenario: Attempt opened between select and launch

- **WHEN** `select` chose a task and an attempt of that task is open when `launch` reads the records
- **THEN** `launch` waits with the attempt's reason, and the run launches nothing

### Requirement: An ended round completes its attempt

A marker reporting `round-ended` SHALL be valid only for a stage whose contract declares the check of an ended round. Its attempt SHALL count as completed when that check holds for the task and the attempt's directory holds a persistence receipt and a publish receipt whose digest is its record's. It SHALL then be finalised as any completed attempt, and the task keeps its stage label.

#### Scenario: Round ended

- **WHEN** the marker of `linear:DOT-121:external-review:1` reports `round-ended`, the task carries `external-review`, and the attempt holds both receipts, the publish receipt current
- **THEN** the attempt is eligible for finalisation, its slot is freed, and the task keeps `external-review`

#### Scenario: Round ended without a publish receipt

- **WHEN** the same marker exists and the attempt's directory holds no publish receipt
- **THEN** the attempt is not completed, and it is retained when its session ends

#### Scenario: Wrap-up round that opened decision threads

- **WHEN** the marker of `linear:DOT-121:wrap-up:2` reports `round-ended`, the task carries `wrap-up`, the round opened two decision threads, and the attempt holds both receipts, the publish receipt current
- **THEN** the attempt is eligible for finalisation, its slot is freed, and the task keeps `wrap-up`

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

### Requirement: A deferred merge completes its attempt

A marker reporting `deferred` SHALL be valid only for an attempt of the `ready-to-merge` stage. Its attempt SHALL count as completed when the task still carries `ready-to-merge` and the attempt's directory holds the record of the answer `later`. It SHALL then be finalised as any completed attempt, and the task keeps its stage label.

#### Scenario: Merge deferred

- **WHEN** the marker of `linear:DOT-121:ready-to-merge:1` reports `deferred`, the task carries `ready-to-merge`, and the attempt holds the record of the answer `later`
- **THEN** the attempt is eligible for finalisation, its slot is freed, and the task keeps `ready-to-merge`

#### Scenario: Deferred without a recorded answer

- **WHEN** the same marker exists and the attempt's directory holds no record of the answer `later`
- **THEN** the attempt is not completed, and it is retained when its session ends

### Requirement: Which attempts reconcile takes

In an iteration of a task loop, `reconcile` SHALL take only the attempts of that task loop's task. A `status` request of another machine's loop SHALL take only the attempts of the launches it names. Every other run SHALL take every attempt except those of a task that a live task loop follows. When the task loop's process no longer exists, its task's attempts SHALL be taken by the next run like any other.

#### Scenario: Attempt of a followed task

- **WHEN** an iteration of the loop runs while the task loop of `linear:DOT-120` is alive and `linear:DOT-120:proposal:1` has completed its stage
- **THEN** the loop's `reconcile` leaves that attempt alone, and the task loop's next iteration finalises it and tells it

#### Scenario: Task loop that died

- **WHEN** the task loop of `linear:DOT-120` died while `linear:DOT-120:proposal:1` was started, and that attempt has since completed
- **THEN** the loop's next iteration finalises it

#### Scenario: Status request on a host

- **WHEN** a loop's `status` request names one launch and the host also holds an open attempt of its own
- **THEN** only the attempt of that launch is reconciled, and the host's own attempt is left for its next run

#### Scenario: Run on a host with a dispatched attempt

- **WHEN** a person's run on the host finds a dispatched attempt that completed its stage
- **THEN** it finalises it like any other

### Requirement: The loop follows the attempts it dispatched

The attempts that the loop dispatched to other hosts SHALL be followed by the loop's iterations, as "Dispatched attempts in reconcile" says, also when a live task loop follows their task, because a task loop asks no host.

#### Scenario: Dispatched attempt of a followed task

- **WHEN** an iteration of the loop runs while the task loop of `linear:DOT-9` is alive and `linear:DOT-9:proposal:1`, which the loop dispatched to `studio`, has completed its stage
- **THEN** the iteration asks `studio` for that attempt, and tells it as finalised on `studio`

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

### Requirement: Records readable by an earlier version

The launch of an attempt SHALL be kept apart from the record's other fields, so that a version that does not record the launch still reads the record of every attempt this version launched, whatever its state.

#### Scenario: Record read by an earlier version

- **WHEN** a version that does not record the launch reads the state after this version launched `linear:DOT-120:implement:1` from a task loop, whether the attempt is open, finished or discarded
- **THEN** it reads the attempt's record and goes on, counting the attempt as it counts every attempt

### Requirement: The record at the top of an attempt's directory

Only the record file at the top of an attempt's directory, `<state>/attempts/<source>/<task id>/<stage>/<n>/record.json`, SHALL be read as an attempt record. The stage position SHALL accept any directory name; the record itself SHALL still be checked against the stages the system declares. A record file anywhere deeper in an attempt's directory, or elsewhere off that shape, SHALL be ignored without notice, whatever its folders are called.

#### Scenario: Record among a session's working files

- **WHEN** the state holds a record that does not parse at `<state>/attempts/beads/X-1/qa/1/scratch/state/attempts/beads/X-1/qa/1/record.json`, and a valid record at `<state>/attempts/beads/X-1/qa/1/record.json`
- **THEN** the run reads only the valid record, and goes on as if the other file were not there

#### Scenario: Valid record among a session's working files

- **WHEN** a session's working files hold a valid record of another attempt, below its own attempt's directory
- **THEN** that record is not read, and no attempt is listed for it

#### Scenario: GitHub record

- **WHEN** an attempt of GitHub `owner/name#12` at stage `qa` has its record at `<state>/attempts/github/owner/name#12/qa/1/record.json`
- **THEN** the record is read

#### Scenario: Record off the attempt's shape

- **WHEN** record files sit at `<state>/attempts/beads/X-1/record.json`, `<state>/attempts/beads/X-1/qa/notes/record.json`, `<state>/attempts/beads/X-1/qa/0/record.json` and `<state>/attempts/backup/X-1/qa/1/record.json`
- **THEN** none of them is read

#### Scenario: Record of a stage this version does not declare

- **WHEN** a record file sits at `<state>/attempts/beads/X-1/review/1/record.json` and names the stage `review`
- **THEN** the record is read and cannot be parsed, as for any record of an undeclared stage

### Requirement: Attempt records that cannot be read

A run that reads the attempt records SHALL read every record at its own location before it fails. When any of them cannot be read, the run SHALL fail as a whole, with a reason that names the first unreadable record in path order and, when others cannot be read either, how many.

#### Scenario: One unreadable record

- **WHEN** `reconcile` runs and one record at its own location does not parse
- **THEN** the step is `not-evaluable` with one reason naming that file

#### Scenario: Several unreadable records

- **WHEN** `reconcile` runs and three records at their own locations do not parse
- **THEN** the step is `not-evaluable` with one reason naming the first of the three in path order and saying that 2 more cannot be read, and every later run with the same files gives the same reason

#### Scenario: Unreadable record only among a session's working files

- **WHEN** `reconcile` runs and the only record that does not parse sits below an attempt's directory, among its session's working files
- **THEN** the step is not `not-evaluable` on that account

### Requirement: Workspace preparation from any directory

Workspace preparation SHALL reuse the worktree that already holds the task's branch whatever directory the run is started from, the worktree itself included. The workspace tool's report that it is already at that worktree SHALL count as a reuse: the reported path is the workspace and nothing was created. A report of an action the runner does not recognise SHALL fail the launch with a reason naming the workspace command.

#### Scenario: Run started inside the task's worktree

- **WHEN** a task loop is started from inside the worktree of `feature/DOT-200-accept-wt-switch-s-already-at-action-whe`, and the workspace tool reports that it is already at that worktree
- **THEN** the attempt uses that worktree, no branch is created, and the launch goes on to create the session instead of reporting the step `not-evaluable`

#### Scenario: Run started elsewhere

- **WHEN** the same branch already has a worktree and the run is started from any other directory
- **THEN** the attempt uses that worktree and no branch is created, as before

#### Scenario: Unknown action

- **WHEN** the workspace tool reports an action other than a created, an existing or an already-at worktree
- **THEN** the launch fails with a reason naming the workspace command and the action, and no `taken` is written

### Requirement: The wait for the run lock

A run that finds the run lock held SHALL wait for it up to 5 minutes, trying at least twice a second, and SHALL proceed as soon as it gets it. This SHALL apply to an iteration of the loop or of a task loop, to a run started by hand, with or without `--apply`, and to a discard. A lock file that cannot be read or written SHALL be reported at once, without a wait.

#### Scenario: Lock released during the wait

- **WHEN** a run starts while another run holds the lock, and that run ends 3 minutes later
- **THEN** the waiting run takes the lock, runs its steps and reports their outcome

#### Scenario: Holder dies during the wait

- **WHEN** a run waits and the process that holds the lock disappears
- **THEN** the waiting run reclaims the lock and proceeds

#### Scenario: Discard during an iteration

- **WHEN** `--apply --discard <attempt>` is invoked while the loop's iteration holds the lock, and the iteration ends within 5 minutes
- **THEN** the discard waits, then discards the attempt and exits with code 0

#### Scenario: Discard refused

- **WHEN** a discard has waited 5 minutes and the lock is still held
- **THEN** it changes nothing, reports `not-evaluable` with a reason naming the active run, and exits with code 3

#### Scenario: Dry run during an iteration

- **WHEN** a dry run starts while the loop's iteration holds the lock
- **THEN** the dry run waits and then runs, and neither of the two is `not-evaluable` because of the other

#### Scenario: State directory not writable

- **WHEN** the lock file cannot be created because the state directory is not writable
- **THEN** the run is `not-evaluable` at once, naming the file and the error

### Requirement: Update checks and the run lock

The wait for the run lock SHALL NOT apply to the loop's update check between iterations nor to the restart's update checks: a lock they find held still puts the check off. The update check mode SHALL keep its own wait.

#### Scenario: Update check between iterations

- **WHEN** the loop's update check is due and a task loop's iteration holds the lock
- **THEN** the check does not wait, and the loop tries it again after its next iteration

### Requirement: The run lock names its holder

The run lock SHALL say who holds it, beside its process id and start time: the loop, the task loop of a named task, a run started by hand, a discard or an update check. On a host, a `status` or `launch` request SHALL hold it as the loop of another machine, and a `discard` request as a discard. A lock that names no holder SHALL be as valid as one that does.

#### Scenario: Task loop

- **WHEN** an iteration of the task loop of `linear:DOT-120` holds the run lock
- **THEN** the lock names the task loop of `linear:DOT-120` as its holder

#### Scenario: Lock of an earlier version

- **WHEN** a run finds a lock with a live process id and a start time but no holder
- **THEN** it waits for that lock as for any other, and names its holder by its process id

#### Scenario: Launch asked by another machine

- **WHEN** a person starts a run by hand on `studio` while a launch that the loop of `laptop` asked for holds the run lock there
- **THEN** the lock names the loop of another machine as its holder, and the run waits for it as for any other

#### Scenario: Waiting line on the host

- **WHEN** an iteration of a task loop on `studio` has waited one minute for the lock that the same launch holds
- **THEN** its waiting line says `run lock held by the loop of another machine`

### Requirement: The clock of a run that waited

The steps of a run SHALL take the time at which the run got the run lock as the present, for the attempts they record and for every age or deadline they judge. The report's start time SHALL stay the time at which the run was started.

#### Scenario: Launch after a wait

- **WHEN** a run is started at 10:00, gets the lock at 10:04 and launches an attempt
- **THEN** the report starts at 10:00, and no time in the attempt's record is earlier than 10:04

### Requirement: Time limit of a run started by hand that waited

A run started by hand that waited for the run lock SHALL have a deadline 9 minutes after its start, inside the Bash tool's 10-minute limit. Each model call of its triage and selection, and each call of its update check, SHALL get at most the time left before the deadline, and SHALL NOT start after it. A run that got the lock at its first try, and an iteration of a loop, SHALL have no such deadline.

#### Scenario: Comparison after a long wait

- **WHEN** a run started by hand gets the lock after 4 minutes and starts its comparison 6 minutes after its start
- **THEN** the comparison gets at most 3 minutes, and when it does not end in them the `select` step is `not-evaluable`

#### Scenario: No wait

- **WHEN** a run started by hand from a shell gets the lock at once and its triage needs three judgement batches
- **THEN** every batch gets its usual time limit

### Requirement: No launch without enough time

When a run started by hand has a deadline and less than 2 minutes are left before it, the `launch` step SHALL NOT start its launch sequence. It SHALL be `wait`, with a reason that says how long the run waited for the run lock and that it can be run again, and SHALL have written nothing: no workspace, no attempt and no `taken`. A launch sequence that has started SHALL NOT be cut by the deadline.

#### Scenario: Too little time left

- **WHEN** a run started by hand with `--apply` gets the lock after 5 minutes and reaches the launch 7 minutes and 30 seconds after its start
- **THEN** it launches nothing, no attempt is recorded, the task does not carry `taken`, and the run exits with code 2 with that reason

#### Scenario: Enough time left

- **WHEN** the same run reaches the launch 6 minutes after its start
- **THEN** it launches the session

#### Scenario: Dry run

- **WHEN** a dry run reaches the launch with less than 2 minutes left
- **THEN** it reports what it would launch

### Requirement: Autonomy emojis

A task's autonomy SHALL be shown as 🌴 for `AFK`, 🙋 for `HITL` and ❔ for a task with no autonomy label. The emojis SHALL be fixed in code, with no configuration.

#### Scenario: One emoji per autonomy

- **WHEN** three tasks, one with `AFK`, one with `HITL` and one with neither, are launched
- **THEN** their session titles carry 🌴, 🙋 and ❔ before the stage emoji
