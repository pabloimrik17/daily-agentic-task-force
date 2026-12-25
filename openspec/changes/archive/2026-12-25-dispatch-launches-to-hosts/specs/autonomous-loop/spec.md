# Spec Delta

## MODIFIED Requirements

### Requirement: An iteration

An iteration SHALL run the steps of a run without a supplied task, in the same order and under the same rules, with the slot limits enforced and with no handoff. With hosts listed, it SHALL also run the `dispatch` step between `select` and `launch`. It SHALL launch at most one session.

#### Scenario: One launch per iteration

- **WHEN** an iteration finds two free slots and three candidates
- **THEN** it launches one session and the next iteration may launch another

#### Scenario: Several hosts with free capacity

- **WHEN** an iteration finds two free slots, three candidates, and two hosts that can take any of them
- **THEN** it launches one session, on one host

#### Scenario: Steps with hosts listed

- **WHEN** an iteration of a loop with one host listed runs every step
- **THEN** `dispatch` runs after `select` and before `launch`, and the first iteration's notices hold its step line there

#### Scenario: Question left by triage

- **WHEN** `label-triage` cannot decide the scope of a task during an iteration
- **THEN** the iteration's report lists the group as left for the human and carries no handoff

#### Scenario: Launch before the triage

- **WHEN** an iteration launches a session and 20 tasks lack a label
- **THEN** the session is launched before `label-triage` judges any of them

### Requirement: Step lines in the notices

In the first iteration of the loop's process, the loop SHALL record a step line `<time> ⋯ <step>` in its notices as each step that runs starts, in step order. Later iterations of the same process SHALL record no step line in the notices. A restarted loop is a new process, so its first iteration records step lines again.

#### Scenario: First iteration that launches

- **WHEN** the first iteration of a loop runs every step and launches a session
- **THEN** after the start line its notices hold, in order, the step lines of `reconcile`, `capacity`, `quota-gate`, `select`, `launch` and `label-triage`, then the summary line

#### Scenario: Only the steps that run

- **WHEN** the first iteration of a loop waits at `quota-gate`
- **THEN** its notices hold the step lines of `reconcile`, `capacity` and `quota-gate` and no other step line

#### Scenario: Later iteration

- **WHEN** the second iteration of the same loop process runs
- **THEN** its notices gain its summary and detail lines and no step line

#### Scenario: After a restart

- **WHEN** `/autonomous:loop-restart` starts the loop again
- **THEN** the new loop's notices start with its start line, followed by the step lines of its first iteration

#### Scenario: First iteration finds the run lock held

- **WHEN** the first iteration of a loop finds the run lock held by another process until its wait runs out, so no step runs
- **THEN** its notices hold the start line, its waiting line and its summary line and no step line, and the second iteration records no step line

#### Scenario: First iteration with nothing to launch

- **WHEN** the first iteration of a loop waits at `select`
- **THEN** its notices hold the step lines of `reconcile`, `capacity`, `quota-gate`, `select` and `label-triage`, in that order, and none of `launch`

#### Scenario: First iteration with hosts listed

- **WHEN** the first iteration of a loop with hosts listed launches a session
- **THEN** its notices hold the step line of `dispatch` between those of `select` and `launch`

### Requirement: Facts on the step lines

The `reconcile` step line SHALL end with `· <n> open attempts` (`· 1 open attempt` for one), counting the attempts that hold their task when the step starts, the open dispatched attempts included. The `launch` step line SHALL add the emoji of the stage selection chose, that stage, and the task as `<source>:<id>`, followed by `on <label>` when dispatch chose another host. Every other step line SHALL name only its step.

#### Scenario: Reconcile

- **WHEN** the `reconcile` step starts at 10:37 with three started attempts, one retained attempt and two completed ones in the state directory
- **THEN** its step line is `10:37 ⋯ reconcile · 4 open attempts`

#### Scenario: Launch

- **WHEN** `select` chose `linear:DOT-227` for `grill-me` and the `launch` step starts at 10:43
- **THEN** its step line is `10:43 ⋯ launch`, the emoji the `grill-me` stage declares, and `grill-me linear:DOT-227`

#### Scenario: Other steps

- **WHEN** the `label-triage` step starts at 10:38
- **THEN** its step line is `10:38 ⋯ label-triage`

#### Scenario: Launch on another host

- **WHEN** dispatch sent `linear:DOT-227` for `grill-me` to `studio` and the `launch` step starts at 10:43
- **THEN** its step line is `10:43 ⋯ launch`, the emoji the `grill-me` stage declares, and `grill-me linear:DOT-227 on studio`

