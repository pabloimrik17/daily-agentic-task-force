# Spec Delta

## ADDED Requirements

### Requirement: Whose logbook marker counts

A comment SHALL be the logbook entry of an attempt only when it starts with that attempt's hidden marker and the marker counts, as the review bots define it. Log mode, its read-back, a discard and the entry of a merge SHALL all read it so.

#### Scenario: Marker copied by a stranger

- **WHEN** a stranger's comment starts with the logbook marker of `linear:DOT-121:qa:1`, and log mode runs for that attempt
- **THEN** the entry is published, and the receipt is written only once the runner's own comment is read back

#### Scenario: Runner's account without access

- **WHEN** log mode runs twice with a `gh` account whose association is `CONTRIBUTOR`
- **THEN** the second run adds no comment and exits with code 0
