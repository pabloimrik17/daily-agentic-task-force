# Design

## Context

See `proposal.md` (Why) for the motivation and the three delta specs for the requirements.

- The archived change `2026-10-22-add-mise-security-hooks` pinned gitleaks in `mise.toml` (8.30.1 today, with checksums in `mise.lock` for linux-x64, macos-arm64 and macos-x64) and added it to both hooks:
    - `.husky/pre-commit` ends with `mise x -- gitleaks git --pre-commit --staged --redact -v --no-banner`.
    - `.husky/pre-push` starts its checks with `mise x -- gitleaks git --redact -v --no-banner --log-opts="--remerge-diff HEAD --not --remotes"`.
    - Neither hook checks for mise. Without it, pre-commit runs the branch check and lint-staged first and then fails at the gitleaks line with the shell's "command not found".
- `ci.yml` has one job, `main`. The "Protected branches" ruleset requires the checks `main` and `audit`. `main` checks out at depth 1 and its second step, "CVE scan scope", runs `git fetch --no-tags --depth=1 origin "$BASE_SHA"` on pull requests.
- `jdx/mise-action` is used in one place, `.github/actions/osv-scan/action.yml`: pinned by SHA, with a pinned mise `version`, `cache: false`, and a "Require mise.lock" step before it, because the action adds `--locked` only when `mise.lock` exists.
- `pullfrog.yml` checks out and runs the agent. It installs no mise, so a commit the agent makes fails at the gitleaks line of the pre-commit hook.
- The repository is public. GitHub secret scanning and push protection are on and show 0 alerts. All three merge methods (merge commit, squash, rebase) are allowed.
- Measured on 2026-12-08 with gitleaks 8.30.1:
    - `gitleaks git --redact -v --no-banner --ignore-gitleaks-allow --log-opts="--remerge-diff HEAD"` on `main` at `9f922fb`: 132 commits scanned (149 reachable, merges excluded), 14.6 MB in 0.4 s, no leaks. Every other local and remote branch is clean too.
    - No `gitleaks:allow` comment exists in the repository, so turning inline comments off changes no result today.
    - An empty or comment-only `.gitleaks.toml` loads no rules: the scan reports no leaks on a planted token. A comment-only `.gitleaksignore` does not change the result.
    - In a full clone, `git fetch --depth=1 origin <base>` makes the clone shallow and cuts its history at `<base>`: a six-commit scratch history dropped to two commits.

## Goals / Non-Goals

**Goals:**

- The hooks, CI and the by-hand command run the same pinned gitleaks with the same flags and the same two exception files.
- Each kind of exception has one place and one form, and neither form can hide a new leak.
- The scan blocks from the first run, because the history is clean and no exception is needed.

**Non-Goals:**

- A new CI job, a ruleset change, or a change to the allowed merge methods.
- Any edit to the CVE gate steps, to `.github/actions/osv-scan/action.yml` or to the `cve-gate` spec.
- A mechanical check that `.gitleaks.toml` still holds `useDefault = true`. The header comment and review carry it.

## Decisions

### D1. The Secret scan is three steps inside `main`, on a full clone

```yaml
- name: Checkout code
  uses: actions/checkout@<the pin ci.yml has on main> # vX.Y.Z
  with:
      fetch-depth: 0
      persist-credentials: false

# The Secret scan stays before "CVE scan scope": that step's depth-1 fetch cuts the clone's history at the base commit.
- name: Require mise.lock
  run: |
      test -f mise.lock || { echo "::error::mise.lock is missing, so gitleaks cannot be installed locked."; exit 1; }

- name: Install mise and gitleaks
  uses: jdx/mise-action@<the pin in .github/actions/osv-scan/action.yml> # vX.Y.Z
  with:
      version: <the version in .github/actions/osv-scan/action.yml>
      install_args: gitleaks
      cache: false

- name: 🔍 Secret scan
  run: gitleaks git --redact -v --no-banner --ignore-gitleaks-allow --log-opts="--remerge-diff HEAD"
```

- **Inside `main`, not a new job.** `main` is already a required check, so the scan blocks merges with no ruleset change and no extra runner start. Decided by the owner on 2026-12-08.
- **Full clone.** `fetch-depth: 0` with no `filter`, so the scan reads every blob locally. The history is about 15 MB.
- **The pins are the repository's own.** The implementation copies the `jdx/mise-action` SHA and the mise `version` from the scan action as they are on `main` that day. `install_args: gitleaks` keeps the install to one tool, and `cache: false` makes every run download it and check it against `mise.lock`.
- **The guard is repeated, not shared.** The "Require mise.lock" step of the scan action runs only when the CVE gate scans; the Secret scan runs on every run and needs its own.
- When the CVE gate also scans, the scan action installs mise a second time in the same job. That costs a few seconds and keeps the action untouched.
- No `permissions` change: the scan needs only `contents: read`.

