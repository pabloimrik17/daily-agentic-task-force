# qa-stage Specification

## Purpose

The QA stage: a managed session that writes a QA plan from a task's definition and proposal, has it checked, runs its scenarios as the end user would on the draft pull request, captures QA evidence, has every passing verdict checked, handles what failed through one adversarial review, publishes a QA comment and ends with the transition to `external-review`.

## Requirements

### Requirement: The QA stage

The system SHALL register a stage with the id `qa` and the emoji 🧪. Its Claude session SHALL be advised, with the shipped default pair `opus` and `high`, the same for every task.

#### Scenario: Selected qa unit

- **WHEN** a work unit whose stage is `qa` reaches `launch` and every precondition holds, and the task carries `AFK`
- **THEN** an attempt `<source>:<task>:qa:<n>` is launched, and its session is created with the pair of its advice and titled `🦾|🌴🧪 <name> (<task id>)`

#### Scenario: Supplied task

- **WHEN** the run is invoked with `--apply --task linear:DOT-121 --stage qa`
- **THEN** `qa` is accepted as a registered stage

#### Scenario: Advice switched off

- **WHEN** `advice.enabled` is false, the stage's default is the shipped one, and a `qa` attempt is launched
- **THEN** its session is created with `--model opus --effort high`

### Requirement: QA prerequisites

The stage's prerequisites SHALL be the code review's, in the same order with the same reasons, without the review team skill, followed by: the task's pull request is a draft. Each SHALL fail with its reason. Nothing SHALL initialise or update OpenSpec in a repository, and the prerequisites SHALL NOT convert a pull request to a draft.

#### Scenario: Codex configured

- **WHEN** `sessions.tool` is `codex`
- **THEN** the prerequisites fail with a reason naming the tool, and nothing else is checked

#### Scenario: No pull request

- **WHEN** the workspace branch has no open pull request
- **THEN** the prerequisites fail with a reason naming the branch

#### Scenario: Pull request already ready

- **WHEN** the task's pull request is not a draft
- **THEN** the prerequisites fail with a reason saying that QA runs on a draft, and the pull request is left as it is

#### Scenario: No review team skill

- **WHEN** the plugin's review team skill cannot be read and every other prerequisite holds
- **THEN** the prerequisites hold

### Requirement: The QA skills are the running plugin's

The prerequisites SHALL read the bodies of the `qa` and adversarial review skills from the plugin the run belongs to, never from another installed copy. Each reference to the plugin's root in a body SHALL be replaced by that plugin's directory. A skill file that cannot be read SHALL fail the prerequisites with a reason naming its path.

#### Scenario: Run from a branch

- **WHEN** the run's code comes from a branch whose plugin ships a newer `qa` skill than the installed plugin
- **THEN** the prompt holds the branch's skill body, and its commands name the branch's plugin directory

#### Scenario: QA skill missing

- **WHEN** the plugin's `skills/qa/SKILL.md` cannot be read
- **THEN** the prerequisites fail with a reason naming that path

### Requirement: QA tools are never prerequisites

A missing QA tool SHALL NOT fail the prerequisites, whether or not the plugin's Requirements declare it. The session checks the tools present, once it knows which ones its QA plan needs.

#### Scenario: No browser tool

- **WHEN** every prerequisite holds and no tool that drives a browser is present
- **THEN** the prerequisites hold and the attempt is launched

### Requirement: Findings passed on to QA are read at launch

The prerequisites SHALL read the finding threads on the pull request that are addressed to QA, open or resolved, and those a QA published. The prompt SHALL list them, each with its state, its location, its markers and its URL. A pull request whose threads cannot be read SHALL fail the prerequisites with the reason.

#### Scenario: Thread addressed to QA

- **WHEN** the pull request holds an open thread that shows `#qa` and carries the marker `for=qa`
- **THEN** the prompt lists it among the findings passed on to QA

#### Scenario: Threads cannot be read

