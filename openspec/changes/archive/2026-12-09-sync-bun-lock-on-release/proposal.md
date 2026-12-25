# Proposal

## Why

Release-please bumps a plugin's version in its plugin manifest, its package manifest and its marketplace entry, but not in that plugin's workspace entry in `bun.lock`. After every release, main's lockfile lists the old version. The next `bun install`, such as worktrunk's post-start install in a new worktree, rewrites that line and leaves `bun.lock` dirty, and an agent may commit it with unrelated work. CI does not notice: measured on 2026-12-08 with Bun 1.4.5, `bun install --frozen-lockfile` exits 0 on a clone of main whose `plugins/autonomous` entry still says 3.1.0 while its package manifest says 3.1.1. The drift was fixed by hand in 0aa38ed (PR #42) and in several later `chore: lock` commits, and it is back on main after the 3.1.1 release. Task: beads:agentic-task-jisf.

## What Changes

- **The release PR brings `bun.lock` up to date.** A new job in `.github/workflows/release-please.yml` runs after release-please has created or updated the release PR. It checks out the PR branch, regenerates the lockfile with Bun without installing packages or running scripts, and commits and pushes `bun.lock` alone when it changed. This follows the `prettify-pr` job of `pabloimrik17/monolab`.
- **Marketplace validation checks the lockfile too.** `bun run lint:marketplace` (`scripts/validate-marketplace.ts`) treats each plugin's workspace entry in `bun.lock` as a fourth version anchor. It fails, naming the plugin and the values, when that entry is missing or its version differs from the others. CI already runs this check on every pull request and every push to main. It is the gate that `--frozen-lockfile` does not provide.
- **The current drift on main is fixed before the stricter check lands.** Main fixed it first, in 156d400, and this branch merges main rather than regenerating `bun.lock` itself (design.md, "Implementation deviations" 1).
- **AGENTS.md** describes the version-sync invariant with the lockfile as its fourth file, written by the release workflow and not by release-please.

**Non-goals:**

- An `extra-files` entry for `bun.lock`. Release-please's JSON updater cannot read the file (see design.md D2).
- A fix or bug report for Bun's `--frozen-lockfile` behaviour.
- Any plugin change. No plugin is released.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `plugin-marketplace`:
    - "Plugin version agreement" adds the plugin's workspace entry in the lockfile to the places that must agree.
    - "Automated version publication" requires the release to update the lockfile workspace entry together with the three manifests.
    - New requirement "Lockfile validation failures": the check fails when the lockfile is absent, unparseable, or has no workspace entry for a listed plugin. It is added beside "Marketplace validation failures" rather than merged into it, whose text is already at the length limit.

## Impact

- Changed files: `.github/workflows/release-please.yml`, `scripts/validate-marketplace.ts`, `scripts/validate-marketplace.test.ts`, `AGENTS.md`, `README.md`.
- `bun.lock` is not changed by this branch: the drift fix landed on main first in 156d400 and the branch merged it (design.md, "Implementation deviations" 1).
- The release workflow gains a job with `contents: write` that pushes to the release PR branch. Its job permissions are narrowed per job.
- Each update of the release PR shows a failing `main` check on release-please's own commit until the sync commit lands, usually within a minute (design.md R2).
- No new dependency, no new action beyond `actions/checkout` and `oven-sh/setup-bun`, which the repository already pins.
- Commits are scoped `ci`, `fix`, `chore` and `docs`. No plugin scope, so release-please opens no release.