### Requirement: Iteration summary line

Every iteration SHALL record exactly one summary line, whatever its outcome, unless a stop ended its wait for the run lock, in the form `<time> <symbol> <what happened> · next <time>`. What happened SHALL be the launch, naming the stage and the task, and the host when it is another one; or that slots are full, as the requirement "Full slots in the summary line" says; or that nothing was launched, naming the step that waited and its first reason; or that the iteration was not evaluable, naming the step and its first reason. The loop SHALL record nothing between iterations.

#### Scenario: Launch

- **WHEN** an iteration that ends at 10:40 launches `beads:X-12` for `proposal` and the interval is 10 minutes
- **THEN** its summary line is `10:40 ▶ launched 📝 proposal beads:X-12 · next 10:50`, with the emoji the `proposal` stage declares

#### Scenario: Slots full

- **WHEN** an iteration waits at `capacity` because every slot kind is full
- **THEN** its summary line carries `⏸ nothing to launch: capacity:` and that step's first reason

#### Scenario: Not evaluable

- **WHEN** an iteration finds the run lock still held by another process once its wait has run out
- **THEN** its summary line carries `✖ not evaluable:` and the reason

#### Scenario: Between iterations

- **WHEN** the loop waits out its interval
- **THEN** no line is recorded

#### Scenario: Triage after a launch

- **WHEN** an iteration launches `beads:X-12` for `proposal` and its `label-triage` step is then not evaluable
- **THEN** its summary line carries `▶ launched 📝 proposal beads:X-12`, and the log holds the outcome of `label-triage`

#### Scenario: Triage after nothing to launch

- **WHEN** an iteration waits at `select` and its `label-triage` step then runs
- **THEN** its summary line names `select` and its first reason, or the full slots, and not `label-triage`

#### Scenario: Launch on another host

- **WHEN** an iteration that ends at 10:40 launches `linear:DOT-9` for `implement` on `studio` and the interval is 10 minutes
- **THEN** its summary line is `10:40 ▶ launched`, the emoji the `implement` stage declares, `implement linear:DOT-9 on studio · next 10:50`

### Requirement: Detail lines

After its summary line, an iteration SHALL record one detail line, indented by two spaces, for each of: an attempt it finalised, with the task, the stage it completed and the stage label the task now carries, or `closed`; an attempt it newly retained, with the reason; the tasks it newly marked `triage-me`, as a count and at most five names; each stuck task notice; the no-loop line; a host with open dispatched attempts that stopped answering, or that answers again; a dispatched attempt that its host failed to settle in two iterations in a row, because it could not reconcile it or finish its cleanup, told again only after the host has settled it. A line about a dispatched attempt SHALL name its host. A session that waits for the person and a task that already carried `triage-me` SHALL produce no line.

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

#### Scenario: Session waiting for the person

- **WHEN** an iteration observes a session that needs a person
- **THEN** no detail line is recorded for it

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

### Requirement: Notice symbols

Each line SHALL start, after its time when it has one, with the symbol of its kind: `▶` a launch, `⏸` nothing to launch, `✖` not evaluable, `✔` an attempt finalised, `⚠` something that needs the person, `■` the loop stopped, `↻` an update check that the person need not act on, `⏭` the tasks that carry `no-loop`, `⌂` the host inventory, a host that is in it, and one that stops answering or answers again. A stage named in a launch SHALL be preceded by the emoji that stage declares. Lines SHALL carry no colour or other terminal control sequence.

#### Scenario: No control sequences

- **WHEN** any notice is recorded
- **THEN** it holds no escape character

#### Scenario: One symbol per kind

- **WHEN** an iteration retains an attempt and tells a stuck task
- **THEN** both detail lines start with `⚠`

#### Scenario: Update lines

- **WHEN** an update check records a restart line, and a later one fails
- **THEN** the restart line starts with `↻` after its time, and the failure's detail line starts with `⚠`

#### Scenario: No-loop line

- **WHEN** the first iteration of a loop names the tasks that carry `no-loop`
- **THEN** its detail line starts with `⏭`

#### Scenario: Inventory lines

- **WHEN** an inventory finds one host in and one out
- **THEN** its line and the in host's detail line start with `⌂`, and the out host's detail line starts with `⚠`

#### Scenario: Host that stops answering and answers again

- **WHEN** a host with open dispatched attempts stops answering in one iteration and answers again in a later one
- **THEN** both detail lines start with `⌂`
