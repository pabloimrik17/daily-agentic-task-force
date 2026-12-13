# Bug sweep (task 8.1)

Date: 2026-12-12. Read-only: nothing was written to any tracker.

What was read: every open task on Beads, on the four configured GitHub repositories (`github.repos`: dotfiles, kinkoi-project, monolab, daily-agentic-task-force, all under pabloimrik17) and on Linear (all teams, backlog, unstarted, started and triage states). Commands used: `bd list --limit 0 --json`, `bd list --label bug --limit 0 --json`, `gh issue list -R <repo> --state open --limit 1000 --json number,title,url,labels,issueType,body`, `gh api repos/<repo>/issues/<n>`, `linear issue query --all-teams -s <state> --limit all --json`.

## Counts

| Group                                          | Entries |
| ---------------------------------------------- | ------: |
| Open tasks read, Beads                         |    1410 |
| Open issues read, GitHub (4 repositories)      |      31 |
| Open issues read, Linear (197 backlog, 5 in progress, 0 unstarted, 0 triage) |     202 |
| GitHub — mechanical                            |       8 |
| Beads — mechanical                             |       0 |
| GitHub — judged                                |       1 |
| Beads — judged                                 |      39 |
| Linear — judged                                |      27 |

Mechanical queries: `gh issue list --label bug` returned 8 open issues (monolab 3, daily-agentic-task-force 5), and none of the 31 open issues reports an issue type, so all 8 lack type `Bug`. `bd list --label bug` returned 5 open tasks, all already typed `bug`, so no Beads task is a mechanical candidate. On Linear, the only open issue carrying `bug` is DOT-247, so it needs nothing.

Judged entries come from titles read in bulk and, for the plausible ones, descriptions. Only entries with confidence 0.5 or more are listed, highest first. Many Beads tasks are improvements, audits, migrations or evaluations and were left out.

## GitHub — mechanical

- pabloimrik17/monolab#477 — experiments: partition-breaking-changes merges co-upgrade sets by peer name, not by peer range
  - URL: https://github.com/pabloimrik17/monolab/issues/477
  - Current: no issue type, labels `bug`, `personal`, `grill-me`
  - Reason: labelled `bug`, issue type `Bug` unset
  - Confidence: 1
- pabloimrik17/monolab#476 — experiments: check-dossier reports false cache-coverage errors on cross-project plans (reads currentVersion, plan has mostCommonCurrent)
  - URL: https://github.com/pabloimrik17/monolab/issues/476
  - Current: no issue type, labels `bug`, `personal`, `grill-me`
  - Reason: labelled `bug`, issue type `Bug` unset
  - Confidence: 1
- pabloimrik17/monolab#296 — oxfmt: release-please output drifts back after prettify-pr; consider ignoring those files instead
  - URL: https://github.com/pabloimrik17/monolab/issues/296
  - Current: no issue type, labels `bug`, `personal`, `grill-me`
  - Reason: labelled `bug`, issue type `Bug` unset
  - Confidence: 1
- pabloimrik17/daily-agentic-task-force#152 — stonks: scope watchlist row discovery to the watchlist entries so promo /stocks/ or /etfs/ links do not become rows
  - URL: https://github.com/pabloimrik17/daily-agentic-task-force/issues/152
  - Current: no issue type, labels `bug`, `personal`, `HITL`, `proposal`
  - Reason: labelled `bug`, issue type `Bug` unset
  - Confidence: 1
- pabloimrik17/daily-agentic-task-force#151 — stonks: keep non-holding /stocks/ and /etfs/ links on a tableless SWS portfolio page out of the collected holdings
  - URL: https://github.com/pabloimrik17/daily-agentic-task-force/issues/151
  - Current: no issue type, labels `bug`, `personal`, `HITL`, `proposal`
  - Reason: labelled `bug`, issue type `Bug` unset
  - Confidence: 1
- pabloimrik17/daily-agentic-task-force#150 — stonks: pick the watchlist row's own listing link when a row carries both a /stocks/ and an /etfs/ link
  - URL: https://github.com/pabloimrik17/daily-agentic-task-force/issues/150
  - Current: no issue type, labels `bug`, `personal`, `AFK`, `proposal`
  - Reason: labelled `bug`, issue type `Bug` unset
  - Confidence: 1
