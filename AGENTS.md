# Agent instructions

This repository is a Claude Code plugin marketplace. There is no application
code and no library code. Everything under `plugins/` is a published plugin;
everything at the root is the toolchain that gates them.

## Package manager

**bun**, pinned in `.bun-version`. Never use npm, yarn or pnpm.

| npm                    | bun                             |
| ---------------------- | ------------------------------- |
| `npm install`          | `bun install`                   |
| `npm install <pkg>`    | `bun add <pkg>`                 |
| `npm install -D <pkg>` | `bun add -d <pkg>`              |
| `npm uninstall <pkg>`  | `bun remove <pkg>`              |
| `npm run <script>`     | `bun run <script>`              |
| `npx <cmd>`            | `bunx <cmd>`                    |
| `npm ci`               | `bun install --frozen-lockfile` |

Dependencies are pinned exact. No caret or tilde ranges — renovate manages
updates with `rangeStrategy: "pin"`.

## The version-sync invariant

A plugin's version is recorded in four files, and they must always agree:

1. `plugins/<name>/.claude-plugin/plugin.json`
2. `plugins/<name>/package.json`
3. that plugin's entry in `.claude-plugin/marketplace.json`
4. `bun.lock`, in the workspace entry `workspaces["plugins/<name>"].version`

A disagreement means consumers are offered a version that differs from the one
they receive. Release-please updates the first three in the release commit; the
`sync-lockfile` job in `.github/workflows/release-please.yml` regenerates
`bun.lock`. If you change a version by hand, change all four and run
`bun install --lockfile-only`. `bun install --frozen-lockfile` does not catch a
stale workspace version.

Run `bun run lint:marketplace` after touching any manifest. It checks all four
anchors, and also fails when a plugin directory exists but is unlisted, and when
a plugin's manifest name disagrees with the name it is listed under.

**Never bump a version by hand to make a release.** Releases come from
conventional commits via release-please. The repository itself carries no
version and no changelog — only plugins are versioned.

## Plugin conventions

- One directory per plugin under `plugins/`. The directory name, the `name` in
  `plugin.json`, and the marketplace entry name are the same string.
- Plugin names must not collide with plugins published by sibling marketplaces.
  Claude Code namespaces commands by the bare plugin name, so a second
  `experiments` would be indistinguishable from `monolab`'s at the call site.
  This is why the staging plugin is `datf-lab`.
- Every plugin carries a `package.json` (private, name-scoped) so it can hold
  scripts and tests, and so release-please has a second version anchor.
- New plugin code is written in `.ts`, never `.mjs`. Default test discovery
  does not match `*.test.mjs`, so a `.mjs` test suite reports green having
  executed nothing.
- `datf-lab` is a staging area. Material in it is promoted into its own plugin
  or deleted; nothing is meant to stay. See its `promoting-from-lab` skill.

## Toolchain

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

Type-aware linting is real here: the root `tsconfig.json` includes every
`.ts`, `.tsx`, `.mts` and `.cts` file with no exclusions for config files, so a
new TypeScript file outside those globs fails the parser rather than being
skipped quietly.

The agent scaffolding — `openspec/`, `.agent/`, `.agents/`, `.amazonq/`,
`.claude/`, `.codex/`, `.cursor/`, `.gemini/`, `.junie/`, `.opencode/`, `.pi/`,
`.github/agents/`, `.github/prompts/`, `.github/skills/` and
`.github/copilot-instructions.md` — is excluded from oxfmt, ESLint, knip,
fallow and markdownlint. Those five ignore lists must stay identical;
divergence shows up as one tool failing on files the others skip. Only
markdownlint also excludes `node_modules/`, `dist/`, `.git/` and `.worktrees/`,
which the other tools skip on their own, and `AGENTS.md` itself stays linted.

