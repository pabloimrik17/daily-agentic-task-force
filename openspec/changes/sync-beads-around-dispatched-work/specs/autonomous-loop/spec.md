# Spec Delta

## MODIFIED Requirements

### Requirement: Detail lines about a host

After its summary line, an iteration SHALL record one detail line, indented by two spaces, for each of: a host with open dispatched attempts that stopped answering, or that answers again; a machine whose Beads push starts to fail, or works again; a dispatched attempt that its host failed to settle in two iterations in a row, because it could not reconcile it or finish its cleanup, told again only after the host has settled it. A line about a dispatched attempt SHALL name its host.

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

#### Scenario: Beads push that fails and works again

- **WHEN** `studio` cannot push Beads in two iterations in a row, with the reason `authentication failed`, and can in the third
- **THEN** the first records `⚠ studio cannot push Beads: authentication failed · the loop does not see its changes yet`, the second no line about it, and the third `⌂ studio pushes Beads again`

#### Scenario: The loop's machine cannot push

- **WHEN** the push before a Beads launch on `studio` fails on the loop's machine
- **THEN** a detail line starts with `⚠ this machine cannot push Beads:` and says that Beads tasks stay on it

### Requirement: Notice symbols

Each line SHALL start, after its time when it has one, with the symbol of its kind: `▶` a launch, `⏸` nothing to launch, `✖` not evaluable, `✔` an attempt finalised or a Beads pull working again, `⚠` something that needs the person, `■` the loop stopped, `↻` an update check the person need not act on, `⏭` the tasks that carry `no-loop`, `⌂` the host inventory, a host in it, one that stops or resumes answering, a Beads push working again. A launch's stage SHALL follow the emoji it declares.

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

#### Scenario: Beads pull that fails and then works

- **WHEN** the Beads pull fails in one iteration and works in the next
- **THEN** the first one's detail line starts with `⚠` and the second one's with `✔`
