# Tasks

One pull request (agentic-task-6c2p.117). It changes no plugin, so no plugin version moves. Run every tool from the repository root with `mise x -- <tool>`, never with `mise x -C <dir>`, which runs the tool in `<dir>`.

## 1. Pin the tools

- [x] 1.1 In `mise.toml` `[tools]`, set `zizmor = "1.32.0"` and add `shellcheck = "0.11.0"`; keep `"aqua:rhysd/actionlint" = "1.7.12"`. Update the header comment so it no longer says the tools are for the git hooks only. Run `mise lock`. Verify:
    - `mise.lock` holds checksums for `aqua:zizmorcore/zizmor`, `aqua:rhysd/actionlint` and `aqua:koalaman/shellcheck` on linux-x64, macos-arm64 and macos-x64, and the gitleaks and osv-scanner entries are unchanged.
    - `mise x -- zizmor --version`, `mise x -- actionlint -version` and `mise x -- shellcheck --version` print 1.32.0, 1.7.12 and 0.11.0.
    - `mise install --locked` succeeds.

## 2. Same-repository references and config files

- [x] 2.1 In `ci.yml` and `cve-scan.yml`, change both `uses: ./.github/actions/osv-scan # zizmor: ignore[self-repository]` to `uses: $/.github/actions/osv-scan`, and delete the comment above each step. Add `.github/actionlint.yaml` with the header and the step-level entry from design.md, 4-space YAML indent. In `eslint.config.ts`, next to the `case.yaml` block, add a block that turns `yml/file-extension` off for `.github/actionlint.yaml` only, because actionlint reads that name. Verify:
    - `mise x -- actionlint -shellcheck= -pyflakes=` from the repository root reports nothing.
    - A scratch copy of `ci.yml` with an invalid `shell:` value still fails it, and the copy is deleted afterwards.
    - `bunx oxfmt --no-error-on-unmatched-pattern --check .github/actionlint.yaml .github/workflows/ci.yml .github/workflows/cve-scan.yml` passes.
    - `bunx eslint .github/actionlint.yaml eslint.config.ts` passes.
- [x] 2.2 Add `.github/zizmor.yml` with the three-line header and `rules: {}` from design.md. Verify:
    - `mise x -- zizmor --offline .` and `GH_TOKEN=$(gh auth token) mise x -- zizmor .` report no findings.
    - zizmor's verbose output shows it reads the file for `.` and for one workflow given as an absolute path, as the hook passes it.
- [x] 2.3 Verify the baseline is clean: `grep -rn 'zizmor: ignore' .github/workflows .github/actions` finds nothing, `.github/zizmor.yml` holds only its header and `rules: {}`, and `.github/actionlint.yaml` holds only its header and the `$/` entry.

## 3. Hook

- [x] 3.1 In `lint-staged.config.ts`, change `WORKFLOW_FILES` to `/^\.github\/workflows\/[^/]+\.ya?ml$/` and add the rhysd/actionlint#650 comment above the actionlint entry, as in design.md. Verify on a throwaway branch:
    - Staging a workflow edit with an invalid `runs-on` expression blocks the commit with the Workflow lint finding.
    - Staging `uses: actions/checkout@v4` blocks it with an `unpinned-uses` finding.
    - Staging only an unquoted variable in a `run:` script lets the commit through.
    - Staging only `.github/workflows/scratch/test.yml` runs neither tool.
    - A commit with no workflow file runs neither tool.
    - A harmless staged edit to `ci.yml`, which holds a `$/` reference, commits cleanly: the `.github/actionlint.yaml` entry matches the absolute paths the hook passes.
    - With `GH_TOKEN` set, zizmor makes no network call.

    Delete the throwaway branch and its commits afterwards.

## 4. CI gate

