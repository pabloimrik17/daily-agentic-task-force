# Proposal

## Why

A task that passes the code review goes straight to `external-review`, and nobody has run what it delivers the way its end user would. Tests and checks catch most defects earlier, but nothing gives a person the confidence, at a glance and where the pull request is reviewed, that the work was tried as a person in the UI, a client of the API, someone at the CLI or an agent using the skill would try it. The `qa` label has been declared since DOT-171 with no stage behind it. DOT-187 adds that stage, as decided in its grill and recorded in the glossary, ADR 0007 and ADR 0011.

## What Changes

- **A new stage, `qa`**, registered and supported, between `code-review` and `external-review`, on the draft pull request. One session writes a QA plan, has it checked, runs its scenarios as the end user would, captures QA evidence, has its passing verdicts checked, runs the adversarial review on what failed, publishes a QA comment and runs the transition.
- **The transitions change**: `code-review → qa` and a seventh, `qa → external-review`. The transition into `external-review` keeps marking the pull request ready, now from `qa`. Leaving `qa` is guarded.
- **QA runs for every change that can reach something the end user uses**, refactors included: a change to something that already existed runs on the base and on the head, and for a refactor the expected result is "the same". The session decides; no code skips QA before a session.
- **A QA skip** ends the stage with a justification and the transition when the change cannot reach the end user, or when what it reaches cannot be run on this machine. It names what is missing and is announced in the run's report.
- **A missing tool the plugin's Requirements declare stops the stage** (`HITL` asks and waits, `AFK` blocks, announced); a tool that is out of scope, undecided or not configured gives a QA skip, partial when only part of the plan needs it. QA never installs anything.
- **Three checks nobody makes of their own work**: a plan check before anything runs (or a check of a skip's reason), a verdict check of every passing verdict against its evidence, and the adversarial review of every failure, whose refutation is a reproduction from the steps and whose fix check captures the "after".
- **A QA comment on the pull request**, one per attempt, published by a new mode with `gh pr comment --attach`: the commit tested, a summary table, each scenario with its verdict and its evidence (before and after side by side, annotated screenshots, a video or GIF, API and terminal evidence rendered to read at a glance). A QA skip publishes a short one. Evidence holds synthetic data only and the verdict check refuses a capture that shows a secret, personal data, an absolute path or a machine detail.
- **Findings split by where they fail**: one that fails on the head and not on the base, or an unmet acceptance criterion, is fixed or blocks; one that fails the same on the base goes to a proposed follow-up task, is shown as pre-existing and does not block. A QA passes no finding on to another stage.
- **Everything runs locally and every external dependency is mocked**, with the repository's mocks first; a mock QA writes is not committed and is declared in the evidence.
- **A `qa` skill ships in the plugin** and is inlined in the stage's prompt: open-ended playbooks per kind of target, a check of the tools present, a fixed evidence directory, and the rules that make the agent meticulous.
- **QA consumes the findings passed on to it** (`#qa` threads) as scenarios of its plan and accounts for their threads through publish mode.
- Persist, publish and log modes accept `qa` attempts; `qa` stops being a declared stage with no implementation.
- **The release declares the update hold `qa-stage`**: from it, the loop runs what tasks deliver on the machine and publishes screenshots and videos on their pull requests.
- Documentation: README stage section, `commands/run.md`, Requirements (the optional QA tools and `gh` 2.99.0), the glossary's current-state wording, and the upgrade notes.

Not in this change: installing any tool (dotfiles tasks), committed end-to-end suites, preview deployments, a slot kind or a configuration block for QA, Android, Rex, and replaying QA after external review's fixes (wrap-up's).

## Capabilities

### New Capabilities

- `qa-stage`: the stage itself: its prerequisites, its prompt and skill, the QA plan and its check, how scenarios run and where, the QA skip and the missing-tool rule, the verdict check, how findings are handled, the autonomy, the blocked attempt, the re-attempt and its completion.
- `qa-evidence`: the QA comment on the pull request: what it holds, how its attachments are uploaded, its marker and receipt, what a QA skip publishes, and what evidence may never show.

### Modified Capabilities

- `autonomous-run`: transition mode, answers and the approval question gain the transition out of `qa`; `code-review` now leads to `qa`; leaving `qa` is guarded; persist, publish and log modes accept `qa` attempts; a new mode publishes the QA comment.
- `label-contract`: the transition `code-review → qa`, a seventh transition `qa → external-review`, and the autonomy rule for leaving `qa`.
- `work-selection`: `qa` is a supported stage, ordered between `code-review` and `external-review`.
- `stage-sessions`: `qa` is no longer a declared stage with no implementation.
- `finding-threads`: a QA accounts for the threads passed on to it and publishes its own findings as threads.
- `code-review-stage`: the stage ends with the transition to `qa`, which leaves the pull request a draft.
- `adversarial-review`: a reproduction may be the steps and QA evidence of a QA scenario someone else can repeat.

## Impact

- **Code** (`plugins/autonomous/src`): new `stages/qa/` and `qa-comment/` (plan, upload, receipt); changes in `pull-request/` (attachments on a comment), `transition/` (table, guards), `select/` (stage support and order), `publish/`, `persist/`, `stages/registry.ts`, `update-holds.json`; new `skills/qa/`.
- **Docs**: README, `commands/run.md`, `GLOSSARY.md`, ADR 0007 (already amended), ADR 0011 (already written).
- **Runtime dependencies**: `gh` 2.99.0 or later for `--attach`. The QA tools (Playwright MCP, Hurl, a terminal recorder, ffmpeg, ImageMagick, agent-device) are optional and arrive through the dotfiles; no new package.
- **GitHub**: the runner uploads attachments to pull requests with the user's `gh` account. On a public repository they are public and deleting the comment does not take them back.
- **The machine**: stage sessions start what tasks deliver (servers, browsers, terminals, agent sessions) locally. Two sessions that clash on a port or a profile fail the attempt.
- **Quota**: an agent scenario spends real Claude quota.
- **Trackers**: none; `qa` is in the contract since DOT-171. Tasks in `code-review` leave for `qa` from this release on.
