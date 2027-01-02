# Spec Delta

## Purpose

Defines how many Renovate PRs and branches this repository accepts at once, and when in the month routine updates open.

## ADDED Requirements

### Requirement: Routine updates have bounded PR and branch limits

`renovate.json` SHALL set `prConcurrentLimit` to `10`, `prHourlyLimit` to `2` and `branchConcurrentLimit` to a maximum of `20`, so that a branch without a PR does not use up one of the PR slots.

#### Scenario: Top-level limits are explicit

- **WHEN** the top-level config of `renovate.json` is inspected
- **THEN** `prConcurrentLimit` equals `10`
- **AND** `prHourlyLimit` equals `2`
- **AND** `branchConcurrentLimit` equals `20`

### Requirement: Security updates bypass the limits

`renovate.json` SHALL set `prHourlyLimit`, `prConcurrentLimit` and `branchConcurrentLimit` to `0` under `vulnerabilityAlerts`, so that the repository-wide limits do not hold back security PRs or branches.

#### Scenario: Security overrides

- **WHEN** `vulnerabilityAlerts` in `renovate.json` is inspected
- **THEN** `prHourlyLimit` equals `0`
- **AND** `prConcurrentLimit` equals `0`
- **AND** `branchConcurrentLimit` equals `0`

### Requirement: Routine updates have separate week-long windows

`renovate.json` SHALL schedule patch, minor and major updates in separate weeks of the month, in the `Europe/Madrid` time zone.

#### Scenario: Patch window

- **WHEN** the schedule of patch updates is inspected
- **THEN** it is `* * 1-7 * *`, days 1 to 7 of every month

#### Scenario: Minor window

- **WHEN** the schedule of minor updates is inspected
- **THEN** it is `* * 8-14 */2 *`, days 8 to 14 of every second month from January

#### Scenario: Major window

- **WHEN** the schedule of major updates is inspected
- **THEN** it is `* * 15-21 */3 *`, days 15 to 21 of every third month from January
