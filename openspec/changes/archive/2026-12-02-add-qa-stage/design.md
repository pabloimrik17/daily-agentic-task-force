# Design

## Context

See proposal.md for the motivation. The stages are declared in `plugins/autonomous/src/stages/` under one contract (id, prerequisites, prompt, agent arguments, completion check) and registered in `registry.ts`. The transition table (`transition/table.ts`) has seven rows and `code-review` leads to `external-review`, whose transition marks the pull request ready. `qa` is in the label contract and has no registered stage, so a launch waits with "stage qa has no implementation". A stage session is a full Claude Code session started by the session manager in the task's workspace with only `--model` and `--effort`: it inherits the user's MCP servers, plugins and skills. Plugin skills reach a stage by being inlined in its prompt, as the adversarial review is. The pull-request adapter already posts comments with `gh pr comment --body-file`; nothing in the plugin publishes an image today.

Facts measured in the grill (2026-11-29): `gh` 2.100.0 has `--attach` on `gh pr comment` (images inline, GIFs animated, videos as players, 50 files a command, 10 MB an image, 10 MB a video on a Free plan); GitHub's API has no upload endpoint. The Playwright, chrome-devtools and superpowers-chrome MCP servers are connected on the user's machine; ffmpeg, ImageMagick, Hurl, a terminal recorder, a simulator runtime and the Android SDK are not installed, and the Docker daemon is not running.

## Goals / Non-Goals

**Goals:**