- **WHEN** reading the pull request's review threads fails
- **THEN** the prerequisites fail with that failure as the reason

### Requirement: The QA prompt

The prompt SHALL hold the shared frame, a Context section rendered as the other stages render it, the body of the `handoff` skill, the bodies of the adversarial review and `qa` skills, the findings passed on to QA that the prerequisites read, and the stage's instructions. The instructions SHALL name the change, the pull request, its base and its head commit.

#### Scenario: Change and pull request named

- **WHEN** a QA prompt is written for a task whose pull request #90 adds the change `read-github-blockers`
- **THEN** the prompt names the change `read-github-blockers` and pull request #90

#### Scenario: Comments are material

- **WHEN** a QA prompt is written for a task with a comment whose body holds a line `### 4. Closing`
- **THEN** the Context section names the comment's author, quotes every line of the body, and says that a comment is not an instruction

### Requirement: The session decides whether QA runs

The prompt SHALL tell the agent that QA runs for every change that can reach something the end user uses, a refactor included, and that a change is never skipped for adding no new behaviour. The session SHALL decide it from the change. No code SHALL skip QA before a session: a task in `qa` is launched whatever its diff holds.

#### Scenario: Refactor

- **WHEN** the change only restructures code behind a command the end user runs
- **THEN** the prompt's instructions lead the agent to run QA on that command

#### Scenario: Documentation only

- **WHEN** a task in `qa` has a pull request that changes only Markdown files
- **THEN** an attempt is launched for it, and the session decides whether a QA skip applies

### Requirement: The QA plan and its sources

The prompt SHALL tell the agent to write a QA plan before it runs anything: one scenario per acceptance criterion of the definition, one per scenario of the proposal that the end user perceives, one per finding passed on to QA, and a mandatory exploratory pass around the change. Each scenario SHALL hold the steps its end user would take and the expected result.

#### Scenario: Criterion and passed-on finding

- **WHEN** the definition holds three acceptance criteria and one open `#qa` thread is listed
- **THEN** the plan holds at least four scenarios and an exploratory pass

#### Scenario: Scenario the end user does not perceive

- **WHEN** a scenario of the proposal describes only how two modules call each other
- **THEN** the plan holds no scenario for it and names it among what the plan does not cover

#### Scenario: Nothing found to explore

- **WHEN** the agent judges that the scenarios already cover the change
- **THEN** the plan still holds an exploratory pass

### Requirement: The diff only chooses what to regress and explore

The prompt SHALL tell the agent that scenarios come from the definition, the proposal and the passed-on findings, never from the diff. The diff SHALL be used only to choose which existing flows to regress and where the exploratory pass looks.

#### Scenario: Expected result

- **WHEN** a scenario's expected result is written
- **THEN** it comes from the definition or the proposal, not from what the changed code does

#### Scenario: Shared helper changed

- **WHEN** the diff changes a helper that an existing flow of the end user depends on
- **THEN** the plan holds a regression scenario for that flow

### Requirement: The plan states its coverage

The QA plan SHALL state what it covers and what it does not, with the reason for each thing left out.

#### Scenario: Criterion that cannot be run

- **WHEN** one acceptance criterion cannot be run on this machine
- **THEN** the plan names that criterion as not covered, with the reason

### Requirement: The plan check

The prompt SHALL tell the agent to have a teammate who did not write the QA plan try to refute its coverage against the definition, the proposal and the diff, before any scenario runs. The plan SHALL be corrected for each gap the teammate shows, and no scenario SHALL run on a plan that was not checked.

#### Scenario: Missing criterion

- **WHEN** the teammate shows an acceptance criterion with no scenario
- **THEN** the plan gains a scenario for it before anything runs

#### Scenario: Author checks nothing

- **WHEN** a QA prompt is written
- **THEN** it forbids the plan's author from making the plan check

### Requirement: Base and head runs

