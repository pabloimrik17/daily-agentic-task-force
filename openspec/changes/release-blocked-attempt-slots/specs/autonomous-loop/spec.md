# Spec Delta

## MODIFIED Requirements

### Requirement: Stuck task notices

An iteration SHALL record, as detail lines, one notice per stuck task of an accepted scope, except one stuck for a blocked attempt, that the loop has not yet told with that reason, as `⚠ stuck <source>:<id>: <reason>`. When more than five are new in one iteration, it SHALL record the first five and one line with the count of the rest and where they are listed. One of another scope SHALL get none. A `work` machine accepts `work` and `personal`, a `personal` machine only `personal`.

#### Scenario: First time

- **WHEN** an iteration excludes `beads:X-12`, of an accepted scope, as repository
- **THEN** one detail line says `⚠ stuck beads:X-12:` followed by the reason

#### Scenario: Same task and reason in the next iteration

- **WHEN** the next iteration excludes `beads:X-12` for the same reason
- **THEN** no detail line is recorded for it

#### Scenario: Reason changed

- **WHEN** `beads:X-12` gains a repository label and is then excluded as repository prerequisites
- **THEN** one detail line names it with the new reason

#### Scenario: Many stuck tasks

- **WHEN** the first iteration finds 56 stuck tasks of an accepted scope
- **THEN** five detail lines name one task each, and one says that 51 more are stuck and names the iteration log

#### Scenario: Personal task on a work machine

- **WHEN** the machine scope is `work` and a `personal` task is excluded as repository
- **THEN** one detail line names it

#### Scenario: Other scope

- **WHEN** the machine scope is `personal` and a `work` task is excluded as repository
- **THEN** no detail line is recorded for it, and the iteration's report still lists it as stuck

#### Scenario: Scope changed

- **WHEN** the machine scope is `personal` and `beads:X-12`, a `work` task excluded as repository, gains `personal` with the same reason
- **THEN** one detail line names it

#### Scenario: New loop

- **WHEN** the loop is stopped and started again, and `beads:X-12` is still stuck for the same reason
- **THEN** the first iteration of the new loop records its detail line again

### Requirement: Stuck count in the summary line

When the iteration's selection found stuck tasks of an accepted scope, the summary line SHALL carry `· <n> need you` before the next iteration's time, counting all of them, told or not, except those stuck for a blocked attempt, which "Blocked count in the summary line" counts. With none, or when selection did not run, it SHALL carry no count.

#### Scenario: Three stuck tasks already told

- **WHEN** an iteration launches a session and its selection excluded three stuck tasks of an accepted scope, all told by an earlier iteration
- **THEN** the summary line carries `· 3 need you` and no detail line names them

#### Scenario: Both scopes on a work machine

- **WHEN** an iteration on a `work` machine excluded two stuck `work` tasks and one stuck `personal` task
- **THEN** the summary line carries `· 3 need you`

#### Scenario: Selection did not run

- **WHEN** an iteration waits at the quota gate
- **THEN** the summary line carries no count

#### Scenario: Blocked and retained attempts

- **WHEN** an iteration's selection finds one task stuck for a retained attempt and two stuck for blocked attempts, all of an accepted scope
- **THEN** the summary line carries `· 2 blocked · 1 need you`

### Requirement: Detail lines

After its summary line, an iteration SHALL record one detail line, indented by two spaces, for each of: an attempt it finalised, with the task, the stage it completed and the stage label the task now carries, or `closed`; an attempt it newly retained, with the reason; a block not told yet, as "A block is told once" says; the tasks it newly marked `triage-me`, as a count and at most five names; each stuck task notice; the no-loop line; what the requirement "Detail lines about a host" names.

#### Scenario: Stage completed

- **WHEN** an iteration finalises `linear:DOT-98:grill-me:1` and the task now carries `proposal`
- **THEN** a detail line says `✔ linear:DOT-98 grill-me → proposal`

#### Scenario: Attempt retained

- **WHEN** an iteration retains `linear:DOT-77:grill-me:1` because its session exited
- **THEN** a detail line starts with `⚠ retained linear:DOT-77:grill-me:1:` and gives the reason

#### Scenario: Tasks newly marked

- **WHEN** an iteration adds `triage-me` to `linear:DOT-130` and `beads:X-12`
- **THEN** a detail line says `⚠ triage-me +2: linear:DOT-130, beads:X-12`

