## ADDED Requirements

### Requirement: The record at the top of an attempt's directory

Only the record file at the top of an attempt's directory, `<state>/attempts/<source>/<task id>/<stage>/<n>/record.json`, SHALL be read as an attempt record. The stage position SHALL accept any directory name; the record itself SHALL still be checked against the stages the system declares. A record file anywhere deeper in an attempt's directory, or elsewhere off that shape, SHALL be ignored without notice, whatever its folders are called.

#### Scenario: Record among a session's working files

- **WHEN** the state holds a record that does not parse at `<state>/attempts/beads/X-1/qa/1/scratch/state/attempts/beads/X-1/qa/1/record.json`, and a valid record at `<state>/attempts/beads/X-1/qa/1/record.json`
- **THEN** the run reads only the valid record, and goes on as if the other file were not there

#### Scenario: Valid record among a session's working files

- **WHEN** a session's working files hold a valid record of another attempt, below its own attempt's directory
- **THEN** that record is not read, and no attempt is listed for it

#### Scenario: GitHub record

- **WHEN** an attempt of GitHub `owner/name#12` at stage `qa` has its record at `<state>/attempts/github/owner/name#12/qa/1/record.json`
- **THEN** the record is read

#### Scenario: Record off the attempt's shape

- **WHEN** record files sit at `<state>/attempts/beads/X-1/record.json`, `<state>/attempts/beads/X-1/qa/notes/record.json`, `<state>/attempts/beads/X-1/qa/0/record.json` and `<state>/attempts/backup/X-1/qa/1/record.json`
- **THEN** none of them is read

#### Scenario: Record of a stage this version does not declare

- **WHEN** a record file sits at `<state>/attempts/beads/X-1/review/1/record.json` and names the stage `review`
- **THEN** the record is read and cannot be parsed, as for any record of an undeclared stage

### Requirement: Attempt records that cannot be read

A run that reads the attempt records SHALL read every record at its own location before it fails. When any of them cannot be read, the run SHALL fail as a whole, with a reason that names the first unreadable record in path order and, when others cannot be read either, how many.

#### Scenario: One unreadable record

- **WHEN** `reconcile` runs and one record at its own location does not parse
- **THEN** the step is `not-evaluable` with one reason naming that file

#### Scenario: Several unreadable records

- **WHEN** `reconcile` runs and three records at their own locations do not parse
- **THEN** the step is `not-evaluable` with one reason naming the first of the three in path order and saying that 2 more cannot be read, and every later run with the same files gives the same reason

#### Scenario: Unreadable record only among a session's working files

- **WHEN** `reconcile` runs and the only record that does not parse sits below an attempt's directory, among its session's working files
- **THEN** the step is not `not-evaluable` on that account
