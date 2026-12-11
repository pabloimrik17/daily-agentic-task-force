# repository-settings Specification

## Purpose

Defines the licence and the live GitHub settings of this public repository: code scanning, the Actions settings, the default workflow token, the rulesets that protect `main`, and how a change to any of them is recorded.

## Requirements

### Requirement: The repository carries an MIT licence

The repository root SHALL hold a `LICENSE` file with the MIT licence text. Its copyright line SHALL name the year of the repository's first commit and, as holder, the `owner.name` of `.claude-plugin/marketplace.json`. The licence SHALL agree with the `license` field of the root `package.json`.

#### Scenario: GitHub detects the licence

- **WHEN** a visitor opens the repository on GitHub
- **THEN** GitHub shows the licence as MIT

#### Scenario: Holder matches the marketplace owner

- **WHEN** `LICENSE` and `.claude-plugin/marketplace.json` are compared
- **THEN** the copyright holder is the marketplace's `owner.name`

### Requirement: CodeQL default setup reports to the Security tab

Code scanning SHALL run CodeQL default setup for JavaScript/TypeScript and for Actions. CodeQL SHALL report its alerts to the Security tab only: no ruleset SHALL require a CodeQL check, and a CodeQL alert SHALL NOT block a merge.

#### Scenario: Default setup read back

- **WHEN** `gh api repos/<owner>/<repo>/code-scanning/default-setup` is read
- **THEN** it reports `state: configured` with `javascript-typescript` and `actions` among its languages

#### Scenario: Pull request with a CodeQL alert

- **WHEN** CodeQL reports an alert on a pull request whose required checks pass
- **THEN** the alert shows in the Security tab and the pull request can still merge

### Requirement: GitHub refuses actions not pinned to a commit SHA

The repository's Actions settings SHALL set `sha_pinning_required: true`, so GitHub fails a workflow that references an action by a tag or a branch, whatever the Workflow audit reports.

#### Scenario: Setting read back

- **WHEN** `gh api repos/<owner>/<repo>/actions/permissions` is read
- **THEN** it reports `sha_pinning_required: true`

#### Scenario: Workflow with a mutable tag

- **WHEN** a workflow on a branch references `actions/checkout@v4` and runs
- **THEN** GitHub fails the run before the job starts

### Requirement: The workflow token stays read-only and Actions may open pull requests

The default workflow token SHALL be read-only, and "Allow GitHub Actions to create and approve pull requests" SHALL stay on, because release-please opens its release pull requests with the workflow token.

#### Scenario: Workflow permissions read back

- **WHEN** `gh api repos/<owner>/<repo>/actions/permissions/workflow` is read
- **THEN** it reports `default_workflow_permissions: read` and `can_approve_pull_request_reviews: true`

### Requirement: Ruleset "Protected branches" requires a pull request without approval

The ruleset "Protected branches" SHALL apply to `main` and require a pull request with 0 approvals, no code-owner review and every review thread resolved, and the status checks `main` and `audit`. The repository admin role SHALL be able to bypass it. A single maintainer opens every pull request and cannot approve their own.

#### Scenario: Ruleset read back

- **WHEN** the ruleset "Protected branches" is read through `gh api`
- **THEN** its pull request rule has `required_approving_review_count: 0`, `require_code_owner_review: false` and `required_review_thread_resolution: true`
- **AND** its required status checks are exactly `main` and `audit`
- **AND** its only bypass actor is the admin repository role

#### Scenario: Owner pull request with green checks

- **WHEN** the owner's pull request has passing `main` and `audit` checks and no unresolved thread
- **THEN** GitHub reports its merge state as `CLEAN` without any approval

### Requirement: Ruleset "Branch integrity" protects main for everyone

The ruleset "Branch integrity" SHALL apply to `main`, forbid its deletion and any force-push, and have no bypass actor.

#### Scenario: Ruleset read back

- **WHEN** the ruleset "Branch integrity" is read through `gh api`
- **THEN** its rules are exactly `deletion` and `non_fast_forward`, and its bypass actors are empty

#### Scenario: Force-push by the owner

- **WHEN** the owner force-pushes to `main`
- **THEN** GitHub rejects the push

### Requirement: A change to a live setting is recorded in its pull request

A change that alters a setting of this section through the GitHub API SHALL record, in its pull request's body or a comment, the state of that setting read through `gh api` before and after the change.

#### Scenario: Setting turned on

- **WHEN** an agent turns on `sha_pinning_required` for a change
- **THEN** that change's pull request shows the `actions/permissions` response from before and from after

### Requirement: The repository settings are documented

`README.md` SHALL describe, under "Working on this repository", the licence, CodeQL reporting to the Security tab without blocking, GitHub refusing actions not pinned to a commit SHA, and the two rulesets on `main`.

#### Scenario: Contributor reads README

- **WHEN** a contributor looks up why a CodeQL alert did not block their pull request
- **THEN** README says CodeQL only reports to the Security tab and is not a required check
