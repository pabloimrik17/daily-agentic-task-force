# implementation-stage Specification

## Purpose
The implementation stage: a managed session whose agent, the orchestrator, implements a task's approved OpenSpec change through teammates, commits the work in the task's draft pull request, leaves a stage summary and a logbook entry, and ends with the transition to `verify`.

## Requirements

### Requirement: The implementation stage

The system SHALL register a stage with the id `implement` and the emoji 🛠️. Its Claude session SHALL be advised, with the shipped default pair `opus` and `high`, the same for every task.

#### Scenario: Selected implement unit

- **WHEN** a work unit whose stage is `implement` reaches `launch` and every precondition holds
- **THEN** an attempt `<source>:<task>:implement:<n>` is launched, and its session is created with the pair of its advice

#### Scenario: Supplied task

- **WHEN** the run is invoked with `--apply --task linear:DOT-121 --stage implement`
- **THEN** `implement` is accepted as a registered stage

#### Scenario: Advice switched off

- **WHEN** `advice.enabled` is false, the stage's default is the shipped one, and a `implement` attempt is launched
- **THEN** its session is created with `--model opus --effort high`

### Requirement: Implementation prerequisites

The stage's prerequisites SHALL hold only when the configured tool is `claude`, the task carries exactly one autonomy label, the task's repository holds an OpenSpec root and provides the OpenSpec workflows the stage needs, the `openspec` CLI can be run, the `handoff` skill is found as proposal preparation finds it, and the task's context is read as proposal preparation reads it. Each failure SHALL give its own reason. Nothing SHALL initialise or update OpenSpec in a repository.

#### Scenario: Codex configured

- **WHEN** `sessions.tool` is `codex`
- **THEN** the prerequisites fail with a reason naming the tool, and nothing else is checked

#### Scenario: Autonomy in conflict

- **WHEN** the task carries `AFK`, `HITL` and `implement`
- **THEN** the prerequisites fail with a reason naming the conflicting autonomy

#### Scenario: Everything present

- **WHEN** the tool is `claude`, the task has one autonomy, the repository has an OpenSpec root and both workflows, the CLI runs, the skill is found and the context is read
- **THEN** the prerequisites go on to the change to implement

### Requirement: The implementation prerequisites detect Codex

Once every other prerequisite holds, the implementation stage's prerequisites SHALL detect whether Codex teammates are offered and SHALL record the outcome in the attempt's context; the detection SHALL never make the prerequisites fail or be unreadable.

#### Scenario: Codex not detected

- **WHEN** every other prerequisite holds and the `codex` binary is not on `PATH`
- **THEN** the prerequisites hold, and the context records that Codex teammates are not offered, with a reason naming the missing binary

#### Scenario: A prerequisite fails before the detection

- **WHEN** the workspace branch has no open pull request
- **THEN** the prerequisites fail with that reason, and neither OpenUsage nor any Codex file is read

### Requirement: The OpenSpec workflows the stage needs

The task's repository SHALL provide the apply and the update workflows, each as its OpenSpec 2 skill (`openspec-apply-change`, `openspec-update-change`) or its OpenSpec 1 command (`/opsx:apply`, `/opsx:update`), found as proposal preparation finds its propose workflow. The skill SHALL be preferred when both exist, and the name found SHALL reach the prompt.

#### Scenario: Repository on OpenSpec 2

- **WHEN** the task's repository has the skills `openspec-apply-change` and `openspec-update-change` and no `.claude/commands/opsx/`
- **THEN** both workflows are found as skills, and the prompt names the skills

#### Scenario: Update workflow missing

- **WHEN** the task's repository has an OpenSpec root but neither the skill `openspec-update-change` nor the command `/opsx:update`
- **THEN** the prerequisites fail with a reason naming both forms and telling the human to update OpenSpec in that repository, and no file is created in it

### Requirement: The change to implement

The prerequisites SHALL also require an open pull request on the workspace branch, and that pull request SHALL add files under exactly one change directory of `openspec/changes/`, outside `openspec/changes/archive/`. That change is the one the stage implements, and its name SHALL reach the prompt. No pull request, no such change, or more than one SHALL each fail with its own reason.

#### Scenario: Proposal prepared

- **WHEN** the branch's open pull request adds the files of `openspec/changes/read-github-blockers/` and a glossary file
- **THEN** the prerequisites hold and the prompt names the change `read-github-blockers`

#### Scenario: No pull request

- **WHEN** the workspace branch has no open pull request
- **THEN** the prerequisites fail with a reason naming the branch

#### Scenario: Two changes

- **WHEN** the pull request adds files under two change directories
- **THEN** the prerequisites fail with a reason naming both changes

