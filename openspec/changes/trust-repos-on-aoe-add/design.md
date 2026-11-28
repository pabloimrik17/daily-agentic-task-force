## Context

Session creation runs `aoe add` through `execCommand`, the child process helper shared by every CLI the plugin calls (aoe, wt, git, gh, bd, linear, claude, openspec, plannotator, openusage, chezmoi). The helper writes to the child's stdin and closes it only when the caller passes input; otherwise stdin stays an open pipe that nobody writes to. A child that reads stdin then waits until the 120 s timeout kills it, and the caller sees `timed out after 120 s` instead of the child's question. See proposal.md (Why) for the aoe prompt that does this today.

## Goals / Non-Goals

**Goals:** a launch into a workspace aoe has never trusted succeeds; any interactive prompt a CLI adds later fails within seconds and names itself.

**Non-Goals:** answering prompts on the user's behalf beyond `--trust-hooks`; detecting prompts by parsing output.

## Decisions

### D1. Pass `--trust-hooks` on `aoe add`

`createArgs` adds `--trust-hooks` after `--tool` and its `--cmd-override`, before `--extra-args`. aoe 1.14.0's help describes it as "Automatically trust this repository's hooks and project-local MCP servers without prompting", which is exactly the prompt that blocks. The aoe launch recipe used by hand already passes it.

Alternatives considered:

- Write the path into `~/.config/agent-of-empires/trusted_repos.toml` before `aoe add`: it couples the runner to aoe's private file format.
- Answer `y` on stdin: it depends on the prompt's wording and order, and would answer any other prompt too.

### D2. Close stdin when a call sends no input

When the caller passes no input, the helper ends the child's stdin right after spawning it, as it already does after writing input. The child then reads end of input at once. aoe is expected to read end of input at its `[y/N]` prompt as "no" and exit non-zero (task 3.2 confirms it), so the call fails in seconds with aoe's own message, which `toExecResult` already puts in the error.

Scope: the change is in the shared helper, so it applies to every CLI call that sends no input, not only to aoe. None of the plugin's CLI calls is meant to be interactive: each either takes its arguments or receives its input through the helper. A call that would wait for stdin today can only end as a 120 s timeout, so closing stdin changes no call that succeeds today. The ticket names only the aoe calls; the alternative is an `ExecOptions` flag set only where aoe's `Exec` is built. This scope is the human's decision, asked in the Inbox; the tasks follow the answer.

Alternatives considered:

- `stdio: ["ignore", "pipe", "pipe"]` on `execFile`: the child gets `/dev/null`, which also reads end of input, but it is a second mechanism next to the existing `child.stdin.end(input)`, and its handling under Bun would need its own test. Ending the existing pipe keeps one path.
- A shorter timeout for `aoe add`: it shortens the hang but still reports a timeout instead of the prompt.

### D3. Tests

- `aoe.test.ts`: the existing create tests list the full `aoe add` argument vector, so they gain `--trust-hooks` in place, and still assert that `--yolo` and `--launch` are absent.
- `exec.test.ts`: a real `sh` child that runs `read` with no input finishes well inside a short timeout and does not report `timed out`; the existing test that writes input to `cat` keeps passing.

## Risks / Trade-offs

- [Trusting every workspace's hooks and project MCP servers] → the loop launches only into repositories inferred from the user's own tasks; the session itself still runs without the permission bypass. Recorded as the trade-off in proposal.md.
- [A CLI that treats an empty stdin as content, such as `claude -p` appending stdin to its prompt] → empty stdin appends nothing; the calls that pass input are unchanged.
- [A future aoe that loops or crashes on end of input instead of exiting] → the 120 s limit and the watchdog still bound the call, as today.
