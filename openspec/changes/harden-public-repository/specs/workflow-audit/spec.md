# Spec Delta

## ADDED Requirements

### Requirement: Every workflow declares a concurrency group

Every workflow under `.github/workflows/` SHALL declare a workflow-level `concurrency` group whose key starts with `${{ github.workflow }}` or with the workflow's own fixed prefix, so two workflows never share a group.

#### Scenario: New workflow

- **WHEN** a pull request adds a workflow with no `concurrency` key
- **THEN** the `main` check of that pull request fails

#### Scenario: Two workflows on the same pull request

- **WHEN** `ci.yml` and `fallow.yml` run for the same pull request
- **THEN** their runs are in different groups and neither cancels the other

### Requirement: Only pull request runs cancel in progress

A run SHALL cancel the run it supersedes only when both are pull request runs of the same workflow and pull request. No push to `main`, scheduled run, dispatched run or release run SHALL be cancelled while in progress. Outside release-please, such a run SHALL NOT be dropped while pending either. Release-please keeps one group per ref, where a newer run replaces a pending one, because each of its runs reads every commit since the last release.

#### Scenario: New commit on a pull request

- **WHEN** a commit is pushed to a pull request while the previous commit's `ci.yml` run is in progress
- **THEN** the previous run is cancelled and the new run reports the `main` check

#### Scenario: Two pushes to main in quick succession

- **WHEN** two commits reach `main` while the first commit's `ci.yml` run is in progress
- **THEN** both runs complete and each commit keeps its own `main` status

#### Scenario: Scheduled CVE scan during a push scan

- **WHEN** the daily run of `cve-scan.yml` starts while a push run of it is in progress
- **THEN** both runs complete

#### Scenario: Release run during a push

- **WHEN** a commit reaches `main` while a `release-please.yml` run is in progress
- **THEN** the run in progress completes, and the new commit's run starts after it

#### Scenario: Two Pullfrog dispatches

- **WHEN** Pullfrog dispatches a second run while its first is in progress
- **THEN** both runs complete

### Requirement: The main check enforces concurrency groups

The `main` job of `ci.yml` SHALL run zizmor's `concurrency-limits` audit, at the version `mise.toml` pins, over the whole repository on every pull request and every push to `main`, and SHALL fail when it reports a finding. This audit is outside zizmor's default persona; the other pedantic audits SHALL NOT fail the check.

#### Scenario: Workflow without a group

- **WHEN** a workflow has no `concurrency` key
- **THEN** the `main` check fails and names the workflow

#### Scenario: Another pedantic finding

- **WHEN** the only pedantic finding is `undocumented-permissions`
- **THEN** the concurrency step passes
