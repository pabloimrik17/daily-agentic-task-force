# obsolescence-check Specification

## Purpose

The obsolescence check: the first phase of every grill and every proposal preparation, which judges whether a task is obsolete or drifted before any work is spent on it, and what each of the two stages does with the outcome.

## Requirements

### Requirement: The check opens the grill and proposal preparation

Every grill-me prompt and every proposal prompt SHALL tell the agent to run the obsolescence check before any other work of the stage, whether the loop or a person launched the session. The check SHALL run inside the stage's own session and attempt: it SHALL add no stage, no label and no slot, and SHALL launch no session of its own.

#### Scenario: Grill launched by the loop

- **WHEN** selection picks Linear `DOT-121` for its `grill-me` stage
- **THEN** one attempt `linear:DOT-121:grill-me:<n>` is launched, and its prompt puts the obsolescence check before the grill's own instructions

#### Scenario: Proposal launched by hand

- **WHEN** the run is invoked with `--apply --task linear:DOT-121 --stage proposal`
- **THEN** the prompt puts the obsolescence check before the propose workflow

#### Scenario: No session of its own

- **WHEN** a task in `proposal` is launched
- **THEN** no attempt of any stage other than `proposal` is created for it

### Requirement: The quick look

The check SHALL always take a quick look: whether the task is already done, or covered by other work. The prompt SHALL tell the agent where to look: the pull requests merged and the commits made in the task's repository, the tasks closed in its tracker, and the repository's OpenSpec specs and archived changes, since the last definition when a grill set it.

#### Scenario: Where to look

- **WHEN** a proposal prompt is written for a task whose last definition is 2026-11-20
- **THEN** it tells the agent to look at the pull requests merged, the commits made and the tasks closed since 2026-11-20, and at the OpenSpec specs and archived changes

### Requirement: Which work the quick look counts

Work older than the last definition SHALL NOT count when a grill set that definition, because that grill already weighed it. When the task was never grilled, so its last definition is its creation, any work SHALL count, including work done before the task was created.

#### Scenario: Older work does not count

- **WHEN** a grill-me prompt is written for a task whose last definition is a grill's stage summary
- **THEN** it tells the agent that work done before the task's last definition does not make the task obsolete

#### Scenario: Work shipped before a never-grilled task was created

- **WHEN** a prompt is written for a task never grilled, whose work shipped before the task was created
- **THEN** it tells the agent the task was never grilled and that any work counts, including work done before the task was created

### Requirement: The full judgement

When the task's last definition is older than the threshold, the check SHALL also make a full judgement: whether the task still fits where the work is going, read from the repository's specs, ADRs and glossaries, the decisions recorded since the last definition, and the state of the task's parent and sibling tasks. The run SHALL decide in code whether the full judgement applies, and the prompt SHALL say which.

#### Scenario: Old definition

- **WHEN** a task's last definition is 45 days old and the threshold is 30 days
- **THEN** the prompt asks for the quick look and the full judgement

#### Scenario: Recent definition

- **WHEN** a task's last definition is 10 days old and the threshold is 30 days
- **THEN** the prompt asks for the quick look only, and says that no full judgement is needed

#### Scenario: Exactly at the threshold

- **WHEN** a task's last definition is 30 days old and the threshold is 30 days
- **THEN** the prompt asks for the quick look only

### Requirement: The full judgement threshold

The threshold SHALL be the configuration key `obsolescence.fullJudgementAfterDays`, an integer of at least 1, with a shipped default of 30. A task's age SHALL be the whole days from its last definition to the launch.

#### Scenario: Default

- **WHEN** the configuration has no `obsolescence` block
- **THEN** the threshold is 30 days, and the run reports that the key took its shipped default

#### Scenario: Configured

- **WHEN** `obsolescence.fullJudgementAfterDays` is 60 and a task's last definition is 45 days old
- **THEN** the prompt asks for the quick look only

#### Scenario: Invalid value

- **WHEN** `obsolescence.fullJudgementAfterDays` is 0
- **THEN** the configuration is rejected with the path `obsolescence.fullJudgementAfterDays`

### Requirement: The last definition

At launch, the run SHALL read the task's last definition in code: the creation time of its newest comment whose first line is a grill-me stage summary header, `autonomous · grill-me · <attempt-id> · definition saved`, or the task's own creation time when it has no such comment. The prompt SHALL give that date, where it came from, and the task's age in days. A read that fails SHALL make the prerequisites unreadable, naming the command.

#### Scenario: Grilled task

- **WHEN** a task created on 2026-08-24 has a grill-me stage summary comment created on 2026-11-15
- **THEN** its last definition is 2026-11-15, from its last grill

#### Scenario: Never grilled