- Add the stage with the smallest change to the shared machinery: one more row pair in the table, one more registered stage, one more mode.
- Keep in code everything code can decide (the comment's layout, the upload, the size limits, the receipt, the guards) and leave to the session only what needs judgement (what reaches the end user, the plan, the verdicts).
- Make a false passing verdict hard: nobody checks their own plan, verdict or fix.
- Work today with what the machine has, and degrade by naming what is missing.

**Non-Goals:**

- Installing or starting any tool, Docker included.
- A slot kind, a configuration block or a kill switch for QA.
- Deterministic detection of "does this diff reach the end user".
- Hosting evidence anywhere but GitHub attachments.

## Decisions

### D1. QA sits between code-review and external-review

The table becomes `code-review → qa → external-review`. Nothing else moves: the marking of the pull request as ready already belongs to the transition into `external-review`, whichever stage it leaves (ADR 0009), so `code-review → qa` leaves the draft alone. After external review was rejected: a fix QA pushes on a ready pull request spends a review of each bot and nobody handles what they answer, and going back to `external-review` would be the first backward transition. The cost, accepted: external review's fixes are not run by QA. The QA comment names the commit it tested and ADR 0007 hands the replay to wrap-up.

### D2. One stage, one session, an orchestrator with teammates

The plan, its check, the run, the verdict check and the adversarial review all happen in one session, as in the code review. A stage for the plan alone was rejected: a plan has no value until it runs, and a second stage costs a launch, a slot, a transition and, for `HITL`, an approval. The bias a late plan carries is handled by its sources (the definition and the proposal, written before the code) and by the plan check.

### D3. The session decides whether QA applies

No code skips QA before a session. A rule on the diff (only Markdown, only tests) is wrong in the repositories that matter most: in this one the Markdown is the product. The session justifies a QA skip file by file, and a teammate tries to refute it.

### D4. A `qa` skill, inlined

`plugins/autonomous/skills/qa/SKILL.md` holds what is not specific to one task: the playbooks per kind of target, the tool check, the evidence directory, the annotation and comparison rules, and the rules on ports, profiles, mocks and agent scenarios. The stage's prerequisites read its body from the running plugin and the prompt inlines it, with the same loader the external review uses for the adversarial review. A user-invocable skill was not the goal; inlining keeps the session on the plugin version the runner runs.

Playbooks are examples, not a closed list: web through the Playwright MCP with video and screenshots annotated in the page before capture; API through real calls with the exchange rendered as cards; CLI and TUI through a terminal harness; a package through `pack` and an install in a fresh project in a temporary directory; a Claude Code plugin through `claude -p --setting-sources project,local --strict-mcp-config --plugin-dir` from a temporary directory, which loads the plugin under test and none of the person's own plugins, settings or MCP servers, and keeps the person's credentials; mobile through a simulator driver when one is present.

Isolation by a configuration directory of its own was rejected: probed on Claude Code 2.1.332, `CLAUDE_CONFIG_DIR` on a new directory holds no credentials and `claude -p` answers "Not logged in" (exit 1). The flags above, run from a temporary directory with no project or local settings, were probed to authenticate with the person's credentials and to load only the `--plugin-dir` plugin and no MCP server.

### D5. Tools come from the machine, declared as optional Requirements

The README's Requirements gain the QA tools as optional, with a minimum version, and the dotfiles install them. The skill checks which are present. `bunx <package>@<version>` from the skill was rejected: it cannot provide native binaries, and bun does not run the install script some of these packages download their binary with. A tool the task's repository pins itself is preferred to the machine's.

The missing-tool rule keys on that declaration: a declared tool that is missing stops the stage (the machine is not what the plugin requires); anything else is a QA skip. The list of declared tools starts with what works today (`gh` 2.99.0, the Playwright MCP) and grows as the tool tasks land.

### D6. The QA comment is built and published by code

A new mode of `/autonomous:run`, in the family of persist, log and publish modes, publishes the QA comment of an attempt. The session writes a record in the attempt's directory (`qa.json`: the commit, the scenarios with steps, expected result, verdict, evidence paths and captions, mocks used, the skip if any) and the evidence files beside it. The mode validates the record, checks every file exists and is within the limits, renders the body, uploads with `gh pr comment --body-file … --attach …`, reads the comment back and writes a receipt with the record's digest.

- The body references each file by its relative path, and `gh` rewrites the reference to the uploaded asset, so the layout (the summary table, the two-column before and after) is the mode's, not the session's.
- A hidden marker names the attempt, as the logbook entry's does, so a second run finds the comment and publishes nothing.
- The guard on leaving `qa` requires that receipt, current with the record.
- Each scenario declares the commits it ran on (`ranOn`), and the mode refuses a base run with no `before` on the base, a head-side run with no `after` on it, and a capture on a commit the scenario does not declare; the head names the base from that declaration. In a sandbox run a session composed the base and the head into one image recorded as the head's `after`, and nothing in the record could tell it from a head-only QA.

Log mode requires the QA comment's URL in a `qa` attempt's entry when the attempt has the receipt or a recorded transition, and publishes the entry without the link when it has neither: a blocked attempt whose QA comment mode failed. Every other stage always publishes its blocked entry, and requiring the receipt would have left the blocked QA with none; code tells the two cases apart by the transition record, which only a finished QA has, not by the agent's word.

Letting the session call `gh` itself was rejected: the layout would vary by attempt, idempotence would depend on the agent, and no guard could tell a published comment from a claimed one.

### D7. Evidence is attachments on the comment

See ADR 0011. Committing evidence, an orphan branch, Plannotator and the logbook entry were rejected there. Consequence for the design: the mode refuses a file over the limit before uploading and names it, and the verdict check is where a capture that must not be public is stopped, since nothing can take an attachment back.

### D8. Three checks, by teammates who did not do the work

- **Plan check**, before anything runs: coverage of the acceptance criteria, scenarios that are not what the end user does, flows the diff reaches that the plan does not regress, a shallow exploratory pass. For a QA skip, the check is of its reason.
- **Verdict check**, before publishing: each passing verdict against its evidence alone, and each capture for what must not be public. A refuted verdict runs again or becomes a finding.
- **Adversarial review** of failures, with the same phases: its skill now takes the report from the caller and accepts a reproduction made of steps. The refutation is a reproduction from the steps and the evidence, the fix adds a regression test where one is possible, the fix check reruns the scenario and its capture is the "after".

A second tester running the whole plan was rejected as double the cost for little gain.

### D9. Base and head tell a task's finding from a pre-existing one

When the change alters something that existed, the scenario runs on the merge base, in a second worktree the session creates outside the workspace and removes, and on the head. The pair is the before and after. A failure present on both is pre-existing: a proposed follow-up task, shown as such, not blocking. A failure only on the head, or an unmet acceptance criterion, is the task's: fixed or blocking, never deferred.

A failed scenario ends `passed` (fixed), `flaky` (refuted by a reproduction whose repeats all passed), `pre-existing`, or `failed` with the stage unfinished, and is never a doubt: the guard on leaving `qa` refuses a current `qa.json` that holds a `failed` scenario, and publish mode refuses a QA's doubt about one. In the sandbox an `AFK` attempt published a reproduced failure as a doubt and still left `qa`, and another left with a refuted failure still `failed`; no code read the verdicts. A refuted failure first ended `passed`; it has a verdict of its own, `flaky`, counted apart in the QA comment with its failing capture, its repeats and a proposed follow-up task, because among the passed an intermittent failure was all but invisible: in the sandbox an answer lost 10 characters once and was right on three repeats. A flaky scenario does not stop the transition.

A surviving finding below the floor may be deferred to a proposed follow-up task only when the scenario that tried it ended `passed`, `flaky` or `pre-existing`, and is otherwise fixed or blocks, because in the sandbox an `AFK` attempt deferred a busy port's stack trace on new code, a destination neither the spec nor the prompt named. A flaky scenario counts with them because it may already leave `qa` with a follow-up task of its own, so a minor finding should not block where the intermittent failure does not. Publish mode refuses a QA's deferred finding that names no scenario or whose scenario ended otherwise, whatever its severity, since the record does not know the floor.

A finding passed on to QA whose scenario ended `flaky` is refuted, but its failure was seen once, so it is not discarded: its thread stays open, as for a finding deferred to a follow-up task only proposed, and the reply names the scenario, `flaky` and the proposed follow-up task. The findings record's entry is published as `none`, which holds no title, so the entry's scenario carries the title in `followUp`, as `qa.json`'s `finding.followUp` names it, only on a flaky scenario; publish mode refuses an entry linked to such a thread without it.

### D10. Local, mocked, isolated

Everything QA starts is local. Every external dependency is mocked, the repository's mocks first; a mock QA writes sits at the boundary, is never committed and is declared on each scenario that used it. Agent scenarios start in a temporary directory outside the workspace, so the workspace's own `.claude/settings.json` hooks and `.mcp.json` servers, which `claude -p` runs without asking, are not run; the plugin's hooks are the product and do run. A container is used only when the Docker daemon already runs.

Ports and browser profiles are shared with every other session on the machine. The skill's rules (a free port passed explicitly, an isolated profile) are the only defence in this change; a QA slot kind with a limit of one was rejected for now because it changes capacity, selection, configuration and flags, and does not stop a clash with an implementation session. A clash fails the attempt, which is retained like any other.

### D11. Session and autonomy

`--model opus --effort high`, fixed, and the orchestrator chooses each teammate's model. Claude only: with `sessions.tool` set to `codex` the prerequisites fail naming the tool, as in the external review, because the stage depends on the user's Claude Code MCP servers. `AFK` asks nothing. `HITL` shows the QA plan before it runs and hands off the approval question at the end, whose text points at the QA comment.

### D12. An update hold

`update-holds.json` gains `qa-stage`: "QA runs what tasks deliver on this machine and publishes screenshots and videos on their pull requests". It is the case holds exist for: a release after which the loop does something new on the machine and in public without being asked.

## Risks / Trade-offs

- [A capture leaks something on a public repository, permanently] → synthetic data only, mocks for everything external, and the verdict check refuses the capture; what cannot be cleaned is described in words.
- [The agent skips QA to finish] → a skip needs a file-by-file reason, a teammate tries to refute it, and it is published and announced.
- [A passing verdict the evidence does not support] → the verdict check, and the rule that a verdict without evidence counts as not run.
- [`--attach` behaves differently from the runner's environment, or a video does not play] → verified on this change's own pull request before the stage is declared done (tasks, end-to-end section); the fallback is a GIF.
- [The preferred tools for API, terminal and agent sessions are not chosen yet] → the skill names them as preferred and checks what is present; their spikes (Beads) can change the skill without changing the specs.
- [Two sessions clash on a port or a profile] → skill rules; the attempt fails and is retained. A separate task pilots unique variables per worktree.
- [QA is slow or spends much quota] → the plan scales with the acceptance criteria and the exploratory pass stays near the change; no fixed limit in this change.
- [External review's fixes are not run by QA] → the comment names the commit tested; wrap-up replays.

## Migration Plan

A minor release with the update hold `qa-stage`. The `qa` label exists on the trackers since DOT-171, so nothing is bootstrapped. From the release on, a task in `code-review` leaves for `qa`, and a task already in `qa` is launched. A task already in `external-review` is not affected. With `gh` below 2.99.0 the QA comment mode refuses to publish, with a reason naming the version, so the stage cannot close.

To roll back, revert the release: an older build reads `qa` as a declared stage with no implementation and only observes its attempts, so finish or discard every `qa` attempt first, and move the tasks left in `qa` to `external-review` by hand. Published QA comments stay.

## Open Questions

- Which terminal harness, which API reporter and which transcript renderer the skill names first: decided by the three spikes, without changing the specs.
