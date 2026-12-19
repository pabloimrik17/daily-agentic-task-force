# Proposal

## Why

The 2026-12 brew cycle (beads:agentic-task-3x6d.22 and .23, closed 2026-12-09) froze mise at 2026.12.5 on both contributor Macs and moved dotfiles' CI to the same version. This repository's CI still installs mise 2026.11.8 through `jdx/mise-action` v5.2.8, and `mise.lock` is lockfile format 3. mise 2026.11.x reads at most format 4, and format 3 starts warning around 2027-05-03. So CI and the hooks read the lock with different mise releases, and the lock sits on a format due to be deprecated. Task: beads:agentic-task-qaz8, an optional adoption (epic rule R3.2) agreed in the dotfiles grill.

## What Changes

- Git hooks verify the lock and run the Gitleaks binary selected by mise. CI installs all tools and caches only downloads.

- Every `jdx/mise-action` step installs mise 2026.12.5, the frozen host version, and the action moves to v5.6.0 (pinned by SHA). From v5.4.0 the action runs the mise binary it verified. Four steps: `ci.yml`, `pullfrog.yml`, `workflow-audit.yml` and `.github/actions/osv-scan/action.yml`.
- Renovate no longer moves the CI mise version. A `renovate.json` rule disables the `jdx/mise` dependency it reads from the action's `version` input, so CI moves only with the host freeze. Open Renovate PR #136 (2026.11.8 → 2026.11.16) is superseded.
- The `main` job of `ci.yml` runs `mise lock --check` after the install. The check is offline. It fails when a pin in `mise.toml` has no matching `mise.lock` entry on any lock platform.
- **BREAKING** for contributors: `mise.lock` moves to format 5 (`mise lock --upgrade`), and `mise.toml` requires mise 2026.11.15 or newer, the first release that reads format 5. An older mise stops at `min_version` and can no longer run the hooks. The README states the new minimum.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cve-gate`: the source-only scenario of the pull request scan no longer says `main` installs no scanner, since it installs every pinned tool.
- `security-tooling`: the minimum mise version follows the lock format (2026.11.15 for format 5). Every CI step runs one mise version, the hosts' frozen one, which Renovate does not move. The `main` job checks `mise.lock` against `mise.toml`.

## Impact

- Files: `.github/workflows/ci.yml`, `.github/workflows/pullfrog.yml`, `.github/workflows/workflow-audit.yml`, `.github/actions/osv-scan/action.yml`, `.husky/pre-commit`, `.husky/pre-push`, `renovate.json`, `mise.toml`, `mise.lock`, `README.md`, `AGENTS.md`.
- Contributors need mise 2026.11.15 or newer to commit and push. Both maintainer Macs run 2026.12.5.
- The pull request changes `ci.yml`, `mise.toml` and `mise.lock`, so the CVE gate scans on it. This is expected.
- No plugin changes, so no release.
