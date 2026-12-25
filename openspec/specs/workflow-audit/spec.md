# workflow-audit Specification

## Purpose
Defines the Workflow audit in CI, the check that fails a change when a CI workflow could be abused: which zizmor it runs, its blocking policy, its daily report to the Security tab, the action pinning and same-repository references it enforces, and how its Accepted findings are recorded. Its pre-commit run is defined in `change-gates`; how zizmor is pinned and installed is defined in `security-tooling`.

## Requirements

### Requirement: The audit uses the pinned zizmor with its defaults

The Workflow audit SHALL run zizmor at the version `mise.toml` pins, with zizmor's default persona and default audit settings. The repository SHALL keep `.github/zizmor.yml` with a header comment and an empty `rules` map, and SHALL NOT change a default there unless a change records why. Each finding SHALL name the audit, file, line and severity.

#### Scenario: Unpinned action

- **WHEN** a workflow uses `actions/checkout@v4` or any other action by tag or branch
- **THEN** the Workflow audit reports an `unpinned-uses` finding with its file and line

#### Scenario: Config file kept with defaults

- **WHEN** a developer opens `.github/zizmor.yml`
- **THEN** its header comment says that zizmor reads the file, that it is kept at zizmor's defaults on purpose, and that an Accepted finding is never recorded there
- **AND** the rest of the file is `rules: {}`
- **AND** zizmor reports the same findings as it would with no config file

#### Scenario: Pinned version

- **WHEN** a different zizmor is on the developer's PATH
- **THEN** the Workflow audit still runs the version `mise.toml` pins

### Requirement: Any audit finding blocks