Alternative considered: a separate `secrets` job, as monolab has. Rejected by the owner: it would need a ruleset change or an aggregator job here, where `main` is the work job.

### D2. The scan runs before "CVE scan scope"

The three steps go directly after the checkout. If they ran after "CVE scan scope", its `git fetch --depth=1` would have cut the history at the pull request's base, and the scan would read only the pull request's own commits and still pass. The spec scenario "Commits older than the pull request's base" states the behaviour; a comment above the steps says why the order matters; and task 3.3 checks the scanned-commit count on the pull request's run.

Running first also fails fast: the scan takes under a second, and a finding stops the job before Bun is installed.

Alternative considered: dropping `--depth=1` from the scope step, since a full clone already holds the base commit. Rejected for this change: it edits a CVE gate step, and the order plus the comment is enough. It stays a possible follow-up.

### D3. Full history of `HEAD` on every run, nothing else

- **Full history every time.** A range scan would miss a gitleaks bump or a narrowed `.gitleaks.toml` that now matches an old commit, commits that skipped the hooks, and direct pushes to `main`. It would also need range logic for force-pushes and stale bases.
- **`--log-opts="--remerge-diff HEAD"`.** gitleaks' default log options include `--all`, and a full clone fetches every branch, so the default would also scan unmerged branches such as Renovate's. `HEAD` is the merge commit on pull requests and the pushed commit on pushes. `--remerge-diff` adds what a merge commit changed while resolving conflicts.
- **No schedule.** The result changes only when history, `.gitleaks.toml`, `.gitleaksignore` or the pinned gitleaks changes, and each of those arrives through a pull request or a push that `main` already scans.
- **No SARIF.** Every finding blocks until it is fixed or recorded, so there is nothing to track in the Security tab.
- **Direct pushes to `main`.** The owner can bypass the ruleset. The push run then fails after the fact; it cannot block. The credential is revoked like any other.

### D4. Inline allow comments are off everywhere

All four commands carry `--ignore-gitleaks-allow`: both hooks, the CI step and the README command. A `gitleaks:allow` comment silences a finding with no rule scope and no reason, and anyone who can edit a line can add one. With the flag, every exception is a reviewed line in one of two files.

### D5. Two exception files, created now

`.gitleaks.toml`:

```toml
# Secret scan configuration. Keep [extend] useDefault = true: without it gitleaks loads no rules and reports nothing.
# A False positive goes below as one [[allowlists]] entry: targetRules with the one rule, a regex on the captured value,
# and a description that says why. A real credential never goes here: revoke it and record it in .gitleaksignore.
# The regex is tested against the value the rule captured; regexTarget = "match" tests it against the whole match.
# An entry that also names paths sets condition = "AND": without it the path alone skips every match of the rule.
[extend]
useDefault = true
```

`.gitleaksignore`:

```text
# Revoked secrets only. One commit fingerprint per line, <commit>:<file>:<rule>:<line>, under a line
# "# revoked YYYY-MM-DD: <provider, reason>". Never a fingerprint without the commit: it skips that line in every commit.
# A False positive never goes here: it is a rule-scoped regex in .gitleaks.toml.
```

- **Both exist with no exception in them**, as a record for the next person or agent of where an exception goes. Decided by the owner on 2026-12-08.
- **`.gitleaks.toml` is never empty.** Once the file exists, gitleaks reads its rules from it alone, so `[extend] useDefault = true` is what keeps the default rules.
- **A False positive is one `[[allowlists]]` entry**: `targetRules` with the one rule that misfired, `regexes` on the captured value (the default regex target; `regexTarget = "match"` tests the whole match), and a `description`. A pattern still matches after the code moves, and it cannot silence another rule. An entry keyed on a line or a commit is not used: it either breaks on the next edit or hides more than the one match. An entry may name a path to narrow its regex, never in place of the regex.
- **A Revoked secret is the fingerprint gitleaks prints**, copied as printed, under its `# revoked` line. A fingerprint names one commit, so the same credential added in a new commit fails again.
- gitleaks loads both files from the scanned directory, so no command needs `--config`.

### D6. A Revoked secret needs a squash merge

The pull request that records a Revoked secret also removes the credential from the files. Merged as a squash merge, it reaches `main` as one commit that adds no credential. A rebase merge replays the commit that added it under a new id, which the fingerprint does not name, and the next full-history scan fails. A merge commit keeps the id, but the rule is one method for every case: a squash merge.

The repository allows all three methods and this change does not restrict them; the rule is in README and AGENTS.md.

### D7. Hooks: one flag and one first line

`.husky/pre-commit` gains this first line, and `--ignore-gitleaks-allow` on its gitleaks line:

```sh
command -v mise >/dev/null 2>&1 || { echo "pre-commit: install mise (https://mise.jdx.dev/getting-started.html) to run the git hooks"; exit 1; }
```