#### Scenario: Many tasks newly marked

- **WHEN** an iteration adds `triage-me` to eight tasks
- **THEN** the detail line says `⚠ triage-me +8:`, names five of them and ends with `…`

#### Scenario: Stuck task

- **WHEN** an iteration tells `beads:X-12` as stuck for the first time
- **THEN** a detail line says `⚠ stuck beads:X-12:` followed by the reason

#### Scenario: Nothing beyond the summary

- **WHEN** an iteration launches a session and finalises, retains, marks and newly tells nothing, and records no no-loop line
- **THEN** it records its summary line and no detail line

#### Scenario: Attempt blocked

- **WHEN** an iteration reads that `linear:DOT-121:qa:1` declared a block with the reason `scenario s3 fails after two fixes`
- **THEN** a detail line says `⚠ blocked linear:DOT-121:qa:1: scenario s3 fails after two fixes`

### Requirement: Detail lines about a host

After its summary line, an iteration SHALL record one indented detail line for each of: a host with open dispatched attempts that stopped answering, or that answers again; a dispatched attempt that its host failed to settle in two iterations in a row, because it could not reconcile it or finish its cleanup, told again only after the host has settled it. A line about a dispatched attempt SHALL name its host. It SHALL say that attempts keep their slots only of those that occupy one.

#### Scenario: Stage completed on another host

- **WHEN** an iteration finalises `linear:DOT-9:implement:1`, which is on `studio`, and the task now carries `verify`
- **THEN** a detail line says `✔ linear:DOT-9 implement → verify on studio`

#### Scenario: Host that stops answering

- **WHEN** `studio`, which holds two open dispatched attempts, does not answer for the first time
- **THEN** a detail line starts with `⌂ studio unreachable:` and says that its 2 attempts keep their slots

#### Scenario: Host that keeps failing to settle an attempt

- **WHEN** `studio` answers in three iterations in a row that it cannot reconcile `linear:DOT-9:implement:1`, with the reason `rex: no server`
- **THEN** the second iteration records the detail line `⚠ cannot reconcile linear:DOT-9:implement:1 on studio: rex: no server · it keeps its slot`, and the first and the third record none about it

#### Scenario: Run lock held between two failures

- **WHEN** `studio` fails to settle an attempt in one iteration, answers the next while another run there holds its run lock, and fails again in the one after
- **THEN** that third iteration records the detail line

#### Scenario: Silent host with a blocked attempt

- **WHEN** `studio`, which holds one started and one blocked attempt of the loop, does not answer for the first time
- **THEN** the detail line says that its 1 attempt keeps its slot and that 1 more waits for you

#### Scenario: Host that cannot settle a blocked attempt

- **WHEN** `studio` answers in two iterations in a row that it cannot reconcile a blocked attempt
- **THEN** the detail line names the attempt and the error and does not say that it keeps its slot

### Requirement: What the summary line says happened

What happened, in an iteration's summary line, SHALL be the launch, naming the stage and the task, and the host when it is another one, with the task's autonomy emoji right before the stage's and no 🦾 or 📡 mark; or that slots are full, as the requirement "Full slots in the summary line" says; or that nothing was launched, naming the step that waited and its first reason; or that the iteration was not evaluable, naming the step and its first reason.

#### Scenario: Slots full

- **WHEN** an iteration waits at `capacity` because every slot kind is full
- **THEN** its summary line carries `⏸ nothing to launch: capacity:` and that step's first reason

#### Scenario: Not evaluable

- **WHEN** an iteration finds the run lock still held by another process once its wait has run out
- **THEN** its summary line carries `✖ not evaluable:` and the reason

#### Scenario: Triage after a launch

- **WHEN** an iteration launches `beads:X-12`, which carries `AFK`, for `proposal` and its `label-triage` step is then not evaluable
- **THEN** its summary line carries `▶ launched 🌴📝 proposal beads:X-12`, and the log holds the outcome of `label-triage`

#### Scenario: Triage after nothing to launch

- **WHEN** an iteration waits at `select` and its `label-triage` step then runs
- **THEN** its summary line names `select` and its first reason, or the full slots, and not `label-triage`

#### Scenario: Launch on another host