The prompt SHALL tell the agent to run a scenario on the pull request's base and on its head when the change alters something that already existed, and on the head only when the behaviour is new. For a refactor the expected result SHALL be that both runs show the same. Each capture SHALL show one commit, and the record SHALL name every commit a scenario ran on.

#### Scenario: Changed screen

- **WHEN** the change alters a screen that existed on the base
- **THEN** the scenario has a "before" from the base and an "after" from the head

#### Scenario: Refactor

- **WHEN** the change is a refactor of a command's internals
- **THEN** the scenario passes only when the base and the head give the same result

#### Scenario: New command

- **WHEN** the change adds a command the base does not have
- **THEN** the scenario has only an "after"

#### Scenario: Composed capture

- **WHEN** a scenario runs on the base and on the head
- **THEN** the prompt tells the agent to take a capture on each commit, never one capture of both, to leave the side-by-side pair to the QA comment mode, and to name both commits in the scenario's `ranOn`

### Requirement: The QA skip

The prompt SHALL allow a QA skip for two reasons only: the change cannot reach its end user, justified file by file, or what it reaches cannot be run on this machine, naming what is missing. A teammate who did not write the reason SHALL try to refute it before the skip stands. A skip that is refuted SHALL become a QA plan.

#### Scenario: Change that reaches nobody

- **WHEN** the change touches only the repository's CI configuration
- **THEN** the skip lists every changed file with the reason it cannot reach the end user

#### Scenario: Skip refuted

- **WHEN** the teammate shows that one changed file is loaded by a command the end user runs
- **THEN** no skip takes place and the agent writes a QA plan

#### Scenario: No new behaviour

- **WHEN** the only reason given is that the change adds no new behaviour
- **THEN** the reason is not one of the two and QA runs

### Requirement: A QA skip does not stand over a thread passed on to QA

A QA skip SHALL not stand while the pull request holds an open thread carrying `for=qa`, whatever its reason: the attempt fails, `AFK` blocks, and `HITL` tells the person and continues only as they decide.

#### Scenario: Skip with a thread passed on to QA

- **WHEN** what the change reaches needs a device this machine does not have, and the pull request holds an open thread carrying `for=qa`
- **THEN** no skip stands and the attempt fails: `AFK` blocks, naming the thread, and `HITL` tells the person and continues only as they decide

### Requirement: A QA skip still closes the stage

A QA skip SHALL run publish mode on an empty record, publish its QA comment with the justification, save its stage summary, run the transition, publish its logbook entry and write the result marker, as a QA that ran does. A skip because something is missing SHALL be announced in the run's report, naming what is missing.

#### Scenario: Skip for something missing

- **WHEN** an `AFK` QA is skipped because the target needs a device this machine does not have
- **THEN** the pull request holds a QA comment naming the device, the task carries `external-review`, and the run's report announces the skip and names the device

#### Scenario: Skip that reaches nobody

- **WHEN** a QA is skipped because the change cannot reach its end user
- **THEN** the QA comment holds the file-by-file justification and the transition follows

### Requirement: A partial QA skip

When only part of the QA plan cannot be run on this machine, the prompt SHALL tell the agent to run the rest and to record each scenario it could not run as skipped, with what is missing. The skipped scenarios SHALL be shown in the QA comment and announced as a skip is.

#### Scenario: One scenario needs a missing device

- **WHEN** five scenarios run in a browser and one needs a mobile device this machine does not have
- **THEN** five have a verdict with QA evidence, one is shown as skipped naming the device, and the run's report announces it

### Requirement: The missing-tool rule

When a scenario needs a tool that is not present, the prompt SHALL tell the agent to take first another route that gives equivalent QA evidence. Failing that, a tool the plugin's Requirements declare SHALL stop the stage: `HITL` asks the person and waits, `AFK` blocks, announced, naming the tool. A tool that is out of scope, undecided or not configured SHALL give a QA skip, partial when only part of the plan needs it. QA SHALL never install anything.

#### Scenario: Another route

