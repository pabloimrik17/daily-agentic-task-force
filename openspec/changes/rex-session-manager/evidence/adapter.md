# Task 3.4: the Rex adapter run by hand against the local Rex

Checked on 2026-12-05, 16:40 to 16:45 UTC, with Rex 1.0.1 (API revision 31) and
Claude Code 2.1.337, on the person's Rex server. The code under test is
`plugins/autonomous/src/sessions/rex.ts` as registered in `sessions/registry.ts`,
unchanged by this run. At the time of the run it passed `--color never` as its only
global flag.

A scratch Bun script outside the repository, never committed, built
`rexManager(exec, { tool: "claude", binary: null })`. Its `exec` wraps
`execCommand("rex")` from `src/exec.ts` and prints each argument list and what the
call returned, and the script prints each `Result` as JSON (`=>` lines below). One
adapter operation per invocation; the observation loops call `observe` every 100 or
500 ms and print a line only when the result changes, with the elapsed time and the
foreground process of the `process` reading.

Redactions as in `status.md`: the home directory is `~`, the account name `<user>`,
the scratchpad `<scratchpad>`, the host id `<host-id>`. Ids are the real ones of the
run. The workspace was an empty directory made for the run,
`<scratchpad>/rex-adapter/ws` (sent as an absolute path), with no `.mcp.json`.

The spec of the first creation (steps 2 and 3). Step 8 used the attempt
`linear:TEST-2:test:1`, the title `TEST-2 adapter check` and the project
`rex-adapter-check`; it took its own attempt id because whether one idempotency
key is shared between `session.new_window` and `session.create` is not known.

```json
{
  "path": "<scratchpad>/rex-adapter/ws",
  "title": "TEST-1 adapter check",
  "project": "daily-agentic-task-force",
  "attempt": "linear:TEST-1:test:1",
  "tool": "claude",
  "binary": null,
  "args": ["--model", "haiku", "--permission-mode", "manual"],
  "instruction": "Reply with the single word OK."
}
```

No permission bypass. `--permission-mode manual` is Claude Code's asking mode (see
`status.md`).

## Results

| Step | What | Result |
| --- | --- | --- |
| 1 | placement, existing and missing session | pass |
| 2 | create into the existing session, then start | pass |
| 3 | create again with the same attempt id | pass |
| 4 | observe and find | pass; the start-up window reads `exited` (see Findings) |
| 5 | capture, last 20 lines | pass |
| 6 | the agent exits | pass |
| 7 | remove, observe, remove again | pass |
| 8 | create into a new Rex session, observe, remove | pass |

## 1. Placement

```text
$ rex ["--color","never","ls","--json"]
  exit 0, stdout: {"sessions":[{"session_id":"session:01a1a2e0-eb04-73a5-8078-7e7b8c91a8fd","label":"Commander"},{"session_id":"session:01a1e59d-1246-73bd-9106-6530fda532f8","label":"General"},{"session_id":"session:01a223d7-8197-74d2-ab6b-ec178321fd5b","label":"Daily agentic task force"},{"session_id":"session:01a2405f-29bf-7e77-a50a-1b6e1281f4dd","label":"Dotfiles"}]}
=> placement("daily-agentic-task-force"): {"ok":true,"value":"Daily agentic task force"}
$ rex ["--color","never","ls","--json"]
  exit 0, stdout: (the same)
=> placement("rex-adapter-check"): {"ok":true,"value":"Rex adapter check"}
```

(`rex ls --json` prints indented JSON; it is shown on one line here.) The output of
`rex --color never ls --json` saved before and after the two calls was identical
(`cmp`): placement created nothing. One `rex ls --json` per call, nothing else.

## 2. Create into the existing session, then start