`.husky/pre-push` gains the same first line with `pre-push:` in the message, and `--ignore-gitleaks-allow` on its gitleaks line. Nothing else in either hook changes.

Agents are refused writes to hook files. The owner applies each edit with a command the lead hands over; a helper then verifies the result and commits it.

### D8. Pullfrog installs mise before the agent step

`pullfrog.yml` gains a "Require mise.lock" step and a `jdx/mise-action` step (same pin, `version`, `install_args: gitleaks` and `cache: false` as D1) between the checkout and "Run agent". The file's header says to edit only where indicated, so the step carries a comment saying it is not part of the generated file and why it is there.

Not checked for this repository: whether the agent's pushes also run the pre-push hook. If they do, mise is there for it too.

### D9. Where each requirement lives

- `secret-scan` (new) holds only what is new: the CI scan, the inline-comment rule, the exception files, False positive and Revoked secret, and the documentation.
- `change-gates` already describes the gitleaks check of each hook, so the flag is added there.
- `security-tooling` already describes how hooks and CI get their binaries, so the first-line hint and the gitleaks install in CI are added there.
- No requirement moves between specs.
- `cve-gate` gets no delta. Its scenario "Source-only change" says `main` "runs no scan, installs no scanner". After this change `main` installs gitleaks and runs the Secret scan on every run, so that sentence is true only when read as the CVE scan and osv-scanner, which is what the requirement above it is about. The wording can be tightened once `fix-cve-gate-review-findings` is archived.

### D10. A root glossary for repository tooling

`GLOSSARY.md` at the root, context "Repository tooling", defines Secret scan, False positive and Revoked secret, with the definitions of monolab's `docs/GLOSSARY.md` word for word. `GLOSSARY-MAP.md` lists it as a third context. Both files land in the proposal commit, so the proposal can link to the terms.

## Earlier decisions this change replaces

All three are in the archived change `2026-10-22-add-mise-security-hooks`.

| Earlier decision                                                                                                           | Where                               | Now                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| A false positive gets a fingerprint in `.gitleaksignore`.                                                                  | design D7, tasks                    | A False positive is a rule-scoped regex in `.gitleaks.toml`; `.gitleaksignore` holds only Revoked secrets (D5).  |
| CI scans gitleaks over the pull request range, plus a weekly scan (planned for a later task).                              | proposal non-goals, design D2       | CI scans the full history of `HEAD` on every run; no range, no schedule (D3).                                    |
| Without mise a hook fails with the shell's "command not found"; a one-line hint was dropped in review as adding too little. | design D1                           | Both hooks check for mise on their first line and print a one-line hint (D7). It is one line, not a helper script. |

The third was not in the owner's list of replaced decisions; it follows from the decision to add the hint.

## Risks / Trade-offs

- [A later edit moves the scan below "CVE scan scope", and it silently scans only the pull request's commits] → The comment above the steps, the spec scenario, and the commit count in the scan's log (task 3.3).
- [`[extend] useDefault = true` is removed and the scan passes on everything] → The header comment says so on the first line, and the spec scenario "Configuration without the default rules" names it. No mechanical check.
- [A gitleaks bump adds a rule that matches an old commit] → The bump's pull request fails `main`. Record the match as a False positive, or revoke it and record it as a Revoked secret, on that branch. This is the intended behaviour of the full-history scan.
- [A merge commit with three or more parents adds a credential] → `git log --remerge-diff` prints no added lines for such a merge: it writes a warning and exits 0 (measured with git 2.56.1), so the Secret scan does not find a credential added only there. No such merge exists in this repository's history, and GitHub does not create one when it merges a pull request. README states the limit; the guard is decided in agentic-task-6c2p.116.
- [A pull request that records a Revoked secret is merged as a rebase merge] → The next run on `main` fails and names the new commit; add that fingerprint under the same `# revoked` line.
- [A finding now stops `main` before lint and tests run] → Intended: the credential is the first thing to deal with.
- [The full clone grows with the repository] → 15 MB and under a second today. Revisit if the checkout passes a minute.
- [The Pullfrog template is regenerated and drops the mise steps] → The comment marks them as local; a dropped step shows as a failed agent commit.
- [The scenario wording in `cve-gate` reads wrong literally] → See D9.
- [mise start-up on every commit] → Unchanged: the hooks already call `mise x`.

## Migration Plan

One pull request. Its first commit is this proposal; the implementation lands in the same pull request after the owner's review.

1. The exception files and the documentation.
2. The hook edits, applied by the owner.
3. The CI and Pullfrog steps. The pull request's own run is the proof: `main` installs the locked gitleaks, scans the full history and passes.

Rollback: remove the three steps from `ci.yml` and restore the depth-1 checkout, or revert the pull request. The hook lines can stay.

## Open Questions

None that change the specs or the tasks.