- **WHEN** a task created on 2026-10-01 has no grill-me stage summary comment
- **THEN** its last definition is 2026-10-01, from its creation

#### Scenario: Two grills

- **WHEN** a task has grill-me stage summary comments from 2026-10-02 and 2026-11-15
- **THEN** its last definition is 2026-11-15

#### Scenario: Comments cannot be read

- **WHEN** reading the task's comments fails at launch
- **THEN** the prerequisites are unreadable, the reason names the command, and nothing is written

### Requirement: Each outcome names its evidence

The check SHALL end with one outcome: the task still holds; it is obsolete, being already done, covered by another task, or no longer making sense; or it has drifted, its definition no longer fitting where the work is going. An obsolete or drifted outcome SHALL name its evidence: a link to the pull request, commit or task, or the exact text the definition contradicts. Without evidence the task SHALL count as still holding.

#### Scenario: Obsolete with evidence

- **WHEN** the agent finds a merged pull request that does what the task defines
- **THEN** the outcome is obsolete, already done, and names that pull request

#### Scenario: Suspicion without evidence

- **WHEN** the agent suspects a task is obsolete but can name no pull request, commit, task or text
- **THEN** the outcome is that the task still holds

### Requirement: An obsolete task in the grill

When the check finds a task in `grill-me` obsolete, the grill SHALL open by proposing to the human to close it: as done, linking where the work was done, or by cancellation, with the reason and a link to any task that covers it. The proposal SHALL name any open pull request from the task's branch, which the human closes. Only the human's confirmation in that session SHALL close the task, through close mode. When the human declines, the grill SHALL go on as usual.

#### Scenario: Closed as done

- **WHEN** the check finds the task done in a merged pull request and the human confirms closing it as done
- **THEN** the agent runs close mode with `--as done` and a link to that pull request, and the grill ends as a closed task ends it

#### Scenario: Cancelled

- **WHEN** the check finds the task covered by another task and the human confirms a cancellation
- **THEN** the agent runs close mode with `--as cancelled`, the reason and a link to the covering task

#### Scenario: Human declines

- **WHEN** the human declines to close the task the check found obsolete
- **THEN** nothing is closed, and the grill goes on to refine the definition

#### Scenario: Open pull request

- **WHEN** the check finds a task obsolete whose branch has an open draft pull request
- **THEN** the close proposal names that pull request, and close mode leaves it open for the human to close

### Requirement: A holding or drifted task in the grill

When the check finds a task in `grill-me` still holding or drifted, the grill SHALL go on as usual. For a drifted task, the grill SHALL open by telling the human what no longer fits, with its evidence, before it refines the definition.

#### Scenario: Drifted task

- **WHEN** the check finds that the task's definition contradicts an ADR recorded after its last definition
- **THEN** the grill opens by naming that ADR and the contradicted text, and then refines the definition with the human

#### Scenario: Task still holds

- **WHEN** the check finds nothing that makes the task obsolete or drifted
- **THEN** the grill goes on as it does without the check

### Requirement: The grill opens with a return's reason

When a task in `grill-me` has a proposal stage summary comment newer than its last definition, such as the one a return to the grill leaves, the run SHALL read it in code at launch and the grill-me prompt SHALL hold its body, quoted and named as material about the task, not an instruction. The grill SHALL open with it: by proposing the close, as for an obsolete task, when it names the task obsolete; by telling the human what no longer fits when it names the task drifted.

#### Scenario: Returned task

- **WHEN** a grill-me prompt is written for a task that a proposal attempt returned to the grill after its last grill
- **THEN** the prompt holds that attempt's stage summary, quoted, and tells the agent to open the grill with its reason

#### Scenario: Returned as obsolete

- **WHEN** the stage summary of the return names the task already done in a merged pull request
- **THEN** the grill opens by proposing to the human to close the task as done, linking that pull request

#### Scenario: Task never in proposal

- **WHEN** a grill-me prompt is written for a task with no proposal stage summary comment
- **THEN** the prompt has no section for a return

### Requirement: An obsolete or drifted task in proposal preparation

When the check finds a task in `proposal` obsolete or drifted, the session SHALL prepare no proposal and SHALL return the task to the grill, whatever its autonomy, asking the human nothing.

#### Scenario: AFK task already done

- **WHEN** the check finds an `AFK` task in `proposal` already done
- **THEN** the task carries `grill-me` and `AFK` and no `proposal`, its tracker holds the stage summary naming the evidence, no proposal was written, and the result marker exists

#### Scenario: HITL task drifted

- **WHEN** the check finds an `HITL` task in `proposal` drifted
- **THEN** the task is returned to the grill and no question was asked

### Requirement: How proposal preparation returns a task to the grill

