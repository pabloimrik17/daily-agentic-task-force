## MODIFIED Requirements

### Requirement: Update check between iterations

After an iteration and before its wait, the loop SHALL run an update check with `--apply` when none has run since the loop started, or when `runner.updateCheckMinutes` minutes have passed since the last one. It SHALL never run one during an iteration, and SHALL record the check's lines in the same record as that iteration's lines, after them. When hosts are listed, the loop SHALL make the host inventory after the check, and record its lines in that same record, after the check's lines. A check or an inventory during which a stop is requested SHALL record none of its lines.

#### Scenario: First iteration

- **WHEN** the first iteration of a loop ends
- **THEN** the loop runs an update check before it waits

#### Scenario: Not due

- **WHEN** an iteration ends 30 minutes after the last update check and `runner.updateCheckMinutes` is 60
- **THEN** the loop waits without running an update check

#### Scenario: One record per iteration

- **WHEN** an iteration launches a session and the update check after it finds a new version
- **THEN** a wait for notices receives the iteration's lines and the check's lines together

#### Scenario: Stop during the check

- **WHEN** `/autonomous:loop-stop` signals the loop while its update check installs a new version
- **THEN** the loop records the iteration's lines and its stop line, and no restart line

#### Scenario: Inventory after the check

- **WHEN** two hosts are listed, an iteration ends and the update check after it is due
- **THEN** a wait for notices receives the iteration's lines, the check's lines and the inventory's lines together, in that order

### Requirement: Notice symbols

Each line SHALL start, after its time when it has one, with the symbol of its kind: `▶` a launch, `⏸` nothing to launch, `✖` not evaluable, `✔` an attempt finalised, `⚠` something that needs the person, `■` the loop stopped, `↻` an update check that the person need not act on, `⏭` the tasks that carry `no-loop`, `⌂` the host inventory and a host that is in it. A stage named in a launch SHALL be preceded by the emoji that stage declares. Lines SHALL carry no colour or other terminal control sequence.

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

### Requirement: Start line

Once the loop holds its lock and has emptied its notices, and before the first step of its first iteration runs, it SHALL record one line `<time> ▷ loop started · first iteration running`, or, when hosts are listed, `<time> ▷ loop started · host inventory running`, since the inventory runs before the first iteration. A loop that does not start SHALL record no start line.

#### Scenario: First notice

- **WHEN** `/autonomous:loop --apply` starts the loop at 10:37
- **THEN** the first line of its notices is `10:37 ▷ loop started · first iteration running`, recorded before the `reconcile` step of the first iteration runs

#### Scenario: Another loop alive

- **WHEN** the loop's process exits at once because another loop holds the loop lock
- **THEN** it records no start line, and the live loop's notices are unchanged

#### Scenario: Hosts listed

- **WHEN** `/autonomous:loop --apply` starts at 10:37 a loop with one host listed
- **THEN** the first line of its notices is `10:37 ▷ loop started · host inventory running`, and the inventory's lines follow it before the `reconcile` step line
