# Spec Delta

## ADDED Requirements

### Requirement: Forge failure notices

An iteration SHALL record one detail line per forge failure that sets aside a task of an accepted scope and that this loop has not told yet, as `⚠ forge failure <forge>: <reason> · <n> tasks set aside` (`1 task set aside` for one), with `<forge> <owner>/<repository>` when it reaches one repository. A failure SHALL count as told once a line named the same forge, the same repository or none, and the same kind of cause, whatever the text of the reason. A new loop SHALL tell it again.

#### Scenario: First time

- **WHEN** an iteration sets 22 tasks aside because `twg` is not installed
- **THEN** one detail line says `⚠ forge failure bitbucket:`, the reason and `22 tasks set aside`, and no line names one of the tasks

#### Scenario: Next iteration

- **WHEN** the next iteration meets the same failure
- **THEN** no detail line is recorded for it

#### Scenario: Text that varies

- **WHEN** the next iteration meets the same server error with another request id in its text
- **THEN** no detail line is recorded for it

#### Scenario: Another cause

- **WHEN** `twg` is then installed and has no login
- **THEN** one detail line gives the new reason

#### Scenario: One repository

- **WHEN** the only failure is that `acme/widgets` is not visible on GitHub
- **THEN** the line starts with `⚠ forge failure github acme/widgets:`

#### Scenario: No task set aside

- **WHEN** only the lookup of a closed or `no-loop` task in `ready-to-merge` meets the failure, and the failure sets aside no task of an accepted scope
- **THEN** no line is recorded for it, the iteration's report still gives the failure, and the line is recorded once the failure sets aside a task of an accepted scope

#### Scenario: Tasks of a scope not accepted

- **WHEN** every task that the failure reaches is of a scope the machine does not accept
- **THEN** no line is recorded for it, and the iteration's report still gives the failure

### Requirement: Forge failures in the summary line

When the iteration's selection set tasks aside for a forge failure, the summary line SHALL carry `· <n> forge failure`, counting those of an accepted scope, told or not, after the scope counts and before `need you`. A count of 0 SHALL be left out. These tasks SHALL NOT count among those that need the person.

#### Scenario: Failure that lasts

- **WHEN** the third iteration in a row sets the same 22 tasks aside and launches a session
- **THEN** its summary line carries `▶ launched` and `· 22 forge failure`

#### Scenario: With stuck tasks

- **WHEN** an iteration sets 2 tasks aside for a forge failure and finds 3 stuck tasks of an accepted scope
- **THEN** its summary line carries `· 2 forge failure · 3 need you`

## MODIFIED Requirements

### Requirement: Detail lines

After its summary line, an iteration SHALL record one detail line, indented by two spaces, for each of: an attempt it finalised, with the task, the stage it completed and the stage label the task now carries, or `closed`; an attempt it newly retained, with the reason; the tasks it newly marked `triage-me`, as a count and at most five names; each stuck task or forge failure notice; the no-loop line; a host with open dispatched attempts that stopped answering, or that answers again; a dispatched attempt that its host failed to settle in two iterations in a row, because it could not reconcile it or finish its cleanup, told again only after the host has settled it. A line about a dispatched attempt SHALL name its host. A session that waits for the person and a task that already carried `triage-me` SHALL produce no line.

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

#### Scenario: Forge failure

- **WHEN** an iteration tells a forge failure for the first time
- **THEN** a detail line starts with `⚠ forge failure`, after the lines of the stuck tasks