- pabloimrik17/daily-agentic-task-force#70 — stonks: C7 reports the user's own positions as the Trader having exited
  - URL: https://github.com/pabloimrik17/daily-agentic-task-force/issues/70
  - Current: no issue type, labels `bug`, `personal`, `grill-me`
  - Reason: labelled `bug`, issue type `Bug` unset
  - Confidence: 1
- pabloimrik17/daily-agentic-task-force#69 — stonks: C6 can never evaluate IBKR's unit-less trails
  - URL: https://github.com/pabloimrik17/daily-agentic-task-force/issues/69
  - Current: no issue type, labels `bug`, `personal`, `grill-me`
  - Reason: labelled `bug`, issue type `Bug` unset
  - Confidence: 1

## Beads — mechanical

None. All 5 open Beads tasks labelled `bug` already have type `bug`.

## GitHub — judged

- pabloimrik17/monolab#494 — [monolab] fix isolate-nx-from-git-hook-env task 2.2's index-count check (post-commit counts must match)
  - URL: https://github.com/pabloimrik17/monolab/issues/494
  - Current: no issue type, labels `personal`, `grill-me`
  - Reason: fixes a wrong index-count check in a task list; the same finding as the Beads task fxof
  - Confidence: 0.5

## Beads — judged

- `agentic-task-18kh` — autonomous: an unreadable attempt record stops every task, not only its own
  - Current: type `task`, labels `AFK`, `autonomous`, `daily-agentic-task-force`, `personal`, `proposal`; status open
  - Reason: one unreadable attempt record stops every task sharing the state directory
  - Confidence: 0.85
- `agentic-task-o8cb` — [picossi-front] apps/web/src is never type-checked: build runs tsc on the solution tsconfig (files: [])
  - Current: type `task`, labels `AFK`, `picossi-front`, `proposal`, `tech-debt`, `typescript`, `work`; status open
  - Reason: apps/web/src is never type-checked, so type errors pass CI
  - Confidence: 0.8
- `agentic-task-ahyd` — [monolab] Root lint:oxfmt fails on the experiments plugin.json
  - Current: type `task`, labels `grill-me`, `monolab`, `personal`; status open
  - Reason: root lint:oxfmt fails on a file CI passes, a check that is wrong
  - Confidence: 0.8
- `agentic-task-nm1t.19` — [grupo-paripe-mobile-app] Fix white labels on light grey background in iOS profile and edit-profile screens
  - Current: type `task`, labels `expo`, `grill-me`, `grupo-paripe-mobile-app`, `nazaries`, `work`; status open
  - Reason: white labels unreadable on a light grey page on iOS
  - Confidence: 0.8
- `agentic-task-tv43.13` — [fleet] Renovate runner regex drops consecutive pins: non-consuming lead boundary in canon
  - Current: type `task`, labels `AFK`, `nazaries`, `proposal`, `work`; status open
  - Reason: Renovate regex silently drops the second of consecutive pins
  - Confidence: 0.8
- `agentic-task-tv43.16` — [flota personal] Renovate bunx regex drops consecutive pins in daily-agentic-task-force (counterpart of agentic-task-tv43.13)
  - Current: type `task`, labels `HITL`, `flota`, `personal`, `proposal`; status open
  - Reason: same dropped-pin defect in daily-agentic-task-force
  - Confidence: 0.8
- `WebstormProjects-ndi` — Fix is_cask_installed directory-test short-circuit (migracion de propiedad de 24 apps)
  - Current: type `task`, labels `dotfiles`, `personal`, `triage-me`; status open
  - Reason: is_cask_installed short-circuits on the directory, so 24 apps count as cask-installed
  - Confidence: 0.75
- `WebstormProjects-ukzu` — [iot-platform-frontend] PestAvg.createWithRecovery: guard misclassifies a valid empty type as unrecoverable
  - Current: type `task`, labels `grill-me`, `iot-platform-frontend`, `tech-debt`, `work`, `zod`; status open
  - Reason: createWithRecovery guard misclassifies a valid empty value
  - Confidence: 0.75
