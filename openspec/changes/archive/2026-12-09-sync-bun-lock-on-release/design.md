# Design

## Context

See `proposal.md` (Why) for the motivation and `specs/plugin-marketplace/spec.md` for the requirements.

- `release-please-config.json` lists three `extra-files` per plugin: `.claude-plugin/plugin.json`, `package.json` and the plugin's entry in `/.claude-plugin/marketplace.json`, each of `type: "json"`. Nothing touches `bun.lock`, whose `workspaces` object holds one entry per plugin, keyed by its directory (`"plugins/autonomous": { "name": …, "version": "3.1.0", }`).
- `.github/workflows/release-please.yml` has one job and one step: `googleapis/release-please-action` v5.0.0, pinned by SHA, with no `id`, so its outputs are unused. Its permissions (`contents`, `issues`, `pull-requests`: write) are set at workflow level.
- CI (`ci.yml`, job `main`) runs `bun install --frozen-lockfile` and later `bun run lint:marketplace`, on every pull request and every push to main. The "Protected branches" ruleset on main requires the checks `main` (CI) and `audit` (Fallow), both of which run on `pull_request`.
- `scripts/validate-marketplace.ts` checks three version anchors per plugin and reports every problem in one run. It runs under Bun from `package.json` and under Node in its vitest suite (`scripts/validate-marketplace.test.ts`). It is internal code, so the fallow audit allows a cyclomatic complexity of at most 9 per function.
- Measured on 2026-12-08:
    - Bun 1.4.5 (`.bun-version`): on a fresh clone of main at 9971456, where the `plugins/autonomous` entry says 3.1.0 and its package manifest 3.1.1, `bun install --frozen-lockfile` exits 0 and leaves `bun.lock` unchanged. A plain `bun install`, and `bun install --lockfile-only`, both rewrite only that line to 3.1.1. This was verified by running Bun. Bun's source was not traced, so the reason is unknown. It is consistent with the frozen check comparing resolved dependencies and ignoring workspace package metadata.
    - The history of `bun.lock` shows the drift fixed by hand again and again: 0aa38ed (PR #42), `05a6b85`, `a5af88d`, `9b9a6a6` and four `chore: lock` commits.
    - Release PR #171 (head d5f8134, committed by `github-actions[bot]` through release-please's `GITHUB_TOKEN`) got `pull_request` runs of CI and Fallow. In `pabloimrik17/monolab`, release PR `pabloimrik17/monolab#441` carries a `chore: apply oxfmt to release PR` commit (84a1482) that its `prettify-pr` job pushed with `git push` using the default `GITHUB_TOKEN`. That commit got a `pull_request` CI run, ending in success.

## Goals / Non-Goals

**Goals:**

- After a release PR is merged, main's `bun.lock` already agrees with every plugin's package manifest, with no hand-made commit.
- A stale workspace entry fails a check that runs locally and in CI, naming the plugin.

**Non-Goals:**

- Changing `release-please-config.json`, the release type, or the tags.
- Making `bun install --frozen-lockfile` stricter, or reporting its behaviour to Bun.
- Checking any lockfile content other than the plugins' workspace versions. `--frozen-lockfile` still covers dependency drift.

## Decisions

### D1. A `sync-lockfile` job commits `bun.lock` to the release PR branch

The sketch below shows the job. The implementer copies the action pins from the files named in it, as they are on main that day.

```yaml
permissions: {}

concurrency:
    group: release-please-${{ github.ref }}
    cancel-in-progress: false

jobs:
    release-please:
        runs-on: ubuntu-latest
        permissions:
            contents: write
            issues: write
            pull-requests: write
        outputs:
            prs_created: ${{ steps.release.outputs.prs_created }}
            head_branch: ${{ fromJson(steps.release.outputs.pr || '{}').headBranchName }}
        steps:
            - uses: googleapis/release-please-action@<pin on main> # v5.0.0
              id: release
              with: # unchanged

    # release-please updates the three manifests through extra-files but not
    # the workspace versions in bun.lock (see the change sync-bun-lock-on-release).
    sync-lockfile:
        needs: release-please
        if: ${{ needs.release-please.outputs.prs_created == 'true' && needs.release-please.outputs.head_branch != '' }}
        runs-on: ubuntu-latest
        permissions:
            contents: write
        steps:
            - uses: actions/checkout@<pin in ci.yml> # v7.0.1
              with:
                  ref: ${{ needs.release-please.outputs.head_branch }}
                  persist-credentials: true # the job pushes; it uploads no artifact
            - uses: oven-sh/setup-bun@<pin in ci.yml> # v2.2.0
              with:
                  bun-version-file: .bun-version
            - run: bun install --lockfile-only --ignore-scripts
            - name: Commit bun.lock if it changed
              env:
                  HEAD_BRANCH: ${{ needs.release-please.outputs.head_branch }}
              run: |
                  if git diff --quiet -- bun.lock; then
                    echo "bun.lock already agrees with the release"; exit 0
                  fi
                  git config user.name "github-actions[bot]"
                  git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
                  git add -- bun.lock
                  git commit -m "chore: sync bun.lock with the release"
                  git push origin "HEAD:$HEAD_BRANCH"
```

- **The job is gated on `prs_created`** (release-please-action: "true if any pull request was created or updated") and on a non-empty head branch. The job does not run for pushes that only publish a release, because the merged PR already carried the lockfile.
- **`--lockfile-only --ignore-scripts`**: nothing is installed and no lifecycle script runs in a job that holds a write token. Measured: `--lockfile-only` gives the same one-line rewrite as a full install.
- **Only `bun.lock` is staged**, never `git add -A` as in the monolab precedent. When the lockfile already agrees, no commit is made.
- **The job is blocking**, with no `continue-on-error` as monolab's `prettify-pr` has. If it fails, the marketplace check fails the release PR anyway (D3), and a red sync job says where.
- **The commit is a `chore:` touching only a root file.** In manifest mode, release-please attributes commits to packages by path, so this commit never triggers a plugin release.
- Alternative considered: run the sync in the `release-please` job itself. Rejected because that job would then hold `contents: write` together with `issues` and `pull-requests`: write while it runs Bun. Separate jobs keep each permission set minimal.

### D2. No `extra-files` entry for `bun.lock`

release-please's `json` updater ([`src/updaters/generic-json.ts`](https://github.com/googleapis/release-please/blob/main/src/updaters/generic-json.ts)) calls `JSON.parse` on the whole file, which throws on `bun.lock`'s trailing commas. Even if it could read the file, it writes it back with `JSON.stringify` ([`src/util/json-stringify.ts`](https://github.com/googleapis/release-please/blob/main/src/util/json-stringify.ts)). That would turn the lockfile into strict JSON, and the next `bun install` would rewrite it again. The `generic` updater needs `x-release-please-version` markers inside the file. `bun.lock` is generated, and this design assumes Bun does not keep comments when it rewrites the file (not tested). Regenerating the lockfile with Bun itself is the only route that writes exactly what Bun expects.

### D3. The gate is a fourth anchor in marketplace validation

`validateMarketplace` reads `bun.lock` once per run and, for each listed plugin, looks up `workspaces[<plugin directory relative to the root, with "/" separators>]`. Its `version` joins the agreement check as the source `bun.lock`, so a stale entry is reported as `Plugin "autonomous" has disagreeing versions: marketplace.json=3.1.1, .claude-plugin/plugin.json=3.1.1, package.json=3.1.1, bun.lock=3.1.0`. The cases in "Lockfile validation failures" each add one problem and never stop the run.

- **Parsing**: the file is JSONC, and the code runs under Node in vitest, so `Bun` APIs are out. Use TypeScript's `parseConfigFileTextToJson` from the `typescript` package already in `devDependencies`. It accepts comments and trailing commas and returns parse errors without throwing. Do not hand-write a regex that strips commas: it is not string-aware.
- **Budget**: the lockfile read and the lookup go in their own functions, so `checkEntry` and `checkVersionAgreement` stay within cyclomatic 9.
- Alternative considered: a CI step `bun install --lockfile-only && git diff --exit-code -- bun.lock`. It catches any lockfile drift, but only in CI, with a bare diff for a message and no unit test. The validator already owns version agreement, runs locally, names the plugin, and is tested. `--frozen-lockfile` continues to cover dependency drift.

### D4. The current drift is fixed by regenerating, in its own commit

At implementation time, run `bun install --lockfile-only --ignore-scripts` on the branch, rebased on main, and commit `bun.lock` alone (`chore: sync bun.lock workspace versions`). That commit comes before the validator commit, so no commit of this branch fails its own gate. Today's diff (autonomous 3.1.0 → 3.1.1) is not reused, because main may release again first.

### D5. Assumptions (AFK: no human was asked)

1. Of the two options the task offers, the workflow job is chosen. `extra-files` cannot work (D2).
2. The gate is the marketplace validator, not a separate CI diff step (D3).
3. The sync commit is pushed with the default `GITHUB_TOKEN`, with no GitHub App or PAT secret. The evidence that such a push triggers the required checks is in Context, and R1 covers the case where it does not.
4. Bun's `--frozen-lockfile` behaviour is recorded as measured. It is not traced in Bun's source and not reported upstream.
5. The sync job is blocking, unlike monolab's `continue-on-error`.
6. The human's comment refers to an older drift (0aa38ed, PR #42). The drift on main today comes from the 3.1.1 release and is fixed per D4.

## Implementation deviations

Recorded during the implement stage (AFK: decided without asking).

1. **Task 1.1 merges `origin/main` instead of rebasing.** The proposal commit was already pushed to the pull request, and the stage forbids rewriting a pushed commit or force-pushing. Before the merge, main had moved one commit ahead with `156d400 chore: lock`, a hand fix that brought `plugins/autonomous` to 3.1.1 in `bun.lock`. The worktree's post-start install had produced the same one-line change, and `bun install --lockfile-only --ignore-scripts` confirmed it. That change is committed as `chore: sync bun.lock workspace versions`, and the merge then brings in main's identical change without a conflict. The drift itself was fixed on main first. This branch's commit only keeps the worktree's install output, so that no change is discarded.

2. **Lockfile problems the spec leaves open are decided as follows.** A `bun.lock` that is missing, unparseable, or has no `workspaces` object gives exactly one problem (`Lockfile bun.lock could not be read`, `… is not valid JSON (<diagnostic>)`, `… has no "workspaces" object`), and the per-plugin lookups are skipped, so one broken lockfile is not reported once per plugin. A workspace entry that exists without a `version` gives its own problem. The version agreement then compares the sources that were read.
3. **Task 2.1's "every other check still reports all its problems in one run" case extends the suite's existing single-run test** (a missing workspace entry joins it, and its minimum rises to four problems) instead of adding a near-duplicate test.

## Risks / Trade-offs

- **R1. CI might not run on the sync commit** → required checks `main` and `audit` would be missing on the release PR's head, and the PR could not merge. Evidence says it runs (Context: #171 and `pabloimrik17/monolab#441`). Mitigation: on the first release PR after this change merges, confirm that both checks ran on the sync commit (workflow follow-up below). If they did not, a human decides between a GitHub App token for the push and a `workflow_dispatch` trigger on `ci.yml` and `fallow.yml`.
- **R2. A brief red check on every release PR update** → release-please's own commit fails `lint:marketplace` until the sync commit lands, usually within a minute. Accepted: the head commit is what the ruleset evaluates, and the failure is the gate doing its job.
- **R3. Race with release-please's force-push** → release-please rewrites the PR branch on every push to main. The concurrency group serialises runs of the workflow. A push that still loses a race fails the job, and the next push to main redoes the work. No retry loop.
- **R4. `persist-credentials: true`** → zizmor's `artipacked` audit may flag it. The job uploads no artifact, and after checkout it runs only `setup-bun` and Bun with `--ignore-scripts`. If zizmor flags it, add an inline `# zizmor: ignore[artipacked]` with that reason. If zizmor and actionlint still disagree, set the remote URL from `GITHUB_TOKEN` passed through `env` and keep `persist-credentials: false`.
- **R5. Unrelated lockfile changes in the sync commit** → if the release branch's lockfile is out of date in other ways, the commit carries those changes too. That is acceptable, because such drift would fail `--frozen-lockfile` anyway.

## Migration Plan

Merge the pull request. The next push to main that creates or updates the release PR runs `sync-lockfile`. Rollback: revert the workflow job and the validator change together. Reverting the job alone leaves every release PR failing the gate.
