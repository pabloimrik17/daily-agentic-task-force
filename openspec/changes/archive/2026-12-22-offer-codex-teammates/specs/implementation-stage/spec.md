## MODIFIED Requirements

### Requirement: Implementation prerequisites

The stage's prerequisites SHALL hold only when the configured tool is `claude`, the task carries exactly one autonomy label, the task's repository holds an OpenSpec root and provides the OpenSpec workflows the stage needs, the `openspec` CLI can be run, the `handoff` skill is found as proposal preparation finds it, and the task's context is read as proposal preparation reads it. Each failure SHALL give its own reason. Nothing SHALL initialise or update OpenSpec in a repository. Once every other prerequisite holds, the prerequisites SHALL detect whether Codex teammates are offered and SHALL record the outcome in the attempt's context; the detection SHALL never make the prerequisites fail or be unreadable.

#### Scenario: Codex configured

- **WHEN** `sessions.tool` is `codex`
- **THEN** the prerequisites fail with a reason naming the tool, and nothing else is checked

#### Scenario: Autonomy in conflict

- **WHEN** the task carries `AFK`, `HITL` and `implement`
- **THEN** the prerequisites fail with a reason naming the conflicting autonomy

#### Scenario: Everything present

- **WHEN** the tool is `claude`, the task has one autonomy, the repository has an OpenSpec root and both workflows, the CLI runs, the skill is found and the context is read
- **THEN** the prerequisites go on to the change to implement

#### Scenario: Codex not detected

- **WHEN** every other prerequisite holds and the `codex` binary is not on `PATH`
- **THEN** the prerequisites hold, and the context records that Codex teammates are not offered, with a reason naming the missing binary

#### Scenario: A prerequisite fails before the detection

- **WHEN** the workspace branch has no open pull request
- **THEN** the prerequisites fail with that reason, and neither OpenUsage nor any Codex file is read

### Requirement: Orchestration is stated as intent

The prompt SHALL tell the agent to act as the orchestrator: to delegate the work to as many teammates as it sees fit, each with the model and the effort its block needs, so that its own context stays under about 30% until the implementation ends and no block costs more than it needs. It SHALL say the agent may set any model and any effort level, from the cheapest up. It SHALL NOT fix a number of teammates, an agent definition, or a format for briefs or reports. It SHALL offer Codex teammates only when the prerequisites recorded that Codex is offered.

#### Scenario: Effort left free

- **WHEN** an implementation prompt is written
- **THEN** it says the orchestrator may set any effort level for a teammate, and names the 30% target for its own context

#### Scenario: No mechanics

- **WHEN** an implementation prompt is written
- **THEN** it names no teammate count, no agent definition, and no brief or report format

#### Scenario: Claude teammates only

- **WHEN** an implementation prompt is written for an attempt whose context records that Codex teammates are not offered
- **THEN** it offers no teammate of another tool, such as Codex, and lists no Codex model

#### Scenario: Codex teammates offered

- **WHEN** an implementation prompt is written for an attempt whose context records that Codex teammates are offered
- **THEN** it says the orchestrator may start Claude teammates and Codex teammates, and lists the Codex models of the model catalogue with their efforts

#### Scenario: Other stages unchanged

- **WHEN** a verification, code review, QA, external review or wrap-up prompt is written while Codex teammates would be offered
- **THEN** its orchestration section is the same as before this change and offers no Codex teammate

## ADDED Requirements

### Requirement: Codex availability for teammates

The detection SHALL offer Codex teammates only when `teammates.codex.mode` is `auto`, the `codex` binary is on `PATH`, a paid plan is found, the weekly quota rule allows it, and Codex's local model cache lists at least one model. A missing, unknown or unparseable plan, or a plan equal to `free` ignoring case, SHALL mean no paid plan. Each way Codex is not offered SHALL record its own reason.

#### Scenario: Everything present

- **WHEN** the mode is `auto`, `codex` is on `PATH`, OpenUsage reports a Codex account with the plan `Business Premium` and 98% of the weekly window left, and the model cache lists two models
- **THEN** the context records that Codex teammates are offered, with those two models

#### Scenario: Free plan

- **WHEN** OpenUsage reports the only Codex account with the plan `FREE`
- **THEN** Codex teammates are not offered, and the reason names the free plan

#### Scenario: Plan unreadable

- **WHEN** OpenUsage has no Codex account and Codex's auth file is missing, or holds no readable plan
- **THEN** Codex teammates are not offered, and the reason says no plan was found

#### Scenario: Model cache unreadable

- **WHEN** a paid plan is found and Codex's model cache is missing, is not valid JSON, or lists no model
- **THEN** Codex teammates are not offered, and the reason names the model cache

#### Scenario: Switched off

- **WHEN** `teammates.codex.mode` is `off`
- **THEN** Codex teammates are not offered, the reason names the setting, and neither OpenUsage nor any Codex file is read

### Requirement: The Codex plan from the auth file

When OpenUsage cannot be run, fails, or reports no Codex account, the detection SHALL read the plan from Codex's auth file, decoding it locally. No token, and no other claim of the auth file, SHALL appear in the context, the prompt, a reason, a log or the attempt record. A plan read this way SHALL carry no quota data.

#### Scenario: No Codex account in OpenUsage

- **WHEN** OpenUsage reports only Claude accounts and Codex's auth file holds a paid plan
- **THEN** the plan is the auth file's, and the quota rule does not withhold Codex