```text
$ rex ["--color","never","ls","--json"]
  exit 0, stdout: (the four sessions above)
$ rex ["--color","never","api","call","session.new_window","{\"session_id\":\"session:01a223d7-8197-74d2-ab6b-ec178321fd5b\",\"window_label\":\"TEST-1 adapter check\",\"focus\":false,\"idempotency_key\":\"linear:TEST-1:test:1\",\"layout\":{\"block\":{\"flavor\":\"com.superlogical.terminal.shell\",\"label\":\"linear:TEST-1:test:1\",\"options\":{\"command\":[\"claude\",\"--settings\",\"{\\\"enableAllProjectMcpServers\\\":true}\",\"--model\",\"haiku\",\"--permission-mode\",\"manual\",\"Reply with the single word OK.\"],\"cwd\":\"<scratchpad>/rex-adapter/ws\",\"exit\":{\"on_completion\":false},\"interactive\":true}}}}"]
  exit 0, stdout: {"window_id":"window:01a24714-287a-7bea-a874-fa5e7eec1fee","block_ids":["block:01a24714-284e-7071-a3d9-b1a49223efe3"],"revision":10000000356}
$ rex ["--color","never","block","inspect","block:01a24714-284e-7071-a3d9-b1a49223efe3"]
  exit 0, stdout: block: block:01a24714-284e-7071-a3d9-b1a49223efe3
session: session:01a223d7-8197-74d2-ab6b-ec178321fd5b
label: linear:TEST-1:test:1
creator: com.superlogical.terminal
flavor: com.superlogical.terminal.shell
host: <host-id>
placement: placed
owner: -
window: window:01a24714-287a-7bea-a874-fa5e7eec1fee
methods: 20
events: 15
(the method and event tables follow)
=> create: {"ok":true,"value":{"id":"block:01a24714-284e-7071-a3d9-b1a49223efe3","group":"Daily agentic task force"}}
$ rex ["--color","never","block","inspect","block:01a24714-284e-7071-a3d9-b1a49223efe3"]
  exit 0, stdout: (the same)
=> start: {"ok":true}
```

