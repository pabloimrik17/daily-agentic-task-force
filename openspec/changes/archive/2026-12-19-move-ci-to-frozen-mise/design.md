# Design

## Context

See proposal.md for the motivation. State read on 2026-12-12; nothing has changed yet:

- Four `jdx/mise-action` steps install mise, each at `d5574b52816a478f9d4e6529a3f6ff17a8a36785 # v5.2.8` with `version: 2026.11.8` and `cache: false`: `ci.yml` (`main` job), `pullfrog.yml`, `workflow-audit.yml` (`report` job) and `.github/actions/osv-scan/action.yml`. The task names three of them; `workflow-audit.yml` arrived after the task was written (PR #175).
- `mise.toml` sets `min_version = "2026.10.0"`. `mise.lock` is `lockfile_version = 3`, with five tools on `linux-x64`, `macos-arm64` and `macos-x64`. `README.md:81` and the `security-tooling` spec state the 2026.10.0 floor. No test or script holds any of these pins (repository sweep for `2026.11.8`, `v5.2.8`, `d5574b52`, `2026.10.0` and `lockfile_version`).
- The host freeze is still `mise|2026.12.5` (dotfiles `.chezmoitemplates/brew-versions` on `main`), and both Macs run it (beads:agentic-task-3x6d.23, closed). mise 2026.12.7 is out but is not frozen.
- dotfiles made the same move in pabloimrik17/dotfiles#314, with the reasoning in its archived change `brew-update-2026-12-runtimes` (decisions 4–6). This change follows it.
- Renovate's `github-actions` manager reads the action's `version` input as the dependency `jdx/mise` (dep type `uses-with`). Open PR #136 moves all four steps to 2026.11.16 and lists 2026.12.7 as pending. dotfiles assumed Renovate does not see this input; in this repository it does.
- Trial with mise 2026.12.5 on a copy of `mise.toml` and `mise.lock`: `mise lock --check` passes on the format 3 lock. `mise lock --upgrade` rewrites only the line `lockfile_version = 3` → `5`; every URL and checksum stays byte for byte. `mise lock --check` passes on the result.
- Lock formats by reader: 2026.10.x reads up to 3, 2026.11.1–11.14 up to 4, 2026.11.15 and later up to 5. `mise lock --check` exists from 2026.11.10. jdx/mise-action `v5.6.0` is commit `138657d3802327733c2c415677eb495ff96a46ca` (verified through the GitHub API).

## Goals / Non-Goals

**Goals:**

- CI reads `mise.lock` with the same mise the hosts run, and moves only with the host freeze.
- A pin in `mise.toml` without a complete lock entry fails the required `main` check.
- `mise.lock` leaves format 3 before mise starts warning about it.

**Non-Goals:**

- Following mise past the freeze (2026.12.7). That belongs to the next brew cycle.
- The same move in monolab, agentic-task, knowledge and agent-plugins (beads:agentic-task-wkzv, -5u5t, -e8mj, -u7v4).
- The action's `min_version` input (v5.5.0).
- A test that holds the four `version` inputs equal. dotfiles has one because it can compare the inputs with its `BREW_VERSIONS` row; this repository has no such row.

## Decisions

1. **One mise version, 2026.12.5, in all four steps, and mise-action v5.6.0 by SHA** (`138657d3802327733c2c415677eb495ff96a46ca # v5.6.0`). From v5.4.0 the action runs the mise it verified by absolute path. Omit `install_args` and keep `cache: false`. Cache only downloads by OS, architecture and lock hash. Hooks check the full lock before installation because an installed tool can hide a missing checksum. Resolve Gitleaks with `mise which` to avoid a fallback to `PATH`. The Pullfrog step keeps its "not part of the generated file" comment. *Alternative:* move only the three files the task names. Rejected: `workflow-audit.yml` would keep installing 2026.11.8, which cannot read format 5 (decision 4).
2. **Renovate stops moving the CI mise version.** A `packageRules` entry with `matchManagers: ["github-actions"]`, `matchDepNames: ["jdx/mise"]` and `enabled: false`, whose `description` points to the host freeze. Renovate keeps updating the `jdx/mise-action` digest and the tools in `mise.toml`. PR #136 is closed as superseded: Renovate closes it once the rule lands, or the maintainer closes it. This happens after merge, since Renovate reads the rule from `main`. *Alternative:* leave Renovate on. Rejected: it would run CI ahead of the hosts and undo the freeze one PR at a time. (Agent's decision; not in the task text.)
3. **`mise lock --check` runs once in CI, in the `main` job of `ci.yml`,** as a step right after "Install mise and the pinned tools". It is offline, and it is the only CI step that fails on a missing macOS entry: the `--locked` install only looks at linux-x64. The hooks run the same check on the contributor's machine (decision 1). `main` is the required check and runs on every pull request and every push to `main`, so a second copy in another workflow adds nothing. *Alternative:* one copy per workflow. Rejected: those workflows are not required checks.
4. **`mise.lock` goes to format 5 with `mise lock --upgrade`, and `min_version` to 2026.11.15**, the first release that reads format 5. That is the format floor, not the freeze version, so it does not move each cycle. The CI pins move in the same pull request, before the upgrade, because CI on 2026.11.8 refuses format 5. *Alternative:* keep format 3. Rejected: it starts warning around 2027-05-03, and the hosts already read format 5.
5. **Docs.** `README.md:81` states 2026.11.15. In the README, the paragraph on CI installs is rewritten around `mise lock --check`, a new paragraph describes the hook checks (lock check, locked install, Gitleaks through `mise which`) and the download cache, the by-hand Secret scan command now runs the same steps as the hook, and the hook list under "Commits and pushes" gains the lock check and install. In `AGENTS.md`, the hook paragraph and the CI paragraph each gain a sentence on `mise lock --check`. `GLOSSARY.md` needs no new term.

## Assumptions

Made without a human (AFK) and open to review:

- The freeze is still 2026.12.5, read from dotfiles `main` on 2026-12-12. If the freeze moves before this is implemented, the implementer uses the new version in all four steps and never a version past the freeze.
- Disabling `jdx/mise` in Renovate is in scope. The task's goal is CI on the frozen version, and an open Renovate PR already works against that goal.
- `workflow-audit.yml` is in scope although the task names three files, since the task asks for "every mise-action version input".
- The `matchManagers`/`matchDepNames` pair matches what PR #136 reports (dependency `jdx/mise`, type `uses-with`). The Renovate validator in pre-commit, and the closing of #136, confirm it.
- Implementation deviation (agent's decision, AFK): task 3.2 and the post-merge clause of 3.1 moved to the workflow follow-up. Renovate reads `packageRules` from the base branch, so the rule acts only after merge, and closing #136 by hand is an outside write this stage must not make (it also makes Renovate ignore that version). The Pullfrog and Workflow audit report workflows run the new pin only after merge.
- The rule's manager/dependency pair was checked against the Dependency Dashboard (issue #11) on 2026-12-12: `jdx/mise` is listed under the `github-actions` manager in all four files, so the pair matches.
- Alignment at verification (agent's decision, AFK): the artifacts were brought up to the hook, cache and `tool_config` work of commit 74e8a44, which goes beyond the task's three steps. That work was done and committed, and artifacts that leave it out would misstate what the pull request changes.
- Verification deviation (agent's decision, AFK): the `cve-gate` spec says `main` "installs no scanner" on a source-only pull request. Since `ci.yml` dropped `install_args`, `main` installs every tool of `mise.toml`, osv-scanner included, on every run. The change modifies that scenario to say only that `main` runs no CVE scan. The scan itself is still skipped.
- Correction at verification (agent's decision, AFK): the scenario "Pin bumped without a lock update" said the `main` check fails at the lock check. The install step runs first and `mise install --locked` already fails on a pin without a lock entry ("gitleaks@8.30.0 is not in the lockfile"), so the lock check never runs. The scenario now says the check fails at the locked install, before the lock check. The lock check still catches a missing platform entry, which the install does not look at.

## Risks / Trade-offs

- [A contributor runs a mise older than 2026.11.15] → mise stops at `min_version` and names the version. The README states it. Both maintainer Macs run 2026.12.5.
- [A stale `mise.lock` blocks a hook] → `mise.toml` sets `tool_config.locked = true`, so a hook's `mise install` fails on a stale or incomplete lock instead of rewriting it, and `mise lock --check` runs first. The upgraded lock is complete (`mise lock --check` passes). A contributor who bumps a pin must refresh the lock before committing.
- [The Renovate rule matches nothing] → #136 stays open and Renovate keeps proposing bumps. The implementer checks the rule with the validator, and the dependency dashboard was checked before merge and is rechecked after, when it should show `jdx/mise` as disabled.
- [The four `version` inputs drift apart in a later hand edit] → no test holds them equal (non-goal). The spec scenario "One mise version across CI" is checked by a sweep in tasks.md and in review.
- [This pull request triggers the CVE gate scan] → expected, since it changes `ci.yml`, `mise.toml` and `mise.lock`. The scan installs osv-scanner from the format 5 lock, which also exercises the new pins.

## Migration Plan

One pull request: the pins and the action SHA, the download cache, the Renovate rule, the lock check in CI and in both hooks (with `mise install` and Gitleaks through `mise which`), `tool_config.locked`, then the lock upgrade with `min_version`, and the docs. It merges once `main` is green. Rollback: revert the pull request. mise 2026.12.5 reads format 3 too, so the hosts keep working on the reverted lock.
