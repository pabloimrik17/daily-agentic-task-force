# Proposal

## Why

gitleaks runs only in the local git hooks of this public repository, and a hook can be skipped: `git commit --no-verify`, a push from a machine without the hooks, or a direct push to `main`. No workflow runs it, so nothing checks what actually lands. The hooks also honour inline `gitleaks:allow` comments, so one comment can silence a finding with no reason recorded, and the repository has no agreed place for an exception. On 2026-12-08 gitleaks 8.30.1 scanned the 132 non-merge commits reachable from `main` in under half a second and found nothing, so a blocking Secret scan in CI costs almost nothing now. Task: agentic-task-6c2p.110.

## What Changes

- **CI runs the Secret scan.** The `main` job of `ci.yml`, the check the "Protected branches" ruleset already requires, scans the full history of the commit it checks out, on every pull request and every push to `main`. Its checkout becomes a full clone. No new job, no ruleset change, no range logic, no scheduled scan.
- **Inline allow comments are ignored.** The pre-commit hook, the pre-push hook, CI and the documented by-hand command all pass `--ignore-gitleaks-allow`. Every exception lives in one of two files.
- **The two exception files exist from now on**, each with a header that says what belongs in it and no exception:
    - `.gitleaks.toml` keeps gitleaks' default rules (`[extend] useDefault = true`) and holds False positives, each as one rule-scoped pattern with a reason.
    - `.gitleaksignore` holds only Revoked secrets, each as a commit fingerprint under its revocation date.
- **A real credential is revoked and rotated.** It is never recorded as a False positive, and history is never rewritten. The pull request that records a Revoked secret also removes the credential from the files and is merged as a squash merge.
- **The hooks fail on their first line when mise is missing**, with a one-line hint to install it, before any other check runs.
- **The Pullfrog workflow installs mise and gitleaks before the agent runs**, so a commit the agent makes passes the pre-commit hook.
- **README and AGENTS.md** give the by-hand command and say how to record a False positive and a Revoked secret.
- **Glossary.** A new root `GLOSSARY.md`, context "Repository tooling", defines Secret scan, False positive and Revoked secret; `GLOSSARY-MAP.md` lists it. Both land with this proposal.

**Non-goals:**

- Renovate configuration, SARIF upload for the Secret scan, a scheduled scan.
- Any change to the CVE gate or its spec.
- Rewriting history.

## Capabilities

### New Capabilities

- `secret-scan`: the Secret scan in CI, the rule that inline allow comments have no effect, the two exception files, how a False positive and a Revoked secret are recorded, and where this is documented.

### Modified Capabilities

- `change-gates`: the gitleaks checks of "Pre-commit checks staged changes" and "Pre-push checks the outgoing commits" ignore inline `gitleaks:allow` comments.
- `security-tooling`: "Hooks run the pinned binaries through mise" makes both hooks fail on their first line with a one-line install hint when mise is missing; "CI installs the scanner from the lock" covers gitleaks as well as osv-scanner.

## Impact

- New files: `.gitleaks.toml`, `.gitleaksignore`, `GLOSSARY.md`.
- Changed files: `.husky/pre-commit`, `.husky/pre-push`, `.github/workflows/ci.yml`, `.github/workflows/pullfrog.yml`, `mise.toml` (its header comment only), `README.md`, `AGENTS.md`, `GLOSSARY-MAP.md`.
- `mise.toml` already pins gitleaks 8.30.1 and `mise.lock` already holds its checksums for linux-x64, macos-arm64 and macos-x64. No version changes.
- No new action: CI reuses `actions/checkout` and the `jdx/mise-action` pin the CVE gate's scan action already uses.
- The `main` check clones the full history (about 15 MB today) and installs gitleaks on every run.
- Contributors without mise now see an install hint before any other check. mise was already required to commit and to push.
- No plugin changes, so no release; commits are scoped `ci`, `chore`, `docs` and `docs(openspec)`.
- This change replaces decisions of the archived change `2026-10-22-add-mise-security-hooks`; see design.md.
- Terms: Secret scan, False positive and Revoked secret, in the [Repository tooling glossary](../../../GLOSSARY.md).