#### Scenario: No token leaks

- **WHEN** the detection reads an auth file whose tokens hold a known marker string
- **THEN** that marker appears in neither the context, the prompt, any reason nor the attempt record

#### Scenario: API key only

- **WHEN** Codex's auth file holds an API key and no tokens
- **THEN** no plan is found, and Codex teammates are not offered

### Requirement: Low weekly quota withholds Codex

When OpenUsage reports a weekly window for the paid Codex account, the detection SHALL withhold Codex teammates when the share of that window left is under `teammates.codex.minWeeklyRemainingPercent` (default 20). Without a weekly window, or with one from which no share can be computed, it SHALL NOT withhold Codex for quota. The decision SHALL be made once, when the prerequisites run, and not again during the session.

#### Scenario: Quota low

- **WHEN** OpenUsage reports the paid Codex account's weekly window with 15% left and the configured share is 20
- **THEN** Codex teammates are not offered, and the reason names the share left and the configured share

#### Scenario: Exactly at the share

- **WHEN** the weekly window has exactly 20% left and the configured share is 20
- **THEN** the quota rule does not withhold Codex

#### Scenario: No weekly window

- **WHEN** OpenUsage reports the paid Codex account with no weekly resource
- **THEN** the quota rule does not withhold Codex

#### Scenario: Weekly window without the amount remaining

- **WHEN** the weekly window reports 950 of 1000 tokens used and not what remains, and the configured share is 20
- **THEN** Codex teammates are not offered

#### Scenario: Weekly window in percent without a limit

- **WHEN** the weekly window reports 5 percent remaining and no limit, and the configured share is 20
- **THEN** Codex teammates are not offered

#### Scenario: Weekly window that gives no share

- **WHEN** the weekly window reports neither what remains nor what was used
- **THEN** the quota rule does not withhold Codex

### Requirement: The model catalogue

The implementation prompt SHALL hold one table that names each teammate harness's models and the efforts each supports. Claude's rows SHALL come from Claude Code's local model catalogue cache when it can be read, and otherwise from the models and efforts session advice accepts. Codex's rows SHALL appear only when Codex teammates are offered, and SHALL list only the models the cache marks as listed, each with its own efforts. The prompt SHALL give no guidance on which model suits which block.

#### Scenario: Claude cache readable

- **WHEN** Claude Code's catalogue cache lists `opus` and `haiku` models with their effort levels
- **THEN** the table's Claude rows list those models with those efforts

#### Scenario: Claude cache unreadable

- **WHEN** Claude Code's catalogue cache is missing or does not have the expected shape
- **THEN** the table's Claude rows list `haiku`, `sonnet`, `opus` and `fable`, each with `low`, `medium`, `high`, `xhigh` and `max`, and the launch is not delayed by it

#### Scenario: Hidden Codex model

- **WHEN** Codex's model cache holds a model marked as hidden
- **THEN** the table lists no row for that model

#### Scenario: No advice on fit

- **WHEN** an implementation prompt is written with Codex teammates offered
- **THEN** it does not say which model or harness suits which kind of block

### Requirement: Codex teammate reports

When Codex teammates are offered, the prompt SHALL say that a Codex teammate runs headless with `codex exec`, with its model, its effort and a `workspace-write` sandbox, the exact flags being the orchestrator's call checked against `codex exec --help`. It SHALL say that the teammate writes its report to a file the brief names, and that the orchestrator reads it when the process exits, the exit code and stderr telling whether the run failed.

#### Scenario: Report file

- **WHEN** an implementation prompt is written with Codex teammates offered
- **THEN** it says a Codex teammate runs with `codex exec` and reports to a file the brief names, and names no format for the brief or the report

### Requirement: Codex teammate sandbox

When Codex teammates are offered, the prompt SHALL say that a Codex teammate has no network and is limited to the workspace, so anything that needs network stays with the orchestrator, and that it never commits.

#### Scenario: Sandbox rules

- **WHEN** an implementation prompt is written with Codex teammates offered
- **THEN** it says a Codex teammate has no network, is limited to the workspace and never commits, and that work needing network stays with the orchestrator

#### Scenario: Commits rule covers Codex

- **WHEN** an implementation prompt is written with Codex teammates offered
- **THEN** its commits section still says only the orchestrator commits, never a teammate

### Requirement: Fall back to Claude on Codex quota

When Codex teammates are offered, the prompt SHALL tell the orchestrator that if a Codex teammate fails on quota or a rate limit, it stops using Codex for the rest of the session and gives that block to a Claude teammate.

#### Scenario: Codex out of quota mid-session

- **WHEN** an implementation prompt is written with Codex teammates offered
- **THEN** it tells the orchestrator to stop using Codex after a quota or rate-limit failure and to give that block to a Claude teammate

### Requirement: The teammates.codex configuration

The configuration SHALL accept an optional block `teammates.codex` with `mode`, either `auto` or `off`, and `minWeeklyRemainingPercent`, a number from 0 to 100. The shipped defaults SHALL be `auto` and `20`. Any other mode, a share out of range, or an unknown key SHALL be rejected with its path.

#### Scenario: Block omitted

- **WHEN** the configuration has no `teammates` block
- **THEN** the mode is `auto`, the share is 20, and both keys are listed as defaulted

#### Scenario: Unknown mode

- **WHEN** `teammates.codex.mode` is `always`
- **THEN** loading the configuration fails with an error naming `teammates.codex.mode`