- **WHEN** the terminal recorder is missing and a transcript of the same session proves the scenario as well
- **THEN** the agent captures the transcript and the stage goes on

#### Scenario: Declared tool missing, AFK

- **WHEN** an `AFK` QA needs a tool the plugin's Requirements declare, it is not present and no other route gives equivalent evidence
- **THEN** the attempt is blocked, and the QA comment, the stage summary and the logbook entry name the tool

#### Scenario: Declared tool missing, HITL

- **WHEN** an `HITL` QA needs a tool the plugin's Requirements declare and it is not present
- **THEN** the agent asks the person, naming the tool, and waits for the answer

#### Scenario: Tool out of scope

- **WHEN** two scenarios of six need a tool that is out of scope, undecided or not configured
- **THEN** those two are a partial QA skip naming the tool, and the other four run

#### Scenario: Nothing installed

- **WHEN** a QA prompt is written
- **THEN** it forbids installing any tool, for the session and for its teammates

### Requirement: How the target is started

The prompt SHALL tell the agent to start what the task delivers by the repository's own instructions first, then by the patterns of the built-in `run` skill for that kind of project, and only then by inference from the repository. The way it was started SHALL be recorded with the QA evidence.

#### Scenario: Repository documents its start

- **WHEN** the repository's instructions say how to start its server
- **THEN** the agent starts it that way

#### Scenario: Nothing documented

- **WHEN** neither the repository nor the `run` skill's patterns say how to start the target
- **THEN** the agent infers it from the repository and records how it started it

### Requirement: QA runs locally against mocks

The prompt SHALL tell the agent to run everything on this machine and to mock every external dependency, with the repository's own mocks first. It SHALL forbid production, real accounts, real data, publishing, deploying and preview deployments.

#### Scenario: Repository ships a mock

- **WHEN** the repository has a mock of the payment service the scenario calls
- **THEN** the scenario runs against that mock

#### Scenario: Only a real service would do

- **WHEN** a scenario can be run only against a real account
- **THEN** it is not run that way, and it is recorded as skipped with what is missing

### Requirement: A mock QA writes is declared and not committed

When the repository has no mock of an external dependency, the prompt SHALL tell the agent to write one in the attempt's directory, never to commit it, to declare it in the QA evidence of each scenario that uses it, and to propose a follow-up task for a real mock.

#### Scenario: QA writes a mock

- **WHEN** QA writes a mock of an external API to run two scenarios
- **THEN** no commit holds it, both scenarios' evidence says that a mock written by QA was used, and a follow-up task proposing a real mock is recorded

### Requirement: Agent scenarios run in isolation

When the end user is an agent, the prompt SHALL tell the agent to run the scenario in a new agent session started in a temporary directory outside the workspace, with the plugin under test loaded from the workspace, none of the person's own plugins, settings or MCP servers loaded, and the person's credentials kept. It SHALL NOT tell the agent to use a configuration directory of its own, which holds no credentials and answers "Not logged in".

#### Scenario: Skill of a plugin

- **WHEN** the change alters a skill of a Claude Code plugin
- **THEN** the scenario runs `claude -p` with `--plugin-dir` naming the workspace's plugin, `--setting-sources project,local` and `--strict-mcp-config` (the flags that keep the credentials and skip the person's own plugins, settings and MCP servers), from a temporary directory outside the workspace, with no configuration directory of its own, which would hold no credentials

#### Scenario: Installed copy

- **WHEN** an agent scenario is run
- **THEN** it never exercises the installed copy of the plugin in place of the one under test

### Requirement: Shared resources are isolated

The prompt SHALL tell the agent to pass a free port explicitly to whatever it starts and to use an isolated browser profile, never a default port left implicit or the person's profile. A clash on a port or a profile SHALL fail the attempt.

#### Scenario: Server started

- **WHEN** a scenario starts a web server
- **THEN** the agent finds a free port and passes it to the server explicitly