- **WHEN** an iteration that ends at 10:40 launches `linear:DOT-9`, which carries `HITL`, for `implement` on `studio` and the interval is 10 minutes
- **THEN** its summary line is `10:40 ▶ launched`, 🙋 and the emoji the `implement` stage declares, `implement linear:DOT-9 on studio · next 10:50`

#### Scenario: Launch of a task with no autonomy label

- **WHEN** an iteration launches `beads:X-12`, which has no autonomy label, for `grill-me`
- **THEN** its summary line carries `▶ launched ❔🔥 grill-me beads:X-12`

#### Scenario: Blocked limit reached

- **WHEN** an iteration waits at `capacity` because 5 of 5 attempts wait for the person, three of them blocked
- **THEN** its summary line carries `⏸ nothing to launch: capacity: blocked limit reached: 5 of 5 attempts wait for you; resume or discard them · 3 blocked`

## ADDED Requirements

### Requirement: A block is told once

The first iteration of the loop, or of a task loop, that takes an attempt with a block no loop has told SHALL record the detail line `⚠ blocked <attempt>: <reason>`, with `on <host>` after the attempt when it is on another host. It SHALL do so whichever run recorded the block first and whoever launched the attempt, and no later iteration SHALL tell that block again, a new loop's included.

#### Scenario: Next iteration

- **WHEN** the next iteration finds the same attempt blocked
- **THEN** no detail line names it

#### Scenario: Recorded by a run outside the loop

- **WHEN** `/autonomous:run --apply` is the first to read the block, and an iteration of the loop runs after it
- **THEN** that iteration records the detail line

#### Scenario: Loop restarted

- **WHEN** the loop is stopped and started again while the attempt is blocked
- **THEN** no detail line names it

#### Scenario: New block of a resumed attempt

- **WHEN** a resumed attempt blocks again with a new marker
- **THEN** the iteration that reads it records a detail line with the new reason

#### Scenario: Blocked again for idleness

- **WHEN** a resumed attempt is blocked again after 30 idle minutes
- **THEN** no detail line names it

#### Scenario: Attempt of a named launch

- **WHEN** `linear:DOT-199:qa:1`, launched with `--task`, blocks while no task loop follows its task
- **THEN** the loop's next iteration records its detail line

#### Scenario: Blocked on another host

- **WHEN** `studio` answers that `linear:DOT-9:implement:1` is blocked because `the push is rejected`
- **THEN** the iteration records `⚠ blocked linear:DOT-9:implement:1 on studio: the push is rejected`

### Requirement: Blocked count in the summary line

While an attempt that the iteration took, or that the loop dispatched, is blocked, every summary line SHALL carry `· <n> blocked`, before `need you` and after the scope counts, whatever the iteration's outcome. It SHALL count the attempts of named launches too, and neither resumed nor retained ones. With none, or when `reconcile` could not list the attempts, it SHALL carry no count.

#### Scenario: Two blocked attempts told before

- **WHEN** an iteration that ends at 10:40 launches `beads:X-12`, which carries `AFK`, for `proposal`, two attempts told earlier are blocked, no task is stuck for another reason and the interval is 10 minutes
- **THEN** its summary line is `10:40 ▶ launched 🌴📝 proposal beads:X-12 · 2 blocked · next 10:50`

#### Scenario: Selection did not run

- **WHEN** an iteration waits at the quota gate while one attempt is blocked
- **THEN** the summary line carries `· 1 blocked`

#### Scenario: Attempt resumed

- **WHEN** the only blocked attempt is resumed
- **THEN** the summary line carries no blocked count

#### Scenario: Host that does not answer

- **WHEN** `studio` does not answer and its last answer said that one attempt is blocked there
- **THEN** the summary line counts that attempt

### Requirement: A task stuck for a blocked attempt gets no stuck notice

A task that is stuck for a blocked attempt SHALL get no stuck task notice, because the block's own line tells it. The iteration's report SHALL still list the task as stuck.

#### Scenario: Task with a blocked attempt

- **WHEN** an iteration finds `linear:DOT-121` stuck because `linear:DOT-121:qa:1` is blocked
- **THEN** no `⚠ stuck` line names the task, and the iteration's report lists it as stuck

#### Scenario: Blocked attempt that is then retained

- **WHEN** a person closes that session and the next iteration retains the attempt
- **THEN** the task is told as stuck for a retained attempt, as any other
