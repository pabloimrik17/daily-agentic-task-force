# update-check Specification

## Purpose

Keeps the autonomous runner on the latest released version of its plugin: an update check installs that version and tells whether it differs from the version that runs, wherever a check runs.

## Requirements

### Requirement: Only an installed copy is updated

An update check SHALL act only when the runner runs from an installed copy: a version directory of Claude Code's plugin cache that sits beside the install path the plugin's user-scope install reports. From any other copy it SHALL install nothing and report `update check skipped: not an installed copy (<path>)`, and with no user-scope install it SHALL report `update check skipped: no user-scope install`.
#### Scenario: Plugin loaded from a directory

- **WHEN** the runner runs from a worktree that Claude Code loaded with `--plugin-dir`
- **THEN** the check runs no install command and reports `update check skipped: not an installed copy (` followed by the worktree's plugin directory and `)`

#### Scenario: Copy of a replaced version

- **WHEN** the runner runs from the `autonomous/2.7.0` directory of the plugin cache and the user-scope install reports the path of `autonomous/2.8.0` in the same cache
- **THEN** the running copy counts as an installed copy

#### Scenario: Project-scope install only

- **WHEN** the plugin is installed only at project scope
- **THEN** the check runs no install command and reports `update check skipped: no user-scope install`

### Requirement: The install of the running copy

When several marketplaces each have a user-scope install of the plugin, an update check SHALL use the one whose install path sits beside the copy it runs from, whatever their order in `claude plugin list`.

#### Scenario: Two marketplaces

- **WHEN** `claude plugin list` lists a user-scope install of the plugin from another marketplace before the install whose cache holds the running copy
- **THEN** the check updates and reports the install whose cache holds the running copy

### Requirement: Installing the latest version

With `--apply`, an update check SHALL refresh the plugin's marketplace, then update the plugin's user-scope install, then read the installed version and its directory. It SHALL never accept a command that a marketplace declares for the update.

#### Scenario: New release

- **WHEN** a check with `--apply` runs from 2.7.0 and the marketplace offers 2.8.0
- **THEN** it refreshes the marketplace, updates the user-scope install, and reports 2.8.0 as the installed version, with its directory

#### Scenario: Already the latest

- **WHEN** a check with `--apply` runs and the install already holds the version the marketplace offers
- **THEN** the install keeps that version and the check reports it as the installed version

#### Scenario: Declared command

- **WHEN** the update would run a command that the marketplace declares
- **THEN** the check does not accept the command and reports a failure

### Requirement: A check without apply

Without `--apply`, an update check SHALL install nothing. When the marketplace offers a version other than the one that runs, it SHALL report `update available: <running> → <offered>`.

#### Scenario: Dry check

- **WHEN** a check without `--apply` runs from 2.7.0 and the marketplace offers 2.8.0
- **THEN** it reports `update available: 2.7.0 → 2.8.0` and the install still holds 2.7.0

### Requirement: Comparing versions

An update check SHALL compare the version of the copy it runs from with the installed version, or without `--apply` with the offered one. Any difference SHALL count as a different version, a lower version and a new major version included. An install whose directory is the copy that runs SHALL count as that copy's version, whatever version the install lists.

#### Scenario: Lower version installed

- **WHEN** the runner runs 2.8.0 and the install holds 2.7.1
- **THEN** the check reports a different installed version

#### Scenario: Same version

- **WHEN** the runner runs 2.8.0 and the install holds 2.8.0
- **THEN** the check reports that the version that runs is current

#### Scenario: Install listed under another version

- **WHEN** the runner runs 2.8.0 from the install's own directory, and `claude plugin list` lists that install as `unknown`
- **THEN** the check reports that the version that runs is current

### Requirement: Update holds

A release SHALL be able to declare update holds, each an id and the reason a person must act before a loop moves to that release. A hold SHALL be pending while the installed copy declares it and the state directory records no acceptance of it. An installed copy without an update holds file SHALL declare no hold; a file that cannot be read or does not validate SHALL count as one pending hold. An update check SHALL report every pending hold, whichever version the copy it runs from has.

#### Scenario: Release that waits for a person

- **WHEN** the installed 2.8.0 declares the hold `qa-stage` and the state directory records no acceptance of it
- **THEN** the check reports the hold `qa-stage` with its reason

#### Scenario: Session already on the held version