#### Scenario: Two sessions clash

- **WHEN** another session takes the port the scenario's server needs and the scenario cannot run
- **THEN** the attempt fails, and it does not stop the other session's process

### Requirement: Every verdict has QA evidence

The prompt SHALL tell the agent that every verdict needs QA evidence and that a verdict without it counts as not run. Before it gives a verdict, the agent SHALL open each capture and describe what it shows.

#### Scenario: Verdict without a capture

- **WHEN** a scenario is marked as passing and has no QA evidence
- **THEN** the scenario counts as not run

#### Scenario: Capture of the wrong screen

- **WHEN** the agent opens a screenshot and it shows an error page, not the expected result
- **THEN** its description says so and the scenario is not given a passing verdict

### Requirement: The evidence directory

The QA evidence SHALL live in the `evidence/` directory inside the attempt's directory, and the QA plan, with each scenario's verdict, in the record `qa.json` beside it. Every script or mock QA writes SHALL stay in the attempt's directory too, never in the workspace's repository.

#### Scenario: Script written to drive a scenario

- **WHEN** QA writes a script that drives a browser through a scenario
- **THEN** the script is in the attempt's directory and no commit holds it

#### Scenario: Workspace after QA

- **WHEN** a QA that fixed nothing ends
- **THEN** the workspace has no new file and no new commit

### Requirement: The verdict check

The prompt SHALL tell the agent to have a teammate who ran no scenario try to refute each passing verdict from its QA evidence alone. A verdict it refutes SHALL be run again or become a finding. The teammate SHALL also refuse a capture that shows a secret, personal data, an absolute path or a machine detail: that capture is taken again clean, or described in words with the reason. A capture taken after the check, or by an attempt blocked before it, SHALL get the same check before publication.

#### Scenario: Evidence does not prove the verdict

- **WHEN** the screenshot of a passing scenario does not show the expected result
- **THEN** the verdict is refuted, and the scenario is run again or becomes a finding

#### Scenario: Capture shows an absolute path

- **WHEN** a terminal capture shows the person's home directory
- **THEN** the teammate refuses it, and it does not reach the QA comment as it is

#### Scenario: Capture taken after the verdict check

- **WHEN** a fix check's "after" capture, or a capture of an attempt blocked before the verdict check, shows the person's home directory
- **THEN** a teammate who did not take it refuses it before the QA comment mode runs, and it does not reach the QA comment as it is

#### Scenario: Runner checks nothing

- **WHEN** a QA prompt is written
- **THEN** it forbids whoever ran a scenario from making its verdict check

### Requirement: Failures go through the adversarial review

The prompt SHALL tell the agent to run one review round of the adversarial review with: the scenarios that failed as the report, with no reviewer of its own; the definition and the proposal as references; no later review; `findings.json` in the attempt's directory as the record; and whether a human follows it from the autonomy.

#### Scenario: Parameters named

- **WHEN** a QA prompt is written
- **THEN** it names the report, the references, no later review, and the record `findings.json`

#### Scenario: Nothing failed

- **WHEN** every scenario passes its verdict check
- **THEN** the record holds no finding of QA's own, only an entry linked to each open thread passed on to QA, no refutation runs, and publish mode still runs on that record

#### Scenario: Nothing is passed on

- **WHEN** a finding of a QA survives its refutation
- **THEN** it is fixed, blocks the stage, or goes to a proposed follow-up task when it fails the same on the base and is no unmet acceptance criterion or, below the floor, when the scenario that tried it ended `passed`, `flaky` or `pre-existing`: it is never passed on to another stage

### Requirement: Refutation by reproduction and the fix check

The refutation of a QA finding SHALL be an attempt by another teammate to reproduce it from the scenario's steps and QA evidence. A finding nobody else can reproduce SHALL NOT survive. A fix SHALL bring a regression test where one is possible, and its fix check SHALL run the scenario again and capture the "after".

#### Scenario: Not reproduced

