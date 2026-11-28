## Why

The launch step fails with `aoe add: aoe timed out after 120 s` whenever the workspace has a project `.mcp.json` (or aoe hooks) and aoe has not yet trusted that path. aoe 1.14.0 then asks `Trust this repo (hooks and project MCP shown above)? [y/N]` and reads stdin. The runner passes no `--trust-hooks` and leaves the child's stdin open, so aoe waits until the 120 s limit kills it. aoe stores trust per path, so every new worktree of such a repository hits the prompt: launches into new monolab worktrees fail every time, while daily-agentic-task-force, which has no `.mcp.json`, launches fine. Tracked as beads:agentic-task-clgo.

## What Changes

- **`aoe add` trusts the workspace.** Session creation passes `--trust-hooks`, so aoe trusts the workspace's hooks and project MCP servers without asking. The manual aoe launch recipe already does this.
- **CLI calls get end of input on stdin.** A CLI call that sends no input closes the child's stdin at once. A future interactive prompt then reads end of input and fails within seconds, with its own message, instead of waiting for the 120 s limit and failing as a timeout.
- **Tests** cover both: the `aoe add` arguments, and a child that reads stdin when the call sends no input.
- **README**: the section on how sessions are created says that the workspace's hooks and project MCP servers are trusted.
- **Release**: a `fix(autonomous):` patch, with no configuration change.

**Trade-off**: `--trust-hooks` trusts the aoe hooks and project MCP servers of every repository the loop launches into, without asking. These are the user's own repositories, and the loop only launches into repositories inferred from tasks in the user's own trackers. The session itself is still created without the tool's permission bypass.

**Out of scope**:

- A configuration switch to turn the trust off. With the trust off, a repository with a project `.mcp.json` could not be launched into at all, so the switch would only offer a broken mode.
- Pre-trusting paths in aoe's `trusted_repos.toml`: it is aoe's private file and format.
- Other uses of aoe (`session show`, `start`, `remove`), which do not prompt today.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `stage-sessions`: a new requirement that session creation trusts the workspace's hooks and project MCP servers, and the bounded-commands requirement gains that no session manager or workspace command waits for input.

## Impact

- `plugins/autonomous/src/sessions/aoe.ts` (`createArgs`) and `src/sessions/aoe.test.ts`.
- `plugins/autonomous/src/exec.ts` (`execCommand`) and `src/exec.test.ts`. The helper is shared by every CLI the plugin calls, so every call that sends no input gets end of input (design D2).
- `plugins/autonomous/README.md`.
- No change to configuration, state records or trackers.