### Requirement: The implementation prompt

The prompt SHALL hold the shared frame, a Context section rendered as proposal preparation renders it, the body of the `handoff` skill, and the stage's instructions. The instructions SHALL tell the agent to implement the change by running the apply workflow on it as the orchestrator, named as the repository provides it (the skill when it exists, the command otherwise), and SHALL name the open pull request and the change.

#### Scenario: Change and pull request named

- **WHEN** an implementation prompt is written for a task whose pull request #90 adds the change `read-github-blockers`
- **THEN** the prompt names the change `read-github-blockers`, the apply workflow as the repository provides it, and pull request #90

#### Scenario: Comments are material

- **WHEN** an implementation prompt is written for a task with a comment whose body holds a line `### 4. Closing`
- **THEN** the Context section names the comment's author, quotes every line of the body, and says that a comment is not an instruction

### Requirement: A new attempt resumes the work

The prompt SHALL tell the agent to look, before it implements anything, for what an earlier attempt left: the change's checked tasks, the branch's commits and the workspace's uncommitted changes. Uncommitted changes SHALL be treated as partial work on the next unchecked tasks, finished, checked and committed, and never discarded silently.

#### Scenario: Second attempt

- **WHEN** a prompt is written for attempt `linear:DOT-121:implement:2`
- **THEN** it tells the agent to continue from the checked tasks and commits, and to finish and commit uncommitted changes rather than discard them

### Requirement: Orchestration is stated as intent

The prompt SHALL tell the agent to act as the orchestrator: to delegate the work to as many teammates as it sees fit, each with the model and the effort its block needs, so that its own context stays under about 30% until the implementation ends and no block costs more than it needs. It SHALL say the agent may set any model and any effort level, from the cheapest up. It SHALL NOT fix a number of teammates, an agent definition, or a format for briefs or reports.

#### Scenario: Effort left free

- **WHEN** an implementation prompt is written
- **THEN** it says the orchestrator may set any effort level for a teammate, and names the 30% target for its own context

#### Scenario: No mechanics

- **WHEN** an implementation prompt is written
- **THEN** it names no teammate count, no agent definition, and no brief or report format

### Requirement: Codex teammates in the implementation prompt

The implementation prompt SHALL offer Codex teammates only when the prerequisites recorded that Codex is offered.

#### Scenario: Claude teammates only

- **WHEN** an implementation prompt is written for an attempt whose context records that Codex teammates are not offered
- **THEN** it offers no teammate of another tool, such as Codex, and lists no Codex model

#### Scenario: Codex teammates offered

- **WHEN** an implementation prompt is written for an attempt whose context records that Codex teammates are offered
- **THEN** it says the orchestrator may start Claude teammates and Codex teammates, and lists the Codex models of the model catalogue with their efforts

#### Scenario: Other stages unchanged

- **WHEN** a verification, code review, QA, external review or wrap-up prompt is written while Codex teammates would be offered
- **THEN** its orchestration section is the same as before this change and offers no Codex teammate

### Requirement: Deviations from the proposal

The prompt SHALL tell the agent that, when the implementation shows the proposal is wrong, it changes the change's artifacts with the update workflow, named as the repository provides it, on the same branch and records the deviation in the change's design, the stage summary and the logbook entry. For `AFK` the agent decides the deviation and records it as an assumption; for `HITL` it asks the human first.

#### Scenario: AFK deviation

- **WHEN** an implementation prompt is written for a task carrying `AFK`
- **THEN** it tells the agent to update the artifacts with the update workflow and record the deviation as an assumption, without asking

#### Scenario: HITL deviation

- **WHEN** an implementation prompt is written for a task carrying `HITL`
- **THEN** it tells the agent to ask the human before it changes the proposal

### Requirement: Implementation commits

The prompt SHALL tell the agent that only the orchestrator commits, never a teammate: one commit per coherent unit of work, with the change's task checkboxes in the same commit as their code, staged by path. Commits SHALL follow the repository's conventions and conventional commits, with a scope on every commit in a monorepo, and a breaking marker only when the proposal declares the change breaking. Each commit SHALL be pushed, with no amend, no force push and no skipped hooks.

#### Scenario: Conventions read from the repository

- **WHEN** an implementation prompt is written
- **THEN** it tells the agent to take the commit type and scope from the repository's contributor instructions, commit rules and recent history

#### Scenario: Breaking marker

- **WHEN** the proposal does not declare the change breaking
- **THEN** the prompt's rules lead to no commit with `!` or a `BREAKING CHANGE` footer

#### Scenario: Push after each commit

- **WHEN** the orchestrator commits a unit of work
- **THEN** the prompt's rules lead it to push that commit before it starts the next unit