- [x] 4.1 In the `main` job of `ci.yml`, as in design.md: rename the mise step to "Install mise and the pinned tools", set its `install_args` to `gitleaks zizmor aqua:rhysd/actionlint shellcheck`, make the "Require mise.lock" error message say "the pinned tools", and add the "🔍 Lint workflows" and "🔍 Audit workflows" steps, both with `if: ${{ !cancelled() }}`, right after "🔍 Secret scan", before "🔍 CVE scan scope". Verify:
    - Every `uses:` is pinned to a full SHA with a `# vX.Y.Z` comment.
    - `mise x -- actionlint -shellcheck= -pyflakes=` and `mise x -- zizmor --offline .` report nothing.
    - `bunx oxfmt --no-error-on-unmatched-pattern --check .github/workflows/ci.yml` passes.

## 5. Daily report

- [x] 5.1 Add `.github/workflows/workflow-audit.yml` as in design.md. Verify:
    - `mise x -- actionlint -shellcheck= -pyflakes=` and `GH_TOKEN=$(gh auth token) mise x -- zizmor .` report nothing.
    - `bunx oxfmt --no-error-on-unmatched-pattern --check .github/workflows/workflow-audit.yml` passes.
- [x] 5.2 The workflow cannot run from this pull request, because it starts only on its schedule or by dispatch. Prove its command by hand from the repository root, writing to a scratch directory outside the repository:
    - `GH_TOKEN=$(gh auth token) mise x -- zizmor --format sarif --no-exit-codes . > <scratch>/zizmor.sarif` exits 0, and `jq -e '.version == "2.1.0" and (.runs | length) == 1' <scratch>/zizmor.sarif` passes.
    - On a scratch copy of the repository with a workflow that has a finding, the same command still exits 0 and the SARIF lists the finding.
    - The same command with `--config /nonexistent.yml` exits non-zero.

## 6. Documentation

- [x] 6.1 Update README "Working on this repository" as in design.md: the mise paragraph (lines 75 to 78) lists shellcheck and says CI installs the tools from mise; a part on the Workflow lint and the Workflow audit follows the Secret scan text (after line 101), with the hand commands, what the hook skips, the daily report in the Security tab, how to record an Accepted finding with each tool, that dismissing an alert accepts nothing, and that every other finding is fixed; the pre-commit bullet (lines 149 to 156) says "directly under `.github/workflows/`" and that actionlint runs without shellcheck. Name Workflow lint, Workflow audit and Accepted finding and link the glossary. Verify every documented command runs as written, `bun run lint:markdownlint` passes and `bunx oxfmt --no-error-on-unmatched-pattern --check README.md` passes.
- [x] 6.2 Update `AGENTS.md` line 103 (the pre-commit paragraph) to match README's bullet, and add that the `main` check runs the Workflow lint and the Workflow audit. Verify `bun run lint:markdownlint` passes.

## 7. Integration

- [x] 7.1 Run `openspec validate add-workflow-lint-and-audit --strict`, `openspec validate change-gates --strict`, `openspec validate security-tooling --strict` and `openspec validate --changes --strict --no-interactive`, and verify they pass.
- [x] 7.2 Push and check the pull request's `main` run:
    - The mise step's log shows a locked install of gitleaks, zizmor, actionlint and shellcheck.
    - "🔍 Lint workflows" (with shellcheck) and "🔍 Audit workflows" (online) are green.
    - The CVE gate runs through `$/.github/actions/osv-scan` and is green.
    - Every other step of `main` is green.
- [x] 7.3 After the merge, dispatch "Workflow audit report" once (`gh workflow run workflow-audit.yml`). Verify the run is green, the SARIF upload succeeded under the category `zizmor`, and the Security tab lists zizmor as a tool with no open alert. Verify the next `cve-scan.yml` run on `main` is green through `$/`.
    - Done 2026-12-09: "Workflow audit report" dispatched on `main`, run 48281205809 green; SARIF uploaded under the category `zizmor` with 0 results on eea92c8; 0 open zizmor alerts. "CVE scan" and CI on `main` green on eea92c8 through `$/`.

## Workflow follow-up

- Archive the change once 7.3 is done.
- When actionlint, or a replacement, accepts `$/` and ships the darwin shellcheck fix: remove the `.github/actionlint.yaml` entry, keep the file with its header, and drop `-shellcheck=` from the hook.
