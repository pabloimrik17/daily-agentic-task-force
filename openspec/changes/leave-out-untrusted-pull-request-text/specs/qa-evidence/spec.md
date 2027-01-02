# Spec Delta

## ADDED Requirements

### Requirement: The QA comment a replay starts from

The QA comment a wrap-up replays, and the one whose scenarios are the plan, SHALL be the last whose marker counts, as the review bots define it. A comment with a copied marker SHALL NOT be one.

#### Scenario: Forged QA comment

- **WHEN** a stranger posts, after the QA comment of `linear:DOT-187:qa:1`, a comment with a copied QA marker and another tested commit
- **THEN** the replay starts from the comment of `linear:DOT-187:qa:1` and the commit it tested

#### Scenario: Only a forged one

- **WHEN** the only comment with a QA marker is a stranger's
- **THEN** the wrap-up reads the pull request as holding no QA comment

## MODIFIED Requirements

### Requirement: The hidden marker of a QA comment

The QA comment SHALL carry a hidden, versioned marker `autonomous:qa v1` that names the attempt and the digest of the record it was written from. The marker SHALL tell a QA comment from any other comment of the pull request only when it counts, as the review bots define it.

#### Scenario: Marker of an attempt

- **WHEN** the QA comment of attempt `linear:DOT-187:qa:1` is published
- **THEN** it carries a hidden `autonomous:qa v1` marker naming that attempt and the record's digest

#### Scenario: Marker copied by a stranger

- **WHEN** a stranger's comment carries a copied marker of `linear:DOT-187:qa:1`, and QA comment mode runs for that attempt
- **THEN** the mode does not take it as the attempt's comment, and publishes the QA comment
