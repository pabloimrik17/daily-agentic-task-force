# plugin-marketplace Specification

## Purpose

Defines how this repository publishes Claude Code plugins to consumers: the manifest they install from, the guarantee that a plugin's advertised version is the version they actually receive, and the validation that prevents a broken or inconsistent marketplace from ever reaching the default branch.

## Requirements

### Requirement: Marketplace manifest

The repository SHALL expose a marketplace manifest at `.claude-plugin/marketplace.json` that Claude Code can add as a plugin source. It SHALL declare a stable marketplace identifier, an owner and the directory that holds plugins. Every plugin the repository publishes SHALL appear in it with a name, a source path, a version and a description.

The manifest SHALL NOT declare a version for the marketplace itself: no process updates it, and a stale value misinforms consumers.

#### Scenario: Consumer adds the marketplace

- **WHEN** a consumer adds this repository as a plugin marketplace in Claude Code
- **THEN** the marketplace resolves under its declared identifier and every plugin listed in the manifest is offered for installation

#### Scenario: Manifest omits a marketplace version

- **WHEN** the marketplace manifest is inspected
- **THEN** it carries no marketplace-level version field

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

### Requirement: Marketplace validation gate

The repository SHALL provide a validation check, run automatically on every proposed and integrated change, that verifies the marketplace is internally consistent before it can be published. The check SHALL fail in the cases "Marketplace validation failures" lists, resolving source paths as "Marketplace source paths" defines.

The check SHALL exit non-zero on any failure and report every problem it finds rather than stopping at the first.

#### Scenario: Multiple problems are present

- **WHEN** the marketplace has more than one inconsistency
- **THEN** validation reports all of them in a single run and exits non-zero

#### Scenario: Validation runs on every change

- **WHEN** a change is proposed or integrated into the default branch
- **THEN** marketplace validation runs and a failure blocks the change

### Requirement: Marketplace validation failures

The marketplace validation check SHALL fail when the marketplace manifest is absent, not parseable or declares a marketplace-level version; when a marketplace entry omits its description; when a listed plugin's source path does not resolve to a directory containing a plugin manifest; when a plugin manifest is not parseable, omits its name or version, or disagrees with the name it is listed under; or when a plugin directory exists under the plugin root but is unlisted.

#### Scenario: A listed plugin has no manifest

- **WHEN** the marketplace lists a plugin whose source path contains no plugin manifest
- **THEN** validation fails and identifies the unresolvable plugin

#### Scenario: A plugin exists but is unlisted

- **WHEN** a directory under the plugin root contains a plugin manifest but has no entry in the marketplace manifest
- **THEN** validation fails and identifies the unpublished plugin

#### Scenario: The marketplace declares its own version

- **WHEN** the marketplace manifest carries a marketplace-level version field
- **THEN** validation fails, because nothing updates that value and it would go stale

### Requirement: Marketplace source paths

Marketplace validation SHALL resolve source paths as Claude Code resolves them: a `./` path from the repository root, and a bare name under the manifest's declared plugin root.

#### Scenario: Path relative to the repository root

- **WHEN** a marketplace entry's source path starts with `./`
- **THEN** validation resolves it from the repository root

#### Scenario: Bare plugin name

- **WHEN** a marketplace entry's source path is a bare name
- **THEN** validation resolves it under the manifest's declared plugin root

### Requirement: Plugin name uniqueness across marketplaces

Claude Code namespaces a plugin's commands and skills by the plugin's bare name, not by the marketplace it came from. Plugins published here SHALL therefore be named so they do not collide with plugins the same user is likely to have enabled from a sibling marketplace.

#### Scenario: Staging plugin avoids a known collision

- **WHEN** the staging plugin published by this repository is named
- **THEN** its name differs from `experiments`, which a sibling marketplace already publishes, so both can be enabled at once without their command namespaces overlapping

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

### Requirement: Staging plugin lifecycle

The repository SHALL publish a staging plugin that holds skills and commands still being validated. Its contents are explicitly provisional: material that proves useful is promoted out of it into its own plugin or an existing one, and material that does not is removed. Consumers SHALL be able to tell from the plugin's description that its contents are unstable.

#### Scenario: Staging plugin is discoverable and marked provisional

- **WHEN** a consumer browses the marketplace
- **THEN** the staging plugin appears with a description identifying it as a holding area for unvalidated work

#### Scenario: Material is promoted out of staging

- **WHEN** a skill or command in the staging plugin has proven useful
- **THEN** it is moved into its own plugin or an existing one and removed from staging, and both plugins' versions reflect the change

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