- **WHEN** the runner runs 2.8.0, the installed version, which declares `qa-stage`, and the state directory records no acceptance of it
- **THEN** the check reports the hold `qa-stage`

#### Scenario: Hold accepted on this machine

- **WHEN** the installed 2.9.0 declares `qa-stage` and the state directory records its acceptance
- **THEN** the check reports no hold

#### Scenario: Hold dropped by a later release

- **WHEN** the installed 2.9.0 no longer declares `qa-stage`, which was never accepted
- **THEN** the check reports no hold

#### Scenario: Release from before holds

- **WHEN** the installed copy has no update holds file, as a version released before update holds existed
- **THEN** the check reports no hold

#### Scenario: Unreadable holds

- **WHEN** the update holds file of the copy read exists and cannot be read or does not validate
- **THEN** the check reports one pending hold whose reason names that copy's directory and says its update holds cannot be read

### Requirement: Holds of a check that does not settle

A check that is off, skipped or failed SHALL report the pending holds that the copy at its root, the copy that would start, declares, read from that copy's files without a CLI call.

#### Scenario: Hold with checks turned off

- **WHEN** `runner.updateCheckMinutes` is `0`, the runner runs the installed 2.7.0, which declares `qa-stage`, and the state directory records no acceptance of it
- **THEN** `--update-check --apply --json` runs no `claude` command and reports outcome `off` with the hold `qa-stage` and its question

#### Scenario: Hold when the check fails

- **WHEN** the runner runs the installed 2.7.0, which declares the unaccepted `qa-stage`, and the marketplace cannot be refreshed
- **THEN** `--update-check --apply --json` reports outcome `failed` with the hold `qa-stage` and its question

### Requirement: Accepting a hold

A hold SHALL be accepted only through `--update-check --apply --accept-hold <id>`, which a command runs only on a person's answer. The runner SHALL record each accepted id that the check reports pending, whatever the check's outcome, in the state directory, and an accepted hold SHALL NOT be pending again for that state directory. An unreadable-holds hold SHALL never be accepted.

#### Scenario: Hold accepted

- **WHEN** `--update-check --apply --accept-hold qa-stage` runs and `qa-stage` is pending
- **THEN** the state directory records `qa-stage` as accepted, and the check reports no hold

#### Scenario: Hold accepted with checks turned off

- **WHEN** `runner.updateCheckMinutes` is `0`, `--update-check --apply --accept-hold qa-stage` runs and the copy it runs from declares the pending `qa-stage`
- **THEN** the state directory records `qa-stage` as accepted, and the check reports outcome `off` and no hold

#### Scenario: Acceptance that cannot be recorded

- **WHEN** `--update-check --apply --accept-hold qa-stage` runs, `qa-stage` is pending and the state directory cannot be written
- **THEN** the check reports `qa-stage` pending with its question, its line says the acceptance could not be recorded and why, and a check that read the installed version keeps it

#### Scenario: Accept without the hold

- **WHEN** `--update-check --apply --accept-hold qa-stage` runs and no installed hold has the id `qa-stage`
- **THEN** nothing is recorded and the check reports what it found

### Requirement: The hold question

When a hold is pending, whatever the outcome, `--update-check --json` SHALL carry one `question`, composed by the runner as a handoff's question is: the header `Update`, a text that names the version of the copy that declares the holds (the installed one, or for an off, skipped or failed check the copy at its root) and every pending reason, the option `Use <version>` with the pending ids joined by `,` as its value, and `Later` with a null value.

#### Scenario: Question of a held release

- **WHEN** `--update-check --apply --json` installs 2.8.0 and `qa-stage` is pending
- **THEN** the document's `question` names 2.8.0 and the reason of `qa-stage`, and offers `Use 2.8.0` with the value `qa-stage` and `Later` with a null value

### Requirement: A failed check

When refreshing the marketplace, updating the install or reading it fails or times out, the check SHALL report `update check failed: <reason>`, and the runner SHALL go on with the version it runs. It SHALL still report the pending holds of the copy at its root. A failed check SHALL NOT change a run's outcome or exit code, and SHALL NOT stop a loop.

#### Scenario: No network

- **WHEN** the marketplace cannot be refreshed
- **THEN** the check reports `update check failed:` followed by the reason, and the runner goes on with the version it runs

### Requirement: The cadence setting

