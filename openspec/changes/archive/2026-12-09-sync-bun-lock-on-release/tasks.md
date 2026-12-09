# Tasks

One pull request (beads:agentic-task-jisf). The proposal is its first commit, and these tasks land in the same pull request after it is approved. Stage files by path, one commit per group, conventional commits without a plugin scope, and body lines of 100 columns or fewer.

## 1. Fix the current drift

- [x] 1.1 Rebase the branch on `origin/main` (merged instead: see design, "Implementation deviations" 1), run `bun install --lockfile-only --ignore-scripts`, and commit `bun.lock` alone as `chore: sync bun.lock workspace versions` (design D4). Verify that every `workspaces["plugins/<name>"].version` in `bun.lock` equals `plugins/<name>/package.json`'s version, that a following `bun install` leaves `git status --short bun.lock` empty, and that `bun install --frozen-lockfile` exits 0.

## 2. Marketplace validation checks the lockfile

- [x] 2.1 In `scripts/validate-marketplace.test.ts`, add failing tests first, built on the suite's existing temp-repository fixtures. Cover a plugin whose `bun.lock` workspace version is earlier than its three manifests (one problem naming the plugin and `bun.lock=<old>`), a listed plugin with no workspace entry, a missing `bun.lock`, an unparseable `bun.lock`, and a valid `bun.lock` with trailing commas and agreeing versions (no problem). Also cover the case where every other check in the suite still reports all its problems in one run. Verify with `bunx vitest run scripts/validate-marketplace.test.ts` that the new tests fail for the right reason.
- [x] 2.2 Implement design D3 in `scripts/validate-marketplace.ts`. Read `bun.lock` once with TypeScript's `parseConfigFileTextToJson`, look each plugin up by its root-relative directory with `/` separators, add `bun.lock` as the fourth source in the version agreement, and report the cases of "Lockfile validation failures" as problems without stopping the run. Update the file's header comment to say four anchors and why `--frozen-lockfile` does not cover them. Verify that the tests of 2.1 pass, that `bun run lint:marketplace` prints "Marketplace is consistent." on the branch, that `bun run lint:eslint`, `bun run typecheck`, `bun run lint:knip` and `bun run lint:oxfmt` pass, and that `fallow audit` (the pre-commit run) reports no function over the internal complexity budget.
- [x] 2.3 Make the agreement documentation say four places. In `AGENTS.md`, update "The version-sync invariant": add `bun.lock`'s workspace entry as the fourth file, say that the release workflow's `sync-lockfile` job writes it and release-please does not, that a hand change of a version is followed by `bun install --lockfile-only`, and that `bun run lint:marketplace` checks all four. In `README.md`, update the "These three must always agree" passage and the release steps near "whose three versions disagree" the same way. Verify that `bun run lint:markdownlint` and `bun run lint:oxfmt` pass, and that `grep -n "three" AGENTS.md README.md` shows no remaining claim of three version anchors.

## 3. The release PR syncs the lockfile

- [x] 3.1 Change `.github/workflows/release-please.yml` as design D1 sketches. Set workflow-level `permissions: {}` and per-job permissions, add the concurrency group, give the release step `id: release` and expose `prs_created` and `head_branch` as job outputs, and add the `sync-lockfile` job, with action pins copied from `ci.yml` and every `${{ }}` value used in `run:` passed through `env:`. Add a comment above the job that says why it exists. Handle `persist-credentials` as design R4 says. Verify that every `uses:` is SHA-pinned with a `# vX.Y.Z` comment, and that `mise x -- zizmor --offline`, `mise x -- actionlint` and `bunx oxfmt --check --no-error-on-unmatched-pattern .github/workflows/release-please.yml` pass, and that the pre-commit hook passes on the commit.
- [x] 3.2 Rehearse the job's shell steps in a scratch clone outside the repository, with no hooks and no remote push. Check out main as it was before group 1 (or set a plugin's workspace version back by one patch), and run `bun install --lockfile-only --ignore-scripts` followed by the commit step with `git push` replaced by `echo`. Verify that exactly one commit is made, that it changes only `bun.lock`, and that running the steps again makes no commit and prints "bun.lock already agrees with the release".

## 4. Integration

- [x] 4.1 Run the full local gate on the branch: `bun install --frozen-lockfile`, `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run typecheck`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run test` and `bun run lint:marketplace`. Verify that each exits 0 and that the pull request's `main` and `audit` checks are green.

## Workflow follow-up

- After merge, on the first release PR that release-please creates or updates, confirm three things: the `sync-lockfile` job pushed a `chore: sync bun.lock with the release` commit, the `main` and `audit` checks ran on that commit and passed, and a plain `bun install` on main after the release PR merges leaves `bun.lock` unchanged. If the checks did not run, a human picks the fallback in design R1.
- Archive the change after review.