Where the Workflow audit gates a change, in the pre-commit hook and in the `main` job of `ci.yml`, it SHALL fail on every finding the default persona reports that is not an Accepted finding, whatever its severity or confidence, including `low` findings (labelled `help` in zizmor's text output) and `informational` ones.

#### Scenario: Low-severity finding

- **WHEN** the only finding is of `low` severity, such as a `./` same-repository reference
- **THEN** the Workflow audit exits non-zero

#### Scenario: Informational finding

- **WHEN** the only finding is `informational`, such as a low-confidence template injection from a step output
- **THEN** the Workflow audit exits non-zero

#### Scenario: zizmor bump that adds an audit

- **WHEN** a pull request bumps zizmor and the new version reports a finding in the current workflows
- **THEN** the `main` check of that pull request fails
- **AND** the finding is fixed, or recorded as an Accepted finding, in that same pull request

### Requirement: CI audits the repository online

The `main` job of `ci.yml` SHALL run the Workflow audit over the whole repository on every pull request and every push to `main`, with the job's GitHub token so the online audits run as well, and SHALL fail on a finding. It SHALL run even when the Workflow lint step before it failed. It SHALL report each finding as an annotation of the run and SHALL NOT upload SARIF.

#### Scenario: Version comment that does not match the pin

- **WHEN** a workflow pins an action by SHA with a `# vX.Y.Z` comment naming a tag that points to another commit
- **THEN** the `main` check fails with a `ref-version-mismatch` finding

#### Scenario: Finding in a pull request

- **WHEN** a pull request introduces a Workflow audit finding
- **THEN** the finding appears as an annotation on the pull request

#### Scenario: Pull request that changes no workflow

- **WHEN** a pull request changes no workflow file
- **THEN** the `main` job still audits the whole repository, so a newly reported advisory on a pinned action fails it

#### Scenario: Composite action

- **WHEN** a pull request changes `.github/actions/osv-scan/action.yml` so that it has a finding
- **THEN** the `main` check fails with that finding

#### Scenario: Workflow lint failed first

- **WHEN** the Workflow lint step of the `main` job fails
- **THEN** the Workflow audit step still runs and reports its own findings

### Requirement: A daily run reports findings to the Security tab

A daily run of the Workflow audit reports its findings to the Security tab and fails nothing. `.github/workflows/workflow-audit.yml` ("Workflow audit report") SHALL run the Workflow audit online over the whole repository once a day and on manual dispatch, and SHALL upload its findings as SARIF to code scanning. A finding SHALL NOT fail the run; a failure of zizmor itself or of the upload SHALL. Its one job SHALL hold only `contents: read` and `security-events: write`.

#### Scenario: Scheduled run with a finding

- **WHEN** the daily run finds a Workflow audit finding, such as a new advisory on a pinned action
- **THEN** the run succeeds
- **AND** the finding shows as an alert in the Security tab

#### Scenario: zizmor fails

- **WHEN** zizmor cannot run, for example because its install from `mise.lock` fails
- **THEN** the run fails

#### Scenario: Manual dispatch

- **WHEN** a maintainer starts the workflow by hand
- **THEN** it runs the same audit and upload as the daily run

#### Scenario: Pull request

- **WHEN** a pull request is opened or updated
- **THEN** this workflow does not run, and the `main` check gates the pull request

### Requirement: The Security tab is a view only

For the Workflow audit, the Security tab SHALL be a view only. An Accepted finding SHALL be recorded in the repository, at its line or in `.github/actionlint.yaml`, never by dismissing an alert. Dismissing a Workflow audit alert SHALL accept nothing: the finding still fails the `main` check and the hook.

#### Scenario: Dismissed alert

- **WHEN** a maintainer dismisses a Workflow audit alert in the Security tab without recording an Accepted finding in the repository
- **THEN** the next run of the `main` check still fails on that finding

### Requirement: All GitHub Actions SHALL be pinned to commit SHA

Every `uses:` reference to an action in the repository's workflows and composite actions SHALL use a 40-character commit SHA as its ref, followed by a `# vX.Y.Z` comment with the version of that commit. The rule applies equally to third-party actions and to GitHub's own `actions/*`. The Workflow audit SHALL enforce it. A same-repository reference uses the `$/` self-repository syntax and carries no SHA.

#### Scenario: Pinned third-party action

- **WHEN** a workflow contains `uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6 # v2.2.0`
- **THEN** the reference is valid and the comment gives its readable version

#### Scenario: Pinned official GitHub action

- **WHEN** a workflow contains `uses: actions/checkout@<40-char-sha> # v7.0.1`
- **THEN** the reference is valid; there is no carve-out for `actions/*`

#### Scenario: Mutable tag on any action is rejected

- **WHEN** a workflow or composite action contains `uses: actions/checkout@v4` or another action by tag or branch
- **THEN** the Workflow audit fails on it, in the pre-commit hook for a staged workflow and in the `main` check

#### Scenario: Version comment that does not match the SHA

- **WHEN** an action is pinned by SHA but its `# vX.Y.Z` comment names a tag that points to a different commit
- **THEN** the online Workflow audit fails on it in the `main` check
- **AND** the daily run shows it in the Security tab

#### Scenario: Missing version comment

- **WHEN** an action is pinned by SHA with no `# vX.Y.Z` comment
- **THEN** the reference is non-compliant, but only review catches it: zizmor's default persona does not report a missing comment

#### Scenario: Same-repository reference

- **WHEN** a workflow step uses `$/.github/actions/osv-scan`
- **THEN** the reference is valid without a SHA, because it resolves to the caller's own commit

### Requirement: Checkouts keep no git credential unless the job pushes

Every `actions/checkout` step SHALL set `persist-credentials: false`, except in a job that runs `git push` with that credential. Such a job SHALL set `persist-credentials: true` explicitly.

#### Scenario: Job that only reads

- **WHEN** a job checks out the repository and never pushes, as every job in this repository does today
- **THEN** its checkout sets `persist-credentials: false`

#### Scenario: Job that pushes

- **WHEN** a job is added that checks out the repository to push a commit with the checkout's credential
- **THEN** its checkout sets `persist-credentials: true`

### Requirement: Step outputs reach run scripts through the environment

A `run:` script SHALL NOT expand a step output, a workflow input or an event payload field with `${{ }}`. It SHALL read the value from an `env` entry instead.

#### Scenario: Pull request base commit

- **WHEN** the `main` job's CVE scan scope step uses the pull request's base commit in its script
- **THEN** the script reads it from the `BASE_SHA` environment variable

### Requirement: Same-repository references use the self-repository syntax

A `uses:` reference to an action or reusable workflow in this repository SHALL use the `$/` self-repository syntax, not a `./` workspace-relative path.

#### Scenario: CVE gate step

- **WHEN** `ci.yml` or `cve-scan.yml` runs the CVE gate
- **THEN** its step uses `$/.github/actions/osv-scan`
- **AND** carries no `# zizmor: ignore` comment

### Requirement: Workflow audit Accepted findings are recorded at their line

A Workflow audit finding SHALL stay in place only as an Accepted finding, recorded on the finding's line as `# zizmor: ignore[<audit>] <reason>`. An audit SHALL NOT be disabled for the whole repository, and a finding SHALL NOT be ignored by a file-and-line entry in a config file.

#### Scenario: Accepted finding

- **WHEN** a line carries `# zizmor: ignore[<audit>] <reason>`
- **THEN** the Workflow audit skips that finding on that line
- **AND** the same problem on any other line still fails it

### Requirement: The Workflow audit is documented

`README.md` SHALL describe the Workflow audit under "Working on this repository": the command that runs it by hand, that the hook runs it offline while CI also runs the online audits, that a daily run shows its findings in the Security tab, and how to record an Accepted finding.

#### Scenario: Developer reads README

- **WHEN** a developer looks up how to run the Workflow audit locally
- **THEN** README gives a command that runs as written
- **AND** explains that a finding is fixed, or recorded at its line with a reason, and that dismissing an alert in the Security tab accepts nothing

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