- `agentic-task-wujn` — [flota personal] lint-staged 17.6.0 commits ESLint whole-project fixes outside the staged files (nx affected lint:eslint:fix): decide what to do
  - Current: type `task`, labels `eslint`, `flota`, `grill-me`, `hooks`, `monolab`, `nx`, `personal`; status open
  - Reason: lint-staged commits whole-project ESLint fixes outside the staged files
  - Confidence: 0.7
- `agentic-task-z0pl` — monolab: OpenSpec ignores rules under rules.delta-spec in openspec/config.yaml
  - Current: type `task`, labels `HITL`, `monolab`, `openspec`, `personal`, `proposal`; status open
  - Reason: OpenSpec ignores rules under rules.delta-spec and warns on every call
  - Confidence: 0.7
- `agentic-task-wicm` — Non-claude commands outside an interactive terminal ignore the repo's .nvmrc
  - Current: type `feature`, labels `dotfiles`, `grill-me`, `personal`; status open
  - Reason: commands outside an interactive terminal ignore the repo .nvmrc (typed feature)
  - Confidence: 0.7
- `agentic-task-onit.8` — [eci-av] paths-filter: the root filter is always true under the default quantifier (** matches every file)
  - Current: type `task`, labels `HITL`, `ci`, `eci-av`, `proposal`, `work`; status open
  - Reason: paths-filter root filter is always true, so the filter never excludes anything
  - Confidence: 0.7
- `agentic-task-tv43.14` — [fleet] Renovate MCP regex depends on command/args field order
  - Current: type `task`, labels `AFK`, `nazaries`, `proposal`, `work`; status open
  - Reason: Renovate MCP matcher skips a pin when command/args order differs
  - Confidence: 0.6
- `agentic-task-6jii` — [monolab] Validate Renovate config fails on develop's dependencyDashboard object
  - Current: type `task`, labels `AFK`, `grill-me`, `monolab`, `personal`; status open
  - Reason: Renovate config validator rejects develop renovate.json
  - Confidence: 0.6
- `agentic-task-tu1l` — dotfiles: keep cswap auto-switch from going blind after a usage 429
  - Current: type `task`, labels `AFK`, `personal`, `proposal`; status open
  - Reason: cswap auto-switch goes blind after a usage 429
  - Confidence: 0.6
- `agentic-task-v9ls` — dotfiles: a skill missing upstream should not fail the whole package install
  - Current: type `task`, labels `dotfiles`, `grill-me`, `personal`; status open
  - Reason: a skill missing upstream fails the whole package install
  - Confidence: 0.6
- `agentic-task-fxof` — [monolab] fix isolate-nx-from-git-hook-env task 2.2's index-count check (post-commit counts must match)
  - Current: type `task`, labels `grill-me`, `hooks`, `monolab`, `personal`, `tooling`; status open
  - Reason: task 2.2 index-count check is wrong
  - Confidence: 0.6
- `agentic-task-h08z` — workspace: repair relative Beads redirects on this host so new worktrees inherit absolute pointers
  - Current: type `task`, labels `AFK`, `agentic-task`, `dx`, `personal`, `proposal`, `tooling`; status open
  - Reason: relative Beads redirects break in new worktrees
  - Confidence: 0.6
- `WebstormProjects-curt.6` — iot-platform-frontend: library.ts does not import eslint-plugin-i18next — packages/{authentication,core,user} get zero i18next rules (152 files, 0 .tsx, MEASURED cost 0, preventive)
  - Current: type `task`, labels `eslint`, `grill-me`, `iot-platform-frontend`, `lint-coverage`, `monorepo`, `tech-debt`, `work`; status open
  - Reason: library.ts omits eslint-plugin-i18next, three packages get zero i18next rules
  - Confidence: 0.6
- `agentic-task-84c9` — [fleet] Renovate markdownlint group PR goes red when the engine ships before markdownlint-cli
  - Current: type `task`, labels `grill-me`, `work`; status open
  - Reason: Renovate markdownlint group PR goes red when the engine ships first
  - Confidence: 0.6
