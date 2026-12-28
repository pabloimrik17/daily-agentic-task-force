# daily-agentic-task-force

A Claude Code plugin marketplace. Nothing else lives here — no application
code, no libraries. Every directory under `plugins/` is a plugin published to
consumers through `.claude-plugin/marketplace.json`.

It is the agentic counterpart to [`monolab`](https://github.com/pabloimrik17/monolab),
which keeps the application code and publishes its own, separate marketplace.

## Add the marketplace

```bash
/plugin marketplace add pabloimrik17/daily-agentic-task-force
/plugin install datf-lab@daily-agentic-task-force
```

Installs are keyed `<plugin>@<marketplace>`, so plugins from different
marketplaces coexist on disk. Command invocation is **not** namespaced by
marketplace — commands surface as `datf-lab:hello`, with no marketplace
qualifier. Plugin names published here must therefore not collide with plugins
a user is likely to have enabled from elsewhere; that is why the staging plugin
is `datf-lab` and not `experiments`, which `monolab` already publishes.

## Plugins

| Plugin       | Purpose                                                                                                    |
| ------------ | ---------------------------------------------------------------------------------------------------------- |
| `autonomous` | Autonomous loop entry point — gate steps, starting with a Claude quota gate                                |
| `datf-lab`   | Staging area for skills and commands under validation                                                      |
| `stonks`     | Swing-trading bookkeeping — reconciles mirrors against IBKR and keeps the Simply Wall St watchlist in step |

Current versions live in `.claude-plugin/marketplace.json`, which release-please
keeps up to date.

## Plugin lifecycle

New material starts in `datf-lab` as soon as it is worth trying on real work.
It leaves one of two ways:

- **Promoted** — used on real work more than once, scope has stopped changing,
  and it belongs to a coherent group. It moves into its own plugin or an
  existing one, and both plugins' versions move in the same change.
- **Deleted** — everything else. Most things are deleted; that is the point of
  having a lab.

The `promoting-from-lab` skill inside `datf-lab` carries the step-by-step for
both exits.

## Versioning

Versions are driven by release-please from conventional commits. Only plugins
are versioned — the repository itself carries no version and no changelog. Tags
read `datf-lab--v0.1.0`, so each plugin versions independently.

A release bumps a plugin's version in four places:

1. `plugins/<name>/.claude-plugin/plugin.json`
2. `plugins/<name>/package.json`
3. that plugin's entry in `.claude-plugin/marketplace.json`
4. `bun.lock`, in the workspace entry `workspaces["plugins/<name>"].version`

Release-please writes the first three; the `sync-lockfile` job in the release
workflow regenerates `bun.lock`. After a hand change, run
`bun install --lockfile-only`; `bun install --frozen-lockfile` does not catch a
stale workspace version.

**These four must always agree.** A disagreement means consumers are offered a
version that differs from the one they receive. `bun run lint:marketplace`
enforces it, and CI fails the change if they drift.

## Working on this repository

Bun is the runtime and the package manager; the version is pinned in
`.bun-version`.

```bash
bun install
brew install mise && mise install
```

mise (2026.11.15 or newer) is required. It holds the security binaries the
git hooks run: gitleaks, osv-scanner, zizmor and actionlint. It also holds
shellcheck, which CI uses for workflow linting. The `main` check runs
`mise lock --check`, which fails on a pin without a complete lock entry.
Tool versions are pinned in `mise.toml`, with checksums in `mise.lock`.

The hooks run `mise install` in locked mode, check every lock platform with `mise lock --check` and resolve Gitleaks with `mise which gitleaks`. An installation or lookup failure blocks the commit or push. CI installs all pinned tools and caches only downloads keyed by OS, architecture and the hash of `mise.lock`.

To scan the lockfile by hand, run:

```bash
mise install && scanner="$(mise which osv-scanner)" &&
    "$scanner" scan source -L bun.lock --config osv-scanner.toml
```

Exit 0 means no advisories remain after the acceptances in `osv-scanner.toml`
are applied. Exit 1 means advisories were found; CI decides whether they block. Any other exit is a scan error.

gitleaks runs the Secret scan: over the staged changes in pre-commit, over the commits no remote has yet in pre-push, and in CI, where the `main` check scans the full history of the checked-out commit on every pull request and every push to `main`. A finding blocks the commit, the push or the check.

The Secret scan does not read a merge commit with three or more parents: git prints no added lines for it, so a credential added only in that merge is not found.

To run it by hand as CI runs it, over the full history of `HEAD`, run:

```bash
mise install && mise lock --check && gitleaks_bin="$(mise which gitleaks)" &&
    "$gitleaks_bin" git --redact -v --no-banner --ignore-gitleaks-allow --log-opts="--remerge-diff HEAD"
```

Exit 0 means no finding remains after the recorded False positives and Revoked secrets. Exit 1 means findings: each names its rule, file, line and commit, and the matched text is redacted.

A finding is cleared only in `.gitleaks.toml` or `.gitleaksignore`. An inline `gitleaks:allow` comment has no effect.

To tell a False positive from a real credential, read the line the finding names. A token or key that works, or ever worked, is a real credential. An identifier, a hash or a test value that only fits the rule's pattern is a False positive. When in doubt, treat it as real.

To record a False positive, add one `[[allowlists]]` entry to `.gitleaks.toml`:

```toml
[[allowlists]]
description = "<why the match is not a credential>"
targetRules = ["<the rule the finding names>"]
regexes = ['''<a regex on the captured value>''']
```

- `targetRules` holds the one rule that matched, so the entry cannot hide a match of another rule. If the scan then reports the same text under another rule, usually `generic-api-key`, add a second entry for that rule. Do not drop `targetRules`: the entry would then apply to every rule.
- `regexes` is tested against the value the rule captured, not against the whole match, a line or a commit, so the entry still holds after the code moves. To anchor the regex on the text around the value, such as a field name, add `regexTarget = "match"`.
- Add `paths` only to narrow the regex, and then add `condition = "AND"` too. Without it, gitleaks skips every match of that rule in those paths, whatever the regex says.

A real credential that a hook stopped has not left your machine. If the pre-commit hook stopped it, remove it from the staged files and commit again. If the pre-push hook stopped it, remove it by amending or rebasing the unpushed commit, and push only then. Revoke it anyway if it was exposed anywhere else. Nothing is recorded.

To handle a real credential in a commit already pushed:

- Revoke and rotate it at its provider first.
- Add the fingerprint the finding prints, `<commit>:<file>:<rule>:<line>`, to `.gitleaksignore` under a line `# revoked YYYY-MM-DD: <provider, reason>`. Only that one finding in that commit is skipped, so the same credential added again fails the Secret scan.
- Remove the credential from the files in the same pull request.
- Merge that pull request as a squash merge, never as a rebase merge. A rebase merge replays the commit under a new id that the fingerprint does not name, and the next Secret scan of `main` fails.
- Never add a fingerprint without the commit (`<file>:<rule>:<line>`, as the pre-commit hook prints it): it skips that line in every commit.
- Never record a real credential as a False positive, and never rewrite pushed history.

Secret scan, False positive and Revoked secret are defined in the [Repository tooling glossary](GLOSSARY.md).

The Workflow lint fails a change when a workflow would not run as written. The Workflow audit fails a change when a workflow could be abused.

The pre-commit hook runs both on the staged files directly under `.github/workflows/`: actionlint without shellcheck, and zizmor offline. A YAML file in a subdirectory is not a workflow, so the hook skips it.

The `main` check runs both over the whole repository on every pull request and every push to `main`: actionlint with shellcheck, and zizmor online. Each finding shows as an annotation. A daily run, "Workflow audit report", shows the Workflow audit findings in the Security tab. A finding never fails that run.

To run them by hand, from the repository root:

```bash
mise x -- actionlint -shellcheck= -pyflakes=
mise x -- zizmor --offline .
GH_TOKEN=$(gh auth token) mise x -- zizmor .
```

The first command is the Workflow lint as the hook runs it. The second is the Workflow audit as the hook runs it. The third also runs the online audits, as CI does.

To run the Workflow lint as CI runs it, with shellcheck, run:

```bash
mise x -- actionlint -pyflakes=
```

On Apple Silicon this command can hang (rhysd/actionlint#650). Stop it and rely on the `main` check for shellcheck.

Every finding blocks, at every severity, until it is fixed or recorded as an Accepted finding with its reason:

- A zizmor finding: put `# zizmor: ignore[<audit>] <reason>` on the line of the finding.
- A shellcheck finding: put `# shellcheck disable=SC<code> # <reason>` above the line in the `run:` script.
- Any other actionlint finding: add an entry to `.github/actionlint.yml`, scoped by path and message, with a comment that gives the reason. actionlint has no inline form.

Dismissing an alert in the Security tab accepts nothing. The `main` check and the hook read the repository, not the alert, so the finding still fails them.

Workflow lint, Workflow audit and Accepted finding are defined in the [Repository tooling glossary](GLOSSARY.md).

| Command                     | What it checks                                                     |
| --------------------------- | ------------------------------------------------------------------ |
| `bun run lint:oxfmt`        | Formatting (`:fix` to apply)                                       |
| `bun run lint:eslint`       | ESLint, including type-aware rules                                 |
| `bun run lint:markdownlint` | Markdown                                                           |
| `bun run lint:knip`         | Unused files, exports and dependencies; more than one import cycle |
| `bun run lint:fallow`       | Dead code, full repository                                         |
| `bun run lint:marketplace`  | Marketplace consistency and version agreement                      |
| `bun run typecheck`         | TypeScript                                                         |
| `bun run test`              | Vitest, across repo scripts and every plugin workspace             |

`eslint-suppressions.json` records the hits that were already there when a rule was turned on, as a count per rule and file. One more hit in that file shows every hit of that rule there, old ones too, and `--fix` corrects none of them: look for the one you added. When you fix a recorded hit, `bun run lint:eslint`, `bun run lint:eslint:fix` and the pre-commit hook lower its count by themselves. The hook leaves the file modified and unstaged: commit it afterwards. While the file already holds uncommitted changes, the hook leaves it as it is, and the next `bun run lint:eslint` lowers it.

Commits and pushes are gated by husky. Branches must match
`main`, `develop`, or `<feature|fix|hotfix|chore|renovate>/<name>`.

- **pre-commit** stops on its first line, before any other check, with a
  one-line hint to install mise when `mise` is not on your PATH. Next it runs
  `mise install` and `mise lock --check` on the working tree's `mise.toml` and
  `mise.lock`, not the staged copies; a failure blocks the commit. Then it checks
  only what is staged: `validate-branch-name`, then
  `lint-staged` (oxfmt, ESLint on staged TypeScript and YAML, markdownlint, the Renovate
  validator when `renovate.json` is staged, `fallow audit`, and `zizmor --offline`
  plus `actionlint` without shellcheck when a file directly under
  `.github/workflows/` is staged), then
  gitleaks over the staged changes, with redacted output and inline
  `gitleaks:allow` comments ignored. The branch-name check is
  skipped on a detached HEAD, for example while amending during an interactive
  rebase. CI enforces the branch name on pull requests.
- **commit-msg** runs `commitlint`.
- **pre-push** stops on its first line with the same hint when `mise` is not on
  your PATH. Next it runs `mise install` and `mise lock --check` on the working
  tree's `mise.toml` and `mise.lock`; a failure blocks the push. Then it runs, in
  order: gitleaks over the commits on `HEAD` that no
  remote has yet, including the diffs of merge commits and ignoring inline
  `gitleaks:allow` comments; osv-scanner on
  `bun.lock` (dev dependencies included), only when `bun.lock` changed against
  `origin/main...HEAD`, and report-only; then knip, typecheck and the unit
  tests. Every check looks at `HEAD` and the working tree, and a push that only
  deletes remote refs runs them too. knip runs at pre-push and in CI, not at
  pre-commit.

When `bun.lock` changed, pre-push needs network access for the OSV advisory
database. In an emergency, `git push --no-verify` skips it; CI is the authority.

To fix an osv-scanner advisory, upgrade the dependency first. Suppress it only in
`osv-scanner.toml`, with an expiry date no more than 90 days after you add it,
a reason, `Owner: pfe` and a follow-up task. The CI gate blocks CVSS 7 and
above, and unscored advisories unless every one is LOW or MODERATE. When the
date passes, the advisory counts again. Use `effectiveUntil` for the expiry date.

### Repository settings

The repository is public and carries the MIT licence in `LICENSE`. These settings live on GitHub, not in the tree. Read each one back with `gh api`.

CodeQL default setup scans JavaScript/TypeScript and Actions. It reports alerts to the Security tab only. It is not a required check, so an alert never blocks a merge.

```bash
gh api repos/{owner}/{repo}/code-scanning/default-setup
```

GitHub refuses a workflow that references an action by a tag or a branch instead of a full commit SHA (`sha_pinning_required`).

```bash
gh api repos/{owner}/{repo}/actions/permissions
```

Every workflow declares a `concurrency` group. The "Check workflow concurrency" step of the `main` check runs `zizmor --persona=pedantic` and fails on a workflow without one.

Two rulesets protect `main`:

- **Protected branches** requires a pull request with 0 approvals, no code-owner review and every review thread resolved. The required checks are `main` and `audit`. The admin role can bypass it.
- **Branch integrity** forbids deleting `main` and force-pushing to it. Nobody can bypass it.

```bash
gh api repos/{owner}/{repo}/rulesets/24019887 # Protected branches
gh api repos/{owner}/{repo}/rulesets/24260799 # Branch integrity
```

## Adding a plugin

1. `mkdir -p plugins/<name>/.claude-plugin`
2. Write `plugins/<name>/.claude-plugin/plugin.json` — name, version `0.1.0`,
   description, author, license, repository, homepage.
3. Write `plugins/<name>/package.json` — private, name-scoped, same version.
4. Add a `plugins[]` entry to `.claude-plugin/marketplace.json` with the same
   name, `./plugins/<name>` as source, the same version, and a description.
5. Add matching entries to `release-please-config.json` and
   `.release-please-manifest.json`.
6. Run `bun install --lockfile-only` to add the plugin's workspace entry to
   `bun.lock`.
7. Run `bun run lint:marketplace`.

Step 7 is not optional: a plugin directory that exists but is unlisted fails
validation, and so does one whose four versions disagree.

## Stonks OAuth documentation site

`docs/` contains the public homepage and privacy policy for **Stonks personal**,
whose plugin is in development. These static pages support the personal Google
Sheets OAuth setup; they do not collect portfolio data.

To publish after merging the pages, open repository **Settings → Pages**, select
**Deploy from a branch**, choose **main** and **/docs**, and save. The expected URLs
are:

- Homepage: <https://pabloimrik17.github.io/daily-agentic-task-force/>
- Privacy policy: <https://pabloimrik17.github.io/daily-agentic-task-force/privacy.html>

Use those URLs in Google Auth Platform's Branding settings only once they are
publicly reachable. Google decides whether the OAuth branding meets its
requirements; hosting the pages does not guarantee approval.

If Google requests ownership verification, use the same Google account that owns
the OAuth project to add the homepage as a **URL-prefix** property in Search
Console. Choose HTML-file or HTML-tag verification, publish the exact file in
`docs/` or add the supplied tag to `docs/index.html`, then verify. Keep the file or
tag present afterward. This verifies the project site rather than the entire
`github.io` domain.

Review the privacy policy whenever the plugin's data handling changes, including
AI-provider processing and local storage. Keep the OAuth app name consistent with
**Stonks personal** on these pages.