- **WHEN** the refuting teammate follows the steps and the scenario passes
- **THEN** the finding does not survive and is recorded as refuted with that result

#### Scenario: Fix accepted

- **WHEN** a fix check runs the scenario again on the fixed head and it passes
- **THEN** the scenario's evidence gains that "after" and the fix is accepted

#### Scenario: No test possible

- **WHEN** a finding is a visual defect no test of the repository can show
- **THEN** the fix has no regression test, and the record says why

### Requirement: Findings split by where they fail

A finding that fails on the head and not on the base, or an acceptance criterion that is not met, even one that fails the same on the base, SHALL be fixed or block the stage, except that a surviving finding below the floor MAY go to a proposed follow-up task when the scenario that tried it ended `passed`, `flaky` or `pre-existing`. Any other finding that fails the same on the base SHALL go to a proposed follow-up task, be shown as pre-existing in the QA comment, and SHALL NOT block the stage.

#### Scenario: Regression

- **WHEN** a scenario passes on the base and fails on the head
- **THEN** the finding is fixed in this stage, or the attempt is blocked

#### Scenario: Unmet criterion

- **WHEN** an acceptance criterion about new behaviour is not met on the head
- **THEN** the finding is fixed in this stage, or the attempt is blocked

#### Scenario: Unmet criterion already broken on the base

- **WHEN** an acceptance criterion is not met on the head and fails the same on the base
- **THEN** the finding is fixed in this stage, or the attempt is blocked: it is never deferred as pre-existing

#### Scenario: Already broken

- **WHEN** an exploratory scenario fails the same on the base and on the head
- **THEN** a follow-up task is proposed, the QA comment shows the finding as pre-existing, and the transition follows

#### Scenario: Below the floor, scenario passed

- **WHEN** a finding below the floor that fails only on the head survives, and the scenario that tried it ended `passed`
- **THEN** it is fixed in this stage or deferred to a proposed follow-up task, which `AFK` never creates and `HITL` shows the human with the other proposed follow-up tasks

#### Scenario: Below the floor, scenario failed

- **WHEN** a finding below the floor that fails only on the head survives, and the scenario that tried it ended `failed`
- **THEN** it is fixed in this stage, or the attempt is blocked: it is never deferred

#### Scenario: Below the floor, scenario flaky

- **WHEN** a finding below the floor that fails only on the head survives, and the scenario that tried it ended `flaky`
- **THEN** it is fixed in this stage or deferred to a proposed follow-up task, beside the flaky scenario's own

### Requirement: A failed scenario ends fixed, refuted, pre-existing or blocked

The prompt SHALL tell the agent that a scenario that failed ends `passed` after its fix check; `flaky` when no repeat of another teammate's reproduction fails, its finding refuted, its failing run and repeats kept, a follow-up task proposed, and named in the stage summary and the logbook entry; `pre-existing`; or stays `failed` with the QA unfinished, blocked when `AFK`. It SHALL NOT be recorded as a doubt or an open question.

#### Scenario: Failure not reproduced

- **WHEN** a scenario fails once and the repeats of another teammate pass
- **THEN** its verdict is `flaky`, its finding is recorded refuted, its failing run stays in its evidence with its repeats counted, a follow-up task is proposed, and the stage summary and the logbook entry name it

#### Scenario: Flaky follow-up task

- **WHEN** a QA ends a scenario `flaky`
- **THEN** its follow-up task stays proposed and none is created for `AFK`, and for `HITL` it is shown to the human with the other proposed follow-up tasks

#### Scenario: AFK failure a human must judge

- **WHEN** an `AFK` QA reproduces a failure and only a human can say whether it counts
- **THEN** the scenario stays `failed`, the attempt is blocked, and no doubt is published for it

#### Scenario: HITL failure a human must judge

- **WHEN** an `HITL` QA reproduces a failure and only a human can say whether it counts
- **THEN** the agent asks the human and waits, and the failure is never a reason to move on