- `agentic-task-7oga` — monolab: Codecov compara PRs contra un develop obsoleto
  - Current: type `task`, labels `ci`, `codecov`, `grill-me`, `monolab`, `personal`; status open
  - Reason: Codecov compares PRs against an obsolete develop commit
  - Confidence: 0.6
- `WebstormProjects-9d3` — pre-commit: aislar nx de GIT_INDEX_FILE (clone de nx-ai-agents-config pisa el index del worktree)
  - Current: type `task`, labels `monolab`, `personal`, `triage-me`; status open
  - Reason: pre-commit: nx clone overwrites the worktree index (GIT_INDEX_FILE)
  - Confidence: 0.6
- `agentic-task-tv43.19` — [flota work] Renovate bunx/pnpx array matcher misses Dockerfile exec-form RUN/CMD/ENTRYPOINT
  - Current: type `task`, labels `HITL`, `flota`, `nazaries`, `proposal`, `work`; status open
  - Reason: Renovate array matcher misses Dockerfile exec-form pins
  - Confidence: 0.55
- `agentic-task-tv43.21` — [flota work] Renovate structured bunx/pnpx matchers reject single-quoted config values
  - Current: type `task`, labels `HITL`, `flota`, `nazaries`, `proposal`, `work`; status open
  - Reason: Renovate structured matchers reject single-quoted values
  - Confidence: 0.55
- `agentic-task-uv6i` — [daily-agentic-task-force] Make a CodeQL alert never stop the autonomous merge, as "Security tab only" requires
  - Current: type `task`, labels `daily-agentic-task-force`, `grill-me`, `personal`, `security`; status open
  - Reason: a CodeQL alert can stop the autonomous merge against the stated policy
  - Confidence: 0.55
- `agentic-task-wmqd.26` — daily-agentic-task-force: labelling skill must not block on a chat question when an Inbox or teammates exist
  - Current: type `task`, labels `HITL`, `agent-instructions`, `dx`, `personal`, `proposal`; status open
  - Reason: labelling skill blocks the session on a chat question
  - Confidence: 0.55
- `agentic-task-f9y` — fleet: grep for instance.defaults = merge(...) on axios instances — a self-assignment that never reaches the request pipeline
  - Current: type `task`, labels `es-toolkit`, `flota`, `grill-me`, `tech-debt`, `typescript`, `work`; status open
  - Reason: fleet grep for a silent self-assignment that discards axios settings
  - Confidence: 0.55
- `agentic-task-b1ig` — install script: install AoE sounds when the sounds directory is missing
  - Current: type `task`, labels `dotfiles`, `grill-me`, `personal`; status open
  - Reason: AoE sounds are never installed when the directory is missing
  - Confidence: 0.55
