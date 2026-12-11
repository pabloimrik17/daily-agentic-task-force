# Proposal

## Why

daily-agentic-task-force is public and the pilot of the public-repo GitHub hardening (theme F of epic agentic-task-6c2p). Four gaps remain: there is no `LICENSE` although `package.json` declares MIT, CodeQL does not run, GitHub accepts an action referenced by a mutable tag, and six of the seven workflows have no `concurrency` group, so a superseded pull request run keeps running.

The epic's approval ruleset, its no-bypass ruleset for the required checks and its plan to stop GitHub Actions from creating pull requests do not fit a single-maintainer repository whose ready-to-merge stage merges only a `CLEAN` pull request and whose releases come from release-please. The grill of 2026-12-10 kept the rulesets and that setting as they are.

## What Changes

- Add an MIT `LICENSE` at the repository root, held by the marketplace owner.
- Give every workflow under `.github/workflows/` that lacks one a `concurrency` group whose key starts with the workflow name. Pull request runs of `ci`, `fallow` and `renovate-config-validator` cancel the run they supersede. Pushes to `main`, scheduled runs, dispatched runs and Pullfrog runs are keyed per commit or per run, so none is cancelled or dropped.
- Add a step to the `main` job of `ci.yml` that fails when zizmor's `concurrency-limits` audit reports a workflow without a `concurrency` group.
- Turn on CodeQL default setup for JavaScript/TypeScript and Actions. It reports to the Security tab only and is not a required check.
- Turn on `sha_pinning_required` in the repository's Actions settings, so GitHub itself refuses an action that is not pinned to a full commit SHA.
- Keep the rulesets "Protected branches" and "Branch integrity", the read-only default workflow token and "Allow GitHub Actions to create and approve pull requests" as they are, and read them back.
- Record the before and after state of every changed setting, read through `gh api`, in a comment on the pull request.
- README and `AGENTS.md` describe the licence, CodeQL, the SHA-pinning setting, the rulesets and the concurrency check.

## Capabilities

### New Capabilities

- `repository-settings`: the licence and the live GitHub settings of the public repository: code scanning, Actions settings, the default workflow token, the rulesets on `main`, how a change to a setting is recorded, and their documentation.

### Modified Capabilities

- `workflow-audit`: adds that every workflow declares a `concurrency` group, that only pull request runs cancel in progress, and that the `main` check enforces the first through zizmor's `concurrency-limits` audit. No existing requirement changes.

## Impact

- New file: `LICENSE`.
- Changed files: `.github/workflows/ci.yml`, `cve-scan.yml`, `fallow.yml`, `pullfrog.yml`, `renovate-config-validator.yml`, `workflow-audit.yml`, `README.md`, `AGENTS.md`.
- Live settings changed through the GitHub API: `sha_pinning_required` and CodeQL default setup. Both are reversible with one API call each.
- No plugin changes, so no plugin version or release changes. No new action and no new dependency.
- Siblings agentic-task-6c2p.46 (monolab) and agentic-task-6c2p.47 (dotfiles) inherit these decisions.
- Task: agentic-task-6c2p.45.
