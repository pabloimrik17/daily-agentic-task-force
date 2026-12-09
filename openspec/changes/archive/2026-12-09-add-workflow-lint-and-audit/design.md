# Design

## Context

- `add-gitleaks-secret-scan` (archived 2026-12-08) and the earlier hook work set up the base:
    - `mise.toml` pins gitleaks 8.30.1, osv-scanner 2.7.0, zizmor 1.30.1 and `aqua:rhysd/actionlint` 1.7.12, with `min_version = "2026.10.0"` and `mise.lock` for linux-x64, macos-arm64 and macos-x64.
    - `lint-staged.config.ts` already runs `mise x -- zizmor --offline` and `mise x -- actionlint -shellcheck= -pyflakes=` on staged files matching `/^\.github\/workflows\/.+\.ya?ml$/`, in the parallel last step after the formatters.
- CI runs neither tool. `ci.yml` has one job, `main`, which the "Protected branches" ruleset requires. It runs on every pull request and every push to `main`. It already holds `security-events: write` for the CVE gate's SARIF, and it installs gitleaks with `jdx/mise-action@d5574b52816a478f9d4e6529a3f6ff17a8a36785 # v5.2.8`, `version: 2026.11.8`, `install_args: gitleaks`, `cache: false`, after a "Require mise.lock" step.
- The CVE gate is a composite action, `.github/actions/osv-scan`. `ci.yml` and `cve-scan.yml` call it as `uses: ./.github/actions/osv-scan # zizmor: ignore[self-repository]`, under a comment saying actionlint 1.7.12 rejects `$/`. Those are the repository's only Accepted findings today.
- Six workflows (`ci.yml`, `cve-scan.yml`, `fallow.yml`, `pullfrog.yml`, `release-please.yml`, `renovate-config-validator.yml`) and one composite action. No `.github/zizmor.yml` and no `.github/actionlint.yaml`.
- Baseline, measured on 2026-12-09 with the pins below: the Workflow lint with shellcheck reports nothing; the Workflow audit reports nothing offline or online, the two inline ignores aside.
- The repository is public, so code scanning is free. The CVE gate already uploads osv-scanner SARIF with `github/codeql-action/upload-sarif@33d7b85da1a04171e211befe2c739303b9a4c066 # v4.39.3`, under the category `osv-scanner`.
- actionlint upstream: no release since 1.7.12. Support for `$/` and the fix for the darwin shellcheck deadlock (rhysd/actionlint#650) are both unreleased.

## Goals / Non-Goals

**Goals:**

- The hook and CI run the same pinned tools with the same repository config.
- The required check `main` fails on any Workflow lint or Workflow audit finding, with no new job on the pull request path.
- The current workflows pass with one Accepted finding, in `.github/actionlint.yaml`, and no inline `# zizmor: ignore`.

**Non-Goals:**

- Fixing workflow hardening: the baseline has nothing to fix. Every checkout already sets `persist-credentials: false`, no job pushes, and no `run:` script expands `${{ }}`, so `workflow-audit` keeps the pilot's requirements on checkouts and step outputs as they stand.
- "Permissions are granted per job" is not carried over: `fallow.yml` and `release-please.yml` grant write permissions at workflow level, so the requirement would be false. Moving them is a separate change.
- The pedantic and auditor personas.
- Pullfrog's own mise step: it keeps installing gitleaks only.
- Renovate configuration.

## Decisions

### Tools and versions

```toml
[tools]
gitleaks = "8.30.1"
osv-scanner = "2.7.0"
zizmor = "1.32.0"
"aqua:rhysd/actionlint" = "1.7.12"
shellcheck = "0.11.0"
```

- zizmor moves from 1.30.1 to 1.32.0, the version the gate was measured with. shellcheck 0.11.0 is new and only CI runs it.
- `zizmor` and `shellcheck` resolve through the mise registry to `aqua:zizmorcore/zizmor` and `aqua:koalaman/shellcheck`: release binaries with checksums. actionlint keeps its explicit `aqua:rhysd/actionlint` backend.
- The specs do not name these versions, because `security-tooling` leaves versions to `mise.toml` and Renovate.
- Alternative: `zizmorcore/zizmor-action`. Rejected: CI installs every security binary through mise, verified against `mise.lock` (`security-tooling`).

### CI gate: steps in the job `main`

The mise step of `main` installs the three tools too. The two new steps come right after the Secret scan:

```yaml
- name: Require mise.lock
  run: |
      test -f mise.lock || { echo "::error::mise.lock is missing, so the pinned tools cannot be installed locked."; exit 1; }

- name: Install mise and the pinned tools
  uses: jdx/mise-action@d5574b52816a478f9d4e6529a3f6ff17a8a36785 # v5.2.8
  with:
      version: 2026.11.8
      install_args: gitleaks zizmor aqua:rhysd/actionlint shellcheck
      cache: false

- name: 🔍 Secret scan
  run: gitleaks git --redact -v --no-banner --ignore-gitleaks-allow --log-opts="--remerge-diff HEAD"

- name: 🔍 Lint workflows
  if: ${{ !cancelled() }}
  run: actionlint -pyflakes= -format '{{range .}}::error file={{.Filepath}},line={{.Line}},col={{.Column}},title=actionlint [{{.Kind}}]::{{.Message}}\n{{end}}'

- name: 🔍 Audit workflows
  if: ${{ !cancelled() }}
  env:
      GH_TOKEN: ${{ github.token }}
  run: zizmor --format github .
```

- **Inside `main`, not a new job:** the ruleset requires one check, `main`, and the repository has a single CI job. A new job would need its own required check, or a `needs` gate this repository does not have.
- **Right after the Secret scan:** `secret-scan` requires the Secret scan on every pull request and every push to `main`, so no new step may come before it and skip it. The steps still come before "CVE scan scope", "Setup Bun" and `bun install`, so `zizmor .` never walks `node_modules`, and a workflow finding shows within seconds. Both new steps carry `if: ${{ !cancelled() }}`: a failed Secret scan still lets both workflow checks report, a lint finding still lets the audit run, and a workflow finding never skips the Secret scan. The steps after them keep their own behaviour: a failure skips them until the next run.
- **Annotations:** actionlint prints plain text by default. The `-format` template turns each finding into an `::error` annotation, so the finding shows on the pull request. zizmor's `--format github` does the same and keeps its exit code.
- **Shellcheck:** the lint finds shellcheck on the PATH that mise-action set up. `-pyflakes=` stops actionlint from using any pyflakes on the runner: no workflow runs Python.
- **Online audits:** `GH_TOKEN` turns on `impostor-commit`, `known-vulnerable-actions`, `ref-confusion` and `ref-version-mismatch`. Online audits can fail without a workflow change, when an advisory lands on a pinned action, so every pull request and push re-checks the whole repository. There is no path filter.
- **Scope:** `zizmor .` covers the workflows and `.github/actions/osv-scan/action.yml`. actionlint reads only `.github/workflows/`.
- **No SARIF from the gate:** the gate blocks, so `main` stays at zero findings, and annotations show them on the pull request. Its `security-events: write` stays for the CVE gate only.
- The step and error names change from "gitleaks" to "the pinned tools" because the step now installs four tools.

### Daily report: `workflow-audit.yml`

```yaml
name: Workflow audit report

# Reports only: the main check of ci.yml blocks on Workflow audit findings.
# This run shows them in the Security tab and fails only when zizmor or the upload fails.
on:
    schedule:
        - cron: "53 6 * * *"
          timezone: Europe/Madrid
    workflow_dispatch: {}

permissions:
    contents: read

jobs:
    report:
        runs-on: ubuntu-latest
        permissions:
            contents: read
            security-events: write
        steps:
            - name: Checkout code
              uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
              with:
                  persist-credentials: false

            - name: Require mise.lock
              run: |
                  test -f mise.lock || { echo "::error::mise.lock is missing, so zizmor cannot be installed locked."; exit 1; }

            - name: Install mise and zizmor
              uses: jdx/mise-action@d5574b52816a478f9d4e6529a3f6ff17a8a36785 # v5.2.8
              with:
                  version: 2026.11.8
                  install_args: zizmor
                  cache: false

            - name: 🔍 Audit workflows
              env:
                  GH_TOKEN: ${{ github.token }}
              run: zizmor --format sarif --no-exit-codes . > "$RUNNER_TEMP/zizmor.sarif"

            - name: Upload SARIF
              uses: github/codeql-action/upload-sarif@33d7b85da1a04171e211befe2c739303b9a4c066 # v4.39.3
              with:
                  sarif_file: ${{ runner.temp }}/zizmor.sarif
                  category: zizmor
```

- **Why a separate workflow:** the owner asked for SARIF where it is free, and this repository is public. The gate stays exactly as above, so the report never changes what blocks.
- **`--no-exit-codes`:** zizmor exits non-zero for findings. This flag keeps only success and tool failure, so a finding fails nothing and a broken run still fails.
- **Schedule:** the form of `cve-scan.yml` (`41 6 * * *`, Europe/Madrid), at minute 53, so the two runs do not start together.
- **Category `zizmor`:** the CVE gate uploads under `osv-scanner`. A separate category keeps one upload from closing the other's alerts.
- **zizmor only:** actionlint is deterministic and offline, so nothing new appears in its output without a change, and the gate already covers every change.
- **Not on pull requests:** the workflow has no `pull_request` trigger. It cannot run from the pull request that adds it, so tasks.md checks the command by hand before the merge and dispatches the workflow once after.

### Same-repository references use `$/`

Both CVE gate steps become `uses: $/.github/actions/osv-scan`. The inline `# zizmor: ignore[self-repository]` comments and the comment above each step go.

- `$/` resolves from the workflow's own commit and needs no checkout. GitHub's pinning policies count it as pinned, and do not count `./`.
- actionlint 1.7.12 rejects a step-level `$/` with `specifying action "$/…" in invalid format because ref is missing`. That message differs from the one for a job-level reusable workflow call, which this repository does not have. `.github/actionlint.yaml` ignores only the step-level message:

```yaml
# actionlint reads this file. Each ignore entry is an Accepted finding, recorded
# with the reason it stays.
paths:
    .github/workflows/**/*.{yml,yaml}:
        ignore:
            # Accepted finding: actionlint 1.7.12 predates GitHub's self-repository syntax (uses: $/...). Remove once actionlint accepts it.
            - 'specifying action "\$/[^"]+" in invalid format'
```

- **Cost:** actionlint cannot read `action.yml` behind `$/`, so it no longer checks a step's `with:` against the action's inputs. Neither call passes inputs today.
- Alternative: keep `./` with the inline ignores. Rejected by the owner: `$/` is the current form and costs nothing today.
- Alternative: disable `self-repository` for the whole repository. Rejected: it would hide a future `./`.

### Config files

Both files always exist, so each tool has one known place for its config, even when nothing is recorded there.

- `.github/actionlint.yaml`: the header and the `$/` entry above.
- `.github/zizmor.yml`:

```yaml
# zizmor reads this file. It is kept with zizmor's defaults on purpose, so there
# is one place to change one. An Accepted finding is never recorded here, but on
# its line with `# zizmor: ignore[<audit>] <reason>`.
rules: {}
```

zizmor 1.32.0 rejects an empty file (missing field `rules`), so `rules: {}` is the smallest valid content. It changes no default.

### Accepted findings and the Security tab

| Finding from | Recorded as |
| --- | --- |
| zizmor | `# zizmor: ignore[<audit>] <reason>` on its line |
| shellcheck | `# shellcheck disable=SC<code> # <reason>` above the line in the script |
| any other actionlint check | an entry in `.github/actionlint.yaml`, scoped by path and message, with a reason comment; actionlint has no inline form |

The Security tab is a view only. The gate reads the repository, not the alert state, so dismissing an alert cannot stop the gate failing. A record in the repository goes through a pull request, where its reason is reviewed.

### Blocking policy

Every finding the default persona reports blocks, at every severity and confidence, `help` (low) included. A zizmor bump that brings a new audit is fixed in that bump's own pull request: `mise.lock` pins zizmor, so only that pull request fails, never `main`.

- Alternative: a severity threshold. Rejected: zizmor rates some findings differently offline and online, so a threshold would let the hook pass what CI blocks, and the one recent new audit, `self-repository`, is low.

### Hook

```ts
const WORKFLOW_FILES = /^\.github\/workflows\/[^/]+\.ya?ml$/;
// …
...forStaged(WORKFLOW_FILES, "mise x -- zizmor --offline", filenames),
// No shellcheck: actionlint 1.7.12 can deadlock on it (rhysd/actionlint#650); CI runs it.
...forStaged(WORKFLOW_FILES, "mise x -- actionlint -shellcheck= -pyflakes=", filenames),
```

- `[^/]+`: GitHub runs only workflow files directly in `.github/workflows/`. A YAML file in a subdirectory is not a workflow, and both tools would read it as one.
- The comment says why the hook skips shellcheck. Nothing else in the hook changes.

### Documentation

- README "Working on this repository": the mise paragraph lists shellcheck and says CI installs every tool; a new part after the Secret scan text covers both checks: the commands to run them by hand, what the hook skips, the daily report, and how to record an Accepted finding; the pre-commit bullet says "directly under" and "without shellcheck".
- Hand commands, from the repository root: `mise x -- actionlint -shellcheck= -pyflakes=` (as the hook runs it), `mise x -- actionlint -pyflakes=` (as CI runs it; it can hang on Apple Silicon, rhysd/actionlint#650), `mise x -- zizmor --offline .`, and `GH_TOKEN=$(gh auth token) mise x -- zizmor .` for the online audits.
- `AGENTS.md`: the pre-commit paragraph says the same as README's bullet, and the CI gate is mentioned.

## Risks / Trade-offs

- [actionlint is unmaintained, so the `$/` entry and the hook's `-shellcheck=` may stay for a long time] → Each carries a comment saying when to remove it.
- [A new advisory on a pinned action fails an unrelated pull request] → Intended: bump the action, in that pull request or a separate one.
- [A Secret scan, Workflow lint or Workflow audit finding skips the rest of `main` (CVE gate, formatting, lint, tests) for that run] → The check is red either way, and the next run checks everything. The two workflow checks run after any of these failures.
- [If the mise step fails, both workflow steps still run, because of `!cancelled()`, and fail with their tool missing] → Noise in a run that already failed.
- [The composite action is audited only in CI: the hook matches workflow files] → Acceptable. CI is the authority.
- [An agent commit through Pullfrog that stages a workflow file runs the hook's `mise x -- zizmor`, which mise installs on first use rather than through Pullfrog's locked install step] → Out of scope here; Pullfrog's mise step is unchanged.
- [`workflow-audit.yml` cannot run from its own pull request] → tasks.md runs its command by hand before the merge and dispatches it once after.

## Migration Plan

One pull request against `main`: this proposal is its first commit, and the implementation follows in the same pull request after the owner's review. No data migration. Rollback is a revert of the merge.
