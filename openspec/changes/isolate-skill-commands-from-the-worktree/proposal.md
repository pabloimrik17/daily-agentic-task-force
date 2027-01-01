# Proposal

Task: linear:DOT-288

## Why

The `review-team` and `labelling-new-tasks` skills run their tools with `bun` from the current directory. When that directory is the worktree of someone else's pull request, bun loads that branch's `bunfig.toml` and `.env`, and both can run the branch's code on the machine before anyone has read the diff.

## What Changes

- Both skills run their tools as `bun --config=/dev/null --env-file=/dev/null <script>`, whoever wrote the pull request.
- The `allowed-tools` rule of each skill names the new command, so it asks for no permission it did not ask for before.
- The code review stage embeds the review team's skill, so its sessions run the new command too. Its own code does not change.
- A test fails when a skill of the plugin runs one of the plugin's scripts with `bun` and lacks either flag, or names another configuration or environment file before the script's path.
- A test runs the five commands of the two skills from a hostile repository and checks that none runs a script of it.

Not in this change:

- Making `F` in gh-dash safe on pull requests from people the user does not trust. Install scripts, Claude Code project hooks and git hooks of the branch act before the skill starts; that part belongs to the dotfiles task `agentic-task-820m9`.
- `/autonomous:run`, the loop commands, `/autonomous:hit-and-loop` and the `stonks` plugin.

## Capabilities

### New Capabilities

- `skill-commands`: how the skills of the `autonomous` plugin run the plugin's own tools: without the configuration of the directory they run in, and under a permission rule that matches the command.

### Modified Capabilities

None. What the review team, the labelling helper and the code review stage do stays as their specs say.

## Impact

- `plugins/autonomous/skills/review-team/SKILL.md` and `plugins/autonomous/skills/labelling-new-tasks/SKILL.md`: commands and `allowed-tools`.
- Tests that assert the old command: `src/review-team/skill.test.ts`, `src/stages/plugin-skill.test.ts` and `src/stages/code-review/code-review.test.ts`, under `plugins/autonomous/`.
- Two new test files under `plugins/autonomous/src/`, and two short notes in `plugins/autonomous/README.md`.
- No runtime code, dependency or configuration changes.