Oxfmt reads exclusions from `oxfmt.config.ts`, including explicit file and
directory arguments. For selected files, run
`bunx oxfmt --no-error-on-unmatched-pattern <files>` (add `--check` to validate).
The flag lets an entirely ignored selection exit successfully; without it,
oxfmt 0.76 reports "Expected at least one target file". A `./` prefix does not
change exclusion behavior.

## Commits

Conventional commits, enforced by commitlint on commit-msg. Branch names are
`main`, `develop`, or `<feature|fix|hotfix|chore|renovate>/<name>`. They are
checked on pre-commit, skipped on a detached HEAD, and enforced by CI on pull
requests.

pre-commit checks only what is staged: oxfmt, staged ESLint, markdownlint, the
Renovate validator when `renovate.json` is staged, `fallow audit`, gitleaks over
the staged changes (redacted output, inline `gitleaks:allow` comments ignored),
and `zizmor --offline` plus `actionlint` without shellcheck when a file directly
under `.github/workflows/` is staged.

pre-push runs, in order: gitleaks over the commits on HEAD that no remote has yet
(merge-commit diffs included, inline `gitleaks:allow` comments ignored);
osv-scanner on `bun.lock` (dev dependencies
included), only when `bun.lock` changed against `origin/main...HEAD`, and it
only reports, never blocks; then knip, typecheck and unit tests. Every check
looks at HEAD and the working tree, and a deletion-only push runs them too. knip
runs at pre-push and in CI, never at pre-commit. The osv-scanner step needs
network (the OSV API). Do not use
`git push --no-verify` except in an emergency; CI is the authority.

pre-commit and pre-push both stop on their first line, before any other check,
with a one-line hint to install mise when `mise` is not on `PATH`. Both then run
`mise install` and `mise lock --check` before any other check, on the working
tree's `mise.toml` and `mise.lock` rather than the staged copies; a failure
blocks the commit or push.

Fix an osv-scanner advisory by upgrading first. Suppress it only in
`osv-scanner.toml`, with an expiry no more than 90 days after adding it, a
reason, `Owner: pfe` and a follow-up task. The CI gate blocks the merge on
CVSS 7 and above, and on unscored advisories unless every one is LOW or
MODERATE. Set the expiry with `effectiveUntil`. An expired suppression counts again.

In CI, the `main` check runs the Secret scan over the full history of the
checked-out commit, on every pull request and every push to `main`.
The `main` check also runs the Workflow lint (with shellcheck) and the Workflow
audit (online) over the whole repository. It also fails a workflow without a
`concurrency` group, using zizmor's pedantic `concurrency-limits` audit. It runs
`mise lock --check` too, which fails on a pin without a complete lock entry. A
daily Workflow audit report shows its findings in the Security tab.

A Secret scan finding is cleared only in `.gitleaks.toml` or `.gitleaksignore`;
an inline `gitleaks:allow` comment has no effect. A False positive goes in
`.gitleaks.toml` as one `[[allowlists]]` entry: `targetRules` with the one rule
that matched, a regex on the captured value (or on the whole match, with
`regexTarget = "match"`), and a `description` that says why. A
path only narrows the regex, and needs `condition = "AND"` to do so. If you find
a real credential, stop and report it to the owner; never record it as a False
positive. `.gitleaksignore` takes only Revoked secrets: the commit fingerprint
of a credential that is already revoked, under its `# revoked` line. A pull
request that records one is merged as a squash merge, never as a rebase merge.
README has the steps and [`GLOSSARY.md`](GLOSSARY.md) defines the terms.

Scope plugin changes to the plugin (`feat(datf-lab): ...`) so release-please
attributes them to the right changelog.

## Not used here

- **No beads database.** Task tracking for this repository lives in
  `openspec/changes/`, not in a local issue database.
- **No `.mcp.json`.** This repository configures no MCP servers.
- **No Codecov.** The repository is overwhelmingly Markdown; a coverage gate
  would block changes for reasons unrelated to quality. Revisit once plugins
  carry meaningful logic.