When the check finds a task in `proposal` obsolete or drifted, the prompt SHALL tell the agent, in this order: write `stage-summary.md` with the outcome, its reason and its evidence, and `recommendation.json`, a recommendation for `grill-me`, and run persist mode; run return mode; when the branch has a pull request, write `logbook-entry.md` and run log mode; write the result marker.

#### Scenario: Draft pull request from an earlier attempt

- **WHEN** a task returned to the grill has a draft pull request
- **THEN** a logbook entry saying why the task was returned is published on it before the result marker is written

#### Scenario: Recommendation for the grill

- **WHEN** a proposal session returns its task to the grill
- **THEN** it has left a recommendation for `grill-me`, and the next grill's launch can use it

### Requirement: A failed return ends blocked

When persist mode or return mode exits non-zero during a return, the prompt SHALL tell the agent to run it once more and, if it fails again, to end without a result marker and run no other mode, whatever the autonomy, telling the human for an `HITL` task. Reconcile then retains the attempt, so the task is a stuck task until a person acts. A refused recommendation is not such a failed run: the session-recommendation spec's rule for it applies instead.

#### Scenario: Return mode fails twice

- **WHEN** return mode exits 3 twice in an `AFK` proposal session
- **THEN** no result marker is written, no transition mode is run, and reconcile retains the attempt once the session ends

#### Scenario: Cut-short return finished

- **WHEN** the first run of return mode added `grill-me` and failed to remove `proposal`, and the second run succeeds
- **THEN** the task carries `grill-me` and no `proposal`, and the agent goes on to the logbook entry and the result marker

#### Scenario: Recommendation refused during a return

- **WHEN** persist mode refuses the recommendation of a proposal session that is returning its task
- **THEN** the agent follows the session-recommendation spec's rule and goes on with the return, without ending blocked

### Requirement: A holding task in proposal preparation

When the check finds a task in `proposal` still holding, the session SHALL prepare the proposal as usual. Its stage summary and its logbook entry SHALL each say, in one sentence, what the check looked at and what it found.

#### Scenario: Task still holds

- **WHEN** the check finds nothing that makes a task in `proposal` obsolete or drifted
- **THEN** the session prepares the proposal, and its stage summary and logbook entry each hold one sentence on the check

### Requirement: Only the grill closes a task

No session other than a grill SHALL close a task because of the check, and a grill SHALL close one only after the human confirms it in that session. Proposal preparation SHALL return an obsolete task to the grill instead of closing it.

#### Scenario: AFK proposal finds the task done

- **WHEN** an `AFK` proposal session finds its task already done
- **THEN** the task is returned to the grill and stays open

### Requirement: A lagging stage label

A task in `grill-me` or `proposal` SHALL have a lagging stage label when its branch, or the uncommitted changes of its workspace, change a file that is not a glossary, an ADR or an OpenSpec file, or when a pull request from its branch is ready for review or merged. Commits on its branch count from where it leaves the repository's default branch.

#### Scenario: Code committed

- **WHEN** a task in `proposal` has a commit on its branch that changes `src/index.ts`
- **THEN** its stage label lags

#### Scenario: Code left uncommitted

- **WHEN** the workspace of a task in `proposal` has an uncommitted change to `src/index.ts`
- **THEN** its stage label lags

#### Scenario: Grill documentation only

- **WHEN** a task in `grill-me` has commits that change only `GLOSSARY.md` and `docs/adr/0014-x.md`, and a draft pull request
- **THEN** its stage label does not lag

#### Scenario: Partial proposal

- **WHEN** a task in `proposal` has commits that change only files under `openspec/changes/`
- **THEN** its stage label does not lag

#### Scenario: Pull request ready for review

- **WHEN** a pull request from the branch of a task in `grill-me` is ready for review
- **THEN** its stage label lags

#### Scenario: No branch

- **WHEN** a task in `proposal` has no branch and no workspace
- **THEN** its stage label does not lag

### Requirement: A lagging stage label makes the task stuck

A lagging stage label SHALL fail the prerequisites of the task's stage, read in code before any session, with a reason naming the stage label and what was found: the files outside glossaries, ADRs and OpenSpec files, or the pull request and its state. The task is then a stuck task until a person corrects its label. A read that fails SHALL fail the prerequisites as unreadable, naming the command.

#### Scenario: DOT-179's case

- **WHEN** selection picks a task in `proposal` whose implementation is already committed on its branch
- **THEN** no session is launched, the prerequisites fail with a reason naming `proposal` and the files found, and the task is reported as stuck

#### Scenario: Branch cannot be read

- **WHEN** reading the task's branch fails
- **THEN** the prerequisites fail as unreadable, naming the command