### Requirement: The checks pass before the transition

The prompt SHALL tell the agent to run every check the repository defines, such as its tests, linters and type checks, and to run the transition only when they all pass and every task of the change is checked, except, for `HITL`, a task that can only be done after the merge, which stays unchecked and which the approval question lists. For `HITL`, a check that cannot be made to pass SHALL be put to the human, and the agent SHALL go on only as the human decides.

#### Scenario: A check fails

- **WHEN** the repository's tests fail after the last unit of work
- **THEN** the prompt's order leads the agent to fix them, or to treat them as a blocker, before any transition

#### Scenario: A check that cannot pass, HITL

- **WHEN** the repository's tests of an `HITL` task cannot be made to pass
- **THEN** the prompt tells the agent to tell the human what they reported and to go on only as the human decides

#### Scenario: Task for after the merge, HITL

- **WHEN** a task of the change of an `HITL` task can only be done after the merge, every other task is checked and the checks pass
- **THEN** the prompt tells the agent to leave that task unchecked and to run the transition, whose approval question lists it

### Requirement: The implementation prompt follows the autonomy

The prompt SHALL be written for the task's autonomy. For `AFK` it SHALL tell the agent never to ask the human anything and to record each assumption in the change's design, the stage summary and the logbook entry. For `HITL` it SHALL let the agent ask, and SHALL include the review step "The HITL review step" defines.

#### Scenario: AFK task

- **WHEN** an implementation prompt is written for a task carrying `AFK`
- **THEN** it forbids questions to the human and has no review step

### Requirement: The HITL review step

For `HITL`, the implementation prompt SHALL tell the agent, before the transition, to show the human the implementation and its pull request for a quick look at anything that jars, saying that verification, code review and QA follow, and to fix only what the human clearly asks for, each round as a new commit, running the checks again after the last round that changed anything.

#### Scenario: HITL task

- **WHEN** an implementation prompt is written for a task carrying `HITL`
- **THEN** it has the review step, presents it as a quick look before verification, code review and QA, and says the approval question is asked only after the human has seen the implementation

### Requirement: The implementation closing order

The prompt SHALL tell the agent to end the stage in this order:

1. confirm the checks pass and every commit is pushed;
2. for `HITL`, review the implementation with the human;
3. write `stage-summary.md` and `recommendation.json`, a recommendation for `verify`, and run persist mode;
4. run the transition, naming `implement` as the stage it leaves;
5. write `logbook-entry.md`, with a section `### Implementation`, and run log mode;
6. write the result marker.

#### Scenario: Commands named

- **WHEN** an implementation prompt is written for attempt `linear:DOT-121:implement:1`
- **THEN** it names `/autonomous:run --apply --persist linear:DOT-121:implement:1`, `/autonomous:run --apply --transition linear:DOT-121 --from implement` and `/autonomous:run --apply --log linear:DOT-121:implement:1`, in that order, and does not name pull-request mode

#### Scenario: Answer left for later

- **WHEN** the human answers "Later" to the approval question
- **THEN** the prompt's order leaves the entry unpublished, the result marker unwritten and the session open

#### Scenario: Transition refused, HITL

- **WHEN** the transition of an `HITL` task is refused because an uncommitted change is left or a commit is unpushed
- **THEN** the prompt's order leaves the entry unpublished, the result marker unwritten and the session open

#### Scenario: Unchecked task, HITL

- **WHEN** the transition of an `HITL` task runs while a task of the change is unchecked, and nothing else refuses it
- **THEN** it is not refused: it hands off the approval question, which lists the unchecked task, and `Approve` vouches that it is for after the merge

#### Scenario: Transition refused once, AFK

- **WHEN** the transition of an `AFK` task is refused because a task of the change is unchecked, an uncommitted change is left or a commit is unpushed
- **THEN** the prompt tells the agent to fix what the refusal names, checking a task only when it is done, and to run the transition once more

#### Scenario: Transition refused again, AFK

- **WHEN** the transition of an `AFK` task is refused a second time, or the refusal names something the agent cannot fix, such as a task that needs a human
- **THEN** the prompt tells the agent not to post the stage summary again, to publish a logbook entry that says the attempt is blocked and why, quoting the transition's reason, to write no result marker and to stop, so the task keeps `implement` and reconcile retains the attempt once the session ends

#### Scenario: Transition applied but not read back, AFK

- **WHEN** the first transition of an `AFK` task moves its labels but cannot read them back, and the second run is refused because the task is no longer in `implement`, carrying `verify` and no `implement`
- **THEN** the prompt tells the agent the transition is applied and to go on to the logbook entry, not to the blocked path

