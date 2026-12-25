## Context

Session creation runs `aoe add` through `execCommand`, the child process helper shared by every CLI the plugin calls (aoe, wt, git, gh, bd, linear, claude, openspec, plannotator, openusage, chezmoi). The helper writes to the child's stdin and closes it only when the caller passes input; otherwise stdin stays an open pipe that nobody writes to. A child that reads stdin then waits until the 120 s timeout kills it, and the caller sees `timed out after 120 s` instead of the child's question. See proposal.md (Why) for the aoe prompt that does this today.

## Goals / Non-Goals

**Goals:** a launch into a workspace aoe has never trusted succeeds; no CLI call that sends no input waits for input, including at a prompt a CLI adds later.

**Non-Goals:** answering prompts on the user's behalf beyond `--trust-hooks`; detecting prompts by parsing output.

## Decisions

### D1. Pass `--trust-hooks` on `aoe add`

`createArgs` adds `--trust-hooks` after `--tool` and its `--cmd-override`, before `--extra-args`. aoe 1.14.0's help describes it as "Automatically trust this repository's hooks and project-local MCP servers without prompting", which is exactly the prompt that blocks. The aoe launch recipe used by hand already passes it.

Alternatives considered:

- Write the path into `~/.config/agent-of-empires/trusted_repos.toml` before `aoe add`: it couples the runner to aoe's private file format.
- Answer `y` on stdin: it depends on the prompt's wording and order, and would answer any other prompt too.

### D2. Close stdin when a call sends no input

When the caller passes no input, the helper ends the child's stdin right after spawning it, as it already does after writing input. The child then reads end of input at once, and the CLI decides what to do with it. aoe 1.14.0 reads end of input at its `[y/N]` prompt as "no": it creates the session untrusted and exits 0 (see Deviation). Closing stdin only guarantees that the call does not wait. `--trust-hooks` (D1) is what grants trust.

Scope: the change is in the shared helper, so it applies to every CLI call that sends no input, not only to aoe. None of the plugin's CLI calls is meant to be interactive: each either takes its arguments or receives its input through the helper. A call that would wait for stdin today can only end as a 120 s timeout, so closing stdin changes no call that succeeds today. The ticket names only the aoe calls; the alternative was an `ExecOptions` flag set only where aoe's `Exec` is built. The human chose every call that sends no input.

Alternatives considered:

- `stdio: ["ignore", "pipe", "pipe"]` on `execFile`: the child gets `/dev/null`, which also reads end of input, but it is a second mechanism next to the existing `child.stdin.end(input)`, and its handling under Bun would need its own test. Ending the existing pipe keeps one path.
- A shorter timeout for `aoe add`: it shortens the hang, but the call still waits and ends as a timeout.

#### Deviation: what aoe does at end of input

This design first expected aoe to exit non-zero at end of input, so that the call would fail with aoe's own message. That was wrong. Task 3.2 measured aoe 1.14.0 with a throwaway profile, in a scratch repository never trusted, whose `.mcp.json` holds one dummy stdio server:

- stdin closed, no `--trust-hooks`: aoe prints `Trust this repo (hooks and project MCP shown above)? [y/N] Skipped (session created without trusting repo hooks or project MCP)`, creates the session untrusted and exits 0 in about 0.16 s. A repository with only an aoe hook does the same.
- stdin closed, `--trust-hooks`: aoe prints `Project MCP servers trusted`, creates the session and exits 0 in about 0.18 s.
- stdin an open pipe that nobody writes to, no `--trust-hooks`: aoe blocks at the prompt until killed. This reproduces the bug.

An empty `{"mcpServers":{}}` does not trigger the prompt.

The human chose to reword the artifacts, with no code change and no output parsing. Parsing output to detect a prompt is a non-goal, and `--trust-hooks` already guarantees trust on every launch.

### D3. Tests

- `aoe.test.ts`: the existing create tests list the full `aoe add` argument vector, so they gain `--trust-hooks` in place, and still assert that `--yolo` and `--launch` are absent.
- `exec.test.ts`: a real `sh` child that runs `read` with no input finishes well inside a short timeout and does not report `timed out`; the existing test that writes input to `cat` keeps passing.

## Risks / Trade-offs

- [Trusting every workspace's hooks and project MCP servers] → the loop launches only into repositories inferred from the user's own tasks; the session itself still runs without the permission bypass. Recorded as the trade-off in proposal.md.
- [A CLI that treats an empty stdin as content, such as `claude -p` appending stdin to its prompt] → empty stdin appends nothing; the calls that pass input are unchanged.
- [A future aoe that loops on end of input instead of exiting] → the 120 s limit and the watchdog still bound the call, as today.
- [A CLI that takes end of input as an answer and exits 0, as aoe does] → the call reads as a success. For trust this does not apply: every `aoe add` passes `--trust-hooks`.