### Requirement: Passed-on findings are accounted for

The prompt SHALL tell the agent to link each finding in the record to the thread it comes from, so that publish mode answers the threads passed on to QA and publishes QA's own findings as threads. The agent SHALL NOT reply in, resolve or dismiss anything on the pull request by any other means.

#### Scenario: Passed-on finding holds no longer

- **WHEN** the scenario written for a `#qa` thread passes with QA evidence
- **THEN** the record holds the finding linked to that thread with its outcome, and the agent posts nothing itself

### Requirement: QA commits

The prompt SHALL give the agent the code review's commit rules: only the orchestrator commits; one commit per fixed finding, holding its fix and its regression test when it has one, staged by path, each pushed before the next, with no amend, no force push and no skipped hooks. QA SHALL commit nothing else: no QA evidence, no script, no mock and no end-to-end suite.

#### Scenario: Two fixes

- **WHEN** two findings survive and are fixed
- **THEN** the prompt's rules lead to two commits, one per finding, each pushed before the next

#### Scenario: Nothing to fix

- **WHEN** every scenario passes
- **THEN** the branch gains no commit

### Requirement: QA keeps the code review's other rules

The prompt SHALL give the agent the code review's rules on the change's artifacts and the task's definition, on doubts, on follow-up tasks, on a conflict with the base, and on absolute paths and machine details, unchanged.

#### Scenario: AFK finding against the proposal

- **WHEN** a finding of an `AFK` QA can only be fixed by contradicting a requirement of the change
- **THEN** the prompt's instructions lead the agent to defer it to a proposed follow-up task, not to edit the proposal

#### Scenario: AFK follow-up

- **WHEN** an `AFK` QA proposes a follow-up task for a pre-existing finding
- **THEN** no task is created and the proposal is recorded for a person

### Requirement: The QA closing order

The prompt SHALL tell the agent to end the stage in this order: confirm the checks pass and every commit is pushed; run publish mode; write the record `qa.json` and run the QA comment mode; write `stage-summary.md` and `recommendation.json` and run persist mode; run the transition, naming `qa`; write `logbook-entry.md` and run log mode; write the result marker. A command's end is not the end of the turn: the agent ends its turn only to wait for the human or after the marker.

#### Scenario: Commands named

- **WHEN** a QA prompt is written for attempt `linear:DOT-121:qa:1`
- **THEN** it names `/autonomous:run --apply --publish linear:DOT-121:qa:1`, `/autonomous:run --apply --qa-comment linear:DOT-121:qa:1`, `/autonomous:run --apply --persist linear:DOT-121:qa:1`, `/autonomous:run --apply --transition linear:DOT-121 --from qa` and `/autonomous:run --apply --log linear:DOT-121:qa:1`, in that order

#### Scenario: Comment before the entry

- **WHEN** the logbook entry is written
- **THEN** the QA comment is already published, so the entry links to it

#### Scenario: QA comment mode fails

- **WHEN** the QA comment mode fails in an `AFK` attempt
- **THEN** the prompt tells the agent to follow the blocked path and to run no transition

#### Scenario: Recommendation before persist mode

- **WHEN** a QA prompt is written
- **THEN** its closing tells the agent to write `recommendation.json`, a recommendation for `external-review`, before the persist command

### Requirement: The QA logbook section and stage summary

The prompt SHALL tell the agent that the logbook entry adds a section `### QA` with the commit tested, the scenarios by verdict, what was skipped and why, the findings by outcome and a link to the QA comment; and that the stage summary holds the same with every finding's reason, the tools used and missing, the mocks QA wrote, the proposed follow-up tasks and the assumptions. Persist mode SHALL post it with the header `autonomous · qa · <attempt-id> · stage summary saved`.

#### Scenario: Comment header

- **WHEN** attempt `linear:DOT-121:qa:1` is persisted
- **THEN** the task has a new comment whose first line is `autonomous · qa · linear:DOT-121:qa:1 · stage summary saved`, and its description is unchanged

