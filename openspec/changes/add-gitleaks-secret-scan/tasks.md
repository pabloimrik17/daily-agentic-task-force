# Tasks

One pull request (agentic-task-6c2p.110). The proposal is its first commit; these tasks land in the same pull request after the owner's review.

Two rules hold for every task:

- Never write a token-shaped string in a file, a commit message or the pull request, not even a fake one. The planted token is "a fake AWS access key id of the documented shape": the four-letter prefix of a long-term access key followed by sixteen characters drawn at random from the capital letters and the digits 2 to 7. It is built at run time from those two parts, inside a scratch clone that is never pushed. It is not the example key AWS publishes and not a repeated character: measured with gitleaks 8.30.1, the default rule skips both.
- The scratch clone is a `git clone` of this worktree in a temporary directory outside the repository. It has no husky hooks installed, so a commit there runs no hook. Run `mise trust` in it before the first `mise x`, and delete it when the group's checks are done.

## 1. Exception files

- [x] 1.1 Create `.gitleaks.toml` at the root with exactly this content, then verify that `mise x -- gitleaks git --redact -v --no-banner --ignore-gitleaks-allow --log-opts="--remerge-diff HEAD"` exits 0 with "no leaks found" and that `bunx oxfmt --check --no-error-on-unmatched-pattern .gitleaks.toml` passes:

    ```toml
    # Secret scan configuration. Keep [extend] useDefault = true: without it gitleaks loads no rules and reports nothing.
    # A False positive goes below as one [[allowlists]] entry: targetRules with the one rule, a regex on the captured value,
    # and a description that says why. A real credential never goes here: revoke it and record it in .gitleaksignore.
    # The regex is tested against the value the rule captured; regexTarget = "match" tests it against the whole match.
    # An entry that also names paths sets condition = "AND": without it the path alone skips every match of the rule.
    [extend]
    useDefault = true
    ```

- [x] 1.2 Create `.gitleaksignore` at the root with exactly this content, then verify that the command of 1.1 gives the same result as before the file existed:

    ```text
    # Revoked secrets only. One commit fingerprint per line, <commit>:<file>:<rule>:<line>, under a line
    # "# revoked YYYY-MM-DD: <provider, reason>". Never a fingerprint without the commit: it skips that line in every commit.
    # A False positive never goes here: it is a rule-scoped regex in .gitleaks.toml.
    ```

- [x] 1.3 Planted-token check, in a scratch clone that holds both files. Commit a file whose only line holds the planted token, then run the command of 1.1 there and verify each result:
    - the scan exits 1 and prints one finding with the rule, file, line and commit, and the token redacted;
    - after a second commit that adds a `gitleaks:allow` comment to that line, the scan still exits 1;
    - with the scratch clone's `.gitleaks.toml` replaced by a comment-only file, the scan exits 0 with "no leaks found" (this is why `useDefault = true` stays); restore the file and verify the scan exits 1 again;
    - with a `.gitleaksignore` line holding the printed fingerprint of the first commit, that finding is skipped and the second commit's finding remains.
- [x] 1.4 Add a "Secret scan" part to `README.md`, after the manual osv-scanner scan: the by-hand command (the command of 1.1) with the same note about mise's auto-install; how to tell a False positive from a real credential; how to record a False positive (one `[[allowlists]]` entry in `.gitleaks.toml`: `targetRules`, a regex on the captured value, a `description`, and a path only to narrow the regex); what to do with a real credential (revoke and rotate it, record the printed commit fingerprint in `.gitleaksignore` under `# revoked YYYY-MM-DD: <provider, reason>`, remove it from the files in the same pull request, merge that pull request as a squash merge, never rewrite history); that an inline `gitleaks:allow` comment has no effect; and a link to the three terms in `GLOSSARY.md`. Verify that the documented command runs as written and that `bun run lint:markdownlint` and `bun run lint:oxfmt` pass.
- [x] 1.5 Add the same rules to `AGENTS.md`, in "Commits", in a few sentences for agents: an inline allow comment has no effect; a False positive goes in `.gitleaks.toml` in the form of 1.4; an agent that finds a real credential stops and reports it to the owner, and never records it as a False positive; `.gitleaksignore` takes only Revoked secrets; a pull request that records one is merged as a squash merge, never as a rebase merge. Verify that `bun run lint:markdownlint` and `bun run lint:oxfmt` pass.

## 2. Hooks

Agents are refused writes to hook files. For 2.1 and 2.2, the owner applies the edit with a command the lead hands over; a helper verifies and commits.

