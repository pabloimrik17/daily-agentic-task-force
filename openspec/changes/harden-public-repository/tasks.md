# Tasks

One pull request (agentic-task-6c2p.45). It changes no plugin, so no plugin version moves. Run every tool from the repository root with `mise x -- <tool>`. Read live settings at apply time; never reuse the values in design.md's Context.

## 1. Licence

- [x] 1.1 Add `LICENSE` at the repository root with the standard MIT text, `Copyright (c) 2026` and the `owner.name` of `.claude-plugin/marketplace.json` as holder (design.md, Assumptions). Verify the year matches `git log --reverse --format=%ad --date=format:%Y | head -1` and the holder matches `jq -r .owner.name .claude-plugin/marketplace.json`.

## 2. Concurrency groups and their check

- [x] 2.1 Add the workflow-level `concurrency` block of design.md D1 to `ci.yml`, `fallow.yml`, `renovate-config-validator.yml`, `cve-scan.yml` and `workflow-audit.yml`, after `permissions`, with a one-line comment where the key is per commit or per run saying why. Verify `mise x -- actionlint -shellcheck= -pyflakes=` and `mise x -- zizmor --offline .` report nothing, and `bunx oxfmt --no-error-on-unmatched-pattern --check .github/workflows` passes.
- [x] 2.2 Add the per-run `concurrency` block to `pullfrog.yml` with a "Not part of the generated Pullfrog file" comment, as D1 says. Verify with the same commands as 2.1.
- [x] 2.3 Add the "🔍 Check workflow concurrency" step of D2 to the `main` job of `ci.yml`, after "🔍 Audit workflows". Verify:
    - The step's commands, run by hand from the repository root, exit 0 and print nothing.
    - On a scratch copy of the repository with `concurrency` removed from one workflow, they exit non-zero and print one `::error` line naming that file. Delete the copy afterwards.
    - `mise x -- actionlint` and `mise x -- zizmor --offline .` report nothing.

## 3. Documentation

- [x] 3.1 Add the "Repository settings" part to README and name CodeQL in the Security tab sentences, as design.md D5 says. Verify every `gh api` command it gives runs as written, `bun run lint:markdownlint` passes and `bunx oxfmt --no-error-on-unmatched-pattern --check README.md` passes.
- [x] 3.2 Add the concurrency check to the `main` check paragraph of `AGENTS.md`. Verify `bun run lint:markdownlint` passes.

## 4. Pull request checks before the settings change

- [ ] 4.1 Commit groups 1 to 3 and push. Verify the pull request's `main`, `audit` and "Validate Renovate config" checks pass, and that pushing a second commit while `main` runs cancels the superseded run.

## 5. Live settings

- [ ] 5.1 Read the before state with `gh api` of `actions/permissions`, `actions/permissions/workflow`, `code-scanning/default-setup`, `rulesets/24019887` and `rulesets/24260799`, and save it to a scratch file outside the repository. Verify all five reads succeed.
- [ ] 5.2 Turn on `sha_pinning_required` as design.md D3 step 3 says. Verify `actions/permissions` reports `sha_pinning_required: true`, the re-run `main` and `audit` checks pass, and the `cve-scan.yml` and `workflow-audit.yml` runs dispatched on the branch with `gh workflow run <file> --ref <branch>` pass. If any run fails because of the setting, roll it back (Migration Plan) and stop as blocked.
- [ ] 5.3 Turn on CodeQL default setup as D3 step 4 says. Verify `code-scanning/default-setup` reports `state: configured` with `javascript-typescript` and `actions`, `gh api repos/{owner}/{repo}/code-scanning/analyses --jq '[.[] | select(.tool.name == "CodeQL")] | length'` is at least 1, and the default setup's first run completed. Count the open CodeQL alerts by severity, and file one follow-up task if any is high or critical.
- [ ] 5.4 Read the after state of the five endpoints. Verify `actions/permissions/workflow` still reports `default_workflow_permissions: read` and `can_approve_pull_request_reviews: true`, both rulesets are unchanged from 5.1 and match the `repository-settings` spec, and neither ruleset requires a CodeQL check.
- [ ] 5.5 Post the "Repository settings: before and after" comment of D4 on the pull request. Verify it holds the before and after JSON of all five endpoints and the CodeQL alert counts.

## 6. Integration

- [ ] 6.1 Run `bun run lint:oxfmt`, `lint:eslint`, `lint:markdownlint`, `lint:knip`, `lint:fallow`, `lint:marketplace`, `typecheck` and `test`, and `bunx --minimum-release-age 1d @fission-ai/openspec@1.14.3 validate --changes --strict --no-interactive`. Verify all pass, and the pull request's checks are green with both settings on.

## Workflow follow-up

- After the merge, check that the first `release-please.yml` run on `main` passes under `sha_pinning_required`, and that the push runs of `ci.yml` and `cve-scan.yml` complete side by side.
- Archive the change after the review stages.