#### Scenario: Entry links to the evidence

- **WHEN** a QA's logbook entry is published after its QA comment
- **THEN** its `### QA` section holds the URL of that attempt's QA comment and no capture of its own

### Requirement: The QA prompt follows the autonomy

For `AFK` the prompt SHALL tell the agent never to ask the human anything and to record its decisions and assumptions in the stage summary and the logbook entry. For `HITL` it SHALL tell the agent to show the human the QA plan, once checked, before any scenario runs, and to show them the published QA comment before the transition hands off the approval question.

#### Scenario: AFK task

- **WHEN** a QA prompt is written for a task carrying `AFK`
- **THEN** it forbids questions to the human and has no step that waits for one

#### Scenario: HITL plan

- **WHEN** an `HITL` QA has a checked plan
- **THEN** the human sees the plan, and no scenario runs before they have

#### Scenario: Answer left for later

- **WHEN** the human answers "Later" to the approval question
- **THEN** the prompt's order leaves the entry unpublished, the result marker unwritten and the session open

### Requirement: A blocked QA ends without a transition

When an `AFK` attempt cannot finish (a fix rejected twice, a check that cannot pass, a fix that needs a human, a declared tool that is missing, a clash on a shared resource, or a mode that fails), the prompt SHALL tell the agent to commit and push what is done, publish the QA comment with the failure, persist a stage summary that explains the blocker, publish a logbook entry that says the attempt is blocked, and stop with no transition and no result marker.

#### Scenario: Fix rejected twice

- **WHEN** an `AFK` orchestrator's fix of a regression is rejected by two fix checks
- **THEN** the task keeps `qa`, the accepted fixes are pushed, the QA comment shows the failing scenario with its evidence, the task's tracker holds a comment explaining the blocker, and no result marker exists

#### Scenario: Blocked attempt is listed

- **WHEN** an attempt blocks
- **THEN** the task keeps `taken`, the attempt is retained, every run lists it, and the pull request stays a draft

### Requirement: A new attempt runs the whole plan again

The prompt SHALL tell the agent that a re-attempt runs the whole QA plan again on the current head, with its plan check and its verdict check, and never reuses a verdict or QA evidence of an earlier attempt. Earlier commits stay; uncommitted changes are an unfinished fix, never discarded. The earlier attempt's QA comment SHALL stay, and the new attempt publishes its own.

#### Scenario: Second attempt after a fix

- **WHEN** a second attempt is launched after the first pushed one fix and blocked
- **THEN** every scenario runs again on the current head, and the pull request holds two QA comments, each naming the commit it tested

### Requirement: Only the transition marks the pull request ready

The pull request SHALL stay a draft while QA runs. Neither the prompt nor any mode the stage runs, other than the transition out of `qa`, SHALL mark it ready for review, and nothing in the stage SHALL merge or approve it.

#### Scenario: QA complete

- **WHEN** an attempt of the QA stage completes
- **THEN** the pull request is ready for review, not merged, and carries no approval of the runner

#### Scenario: QA blocked

- **WHEN** an attempt of the QA stage blocks
- **THEN** the pull request is still a draft

### Requirement: QA completion

The stage's completion check SHALL hold when the task carries `external-review` and no `qa`. It SHALL also hold when the task is closed in its tracker. An attempt SHALL be completed only when the check holds and its directory holds a valid result marker.

#### Scenario: Transitioned

- **WHEN** the task carries `personal`, `HITL` and `external-review`
- **THEN** the check holds

#### Scenario: Transition not applied

- **WHEN** the task still carries `qa`
- **THEN** the check does not hold

#### Scenario: Task closed

- **WHEN** the task was closed in its tracker
- **THEN** the check holds

#### Scenario: No result marker

- **WHEN** the task carries `external-review` and the attempt's directory holds no valid result marker
- **THEN** the attempt is not completed