The configuration key `runner.updateCheckMinutes`, an integer of at least 0 with a shipped default of 60, SHALL set the minutes between two update checks of the loop. `0` SHALL turn every update check off, wherever it runs; an off check SHALL still report the pending holds of the copy it runs from, which is a file read and no CLI call. No command-line flag SHALL set it. When the configuration does not load, the shipped default SHALL apply.

#### Scenario: Shipped default

- **WHEN** the user's configuration sets no `runner.updateCheckMinutes`
- **THEN** the loop runs an update check every 60 minutes

#### Scenario: Turned off

- **WHEN** `runner.updateCheckMinutes` is `0`
- **THEN** no update check runs before the loop starts, between its iterations or at the start of a run, nothing is installed, and the start still reports the pending holds of the copy it runs from

#### Scenario: Value out of range

- **WHEN** `runner.updateCheckMinutes` is `-1`
- **THEN** the configuration does not load, and its error names `runner.updateCheckMinutes`

### Requirement: The update check mode

The step runner SHALL accept `--update-check`, combined only with `--apply`, `--json` and `--accept-hold`. It SHALL run one update check, print its outcome line, then `root:` and a directory: the installed copy's when the check read a different installed version, a failed check included, otherwise the one it runs from. It SHALL exit with code 0 whatever the outcome, and 1 for a usage error.

#### Scenario: Start on a new release

- **WHEN** `--update-check --apply` runs from 2.7.0 and installs 2.8.0
- **THEN** it prints `autonomous 2.8.0 installed (this session runs 2.7.0) · /reload-plugins to load it here`, then `root:` and the directory of 2.8.0, and exits with code 0

#### Scenario: Check failed at the start

- **WHEN** `--update-check --apply` runs from 2.7.0, reads 2.8.0 as the user-scope install, and cannot refresh the marketplace
- **THEN** it prints `update check failed:` followed by the reason, then `root:` and the directory of 2.8.0, and exits with code 0

#### Scenario: Check turned off

- **WHEN** `--update-check --apply` runs with `runner.updateCheckMinutes` set to `0`
- **THEN** it prints `update check off`, then `root:` and the directory it runs from, installs nothing and exits with code 0, and with `--json` its document carries the pending holds of that copy and their question

#### Scenario: Another flag

- **WHEN** the step runner is invoked with `--update-check --loop`
- **THEN** it prints a usage message and exits with code 1

#### Scenario: Accept without apply

- **WHEN** the step runner is invoked with `--update-check --accept-hold qa-stage` and no `--apply`
- **THEN** it prints a usage message and exits with code 1

### Requirement: The update check mode waits for the run lock

With `--apply`, when another process holds the run lock, `--update-check` SHALL wait for the lock, polling every 250 ms for up to 8 minutes, and report the check as skipped only when the lock is still held then.

#### Scenario: Check during an iteration

- **WHEN** `--update-check --apply` runs while the loop's iteration holds the run lock, and the iteration ends within 8 minutes
- **THEN** it waits for the iteration to end and runs the check, which reports the installed copy's pending holds

### Requirement: The update check mode ends within 9 minutes

`--update-check` SHALL end within 9 minutes of its start, its wait for the run lock included, inside the Bash tool's 10-minute limit. Each `claude` call SHALL get what is left of the 9 minutes as its timeout, at most the shared CLI timeout. With less than 30 s left before `claude plugin update`, the check SHALL NOT run it, SHALL fail with the line `update check failed: plugin update: not run: too little time left before the check's deadline`, and SHALL report the pending holds of its root.

#### Scenario: No time left to install

- **WHEN** `--update-check --apply` runs from 2.7.0, which declares the pending `state-v2`, the run lock frees just before 8 minutes, and the CLI calls before the update leave less than 30 s of the 9 minutes
- **THEN** it does not run `claude plugin update`, reports a failed check with the pending `state-v2`, and prints it within 9 minutes of its start

### Requirement: The update check report

With `--json`, `--update-check` SHALL print one document identified by `schema: "autonomous.update.v1"`, holding the running version and directory, the installed version and directory (null when none was read), the outcome (`current`, `installed`, `held`, `available`, `skipped`, `failed` or `off`), the pending holds, the outcome line and the hold question when there is one, whatever the outcome.

#### Scenario: Report of an install

- **WHEN** `--update-check --apply --json` runs from 2.7.0 and installs 2.8.0
- **THEN** it prints one document with schema `autonomous.update.v1`, outcome `installed`, running version 2.7.0 and installed version 2.8.0