- `agentic-task-fbw.8` — iot-platform-frontend: packages/*/.prettierignore do not exclude coverage/
  - Current: type `task`, labels `AFK`, `axios`, `flota`, `iot-platform-frontend`, `proposal`, `tech-debt`, `tooling`, `work`; status open
  - Reason: prettierignore omits coverage/, so lint reports false positives
  - Confidence: 0.55
- `WebstormProjects-vxtk` — picossi-front: packages/pixi-bundler ships an eslint.config.ts but no lint script, so nx never lints it — 10 files, 30 problems (13 errors) on first run
  - Current: type `task`, labels `ci`, `eslint`, `grill-me`, `lint-coverage`, `monorepo`, `picossi-front`, `tech-debt`, `work`; status open
  - Reason: pixi-bundler lint config is never run by CI
  - Confidence: 0.5
- `agentic-task-b1ou` — [picossi] pixi-bundler has no lint:eslint target -> never CI-linted (md parse errors + filename-case to fix first)
  - Current: type `task`, labels `AFK`, `ci`, `eslint`, `flota`, `picossi-front`, `proposal`, `tech-debt`, `work`; status open
  - Reason: pixi-bundler has no lint:eslint target, never CI-linted
  - Confidence: 0.5
- `agentic-task-bgol` — [picossi-front] typecheck must depend on ^build: packages read dependency types from dist
  - Current: type `task`, labels `HITL`, `nx`, `picossi-front`, `proposal`, `tech-debt`, `typescript`, `work`; status open
  - Reason: typecheck does not depend on ^build, so types read stale dist
  - Confidence: 0.5
- `agentic-task-xcx.7` — [recupera-plus, grupo-paripe-mobile-app] README says 'bun test' runs the tests; should be 'bun run test'
  - Current: type `task`, labels `AFK`, `bun`, `ci`, `dependencies`, `flota`, `grupo-paripe-mobile-app`, `proposal`, `recupera-plus`, `work`; status open
  - Reason: READMEs name a command that runs the wrong test runner
  - Confidence: 0.5
- `agentic-task-21is` — eci-av: actualizar zoneSummary dentro de una acción MobX tras cargar el mapa
  - Current: type `task`, labels `AFK`, `eci-av`, `frontend`, `mobx`, `nazaries`, `proposal`, `work`; status open
  - Reason: zoneSummary updated outside a MobX action
  - Confidence: 0.5
- `agentic-task-1mvq` — [eci-av] Stop the i18n namespace glob from emitting one dead chunk per locale file
  - Current: type `task`, labels `eci-av`, `grill-me`, `i18n`, `performance`, `vite`, `work`; status open
  - Reason: i18n glob emits one dead chunk per locale file
  - Confidence: 0.5
- `agentic-task-4oh9` — [smile] Renovate app never ran on nazaries-intelligenia/smile - check/install the GitHub app
  - Current: type `task`, labels `HITL`, `deps`, `nazaries`, `proposal`, `work`; status open
  - Reason: Renovate app never ran on the repository
  - Confidence: 0.5
- `agentic-task-6drs.15` — smile: Renovate has never opened a PR — verify the Renovate app installation
  - Current: type `task`, labels `HITL`, `deps`, `knip`, `proposal`, `smile`, `work`; status open
  - Reason: Renovate has never opened a PR on the repository
  - Confidence: 0.5
- `agentic-task-kc2.24` — grupo-paripe-mobile-app: password schema dedupe, delete dead RegisterUserDtoSchema, fix DateTime custom check (F6/F11)
  - Current: type `task`, labels `grill-me`, `validation`, `work`, `zod`; status open
  - Reason: fix of a wrong DateTime custom check among dedupes
  - Confidence: 0.5
- `agentic-task-tv43.12` — [flota] Renovate bunx runner managers: accept any --minimum-release-age value, not only literal 1d
  - Current: type `task`, labels `AFK`, `nazaries`, `proposal`, `work`; status open
  - Reason: Renovate bunx manager accepts only the literal gate value 1d
  - Confidence: 0.5

## Linear — judged

Linear has no `bug` label other than on DOT-247 (already marked), so every entry below would get the label after the rename and bootstrap.

- DOT-184 — Restarting the loop from a checkout session restarts it on its old version every iteration
  - URL: https://linear.app/monolab/issue/DOT-184/restarting-the-loop-from-a-checkout-session-restarts-it-on-its-old
  - Current: state Backlog, labels `grill-me`
  - Reason: a restart from a checkout session restarts the loop on its old version every iteration
  - Confidence: 0.9
- DOT-201 — A restarted managed session resumes the worktree's latest conversation, not its own
  - URL: https://linear.app/monolab/issue/DOT-201/a-restarted-managed-session-resumes-the-worktrees-latest-conversation
  - Current: state Backlog, labels `grill-me`
  - Reason: a restarted managed session resumes the wrong conversation
  - Confidence: 0.85
- DOT-131 — The quota gate cannot evaluate a window right after its reset
  - URL: https://linear.app/monolab/issue/DOT-131/the-quota-gate-cannot-evaluate-a-window-right-after-its-reset
  - Current: state Backlog, labels `HITL`, `proposal`
  - Reason: the quota gate cannot evaluate a window right after its reset
  - Confidence: 0.8
- DOT-130 — The grill-me closing stalls after a mode's report
  - URL: https://linear.app/monolab/issue/DOT-130/the-grill-me-closing-stalls-after-a-modes-report
  - Current: state Backlog, labels `grill-me`
  - Reason: the grill-me closing stalls after a mode report
  - Confidence: 0.8
- DOT-229 — autonomous: a repository label like some-new-repo silently waits when the folder is someNewRepo
  - URL: https://linear.app/monolab/issue/DOT-229/autonomous-a-repository-label-like-some-new-repo-silently-waits-when
  - Current: state Backlog, labels `grill-me`
  - Reason: a repository label silently waits when the folder name differs
  - Confidence: 0.7
- DOT-232 — autonomous: keep Rex recovery from adopting a block of another state directory with the same attempt id
  - URL: https://linear.app/monolab/issue/DOT-232/autonomous-keep-rex-recovery-from-adopting-a-block-of-another-state
  - Current: state Backlog, labels `grill-me`
  - Reason: Rex recovery can adopt a block of another state directory
  - Confidence: 0.7
- DOT-231 — autonomous: keep a restart given --session-manager from stranding a loop on a copy older than the flag
  - URL: https://linear.app/monolab/issue/DOT-231/autonomous-keep-a-restart-given-session-manager-from-stranding-a-loop
  - Current: state Backlog, labels `grill-me`
  - Reason: a restart can strand the loop on an older copy
  - Confidence: 0.7
- DOT-114 — The /autonomous:run relay is not verbatim and adds its own text
  - URL: https://linear.app/monolab/issue/DOT-114/the-autonomousrun-relay-is-not-verbatim-and-adds-its-own-text
  - Current: state Backlog, labels `grill-me`
  - Reason: the run relay is not verbatim and adds its own text
  - Confidence: 0.7
- DOT-178 — Recover a launch whose `aoe add` timed out and left a pending attempt with no session
  - URL: https://linear.app/monolab/issue/DOT-178/recover-a-launch-whose-aoe-add-timed-out-and-left-a-pending-attempt
  - Current: state Backlog, labels `grill-me`
  - Reason: a timed-out launch leaves a pending attempt with no session
  - Confidence: 0.65
- DOT-183 — Keep the loop's relay working after Claude Code removes the session's plugin copy
  - URL: https://linear.app/monolab/issue/DOT-183/keep-the-loops-relay-working-after-claude-code-removes-the-sessions
  - Current: state Backlog, labels `grill-me`
  - Reason: the relay breaks after Claude Code removes the plugin copy
  - Confidence: 0.6
- DOT-223 — autonomous: make a Rex start that outlives the 20 s wait visible, and keep reconcile from reading it as exited
  - URL: https://linear.app/monolab/issue/DOT-223/autonomous-make-a-rex-start-that-outlives-the-20-s-wait-visible-and
  - Current: state Backlog, labels `grill-me`
  - Reason: a slow Rex start is invisible and reconcile misreads it
  - Confidence: 0.6
- DOT-177 — Keep a dry run from making the loop's iteration not evaluable
  - URL: https://linear.app/monolab/issue/DOT-177/keep-a-dry-run-from-making-the-loops-iteration-not-evaluable
  - Current: state Backlog, labels `grill-me`
  - Reason: a dry run makes the loop iteration not evaluable
  - Confidence: 0.6
- DOT-203 — Fit a large QA plan's QA comment within GitHub's limits
  - URL: https://linear.app/monolab/issue/DOT-203/fit-a-large-qa-plans-qa-comment-within-githubs-limits
  - Current: state Backlog, labels `grill-me`
  - Reason: a large QA plan does not fit the GitHub comment (fails to publish)
  - Confidence: 0.6
- DOT-230 — autonomous: let QA comment mode publish a QA too large for one GitHub comment
  - URL: https://linear.app/monolab/issue/DOT-230/autonomous-let-qa-comment-mode-publish-a-qa-too-large-for-one-github
  - Current: state Backlog, labels `grill-me`
  - Reason: QA comment mode cannot publish a QA too large for one comment
  - Confidence: 0.55
- DOT-135 — Keep the quota gate evaluable when OpenUsage refreshes slowly
  - URL: https://linear.app/monolab/issue/DOT-135/keep-the-quota-gate-evaluable-when-openusage-refreshes-slowly
  - Current: state Backlog, labels `grill-me`
  - Reason: the quota gate is not evaluable when OpenUsage refreshes slowly
  - Confidence: 0.55
- DOT-146 — Detect a session that died outside aoe, so reconcile retains or finalises its attempt
  - URL: https://linear.app/monolab/issue/DOT-146/detect-a-session-that-died-outside-aoe-so-reconcile-retains-or
  - Current: state Backlog, labels `grill-me`
  - Reason: a session that died outside aoe is not detected
  - Confidence: 0.55
- DOT-170 — Fail the GitHub detail read when its sub-issue list is cut short
  - URL: https://linear.app/monolab/issue/DOT-170/fail-the-github-detail-read-when-its-sub-issue-list-is-cut-short
  - Current: state Backlog, labels `grill-me`
  - Reason: a cut-short sub-issue list is read as complete
  - Confidence: 0.55
- DOT-190 — Print the real gh argv, --limit included, in GitHub listing errors
  - URL: https://linear.app/monolab/issue/DOT-190/print-the-real-gh-argv-limit-included-in-github-listing-errors
  - Current: state Backlog, labels `grill-me`
  - Reason: GitHub listing errors print an argv that differs from the real one
  - Confidence: 0.55
- DOT-211 — Compare the quiet round's head commit, not its commit time, and list the new reason in the autonomous-run requirement
  - URL: https://linear.app/monolab/issue/DOT-211/compare-the-quiet-rounds-head-commit-not-its-commit-time-and-list-the
  - Current: state Backlog, labels `grill-me`
  - Reason: the quiet round compares commit time instead of the head commit
  - Confidence: 0.55
- DOT-237 — Serialize stage-label writes of one task
  - URL: https://linear.app/monolab/issue/DOT-237/serialize-stage-label-writes-of-one-task
  - Current: state Backlog, labels `grill-me`
  - Reason: concurrent stage-label writes of one task can race
  - Confidence: 0.55
- DOT-228 — autonomous: find out why the loop takes about 8 minutes to launch its first session
  - URL: https://linear.app/monolab/issue/DOT-228/autonomous-find-out-why-the-loop-takes-about-8-minutes-to-launch-its
  - Current: state Backlog, labels `grill-me`
  - Reason: the loop takes about 8 minutes to launch its first session (performance fault to find)
  - Confidence: 0.55
- DOT-133 — Launched sessions do not block on what they leave in the Inbox
  - URL: https://linear.app/monolab/issue/DOT-133/launched-sessions-do-not-block-on-what-they-leave-in-the-inbox
  - Current: state Backlog, labels `grill-me`
  - Reason: launched sessions do not block on what they leave in the Inbox
  - Confidence: 0.5
- DOT-198 — Judge a task loop's lock by its process start time when starting, stopping and restarting it
  - URL: https://linear.app/monolab/issue/DOT-198/judge-a-task-loops-lock-by-its-process-start-time-when-starting
  - Current: state Backlog, labels `grill-me`
  - Reason: task loop lock judged by a time that can mislead start, stop and restart
  - Confidence: 0.5
- DOT-194 — Check a task loop's repository before waiting for the review bots
  - URL: https://linear.app/monolab/issue/DOT-194/check-a-task-loops-repository-before-waiting-for-the-review-bots
  - Current: state Backlog, labels `grill-me`
  - Reason: the repository is checked after waiting on review bots
  - Confidence: 0.5
- DOT-210 — Refuse a wrap-up record marked quiet when the round's report is not quiet
  - URL: https://linear.app/monolab/issue/DOT-210/refuse-a-wrap-up-record-marked-quiet-when-the-rounds-report-is-not
  - Current: state Backlog, labels `grill-me`
  - Reason: a wrap-up record marked quiet is accepted when the report is not quiet
  - Confidence: 0.5
- DOT-144 — Make --stage refuse a task that does not carry that stage
  - URL: https://linear.app/monolab/issue/DOT-144/make-stage-refuse-a-task-that-does-not-carry-that-stage
  - Current: state Backlog, labels `grill-me`
  - Reason: --stage accepts a task that does not carry that stage
  - Confidence: 0.5
- DOT-224 — autonomous: observe a Rex attempt with the agent tool it was launched with
  - URL: https://linear.app/monolab/issue/DOT-224/autonomous-observe-a-rex-attempt-with-the-agent-tool-it-was-launched
  - Current: state Backlog, labels `grill-me`
  - Reason: a Rex attempt is observed with the wrong agent tool
  - Confidence: 0.5

## Written

Date: 2026-12-12. The person approved the list in the Inbox thread "DOT-226 implement"; only the approved entries were written, each with its tracker's bug mark. No label was removed and nothing else was changed (state, title, other labels, assignee).

Commands, one per entry, exit code checked each time:

- Beads: `bd update <id> --type bug`
- GitHub: `gh issue edit <n> -R <owner/repo> --type Bug`
- Linear: `linear issue update <DOT-n> --add-label bug` (never `--label`, which replaces the labels). The workspace label `bug` (lowercase) existed before the first Linear write.

Read-back: `bd show <id> --json` (issue type, status, labels), `gh issue view <n> -R <owner/repo> --json issueType,labels`, `linear issue view <DOT-n> --json` (labels, state). Each entry was compared with its state before the write: the mark is present and no label was lost.

| Tracker | Approved | Written | Verified | Failed or skipped |
| ------- | -------- | ------- | -------- | ----------------- |
| GitHub  | 9        | 9       | 9        | none              |
| Beads   | 39       | 39      | 39       | none              |
| Linear  | 27       | 27      | 27       | none              |

GitHub: `pabloimrik17/monolab#477`, `pabloimrik17/monolab#476`, `pabloimrik17/monolab#296`, `pabloimrik17/daily-agentic-task-force#152`, `pabloimrik17/daily-agentic-task-force#151`, `pabloimrik17/daily-agentic-task-force#150`, `pabloimrik17/daily-agentic-task-force#70`, `pabloimrik17/daily-agentic-task-force#69`, `pabloimrik17/monolab#494`

Beads: `agentic-task-18kh`, `agentic-task-o8cb`, `agentic-task-ahyd`, `agentic-task-nm1t.19`, `agentic-task-tv43.13`, `agentic-task-tv43.16`, `WebstormProjects-ndi`, `WebstormProjects-ukzu`, `agentic-task-wujn`, `agentic-task-z0pl`, `agentic-task-wicm`, `agentic-task-onit.8`, `agentic-task-tv43.14`, `agentic-task-6jii`, `agentic-task-tu1l`, `agentic-task-v9ls`, `agentic-task-fxof`, `agentic-task-h08z`, `WebstormProjects-curt.6`, `agentic-task-84c9`, `agentic-task-7oga`, `WebstormProjects-9d3`, `agentic-task-tv43.19`, `agentic-task-tv43.21`, `agentic-task-uv6i`, `agentic-task-wmqd.26`, `agentic-task-f9y`, `agentic-task-b1ig`, `agentic-task-fbw.8`, `WebstormProjects-vxtk`, `agentic-task-b1ou`, `agentic-task-bgol`, `agentic-task-xcx.7`, `agentic-task-21is`, `agentic-task-1mvq`, `agentic-task-4oh9`, `agentic-task-6drs.15`, `agentic-task-kc2.24`, `agentic-task-tv43.12`

Linear: `DOT-184`, `DOT-201`, `DOT-131`, `DOT-130`, `DOT-229`, `DOT-232`, `DOT-231`, `DOT-114`, `DOT-178`, `DOT-183`, `DOT-223`, `DOT-177`, `DOT-203`, `DOT-230`, `DOT-135`, `DOT-146`, `DOT-170`, `DOT-190`, `DOT-211`, `DOT-237`, `DOT-228`, `DOT-133`, `DOT-198`, `DOT-194`, `DOT-210`, `DOT-144`, `DOT-224`