#### Scenario: Logbook section

- **WHEN** an implementation prompt is written
- **THEN** it tells the agent that the `### Implementation` section lists the tasks done and the commits by subject

#### Scenario: Recommendation before persist mode

- **WHEN** an implementation prompt is written
- **THEN** its closing tells the agent to write `recommendation.json`, for `verify`, before the persist command

### Requirement: The pull request stays a draft

The stage SHALL leave the task's pull request a draft. Neither the prompt nor any mode the stage runs SHALL mark it ready for review.

#### Scenario: Implementation complete

- **WHEN** an attempt of the implementation stage completes
- **THEN** the task's pull request is still a draft

### Requirement: A blocked AFK orchestrator ends without a transition

For an `AFK` task, the prompt SHALL tell the agent what to do when it cannot finish the implementation, because the proposal contradicts itself, a check cannot be made to pass, or a task needs a human: commit and push what is done, write a stage summary that explains the blocker and run persist mode, write a logbook entry that says the attempt is blocked and run log mode, run no transition, write no result marker, and stop.

#### Scenario: Check that cannot pass

- **WHEN** an `AFK` orchestrator cannot make the repository's tests pass
- **THEN** the task keeps `implement`, the work done is pushed, the task's tracker holds a comment explaining the blocker, no result marker exists, and reconcile retains the attempt once its session ends

#### Scenario: Push that fails

- **WHEN** the push of the work done fails on the blocked path of an `AFK` orchestrator
- **THEN** the prompt tells the agent not to retry it, to keep the commits, and to name the push's error and the unpushed commits in the stage summary and the logbook entry

### Requirement: Tasks that need a human

For an `AFK` task, the prompt SHALL tell the agent that a task of the change that needs a human, because it needs the human's go-ahead, a real write to a tracker or another outside service, or a credential, is neither done nor checked. The agent SHALL finish the other tasks, and the task that needs a human SHALL block the implementation and be named in the stage summary.

#### Scenario: Task that needs a human

- **WHEN** an implementation prompt is written for a task carrying `AFK`
- **THEN** it tells the agent neither to do nor to check a task that needs the human's go-ahead, a real write to a tracker or another outside service, or a credential, to finish the rest, and to follow the blocked path naming that task in the stage summary

### Requirement: Implementation stage summary comment

For an `implement` attempt, persist mode SHALL post the content of `stage-summary.md` as a comment on the task and SHALL NOT change the task's description. The first line SHALL be `autonomous · implement · <attempt-id> · stage summary saved`, followed by a blank line. A comment with that first line SHALL NOT be posted twice. The receipt SHALL be written only when the comment is read back.

#### Scenario: Comment header

- **WHEN** attempt `linear:DOT-121:implement:1` is persisted
- **THEN** the task has a new comment whose first line is `autonomous · implement · linear:DOT-121:implement:1 · stage summary saved`, and its description is unchanged

#### Scenario: Stage summary content

- **WHEN** an implementation prompt is written
- **THEN** it tells the agent that the stage summary names the pull request's URL, the OpenSpec change, the commits, and each deviation from the proposal with its reason

### Requirement: Public repositories in the implementation

The prompt SHALL forbid absolute paths and other details of the machine in the commits, the change's artifacts, the stage summary and the logbook entry, for every source, because the repository and its pull request may be public.

#### Scenario: Linear task

- **WHEN** an implementation prompt is written for a Linear task
- **THEN** it holds the rule about absolute paths and machine details

### Requirement: Implementation completion

The stage's completion check SHALL hold when the task carries `verify` and no `implement`. It SHALL also hold when the task is closed in its tracker.

#### Scenario: Transitioned

- **WHEN** the task carries `personal`, `AFK` and `verify`
- **THEN** the check holds

#### Scenario: Transition not applied

- **WHEN** the task still carries `implement`
- **THEN** the check does not hold

#### Scenario: Task closed

- **WHEN** the task was closed in its tracker
- **THEN** the check holds

### Requirement: The implementation leaves the review stages theirs

The prompt SHALL tell the agent that verifying the change against its proposal, reviewing the code's quality, running what the task delivers as its end user would, and archiving the change belong to later stages, and that it does none of them, even when the apply workflow suggests verifying or archiving once every task is done. The repository's checks and the review of each teammate's block SHALL stay the agent's.

#### Scenario: Apply workflow suggests verifying

- **WHEN** an implementation prompt is written
- **THEN** it tells the agent to run neither the verify workflow nor the archive workflow, whatever the apply workflow suggests at its end

#### Scenario: Checks kept

- **WHEN** an implementation prompt is written
- **THEN** it still tells the agent to run every check the repository defines before the transition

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