- [x] 2.1 `.husky/pre-commit`: add the mise check of design D7 as line 1 and `--ignore-gitleaks-allow` to the gitleaks line, which becomes `mise x -- gitleaks git --pre-commit --staged --redact -v --no-banner --ignore-gitleaks-allow`. Verify that `git diff` shows one added line and one changed line; that `env PATH=/usr/bin:/bin sh -e .husky/pre-commit` prints the one-line hint and exits 1 with no other output; that the hook's gitleaks line, run as written in a scratch clone with the planted token staged, exits 1, and still exits 1 when the staged line also carries a `gitleaks:allow` comment; and that the commit of this edit passes the hook.
- [x] 2.2 `.husky/pre-push`: add the mise check of design D7 as line 1, with `pre-push:` in its message, and `--ignore-gitleaks-allow` to the gitleaks line, which becomes `mise x -- gitleaks git --redact -v --no-banner --ignore-gitleaks-allow --log-opts="--remerge-diff HEAD --not --remotes"`. Verify that `git diff` shows one added line and one changed line; that `env PATH=/usr/bin:/bin sh -e .husky/pre-push` prints the one-line hint and exits 1 with no other output; that the hook's gitleaks line, run as written in a scratch clone whose planted commit is on no remote-tracking ref, exits 1, and still exits 1 when the line also carries a `gitleaks:allow` comment; and that the next real push of this branch passes the hook.
- [x] 2.3 Update the hook descriptions in `README.md` (the pre-commit and pre-push bullets) and in `AGENTS.md` ("Commits"): both hooks stop on their first line with an install hint when mise is missing, and both gitleaks checks ignore inline allow comments. Verify that `bun run lint:markdownlint` and `bun run lint:oxfmt` pass.

## 3. CI

- [x] 3.1 In the `main` job of `.github/workflows/ci.yml`, add `fetch-depth: 0` to the checkout and add the three steps of design D1 directly after it, before "CVE scan scope", with the comment that says why they stay there. Copy the `jdx/mise-action` SHA, its version comment and the mise `version` from `.github/actions/osv-scan/action.yml` as they are on `main` that day. Leave the CVE gate steps unchanged. Verify that every `uses:` is SHA-pinned with a `# vX.Y.Z` comment, and that `mise x -- zizmor --offline`, `mise x -- actionlint -shellcheck= -pyflakes=` and `bunx oxfmt --check --no-error-on-unmatched-pattern` pass on the file.
- [x] 3.2 In `.github/workflows/pullfrog.yml`, add a "Require mise.lock" step and a `jdx/mise-action` step (same pin, `version`, `install_args: gitleaks`, `cache: false`) between the checkout and "Run agent", under a comment that says the steps are not part of the generated file and that the pre-commit hook needs mise. Verify with the three commands of 3.1 on the file.
- [x] 3.3 On the pull request's run, verify in the log of `main` that "Install mise and gitleaks" shows a locked install of the gitleaks version `mise.toml` pins; that "🔍 Secret scan" runs before "CVE scan scope", reports at least as many commits scanned as `git rev-list --count --no-merges origin/main` prints (132 on 2026-12-08) and "no leaks found"; and that `main` is green.
- [x] 3.4 Change the header comment of `mise.toml` to say that CI installs gitleaks as well as osv-scanner, and the sentence in `README.md` that says CI installs osv-scanner from mise to name both. Add to `README.md` and to `AGENTS.md` ("Commits") that the `main` check scans the full history of the checked-out commit on every pull request and every push to `main`. Verify that `mise install --locked` still succeeds and that `bun run lint:markdownlint` and `bun run lint:oxfmt` pass.

## 4. Integration checks

- [x] 4.1 `bun install --frozen-lockfile`, `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:markdownlint`, `bun run lint:knip`, `bun run typecheck`, `bun run test` and `openspec validate add-gitleaks-secret-scan --strict` exit 0 on the final commit, and `git diff --stat origin/main...HEAD` lists only the files of this change.
- [x] 4.2 On the pull request, every check is green on the final commit, and the pull request description records the results of 1.3, 2.1, 2.2 and 3.3 in words, with no token in it.

## Workflow follow-up

- After merge, sync the deltas into `openspec/specs/` (new `secret-scan`, modified `change-gates` and `security-tooling`) and archive the change. No other active change touches those three specs.
- Once `fix-cve-gate-review-findings` is archived, tighten the `cve-gate` scenario "Source-only change" so it names the CVE scan and osv-scanner (design D9).
