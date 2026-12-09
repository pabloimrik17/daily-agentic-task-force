# Proposal

## Why

The pre-commit hook already runs the Workflow lint and the Workflow audit on staged workflow files, but CI runs neither. A commit made with `--no-verify`, a change to `.github/actions/`, or a new advisory on a pinned action reaches `main` unchecked. The two Accepted findings the repository holds today are inline `# zizmor: ignore[self-repository]` comments on a `./` path, the form GitHub now replaces with `$/`.

On 2026-12-09 the Workflow lint (actionlint 1.7.12 with shellcheck 0.11.0) and the Workflow audit (zizmor 1.32.0, offline and online) found nothing in this repository, the two inline ignores aside. Both checks can block in CI from the first commit.

## What Changes

- Pin zizmor 1.32.0 (from 1.30.1) and add shellcheck 0.11.0 in `mise.toml`, with their checksums in `mise.lock`. actionlint stays at 1.7.12.
- Run the Workflow lint and the Workflow audit as steps of the `main` job of `ci.yml`, the required check, on every pull request and every push to `main`:
    - the Workflow lint with shellcheck;
    - the Workflow audit online, with the job's GitHub token;
    - findings show as annotations, and the gate uploads no SARIF.
- Add a daily run of the Workflow audit, `.github/workflows/workflow-audit.yml` ("Workflow audit report"), that reports its findings to the Security tab. Findings never fail it; a tool, install or upload failure does.
- Same-repository references use `$/`: both `uses: ./.github/actions/osv-scan` become `uses: $/.github/actions/osv-scan`, and their inline `# zizmor: ignore[self-repository]` comments go.
- Add `.github/actionlint.yaml`, whose one entry is the Accepted finding for actionlint 1.7.12 rejecting `$/`, and `.github/zizmor.yml`, kept at zizmor's defaults.
- Accepted findings are recorded only in the repository: at their line, or in `.github/actionlint.yaml`. Dismissing an alert in the Security tab accepts nothing.
- The Workflow audit enforces that every action except a same-repository `$/` reference is pinned to a full commit SHA, and that a version comment, where there is one, matches the pin. A missing version comment is caught in review, as the `workflow-audit` spec says.
- The hook matches only files directly under `.github/workflows/` and says why it runs actionlint without shellcheck.
- README and `AGENTS.md` describe both checks, how to run them by hand and how to record an Accepted finding.
- `GLOSSARY.md` gains a Workflows section with Workflow lint, Workflow audit and Accepted finding.

## Capabilities

### New Capabilities

- `workflow-lint`: the Workflow lint in CI, its config file, its Accepted findings and its documentation.
- `workflow-audit`: the Workflow audit in CI, the daily report to the Security tab, its config file, its blocking policy, action pinning, checkouts without a stored credential, step outputs through `env`, same-repository references, its Accepted findings and its documentation.

### Modified Capabilities

- `change-gates`: "Pre-commit checks staged changes" names the Workflow lint without shellcheck and the Workflow audit offline, on files directly under `.github/workflows/`.
- `security-tooling`: "Declared security binaries" adds shellcheck; "CI installs the scanner from the lock" covers every declared tool a CI job runs, so the Workflow lint and the Workflow audit install theirs locked.

## Impact

- New files: `.github/actionlint.yaml`, `.github/zizmor.yml`, `.github/workflows/workflow-audit.yml`.
- Changed files: `mise.toml`, `mise.lock`, `.github/workflows/ci.yml`, `.github/workflows/cve-scan.yml`, `lint-staged.config.ts`, `eslint.config.ts` (`yml/file-extension` off for `.github/actionlint.yaml` only), `README.md`, `AGENTS.md`.
- No new action: the gate and the daily report reuse the `actions/checkout`, `jdx/mise-action` and `github/codeql-action/upload-sarif` pins the repository already has.
- The daily report starts only on its schedule or by dispatch, so its pull request cannot run it. It is checked by hand before the merge and by one dispatch after.
- No plugin changes, so no plugin version or release changes.
- Terms: Workflow lint, Workflow audit and Accepted finding, in the [Repository tooling glossary](../../../GLOSSARY.md). Task: agentic-task-6c2p.117.
