# Tasks

## 1. CI on the frozen mise

- [x] 1.1 Confirm the freeze is still `mise|2026.12.5` in dotfiles `.chezmoitemplates/brew-versions` on `main`. If it moved, use the frozen version wherever this list says 2026.12.5.
- [x] 1.2 In `.github/workflows/ci.yml`, `.github/workflows/pullfrog.yml`, `.github/workflows/workflow-audit.yml` and `.github/actions/osv-scan/action.yml`, change `uses: jdx/mise-action@d5574b52816a478f9d4e6529a3f6ff17a8a36785 # v5.2.8` to `@138657d3802327733c2c415677eb495ff96a46ca # v5.6.0` and `version: 2026.11.8` to `version: 2026.12.5`. Remove `install_args`, keep `cache: false` and cache only mise downloads. Verify: `rg -n 'jdx/mise-action@|version: 20' .github` lists four steps, all on the v5.6.0 SHA and 2026.12.5, and nothing still matches `2026.11.8`, `v5.2.8` or `d5574b52`.
- [x] 1.3 In `ci.yml`, add the step "Check mise.lock against mise.toml" (`run: mise lock --check`) right after "Install mise and the pinned tools" in the `main` job, with a one-line comment: offline, and it fails on any lock platform, not only linux-x64. Verify: `mise x -- actionlint -pyflakes=` and `mise x -- zizmor --offline .` report nothing new, and `mise lock --check` passes locally.
- [x] 1.4 Add the Renovate rule to `renovate.json` `packageRules`: `matchManagers: ["github-actions"]`, `matchDepNames: ["jdx/mise"]`, `enabled: false`, with a `description` saying CI follows the mise frozen on the hosts and is moved by hand. Verify: the Renovate validator in pre-commit passes.
- [x] 1.5 Update the docs: one sentence in the README CI-installs paragraph and one in the CI paragraph of `AGENTS.md`, saying the `main` check runs `mise lock --check` and fails on a pin without a complete lock entry. Verify: `bun run lint:markdownlint` and `bunx oxfmt --check --no-error-on-unmatched-pattern README.md AGENTS.md` pass.
- [x] 1.6 In `.husky/pre-commit` and `.husky/pre-push`, run `mise lock --check` and `mise install` right after the mise presence check, and resolve Gitleaks with `mise which gitleaks` instead of `mise x`. In `mise.toml`, set `[tool_config] locked = true`. Verify: `rg -n "mise lock --check|mise install|mise which" .husky` lists all three in both hooks, and `rg -n "locked" mise.toml` finds `locked = true`.

## 2. Lock format 5 and the new minimum

- [x] 2.1 Only after group 1 is in the branch: run `mise lock --upgrade` with mise 2026.12.5. Verify: `git diff mise.lock` shows only `lockfile_version = 3` → `5`, and `mise lock --check` passes.
- [x] 2.2 Set `min_version = "2026.11.15"` in `mise.toml`, and change `README.md:81` to "mise (2026.11.15 or newer) is required". Verify: `mise install` and `mise x -- gitleaks version` work locally, and the repository sweep for `2026.10.0` outside `openspec/` finds nothing.

## 3. Integration

- [x] 3.1 Commit through the hooks, without `--no-verify`, and push to the task's draft pull request #193. Verify: the `main` check is green, and its log shows mise 2026.12.5, a locked install, and a passing "Check mise.lock against mise.toml". The CVE gate scan runs on this PR, as expected.

## Workflow follow-up

- After merge, confirm Renovate closes PR #136 as superseded by this change; the maintainer closes it if Renovate does not. Confirm the dependency dashboard shows `jdx/mise` as disabled. The rule acts only from `main`.
- After merge, the Pullfrog and Workflow audit report workflows install 2026.12.5 the next time they run.
- Archive `move-ci-to-frozen-mise` after merge. The `security-tooling` spec then states the 2026.11.15 floor, the single CI mise version and the lock check.
