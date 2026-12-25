## MODIFIED Requirements

### Requirement: Plugin version agreement

A plugin's version is recorded in more than one place: its own plugin manifest, its package manifest, its entry in the marketplace manifest, and its workspace entry in the repository's lockfile. These SHALL always agree. A disagreement means consumers are offered a version that differs from the one they receive, or that the next dependency install rewrites the lockfile, so it SHALL be treated as a defect that blocks the change.

#### Scenario: Versions agree

- **WHEN** every published plugin's version is identical in its plugin manifest, its package manifest, its marketplace entry, and its lockfile workspace entry
- **THEN** validation succeeds

#### Scenario: A version drifts out of sync

- **WHEN** a plugin's version in any one of those manifests differs from the others
- **THEN** validation fails, names the plugin, and reports the conflicting values

#### Scenario: The lockfile workspace entry is stale

- **WHEN** a plugin's three manifests agree on a version but its workspace entry in the lockfile records an earlier one
- **THEN** validation fails, names the plugin, and reports the lockfile's value beside the others

### Requirement: Automated version publication

Releasing a plugin SHALL be driven from the commit history rather than performed by hand. When a release is published, every manifest that records that plugin's version, and that plugin's workspace entry in the lockfile, SHALL be updated together in the same release, and the release SHALL be tagged per plugin so that plugins version independently of each other and of the repository.

The repository itself SHALL NOT carry a version or a changelog; only plugins are versioned.

#### Scenario: A plugin is released

- **WHEN** changes that warrant a release have landed for a plugin
- **THEN** a release is prepared that bumps that plugin's version in its plugin manifest, its package manifest, its marketplace entry and its lockfile workspace entry, and records the change in that plugin's changelog

#### Scenario: One plugin's release leaves others untouched

- **WHEN** a release is published for one plugin
- **THEN** no other plugin's version, changelog, or tag is modified

#### Scenario: Repository carries no version

- **WHEN** the repository root is inspected for a version or changelog
- **THEN** neither exists, because versioning is per plugin

#### Scenario: The release pull request is updated

- **WHEN** the release pull request is created or updated with new version bumps
- **THEN** its branch receives a commit that changes only the lockfile, bringing the bumped plugins' workspace entries to the new versions, and no such commit is made when the lockfile already agrees

#### Scenario: An install after a release leaves the lockfile unchanged

- **WHEN** a release pull request has been merged and a contributor runs a plain dependency install on the default branch
- **THEN** the lockfile is not rewritten

## ADDED Requirements

### Requirement: Lockfile validation failures

Besides the cases "Marketplace validation failures" lists, the marketplace validation check SHALL fail when the repository's lockfile is absent or cannot be parsed, or has no workspace entry for a listed plugin. The lockfile's trailing commas SHALL NOT count as a parse failure.

#### Scenario: The lockfile has no entry for a listed plugin

- **WHEN** a listed plugin's directory has no workspace entry in the lockfile
- **THEN** validation fails and identifies the plugin

#### Scenario: The lockfile cannot be read

- **WHEN** the lockfile is absent or is not valid JSON even with trailing commas allowed
- **THEN** validation fails and names the lockfile

#### Scenario: The lockfile uses trailing commas

- **WHEN** the lockfile is written in Bun's text format, with trailing commas after the last member of objects and arrays
- **THEN** validation reads it without reporting a problem