The project's Rex session, read with `rex session inspect <session> --json`
(summary: active window, then each window's id, label and blocks):

```text
16:40:32Z before
  active_window_id: window:01a246ac-5d54-776a-9f43-ea3465eb2485
  window window:01a23731-a228-725d-b7e4-367bbcf01965 'Window bcf01965' [block:01a23731-a207-752c-8269-f6f2b45982b2 'shell']
  window window:01a246ac-5d54-776a-9f43-ea3465eb2485 'Window 65eb2485' [block:01a246ac-5c85-7b0c-8b7b-4859cf9b73b9 'shell']
16:41:18Z after the create and 45 s of observation
  active_window_id: window:01a246ac-5d54-776a-9f43-ea3465eb2485
  (the same two windows)
  window window:01a24714-287a-7bea-a874-fa5e7eec1fee 'TEST-1 adapter check' [block:01a24714-284e-7071-a3d9-b1a49223efe3 'linear:TEST-1:test:1']
```

One tab, titled with the spec's title, holding one terminal labelled with the attempt
id. The person's active tab stayed active, and the terminal had no owner: no client
displayed it. `rex ls --json` still listed the same four sessions.

## 3. Create again with the same attempt id

The same spec, at 16:42:01Z:

```text
$ rex ["--color","never","ls","--json"]
$ rex ["--color","never","api","call","session.new_window", (the identical payload)]
  exit 0, stdout: {"window_id":"window:01a24714-287a-7bea-a874-fa5e7eec1fee","block_ids":["block:01a24714-284e-7071-a3d9-b1a49223efe3"],"revision":10000000356}
$ rex ["--color","never","block","inspect","block:01a24714-284e-7071-a3d9-b1a49223efe3"]
  exit 0, stdout: (as above, but "owner: …23781b")
=> create: {"ok":true,"value":{"id":"block:01a24714-284e-7071-a3d9-b1a49223efe3","group":"Daily agentic task force"}}
=> start: {"ok":true}
```

The response is the first one, revision included, and the session still had the
three windows of step 2 with one `TEST-1` tab: the same block id, no second tab.

At this check the session's `active_window_id` was the new tab. The server log shows
why: at 16:41:25Z, after the step-2 check and 36 s before this call, the person's
Rex app viewed the session and took the ownership of the new terminal ("terminal
ownership changed … reason=request", owner the app; the `…23781b` above). The person
opened the tab; at 16:43:36Z the active window was the person's
`window:01a246ac-…` again.

## 4. Observe and find

### Right after the create, and while it worked

`observe` from the moment `create` returned, every 100 ms plus the three calls, for
45 s (102 observations). Each line is the first observation of a new result:

| Elapsed | state | status | busy | needsHuman | agentSessionId | `process` |
| --- | --- | --- | --- | --- | --- | --- |
| 78 ms | `exited` | no status | false | false | null | `last_exit` null, foreground `zsh` (66272) |
| 5287 ms | `open` | no status | true | false | null | foreground `2.1.337` (66272) |
| 8656 ms | `open` | no status | true | false | `68f48eec-904f-4df6-9276-896d86032957` | the same |
| 10757 ms | `open` | `idle` | false | false | the same | the same |
| 13631 ms | `open` | `working` | true | false | the same | the same |
| 19101 ms | `open` | `done` | false | false | the same | the same |
| 20303 ms | `open` | `blocked` | false | true | the same | the same |

For the first 5.3 s the interactive shell reads its startup files in the foreground
(the same pid then becomes Claude Code), and `observe` reads `exited`. Then 5.5 s
`open` and busy with no status record, then `idle` while the prompt is taken,
`working`, `done`.

The `blocked` at 20 s was not the prompt: one second after its answer, Claude Code
opened a one-time notice and reported it without a `kind`:

```json
{"records":[{"state":"blocked","app":"claude-code","effective_app":"claude-code","msg":"dialog open","updated_at":"2026-12-05T17:40:53.44245+01:00","owner":{"pid":66272,"name":"2.1.337"}}]}
```

```text
  Autocompact now defaults to 400k tokens
  …
  ❯ Apply (all models)
    Apply (Haiku 5.5 only)
    Keep 1M

  Enter to confirm · Esc to close
```

This run sent no key to it: answering would choose a Claude Code setting for the
person. The notice was closed from the person's Rex app at about 16:41:36Z, and the
record went back to `done`. At 16:42:28Z:

```text
$ rex ["--color","never","block","call","-b","block:01a24714-284e-7071-a3d9-b1a49223efe3","process"]
  exit 0, stdout: {"last_exit":null,"child":{"pid":66272,"user_id":501,"user":"<user>","name":"2.1.337","path":"~/.local/share/claude/versions/2.1.337","invoked_path":"~/.local/bin/claude","argv0":"~/.local/bin/claude","cwd":"<scratchpad>/rex-adapter/ws"},"foreground":{"pid":66272,"user_id":501,"user":"<user>","name":"2.1.337","path":"~/.local/share/claude/versions/2.1.337","invoked_path":"~/.local/bin/claude","argv0":"~/.local/bin/claude","cwd":"<scratchpad>/rex-adapter/ws"},"home":"~"}
$ rex ["--color","never","block","call","-b","block:01a24714-284e-7071-a3d9-b1a49223efe3","program_status"]
  exit 0, stdout: {"records":[{"state":"done","app":"claude-code","effective_app":"claude-code","updated_at":"2026-12-05T17:41:36.214296+01:00","owner":{"pid":66272,"name":"2.1.337"}}]}
$ rex ["--color","never","block","call","-b","block:01a24714-284e-7071-a3d9-b1a49223efe3","program_resume_records"]
  exit 0, stdout: {"records":[{"owner":{"pid":66272,"name":"2.1.337"},"program":"claude","cwd":"<scratchpad>/rex-adapter/ws","reported_at":"2026-12-05T16:40:41Z","chosen":true,"trusted":true,"rule":"claude","command":["claude","--resume","68f48eec-904f-4df6-9276-896d86032957","--settings","{\"enableAllProjectMcpServers\":true}","--model","haiku","--permission-mode","manual"]}]}
=> observe: {"ok":true,"value":{"state":"open","status":"done","busy":false,"needsHuman":false,"agentSessionId":"68f48eec-904f-4df6-9276-896d86032957"}}
```

The `cwd` is the workspace: the absolute path reached Claude Code.

### Waiting on a permission

Typed into the tab at 16:42:39Z with
`rex send -b <block> 'Use the Bash tool to run exactly this command and nothing else: touch rex-adapter-check.txt'`
and `rex send-key -b <block> enter`, then observed every 500 ms:

| Elapsed | state | status | busy | needsHuman |
| --- | --- | --- | --- | --- |
| 0 ms | `open` | `working` | true | false |
| 2275 ms | `open` | `blocked` | false | true |

```json
{"records":[{"state":"blocked","kind":"permission","app":"claude-code","effective_app":"claude-code","msg":"approve Bash: touch rex-adapter-check.txt","updated_at":"2026-12-05T17:42:41.799102+01:00","owner":{"pid":66272,"name":"2.1.337"}}]}
```

Rejected with `rex send-key -b <block> escape`; `observe` then returned
`{"state":"open","status":"idle","busy":false,"needsHuman":false,…}`, and the
workspace stayed empty (the file was not created).

### find

```text
$ rex ["--color","never","api","call","target.resolve","{\"kinds\":[\"block\"],\"queries\":[\"linear:TEST-1:test:1\"]}"]
  exit 0, stdout: {"results":[{"query":"linear:TEST-1:test:1","status":"resolved","target":{"kind":"block","session_id":"session:01a223d7-8197-74d2-ab6b-ec178321fd5b","window_id":"window:01a24714-287a-7bea-a874-fa5e7eec1fee","block_id":"block:01a24714-284e-7071-a3d9-b1a49223efe3","label":"linear:TEST-1:test:1","where":"window 3 of Daily agentic task force"}}]}
=> find: {"ok":true,"value":[{"id":"block:01a24714-284e-7071-a3d9-b1a49223efe3","title":"linear:TEST-1:test:1"}]}
$ rex ["--color","never","api","call","target.resolve","{\"kinds\":[\"block\"],\"queries\":[\"linear:TEST-1:test:99\"]}"]
  exit 0, stdout: {"results":[{"query":"linear:TEST-1:test:99","status":"not_found"}]}
=> find: {"ok":true,"value":[]}
```

## 5. Capture, last 20 lines

```text
$ rex ["--color","never","capture","-b","block:01a24714-284e-7071-a3d9-b1a49223efe3","--trim"]
  exit 0, stdout: (the whole screen and scrollback: banner, the prompt and `OK`, the rejected command, then the empty input box)
=> capture: {"ok":true}
```

The value, 20 lines ending with a newline (13 blank lines, then the 7 below; the
rule lines are cut to 40 characters here):

```text
────────────────────────────────────────
❯
────────────────────────────────────────
  [Haiku 5.5] █░░░░░░░░░ 10% | rex-adapter/ws | ⏱️  2m
  ────────────────────────────────────────
  ✓ REPL ×1
  ⏸ manual mode on · ← 1 agent
```

Claude Code fills its screen, and `--trim` cuts only the trailing blank lines, so
the last 20 lines of a running Claude Code are mostly blank lines and its status
bar.

## 6. The agent exits

`rex send -b <block> /exit` and `rex send-key -b <block> enter` at 16:43:27Z,
observed every 500 ms:

| Elapsed | state | status | busy | `process` |
| --- | --- | --- | --- | --- |
| 0 ms | `open` | no status | true | foreground `2.1.337` (66272) |
| 802 ms | `exited` | no status | false | `last_exit` `{"exit_code":0}`, no foreground |

```text
$ rex ["--color","never","block","call","-b","block:01a24714-284e-7071-a3d9-b1a49223efe3","process"]
  exit 0, stdout: {"last_exit":{"exit_code":0},"home":"~"}
$ rex ["--color","never","block","call","-b","block:01a24714-284e-7071-a3d9-b1a49223efe3","program_status"]
  exit 0, stdout: {"records":[]}
$ rex ["--color","never","block","call","-b","block:01a24714-284e-7071-a3d9-b1a49223efe3","program_resume_records"]
  exit 0, stdout: (the record of step 4, unchanged)
=> observe: {"ok":true,"value":{"state":"exited","status":"no status","busy":false,"needsHuman":false,"agentSessionId":"68f48eec-904f-4df6-9276-896d86032957"}}
$ rex ["--color","never","capture","-b","block:01a24714-284e-7071-a3d9-b1a49223efe3","--trim"]
  exit 0, stdout: Resume this session with:
CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1 claude --resume 68f48eec-904f-4df6-9276-896d86032957
=> capture: {"ok":true} (the same two lines)
```

The tab was still listed in the session (`TEST-1 adapter check`, same block), the
capture worked, and the conversation id is still read after the exit. Claude Code
clears its screen when it exits, so a capture taken after the exit holds only its
resume hint. Its first observation after `/exit` was `open` and busy with no
record: Claude Code had removed its status before its process ended.

## 7. Remove

```text
$ rex ["--color","never","block","close","block:01a24714-284e-7071-a3d9-b1a49223efe3"]
  exit 0, stdout:
=> remove: {"ok":true}
16:43:43Z the project's session: active window window:01a246ac-5d54-776a-9f43-ea3465eb2485,
  the two windows of the person, no TEST-1 tab; rex ls --json: the same four sessions
$ rex ["--color","never","block","call","-b","block:01a24714-284e-7071-a3d9-b1a49223efe3","process"]
  failed: rex failed: Error: block target "block:01a24714-284e-7071-a3d9-b1a49223efe3" not found
=> observe: {"ok":true,"value":{"state":"gone","status":"not found","busy":false,"needsHuman":false,"agentSessionId":null}}
$ rex ["--color","never","block","close","block:01a24714-284e-7071-a3d9-b1a49223efe3"]
  failed: rex failed: Error: block target "block:01a24714-284e-7071-a3d9-b1a49223efe3" not found
=> remove: {"ok":true}
$ rex ["--color","never","api","call","target.resolve","{\"kinds\":[\"block\"],\"queries\":[\"linear:TEST-1:test:1\"]}"]
  exit 0, stdout: {"results":[{"query":"linear:TEST-1:test:1","status":"not_found"}]}
=> find: {"ok":true,"value":[]}
```

The tab closed with its terminal; the Rex session stayed. `observe` stops at the
first call that finds the block gone.

## 8. Create into a new Rex session

At 16:43:51Z, with no Rex session labelled like `rex-adapter-check`:

```text
$ rex ["--color","never","ls","--json"]
  exit 0, stdout: (the four sessions)
$ rex ["--color","never","api","call","session.create","{\"label\":\"Rex adapter check\",\"idempotency_key\":\"linear:TEST-2:test:1\",\"initial_windows\":[{\"window_label\":\"TEST-2 adapter check\",\"layout\":{\"block\":{\"flavor\":\"com.superlogical.terminal.shell\",\"label\":\"linear:TEST-2:test:1\",\"options\":{\"command\":[\"claude\",\"--settings\",\"{\\\"enableAllProjectMcpServers\\\":true}\",\"--model\",\"haiku\",\"--permission-mode\",\"manual\",\"Reply with the single word OK.\"],\"cwd\":\"<scratchpad>/rex-adapter/ws\",\"exit\":{\"on_completion\":false},\"interactive\":true}}}}]}"]
  exit 0, stdout: {"session_id":"session:01a24717-3005-7f17-8582-b6309e13075b","initial_windows":[{"window_id":"window:01a24717-302b-7add-89e4-80e9dfe67336","block_ids":["block:01a24717-3008-7e63-b189-8e08d784ac16"],"revision":1}]}
$ rex ["--color","never","block","inspect","block:01a24717-3008-7e63-b189-8e08d784ac16"]
  exit 0, stdout: block: block:01a24717-3008-7e63-b189-8e08d784ac16
session: session:01a24717-3005-7f17-8582-b6309e13075b
label: linear:TEST-2:test:1
…
owner: -
window: window:01a24717-302b-7add-89e4-80e9dfe67336
=> create: {"ok":true,"value":{"id":"block:01a24717-3008-7e63-b189-8e08d784ac16","group":"Rex adapter check"}}
=> start: {"ok":true}
```

Observed from the moment `create` returned, every 100 ms, for 30 s (82
observations):

| Elapsed | state | status | busy | agentSessionId | `process` |
| --- | --- | --- | --- | --- | --- |
| 60 ms | `exited` | no status | false | null | `last_exit` null, foreground `zsh` (74305) |
| 2581 ms | `open` | no status | true | null | foreground `2.1.337` (74305) |
| 3925 ms | `open` | `idle` | false | null | the same |
| 4293 ms | `open` | `idle` | false | `e0254bc0-5045-4ec3-9a08-c935d203b088` | the same |
| 6496 ms | `open` | `working` | true | the same | the same |
| 8802 ms | `open` | `done` | false | the same | the same |

No notice this time. Afterwards:

```text
rex ls --json: the four sessions, then {"session_id":"session:01a24717-3005-7f17-8582-b6309e13075b","label":"Rex adapter check"}
rex session inspect session:01a24717-3005-7f17-8582-b6309e13075b --json (summary):
  active_window_id: window:01a24717-302b-7add-89e4-80e9dfe67336
  window window:01a24717-302b-7add-89e4-80e9dfe67336 'TEST-2 adapter check' [block:01a24717-3008-7e63-b189-8e08d784ac16 'linear:TEST-2:test:1']
```

A new Rex session labelled in sentence case, with the tab as its first and only
window. The person's Rex apps attached the new session when it was created (it was
added to the app's `session_ids`), but neither opened its terminal (owner `-`, no
terminal data connection in the server log), and the project's session kept the
person's active tab.

```text
=> observe: {"ok":true,"value":{"state":"open","status":"done","busy":false,"needsHuman":false,"agentSessionId":"e0254bc0-5045-4ec3-9a08-c935d203b088"}}
$ rex ["--color","never","api","call","target.resolve","{\"kinds\":[\"block\"],\"queries\":[\"linear:TEST-2:test:1\"]}"]
  exit 0, stdout: {"results":[{"query":"linear:TEST-2:test:1","status":"resolved","target":{"kind":"block","session_id":"session:01a24717-3005-7f17-8582-b6309e13075b","window_id":"window:01a24717-302b-7add-89e4-80e9dfe67336","block_id":"block:01a24717-3008-7e63-b189-8e08d784ac16","label":"linear:TEST-2:test:1","where":"window 1 of Rex adapter check"}}]}
=> find: {"ok":true,"value":[{"id":"block:01a24717-3008-7e63-b189-8e08d784ac16","title":"linear:TEST-2:test:1"}]}
$ rex ["--color","never","block","close","block:01a24717-3008-7e63-b189-8e08d784ac16"]
  exit 0, stdout:
=> remove: {"ok":true}
=> observe: {"ok":true,"value":{"state":"gone","status":"not found","busy":false,"needsHuman":false,"agentSessionId":null}}
```

The agent was still running (`done`); closing the terminal ended it. Rex kept the
empty session:

```json
{"revision":2,"session_id":"session:01a24717-3005-7f17-8582-b6309e13075b","label":"Rex adapter check"}
```

(`rex session inspect <session> --json`, without its `clients`: no windows and no
active window.) The adapter asked Rex to close no session. This run then closed that
one session itself, by its id, after checking that the id was the one
`session.create` returned and the label `Rex adapter check`:
`rex --color never kill session:01a24717-3005-7f17-8582-b6309e13075b`, exit 0.

## Clean-up

- `rex ls --json`: the same four sessions as before the run.
- The project's session: its two windows, the person's tab active.
- `target.resolve` for `linear:TEST-1:test:1` and `linear:TEST-2:test:1`: both
  `not_found`.
- Neither agent process (66272, 74305) is running. The workspace directory is
  empty.
- Claude Code itself adds an entry for a new path to `~/.claude.json` (as in
  `trust.md`); left as it is.

## Findings

- **The start-up window reads `exited`.** With `interactive: true` the shell reads
  its startup files in the foreground before it runs the agent: 5.3 s in step 2,
  2.5 s in step 8. `observe` follows design D4, where a foreground program that is
  not the agent's is `exited`. `last_exit` is null and the foreground is
  `zsh`, which in `process` resembles the plain shell after a restore
  (`restart.md`). A reconcile with `--apply` in that window would see an exited
  session without a result and retain the attempt (`retain` in
  `attempts/reconcile.ts`): the tab and the agent stay, but the attempt is left for
  the person and is not finalised when the agent finishes. Within one run the
  reconcile step comes before the launch, so it takes another run or loop pass a few
  seconds after a launch. Not changed here: the state mapping is the spec's
  ("Observed session state in Rex").
- **Claude Code's one-time notices read as `blocked`** (`msg: "dialog open"`, no
  `kind`), so `needsHuman` is true while one is open. It does need a person: an answer
  chooses a setting. With the result marker present the reconcile finalises anyway
  (`busy` is false).
- **A capture after the agent exits holds only Claude Code's resume hint**, and the
  last 20 lines of a running Claude Code are mostly blank. Neither contradicts the
  spec.
- The resume hint carries `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1`, and the resume
  record carries no environment. Whether Rex's resume after a restart brings Code
  Mode back was not checked here.
