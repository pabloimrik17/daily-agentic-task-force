# autonomous

The autonomous loop: it reads the work the user defined in Linear, Beads and
GitHub, checks it against the label contract, and launches one managed session per
attempt to advance a stage.

Labels come in three groups: scope, autonomy and stage. Scope and autonomy are
properties that persist, and each transition replaces the stage
([ADR 0001](docs/adr/0001-properties-persist-stages-replace.md)). The grill,
proposal preparation, the implementation, the verification, the code review, the
QA, the external review, the wrap-up and the merge run as stages (see the README's
[grill-me stage](README.md#the-grill-me-stage),
[proposal stage](README.md#the-proposal-stage),
[implementation stage](README.md#the-implementation-stage),
[verification stage](README.md#the-verification-stage),
[code review stage](README.md#the-code-review-stage),
[QA stage](README.md#the-qa-stage),
[external review stage](README.md#the-external-review-stage),
[wrap-up stage](README.md#the-wrap-up-stage) and
[ready to merge stage](README.md#the-ready-to-merge-stage)).

## Language

### Progress

**Task**:
A piece of work recorded in its tracker, carrying its current definition and
the references needed to continue it.
_Avoid_: ticket, issue

**Bug task**:
A task its tracker marks as a bug by its own means: a Beads task of type bug, a
GitHub issue of type Bug, or a Linear issue with the bug label, since Linear has
no issue types. It carries the same scope, autonomy and stage labels as any
other task, and the loop advances it like any other; only its pull request
tells it apart, by the bug label
([ADR 0017](docs/adr/0017-bugs-use-each-trackers-own-kind.md)).
_Avoid_: bug-labelled task, task kind

**Stage**:
One stage of advancing a task, performed by a fresh agent in a single session,
such as the grill or the question of whether to merge.
_Avoid_: step

**Grill**:
The stage that refines a task with the human before proposal preparation. It
ends with a confirmed definition and a decided autonomy, or with the task closed
when its obsolescence check finds it an obsolete task and the human agrees.
_Avoid_: refinement

**Proposal preparation**:
The stage that turns a task's definition into a proposal. It ends with the
proposal committed on the task's branch, in a draft pull request, and the task
ready to implement, or with a return to the grill when its obsolescence check
finds the task obsolete or drifted.
_Avoid_: propose stage, proposal stage

**Obsolescence check**:
The first phase of every grill and every proposal preparation, which judges
whether a task is an obsolete task or a drifted task before any work is spent
on it. It always takes a quick look, and adds a full judgement when the task's
last definition is older than a set number of days. It is not a stage: it has
no label, slot or session of its own
([ADR 0015](docs/adr/0015-obsolescence-is-checked-in-session-and-closed-only-in-the-grill.md)).
_Avoid_: relevance check, staleness check, revalidation, cancel stage

**Quick look**:
The part of the obsolescence check that every task gets: whether it is already
done, or covered by something done since its last definition. When a grill set
that definition, older work stays out; for a task never grilled, any work
counts, including work done before the task was created.
_Avoid_: quick check, pre-check

**Full judgement**:
The part of the obsolescence check that only a task whose last definition is
older than a set number of days gets: whether the task still fits where the
work is going.
_Avoid_: deep check, full review

**Obsolete task**:
A task that no longer needs doing: already done, covered by another task, or no
longer making sense. Only the grill closes it, as done or by cancellation, and
only with the human's confirmation.
_Avoid_: stale task, dead task

**Drifted task**:
A task that still makes sense but whose definition no longer fits where the
work is going. It needs a new grill, not a close.
_Avoid_: stale task, outdated task

**Cancellation**:
The close of an obsolete task that was never done, recording why and linking
the task that covers it when there is one. An obsolete task that is already
done is closed as done instead, linking where the work was done.
_Avoid_: discard, drop

**Implementation**:
The stage that turns a task's approved proposal into code. It ends with every
task of the proposal done, committed on the task's branch, and the task ready
to verify.
_Avoid_: apply, implement stage

**Verification**:
The stage that checks a task's implementation against its proposal, and
against the acceptance criteria and non-goals of its definition, and corrects
what does not match. It ends with every finding it chose to fix fixed,
committed on the task's branch, and the task ready for code review.
_Avoid_: review, code review

**Code review**:
The review stage that judges the quality of the code a task's implementation
changed, not its match with the proposal, through a review team, before
anyone outside sees the pull request. It publishes what survives as finding
threads on the pull request (see the README's
[code review stage](README.md#the-code-review-stage)).
_Avoid_: review, verification, external review, self review

**QA**:
The review stage that runs what a task changes as its end user would, and
leaves the QA evidence that it works: what the task adds and what it could have
broken. Its purpose is the confidence of having been tried that way, since tests
and checks catch most defects earlier. It runs as a stage between code review
and external review, on the task's draft pull request, and publishes its QA
evidence as one comment on it (see the README's
[QA stage](README.md#the-qa-stage)).
_Avoid_: acceptance, testing, end-to-end

**QA evidence**:
What a QA captures from a scenario so that a person can confirm its verdict at
a glance, such as an annotated screenshot, a recording or the transcript of an
exchange, shown before and after when that comparison is what proves it.
_Avoid_: proof, artifacts, screenshots (alone)

**QA skip**:
A QA that runs no scenario and says why: the change cannot reach its end user,
or what it reaches cannot be run on this machine, which it names. A change is
never skipped for adding no new behaviour, since it can still break the old.
_Avoid_: no-op, skipped stage

**Verdict check**:
The phase of a QA in which a teammate who ran no scenario tries to refute each
passing verdict from its QA evidence alone. A verdict it refutes is run again or
becomes a finding.
_Avoid_: pass review, evidence review

**End user**:
Whoever uses what a task's repository delivers, through what it exposes: a
person in a UI, a client of an API, an agent using a skill, someone running a
CLI or a developer importing a package. It is not the human who answers a
handoff.
_Avoid_: user (alone), customer

**QA plan**:
The scenarios a QA writes before it runs anything, each with the steps its end
user would take, the expected result and, once run, its evidence and verdict.
They come from the definition and the proposal, plus an exploratory pass around
the change.
_Avoid_: test plan, test cases

**Review stage**:
A stage that judges what a task's implementation produced, each from its own
angle: verification, code review and QA.

**External review**:
The stage that follows every review stage: once a task's pull request is open
to the review bots and the human reviewers, it handles what they report
through an adversarial review, one review round per attempt, until a quiet
round. It is not a review stage, since it judges what others found, not the
work from its own angle (see the README's
[external review stage](README.md#the-external-review-stage)).
_Avoid_: bot review, pull request review, code review

**Review bot**:
An external service that reviews a pull request on its own once it is no
longer a draft, such as CodeRabbit, Greptile or Pullfrog. As a reviewer it
only reports. The runner knows the ones listed in `review.external.bots` (see
the README's [review bots](README.md#the-review-bots)).
_Avoid_: external agent, bot reviewer

**Quiet round**:
The review round of an external review or a wrap-up in which no review bot
brings a new finding or contests an answer not already judged twice, and the
pull request's checks pass; in a wrap-up, nothing else is left open either. It
is the only one that resolves the review bots' threads and ends with the
transition.
_Avoid_: final round, clean round

**Wrap-up**:
The stage that follows external review and precedes ready to merge, where
everything still open on the task's pull request is settled before the merge.
It runs an adversarial review whose report is every open thread on the pull
request, the failed checks, the requests for changes and any conflict with the
default branch, and which passes nothing on, since no review follows. It
replays the QA scenarios whose behaviour later commits changed, and archives
the task's proposal unless tasks remain that can only be done after the merge.
Like the external review, it runs one review round per attempt until a quiet
round. What only the human can decide, such as a doubt or a follow-up task to
create, it asks them: in the session for an `HITL` task, and in a decision
thread for an `AFK` task, whose next round waits for their reply. It ends with
the transition to ready to merge once a quiet round leaves the change archived,
or with only tasks for after the merge unchecked, and the merge guards hold (see
the README's [wrap-up stage](README.md#the-wrap-up-stage)).
_Avoid_: debt, cleanup, closing stage

**Ready to merge**:
The last stage of a task: it asks the human whether to merge the task's pull
request, whatever the task's autonomy, and merges it when they say so. It ends
with the pull request merged and the task closed. An answer of `Later` ends
its attempt and leaves the task in the stage, to be asked again some
iterations of the loop later.
_Avoid_: merge stage

**Adversarial review**:
The way a review stage, or any other review, handles what it finds: a
reviewer reports findings, the orchestrator triages them, other teammates try
to refute each one it keeps, others fix those that survive, and others judge
each fix. Nobody judges their own work. Its
phases are the report, the finding triage, the refutation, the fix and the fix
check (see the README's
[adversarial review](README.md#the-adversarial-review)).

**Review round**:
One pass of an adversarial review through its phases, from one report to its
fix checks. A review stage runs one, and an `HITL` code review adds human
rounds after it. An external review and a wrap-up each run one per attempt, up to their
limit.
_Avoid_: round (alone), pass, iteration

**Human round**:
A review round of an `HITL` code review whose report is the human's comments
on the pull request or on the walkthrough. Its refutation is advisory: the
human, not the refutation, decides whether a finding of theirs stands.
_Avoid_: feedback round, second review

**Finding triage**:
The phase of an adversarial review in which the orchestrator makes the
reported findings its own: it merges and splits them, and sends each one to be
fixed now, passed on to a later review, deferred to a follow-up task, or
dismissed. It never changes a finding's severity.
_Avoid_: triage (alone), ruling, routing

**Finding**:
One thing a review reports as wrong or missing, with the evidence for it.
_Avoid_: issue, problem

**Reviewer**:
Whoever reports findings on a subject from one angle, such as correctness,
security or structure: a teammate, a tool, a person, or an earlier stage that
passed them on. As a reviewer it only reports: it never triages, refutes or
fixes.
_Avoid_: agent, bot

**Review team**:
The reviewers one report brings together, each from its own angle, whose
findings are pooled into that report without being judged. Its review tier
decides which reviewers it takes.
See the README's [review team](README.md#the-review-team).
_Avoid_: panel, review squad

**Review tier**:
The size class of a change, S, M or L, measured from its diff, that decides
which reviewers its review team takes. A caller may raise it, never lower it.
_Avoid_: level, review size

**Doubt**:
Something a reviewer cannot judge without knowing the intent, when neither the
definition nor the proposal settles it. It is not a finding: it has no
reproduction, it is neither refuted nor fixed, and only the human resolves it.
_Avoid_: question, open question

**Finding thread**:
The comment thread on a task's pull request where a published finding or
doubt lives. It is open while someone must act on it before the merge, and
resolved, with a reply saying how, once it is accounted for. It holds the
finding's state: every other place that shows the finding is a view of it
([ADR 0008](docs/adr/0008-findings-live-in-pull-request-threads.md)).
_Avoid_: review comment, inline comment

**Decision thread**:
A finding thread in which an `AFK` wrap-up puts to the human a decision only
they can make, with its options, the reply word of each, and its
recommendation. It stays open until the repository's owner, a member or a
collaborator replies with one of those words, and the next round takes that
reply as the decision. While one waits, the task holds no slot.
_Avoid_: question, block

**Walkthrough**:
The explanation of a task's pull request for the human who reviews it: the
whole change at a glance, then a guided tour of its changes with each
published finding at its place. Its author is also a reviewer, of
comprehension: what it cannot explain, it reports.
_Avoid_: guide, explainer, tour

**Reproduction**:
The evidence that a finding holds: a test that fails because of it, the
exact text the work contradicts or misses beside the place that does so, or the
steps and QA evidence of a QA scenario that someone else can repeat.

**Follow-up task**:
A task proposed from a finding that is real but deferred: not for this task,
not now. It is related to the task it comes from, never its subtask.
_Avoid_: subtask, child task

**Proposal**:
The planning documents of a task, written before any code: what changes and
why, the design, the requirements it adds or changes, and the tasks to
implement it.
_Avoid_: change, spec, plan

**Definition**:
The confirmed description of a task: its objective, its non-goals, its
acceptance criteria, the decisions that shape it and its autonomy. A grill
produces it, and the task's tracker holds the current one.
_Avoid_: result, spec

**Last definition**:
When a task's current definition was settled: the end of its last grill, or its
creation when it never had one. The obsolescence check measures a task's age
from it.
_Avoid_: last update, age

**Non-goals**:
What a task's definition explicitly leaves out.
_Avoid_: scope, out of scope

**Stage summary**:
A comment a stage leaves on its task for the next agent, holding what the
definition does not: rejected options, open nuances and the skills to use.
_Avoid_: continuation note, handoff

**Logbook**:
The story of how a task's pull request came to be, told by the logbook
entries on it, in order: enough for a person to catch up on what happened
without reading the work itself.
_Avoid_: log, journal, history

**Cover**:
The description of a task's pull request, which opens its logbook: a link to
the task and the problem and solution of its definition, or the start of its
description when it has no definition.
_Avoid_: pull request body, summary

**Logbook entry**:
A comment an agent of a stage leaves on its task's pull request for the human
who reads it: what it did and what it decided. Unlike the stage summary, it
lives in the pull request and addresses a person, not the next agent.
_Avoid_: stage summary, report

**Split**:
The division of a task into subtasks during its grill, each with its own
definition and autonomy, while the parent keeps the overall definition.
_Avoid_: breakdown

**Work unit**:
A task together with its next stage.

**Step**:
One part of an `/autonomous:run` invocation, such as the quota gate or label
triage.
_Avoid_: stage, run step

### Selection

**Machine scope**:
The scope of a machine, `work` or `personal`. It decides which scopes the
machine accepts and, on a `work` machine, which scope is considered first.
_Avoid_: machine type, work-first

**Accepted scopes**:
The scopes whose tasks a machine may launch: only `personal` on a `personal`
machine, and `work` and `personal` on a `work` machine, where `work` tasks
are considered before `personal` ones. A task of another scope is never a
candidate there, and nothing selects it as an exception.
_Avoid_: allowed scopes, scope filter

**Taken task**:
A task that carries the taken label: an agent or a person has declared that
they are advancing it. It is never a candidate, whether or not its session
occupies a slot. A tracker status such as "in progress" does not make a
task taken.
_Avoid_: claimed, locked

**No-loop task**:
A task that carries the no-loop label: a person has chosen that only a named
launch starts its stages. It is never a candidate, so neither the loop nor a
run without a task chooses it. The runner still brings its open attempts up to
date, triages its labels and closes it once a person merges its pull request.
A task excluded as no-loop is not stuck, since a person chose to leave it out;
one with a retained attempt is still stuck.
_Avoid_: manual task, held task, excluded task

**Named launch**:
A launch of a stage for a task a person gives by name, instead of one that
selection chooses, either once or in an iteration of a task loop. It ignores
the no-loop label, but never the taken label or the triage label, and its
attempt occupies no slot
([ADR 0015](docs/adr/0015-named-launches-occupy-no-slot.md)).
_Avoid_: manual launch, forced launch

**Candidate**:
A work unit that every verifiable constraint permits now. Selection compares
candidates; it never chooses anything else.

**Stuck task**:
A task that is never a candidate because no session could be launched for it,
for a reason that only a person can remove: no repository can be inferred for
it, its stage's prerequisites fail (as with a lagging stage label) or cannot be
read twice in a loop, or one of
its attempts is blocked or retained. A task
that waits for something that ends by itself, such as a free slot, is not
stuck.
_Avoid_: blocked, unlaunchable

**Subtask**:
A task whose tracker records another task as its parent. While any subtask is
open, its parent is never a candidate.

**Open blocker**:
A task that blocks another and has not been closed in its tracker, whatever
the reason for closing it and wherever it lives. A task with an open blocker
is never a candidate.
_Avoid_: dependency, blocking issue

### Quota

**Claude account**:
A Claude subscription whose quota OpenUsage reports with usage data. The quota
gate evaluates exactly one per run: the active account.
_Avoid_: candidate, provider

**Active account**:
The Claude account that Claude Code is logged in as on this machine right now.
It can change at any moment, outside the run's control. It is the account the
quota gate evaluates.
_Avoid_: current account, default account, best account

**Quota source**:
The tool that reports each Claude account's quota. The quota gate reads only
this for usage data.
_Avoid_: usage provider, quota provider

**Account error**:
A failure of OpenUsage to refresh one Claude account. OpenUsage keeps that
account's last values, which go stale; while it stands, that account's data is
not fresh, and the other accounts' data is unaffected.

### Sessions

**Attempt**:
One launch of a managed session for one stage of one task, identified as
`<source>:<task>:<stage>:<n>`, where `n` counts the attempts of that task and
stage from 1. Its record lives in the local state directory, outside every
tracker and every workspace.
_Avoid_: session

**Attempt's directory**:
The directory of one attempt in the local state directory, nested by source,
task, stage and attempt number. It holds what the runner writes for the
attempt, such as its record, its prompt and its result marker, and any working
files its session keeps there. Only the record at the directory's own top
level is the attempt's record; a record file anywhere deeper belongs to the
session's working files.
_Avoid_: scratch folder, attempt folder

**Session manager**:
The tool the runner asks to open, observe and remove the terminals that agents
run in. Rex and Agent of Empires are the two the runner supports; one is
configured for new launches, and an attempt stays with the one that launched
it
([ADR 0014](docs/adr/0014-rex-is-the-default-session-manager.md)).
_Avoid_: multiplexer, terminal manager

**Managed session**:
A session of the session manager whose id is recorded in an attempt. The runner
acts only on managed sessions; a session made by hand is never touched, even
when it shares a workspace path with an attempt.

**Session advice**:
The choice, made when a stage's session is launched, of the model and the
effort that session runs with for its task, with where the choice came from
and why. The stage's default model and effort, set in the configuration,
are its fallback.
_Avoid_: tier, level, profile

**Session recommendation**:
What a stage's session, as it closes, proposes for the session that comes next
on its task: the stage it is for, a model, an effort and why. It is an opinion:
the session advice weighs it at launch and decides.
_Avoid_: advice, suggestion, next-stage advice

**Slot**:
The unit of capacity for managed sessions. An open attempt occupies one, until
it is finalised or discarded, when selection chose its task; an attempt of a
named launch and a session made by hand occupy none. A blocked attempt and a
retained attempt occupy none either: a slot limits the work in progress, and
the blocked limit what waits for a person
([ADR 0023](docs/adr/0023-blocked-and-retained-attempts-release-their-slot.md)). Only the loop is bound by
the slot limits: a named launch, a task loop's included, is never refused for
capacity
([ADR 0005](docs/adr/0005-slot-limits-bind-only-the-loop.md),
[ADR 0015](docs/adr/0015-named-launches-occupy-no-slot.md)).
_Avoid_: runner slot, seat

**Loop**:
The continuous mode of the runner: it repeats iterations at a fixed interval
until a person stops it. Only one loop runs at a time; task loops run beside
it.
_Avoid_: watch, daemon

**Task loop**:
A loop given one task: each iteration advances only that task, as a run given
that task would, and it ends by itself once the task is closed or can no longer
advance without a person. Several can run at once, one per task, beside the
loop, which never selects a task that a task loop follows
([ADR 0011](docs/adr/0011-task-loops-run-beside-the-loop.md)).
_Avoid_: single-task run, full run, drive

**Iteration**:
One pass of a loop or a task loop: it brings its open attempts up to date and
then launches at most one session, into a free slot for the loop. The loop's
label triage comes last, so a launch never waits for it.
_Avoid_: tick, cycle, round

**Update check**:
A look for the latest released version of the plugin, which it installs. It
runs when a person starts the runner, and then at a fixed cadence between two
iterations of the loop, never during one. When the installed version differs
from the one the loop runs, it asks for a loop restart, and the loop keeps
going on its own version until one happens.
_Avoid_: upgrade, self-update

**Loop restart**:
Stopping a live loop or task loop and starting it again on the installed
version of the plugin, with the arguments it was started with except those given anew. It
never starts a loop when none is alive
([ADR 0010](docs/adr/0010-the-relaying-session-restarts-the-loop.md)).
_Avoid_: reload, relaunch

**Task's host**:
The machine that holds a task's latest attempt that had a session, whether the
loop's own or another. The task's later stages run only there, because each stage
reads what the one before left on that machine. A task with no such attempt has
none.
_Avoid_: home host, owner, affinity

**Update hold**:
A release's declaration that a person must accept it before a loop moves to
it, with the reason. A loop that finds one not yet accepted on its machine
announces it and waits. A person accepts it when they start or restart the
loop, once per machine. It holds the loop's runner back, not the stage sessions
the loop launches, which load the installed copy.
_Avoid_: breaking change, manual upgrade

**Grill slot**:
A slot occupied by an attempt of the grill stage. Grill slots have their own
limit, so that tasks can keep being defined while the work slots are full.
_Avoid_: human slot

**Merge slot**:
A slot occupied by an attempt of the ready to merge stage. Merge slots have
their own limit, so that tasks waiting for the human's answer to merge never
hold the work slots.

**Work slot**:
A slot occupied by an attempt of any stage other than the grill and ready to
merge.

**Orchestrator**:
The agent of a stage session that shares the stage's work out among teammates
and is the only one that commits it: the implementation, the verification, the
code review and the QA each have one.
_Avoid_: main agent, lead

**Teammate**:
An agent the orchestrator starts for one block of work, with the model and
effort that block needs. It is a Claude agent started within the session or, in
the implementation stage when Codex is offered, a headless Codex process. It
never commits.
_Avoid_: subagent, worker

**Stage contract**:
What a stage declares: its id, its emoji, its prerequisites, its prompt for a
task, either its fixed agent arguments or that its Claude session is advised, and its completion check against the task's tracker,
and, optionally, a check for a round that ended without a transition and a
check for a deferred merge. A stage that declares no check of an ended round
never accepts the result marker's outcome `round-ended`, and one that declares
no check of a deferred merge never accepts `deferred`.
A stage can be launched only when an implementation is registered for its id
and its prerequisites hold; what they read at launch is passed to its prompt.

**Workspace**:
The git worktree of a task's repository, on the branch
`feature/<task id>-<slug>`. It is reused across attempts and stages, and the
runner removes it only when an attempt is discarded with `--release-workspace`
and after a merge, when it has no uncommitted or untracked change and never by
force. It never deletes the branch.

**Result marker**:
The file `result.json` that the agent writes in the attempt's directory, with
the schema `autonomous.result.v1`, the attempt's id and the outcome
`completed`, `round-ended`, `deferred` or `blocked`. It is valid only when it
parses, names that attempt and reports one of the four. `blocked` declares a
blocked attempt, with its reason, and proves no completion; the agent replaces
it when the stage completes after all. `round-ended` is valid only for a
stage that declares the check of an ended round, which only the external review
does, and `deferred` only for a stage that declares the check of a deferred
merge, which only ready to merge does; any other marker counts as absent. Except for `blocked`, it is one of the two proofs that a stage
completed, the other being the stage's own check against the tracker. An
attempt that ended a round is completed only when its directory also holds a
persistence receipt and a publish receipt whose digest is its record's. An
attempt that deferred a merge is completed when the task still carries
`ready-to-merge` and its directory holds the record of the answer `later`.

**Retained attempt**:
A started attempt whose session exited, or is gone, without the stage having
completed. It keeps its session and the taken label, and no run retries,
relaunches or removes it. It occupies no slot, and every run lists it until a
person discards it.
_Avoid_: failed attempt

**Blocked attempt**:
An attempt whose agent has declared that it did all it could alone, did not
pass its stage, and cannot go on until a person acts, whatever the cause: a
decision or an access only a person can give, a result that does not pass, or
an operation that keeps failing. Its session stays open and its task keeps the
taken label, but it occupies no slot. The person either goes on in that
session or discards the attempt. When the session works again it is a resumed
attempt. An agent that asks a question in its session, or leaves a decision
thread, has not declared a block.
_Avoid_: failed attempt, stuck attempt, paused attempt

**Resumed attempt**:
A blocked attempt whose session works again because a person went on in it. It
occupies a slot again, even above the limit, and keeps it between the turns of
the conversation. It is a blocked attempt once more when its agent declares a
new block, or when its session stays idle for a set time without having passed
the stage.
_Avoid_: reopened attempt, retried attempt

**Blocked limit**:
The number of blocked and retained attempts at which the loop launches no more
sessions, until a person resumes or discards enough of them. It keeps one
general fault from blocking task after task while nobody watches. Attempts of
named launches do not count, and a named launch is never refused for it.
_Avoid_: slot limit, error budget

**Pending cleanup**:
A completed attempt whose session could not be removed. The taken label stays
on the task, the stage does not run again for it, and every later reconcile
retries the removal and then removes the label.

**Run lock**:
The lock in the state directory that a run holds while it reads or writes
attempts, so that only one run at a time uses a state directory. A run that
finds it held by a live process waits for it a few minutes, and is not evaluable
only when it is still held then. It has nothing to do with the taken label.
_Avoid_: taken label

### Labels

**Scope label**:
`work` or `personal`: whose work a task is. It is a property, kept for the
whole life of the task.

**Autonomy label**:
`AFK` or `HITL`: how a human takes part in a task. It is a property, kept for
the whole life of the task, and provisional while the task is in its grill.
_Avoid_: participation mode

**Stage label**:
Where a task is in the process: `grill-me`, `proposal`, `implement`, `verify`,
`code-review`, `qa`, `external-review`, `wrap-up` or `ready-to-merge`. Every
open task has exactly one, and each transition replaces it.
A task whose autonomy is decided starts at `proposal`, a task in `grill-me`
moves to `proposal` when the grill ends, a task in `proposal` moves to
`implement` when its proposal preparation ends, a task in `implement` moves to
`verify` when its implementation ends, a task in `verify` moves to
`code-review` when its verification ends, a task in `code-review` moves to
`qa` when its code review ends, a task in `qa` moves to `external-review`
when its QA ends, and a task in `external-review` moves to `wrap-up` when a
quiet round ends its external review. `qa` means the task's pull request is
still a draft while its QA runs what the task changes.
`external-review` means the task's pull request is open to the review bots and
the human reviewers, and its external review handles what they report. A task
in `wrap-up` moves to `ready-to-merge` when a quiet round ends its wrap-up, once
the merge guards hold and its change is archived (or only tasks for after the
merge remain unchecked), and the merge removes `ready-to-merge` from the task it
closes. A task in `proposal` returns to `grill-me` when its obsolescence check
finds it obsolete or drifted.

**Lagging stage label**:
A stage label that says less than the work already on the task's branch or in
its workspace, such as `proposal` on a task whose code is already written. It
makes the task a stuck task until a person corrects the label.
_Avoid_: stale label, outdated label

**Taken label**:
`taken`: marks a taken task for as long as an agent or a person advances it.
The runner adds it when it launches a managed session and removes it when the
attempt is finalised or discarded, or when no session was ever created; a
retained attempt keeps it. It is neither a property nor a stage.
_Avoid_: lock

**Triage label**:
`triage-me`: marks a task whose scope or autonomy could not be decided without
the human. While a task carries it, the task is not judged again and is never a
candidate. It is removed once the missing labels are on the task. Like the
taken label, it is neither a property nor a stage.
_Avoid_: undecided, needs-triage

**No-loop label**:
`no-loop`: marks a no-loop task. Only a person adds or removes it; the runner
never does. It binds only the task that carries it, never its subtasks. Like
the taken label, it is neither a property nor a stage
([ADR 0013](docs/adr/0013-no-loop-binds-every-selection-never-a-named-launch.md)).
_Avoid_: manual, exclusion label

**Bug label**:
`bug`: marks the pull request of a bug task, and on Linear the bug task itself.
It belongs to no group: it is never required, never missing and never in
conflict. Like the taken label, it is neither a property nor a stage.
_Avoid_: Bug

**By-autonomous label**:
`by-autonomous`: marks a task the runner has launched at least one attempt of,
whether selection or a named launch chose it and however the attempt ended. The
runner adds it and never removes it, so it still tells the task apart from one
done by hand once the task is closed. Only people read it: no stage, triage or
selection rule does. Like the taken label, it is neither a property nor a stage.
_Avoid_: autonomous (in Beads, the topic of tasks about this plugin)

**Stage prompt**:
The instructions the runner gives the agent session it opens for a task's
stage. The runner writes them to a prompt file in the attempt's directory, and
the session's initial instruction tells the agent to read that file. The
`grill-me` prompt asks for a grill that ends with the ticket updated and shown
to the human.

**Transition**:
A task leaving its stage: its stage label is replaced and, when the stage
decided it, its autonomy label is set. It follows the human's answer to a
question at the end of the stage, except when an `AFK` task leaves proposal
preparation, implementation, verification, code review, QA, external review or
wrap-up, which needs no answer. A return to the grill needs no answer either,
whatever the autonomy. The transition into `external-review` also marks the
task's pull request ready for review, which today is the one out of `qa`. The transition
out of ready to merge is the merge: it always asks, whatever the autonomy, adds
no label and removes `ready-to-merge`. A script applies it.

**Return to the grill**:
The transition that sends a task from `proposal` back to `grill-me` when its
obsolescence check finds it obsolete or drifted, with a stage summary holding
the reason and what the check found. It is the only transition that goes
backwards.
_Avoid_: rollback, reopen, demotion

**State mapping**:
What tracker state each stage label amounts to, set by the person per Linear
team and for the Beads directory, from the states that tracker has. Whenever
the plugin changes a task's stage label, it then writes the state mapped to the
new stage; an unmapped stage leaves the state as it is. The stage label leads
and the state follows: the plugin never reads the state to decide anything, and
a finished state is never mapped
([ADR 0016](docs/adr/0016-the-stage-label-leads-the-tracker-state-follows.md)).
_Avoid_: status sync, state sync

### Talking to the human

**Briefing**:
The short reminder of its task that a stage's session gives the human, just
before the first thing it asks them. Only a session that will ask them
something gives one, and nothing keeps it: unlike the stage summary or the
logbook entry, it lives in the session alone.
_Avoid_: brief (a teammate's instructions), recap, stage summary

**Handoff**:
The part of a run report addressed to the agent that ran the command: what the
run asks that agent to do next. Its first and only kind today is questions for
the human.
_Avoid_: prompt, request

**Question**:
One item of a handoff: a decision put to the human, with its options, composed
entirely by the run.
_Avoid_: ask (as a noun)

**Left for the human**:
A label group a step could not decide and lists in its report for a human to
settle: an `asked` record, or a conflict between labels already on the task,
in the report data. Only some of these become questions.
_Avoid_: asked question, pending question

**Triage phase**:
The time in which the human is asked the questions about tasks' missing scope or
autonomy, from reading which tasks to ask about to saving the last answer. It
comes before a loop or a task loop starts, and at the end of a run that asks
them. The label triage that every run does without the human is not part of it.
_Avoid_: triage (alone), label triage

**Triage push**:
The one push of the Beads database that ends a triage phase, made only when the
phase saved at least one answer to a Beads task. The pull that opens the phase
has no name of its own. A failed push warns and never stops the loop.
_Avoid_: sync (alone), Beads sync, triage sync

**Round**:
One asking of a handoff's questions, followed by at most one answer mode
invocation. A run has at most one round. It is not a review round.

**Answer**:
The human's choice for one question, made only of that question's options. It
applies to that invocation and is never remembered.

**Answer mode**:
An invocation that applies answers and runs no step.
_Avoid_: re-run

**Unattended run**:
A run with no human present to answer. The unattended way is the loop
(`/autonomous:loop`), whose iteration never carries a handoff. A run of
`/autonomous:run` can also be made unattended with `--no-handoff`.
