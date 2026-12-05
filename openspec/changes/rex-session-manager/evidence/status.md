# Task 1.2: what Rex reports for an agent that waits, and the shapes the adapter parses

Checked on 2026-12-05 with Rex 1.0.1 (API revision 31), Claude Code 2.1.337 and Codex
0.173.0. The Claude Code and Codex runs were in tabs of the person's Rex session
`Daily agentic task force`. The `session.create` and cross-session checks ran on an
isolated Rex server (same binary, own socket and state directory; see `restart.md`),
so that no session was left on the person's server. Every JSON below is verbatim,
except that the home directory is written `~`, the account name `<user>`, the
scratchpad `<scratchpad>` and the host id `<host-id>`. Ids are the real ones of the
run. All calls passed `--color never`.

Every `cwd` sent in a payload was an **absolute path**; the `~` below comes from the
redaction only. The terminal block starts in the home directory, without an error,
when its `cwd` is empty, missing or not a directory, and `~` expansion in `cwd` was
not tested. The adapter must send the absolute workspace path.

## Claude Code

Tab of the permission and question runs, opened in a new worktree under
`~/WebstormProjects` with the trust argument of `trust.md`. The person's
`settings.json` sets `defaultMode: auto`, so `--permission-mode manual` was passed to
get Claude Code's asking mode; it is not a bypass. This tab also set
`"interactive": true` (see the side finding in `trust.md`):

```json
{"session_id":"session:01a223d7-8197-74d2-ab6b-ec178321fd5b","window_label":"check 1.2 claude permission","focus":false,"idempotency_key":"check-1.2-claude-permission","layout":{"block":{"flavor":"com.superlogical.terminal.shell","label":"check-1.2-claude-permission","options":{"command":["claude","--settings","{\"enableAllProjectMcpServers\":true}","--permission-mode","manual","--model","haiku","Use the Bash tool to run exactly this command and nothing else: touch rex-status-check.txt"],"cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2","exit":{"on_completion":false},"interactive":true}}}}
```

### Waiting on a permission

Screen (end of the capture):

```text
 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and always allow access to ~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2 from this project
   3. Yes, and switch to auto mode · auto mode handles these prompts for you
   4. No
```

`program_status`:

```json
{"records":[{"state":"blocked","kind":"permission","app":"claude-code","effective_app":"claude-code","msg":"approve Bash: touch rex-status-check.txt","updated_at":"2026-12-05T16:38:13.990927+01:00","owner":{"pid":28403,"name":"2.1.337"}}]}
```

`process`:

```json
{"last_exit":null,"child":{"pid":28403,"user_id":501,"user":"<user>","name":"2.1.337","path":"~/.local/share/claude/versions/2.1.337","invoked_path":"~/.local/bin/claude","argv0":"~/.local/bin/claude","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2"},"foreground":{"pid":28403,"user_id":501,"user":"<user>","name":"2.1.337","path":"~/.local/share/claude/versions/2.1.337","invoked_path":"~/.local/bin/claude","argv0":"~/.local/bin/claude","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2"},"home":"~"}
```

`program_resume_records`:

```json
{"records":[{"owner":{"pid":28403,"name":"2.1.337"},"program":"claude","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2","reported_at":"2026-12-05T15:38:02Z","chosen":true,"trusted":true,"rule":"claude","command":["claude","--resume","fe4fd320-711a-4fdb-a151-bf091d87f540","--settings","{\"enableAllProjectMcpServers\":true}","--permission-mode","manual","--model","haiku"]}]}
```

The permission was rejected with `rex send-key -b <block> escape`; the file was not
created. `program_status` then:

```json
{"records":[{"state":"idle","app":"claude-code","effective_app":"claude-code","updated_at":"2026-12-05T16:38:32.26596+01:00","owner":{"pid":28403,"name":"2.1.337"}}]}
```

### Waiting on a question

Prompt typed with `rex send` and `rex send-key enter` in the same tab: "Use your
AskUserQuestion tool to ask me one multiple-choice question with the two options Red
and Blue, then wait for my answer."

```text
 ☐ Color

Which color do you want: Red or Blue?

❯ 1. Red
     Choose Red
  2. Blue
     Choose Blue
  3. Type something.
```

```json
{"records":[{"state":"blocked","kind":"question","app":"claude-code","effective_app":"claude-code","msg":"answer: Which color do you want: Red or Blue? (Red · Blue)","updated_at":"2026-12-05T16:38:46.682525+01:00","owner":{"pid":28403,"name":"2.1.337"}}]}
```

`process` and `program_resume_records` were the same as for the permission. After
Escape the record became `done`:

```json
{"records":[{"state":"done","app":"claude-code","effective_app":"claude-code","updated_at":"2026-12-05T16:38:59.98888+01:00","owner":{"pid":28403,"name":"2.1.337"}}]}
```

### Working, idle, done

A run with the one-word prompt (block options without `interactive`) reported, in
order: `idle` right after start-up, before the prompt was taken; `working` while it
answered; `done` after the answer.

```json
{"records":[{"state":"idle","app":"claude-code","effective_app":"claude-code","updated_at":"2026-12-05T16:37:13.155009+01:00","owner":{"pid":15746,"name":"2.1.337"}}]}
{"records":[{"state":"working","app":"claude-code","effective_app":"claude-code","updated_at":"2026-12-05T16:37:26.196171+01:00","owner":{"pid":15746,"name":"2.1.337"}}]}
{"records":[{"state":"done","app":"claude-code","effective_app":"claude-code","updated_at":"2026-12-05T16:37:32.181762+01:00","owner":{"pid":15746,"name":"2.1.337"}}]}
```

Waiting on the "New MCP server found" question of `trust.md`, Claude Code reported
no status at all: `{"records":[]}`.

### Exited (the tab kept open)

After `/exit`:

```text
program_status          {"records":[]}
process                 {"last_exit":{"exit_code":0},"home":"~"}
program_resume_records  the same record as above, still there 10 s later
```

`child` and `foreground` are left out once the program has exited.

## Codex

### With the person's configured model

`codex -a on-request -s read-only -c 'model_reasoning_effort="low"' "<prompt>"`: the
configured model is refused for a ChatGPT account ("The 'gpt-6.1-sol' model is not
supported when using Codex with a ChatGPT account."). Codex reported `working` and
then `error`, and stayed at its prompt. These are the two states design Context
says were seen for Codex; they came from this error, not from a wait.

```json
{"records":[{"state":"working","app":"codex","effective_app":"codex","updated_at":"2026-12-05T16:39:45.764963+01:00","owner":{"pid":38621,"name":"codex"}}]}
{"records":[{"state":"error","app":"codex","effective_app":"codex","updated_at":"2026-12-05T16:39:48.971771+01:00","owner":{"pid":38621,"name":"codex"}}]}
```

### Waiting on an approval

Command: `["codex","-m","gpt-6-luna","-a","on-request","-s","read-only","-c","model_reasoning_effort=\"low\"","Create a file named rex-status-check.txt containing the word hi, using a shell command."]`,
`interactive: true`. Sequence of `program_status`:

1. `{"records":[]}` for about 25 s, while Codex started its MCP servers.
2. `working`, then `done`: the sandbox refused the write and Codex did not ask.
3. Asked to run it again requesting escalated permissions: `idle` while the text sat
   in the composer, then, once submitted, the approval screen:

```text
  Would you like to run the following command?
  Environment: local
  Reason: May I create rex-status-check.txt containing hi in this workspace?
  $ printf hi > rex-status-check.txt
› 1. Yes, proceed (y)
  2. Yes, and don't ask again for commands that start with `printf hi > rex-
     status-check.txt` (p)
  3. No, and tell Codex what to do differently (esc)
```

```json
{"records":[{"state":"blocked","kind":"permission","app":"codex","effective_app":"codex","updated_at":"2026-12-05T16:42:42.817205+01:00","owner":{"pid":70783,"name":"codex"}}]}
```

So Codex 0.173.0 does report `blocked` with `kind: "permission"` while it waits for
an approval; it gives no `msg`. `process` while waiting:

```json
{"last_exit":null,"child":{"pid":70783,"user_id":501,"user":"<user>","name":"codex","path":"~/.codex/packages/standalone/releases/0.173.0-x86_64-apple-darwin/bin/codex","invoked_path":"~/.local/bin/codex","argv0":"codex","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2"},"foreground":{"pid":70783,"user_id":501,"user":"<user>","name":"codex","path":"~/.codex/packages/standalone/releases/0.173.0-x86_64-apple-darwin/bin/codex","invoked_path":"~/.local/bin/codex","argv0":"codex","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2"},"home":"~"}
```

`program_resume_records` for Codex was always `{"records":[]}`. After Escape the
record became `idle`; after `/quit`: `program_status` `{"records":[]}`, `process`
`{"last_exit":{"exit_code":0},"home":"~"}`. A Codex question was not tried.

## Record shapes

- `program_status`: `{"records":[...]}`, sorted by `id`, root record first. Fields:
  `id` (left out for the root record; every record seen here was the root), `state`
  (`idle`, `working`, `done`, `blocked`, `error`; unknown values are to be read as
  `idle`), `kind` (`permission`, `question`, `auth`; only when blocked), `progress`,
  `app`, `effective_app`, `title`, `msg`, `updated_at`, and `owner` `{pid, name}`:
  the foreground process when the report arrived, left out when unknown. Claude
  Code's `owner.name` is its version, `2.1.337`; Codex's is `codex`.
- `process`: `last_exit` (null while running, else `{exit_code, error?}`), `child`,
  `foreground`, `ancestors` (only when there are processes between foreground and
  child), `home`. A process has `pid`, `user_id`, `user`, `name`, `path`,
  `invoked_path`, `argv0`, `script` (interpreters only), `cwd`. With `command`, the
  shell execs the program, so `child` and `foreground` are the agent. After a
  restore, `child` is `login` (see `restart.md`).
- `program_resume_records`: `{"records":[...]}` with `owner`, `program`, `cwd`,
  `reported_at`, `source`, `chosen`, `trusted`, `rule`, `untrusted_reason`,
  `command`, `reported_command`, `env`. Claude Code's session id is the argument
  after `--resume` in the `chosen` record's `command`.

## A call on a closed block

`rex block call -b <block> process`, `rex block inspect <block>`,
`rex capture -b <block> --trim` and a second `rex block close <block>` each exit
**3**, print nothing on standard output, and print on standard error:

```text
Error: block target "block:01a246d8-25e9-7392-8f99-7c1164e5acb2" not found
```

`rex block close` of an open block prints nothing and exits 0. Its tab closes with it
when the block is the tab's only one.

## Creation payloads

### `session.new_window` (person's server)

The payload is the one at the top of this file. Output, exit 0:

```json
{"window_id":"window:01a246da-d008-774f-af21-79b63c54b4a9","block_ids":["block:01a246da-cfd9-77cc-a0b4-d98242775d10"],"revision":10000000310}
```

The session's `active_window_id` stayed the person's tab (`focus: false`). A second
call with the same `idempotency_key` (and the same payload) a moment later returned
the identical response and created no tab:

```json
{"window_id":"window:01a246e0-7384-7a6b-add2-bbe1586e91c8","block_ids":["block:01a246e0-7354-793f-93a0-0607eb4c7362"],"revision":10000000337}
{"window_id":"window:01a246e0-7384-7a6b-add2-bbe1586e91c8","block_ids":["block:01a246e0-7354-793f-93a0-0607eb4c7362"],"revision":10000000337}
```

### `session.create` with its first window (isolated server)

```json
{"label":"check 1.3 isolated","idempotency_key":"check-1.3-session","initial_windows":[{"window_label":"check 1.3 claude","layout":{"block":{"flavor":"com.superlogical.terminal.shell","label":"check-1.3-claude","options":{"command":["claude","--settings","{\"enableAllProjectMcpServers\":true}","--model","haiku","Reply with the single word OK."],"cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2","exit":{"on_completion":false}}}}}]}
```

Output, exit 0; the same call repeated with the same key returned it again and
`rex ls --json` listed one session:

```json
{"session_id":"session:01a246e1-d010-7a44-b7be-491d6c209cfc","initial_windows":[{"window_id":"window:01a246e1-d03c-76ae-901f-7c048619055b","block_ids":["block:01a246e1-d013-725d-96db-609ffee58600"],"revision":1}]}
```

`session.create` takes no `focus`. The terminal block's options seen in
`rex block types --json`: `shell`, `command`, `args` (deprecated), `login`,
`interactive`, `cwd`, `path_prepend`, `env`, `size`, `theme`, `initial_input`,
`exit` (`on_completion`, default true; `quick_exit_threshold_ms`, default 250).

## Listings

`rex ls --json`:

```json
{"sessions":[{"session_id":"session:01a1a2e0-eb04-73a5-8078-7e7b8c91a8fd","label":"Commander"},{"session_id":"session:01a1e59d-1246-73bd-9106-6530fda532f8","label":"General"},{"session_id":"session:01a223d7-8197-74d2-ab6b-ec178321fd5b","label":"Daily agentic task force"},{"session_id":"session:01a2405f-29bf-7e77-a50a-1b6e1281f4dd","label":"Dotfiles"}]}
```

`rex window ls -s <session> --json`, one window:

```json
{"windows":[{"window_id":"window:01a246e0-e152-7f0b-ad5e-de8529459ae6","label":"check 1.2 colon label","focused_block_id":"block:01a246e0-e12b-7c58-a0cc-1b404bbd57a6","layers":[{"layer_id":"layer:01a246e0-e152-7f1b-9716-2dfd7b7ed7a0","kind":"tiled","bounds":[0,0,1,1],"layout":{"rect":[0,0,1,1],"block_id":"block:01a246e0-e12b-7c58-a0cc-1b404bbd57a6"},"blocks":[{"block_id":"block:01a246e0-e12b-7c58-a0cc-1b404bbd57a6","label":"linear:CHECK-12:proposal:1","creator_name":"com.superlogical.terminal","flavor":"com.superlogical.terminal.shell","host_id":"<host-id>"}]}]}]}
```

## Finding a block by label: `target.resolve`

Call: `rex api call target.resolve '{"kinds":["block"],"queries":["<label>", ...]}'`,
with no `scope` and no `context`. On the isolated server, with two sessions, the
labels `check-1.3-claude` (once), `check-1.3-dup` (once in each session) and
`check-1.3-none` (nowhere):

```json
{
  "results": [
    {
      "query": "check-1.3-claude",
      "status": "resolved",
      "target": {
        "kind": "block",
        "session_id": "session:01a246e1-d010-7a44-b7be-491d6c209cfc",
        "window_id": "window:01a246e1-d03c-76ae-901f-7c048619055b",
        "block_id": "block:01a246e1-d013-725d-96db-609ffee58600",
        "label": "check-1.3-claude",
        "where": "window 1 of check 1.3 isolated"
      }
    },
    {
      "query": "check-1.3-dup",
      "status": "ambiguous",
      "candidates": [
        {
          "kind": "block",
          "session_id": "session:01a246e1-d010-7a44-b7be-491d6c209cfc",
          "window_id": "window:01a246e2-8022-78dd-b2b0-e0b4760bf22f",
          "block_id": "block:01a246e2-7ff4-735b-bd7c-803961e4d7e6",
          "label": "check-1.3-dup",
          "where": "window 3 of check 1.3 isolated"
        },
        {
          "kind": "block",
          "session_id": "session:01a246e2-7e9c-734f-9853-166222c12893",
          "window_id": "window:01a246e2-7edf-7173-a5fc-c38ea738b23c",
          "block_id": "block:01a246e2-7e9c-7831-b5ec-92590dc4f882",
          "label": "check-1.3-dup",
          "where": "window 1 of check 1.3 other"
        }
      ]
    },
    {
      "query": "check-1.3-none",
      "status": "not_found"
    }
  ]
}
```

- Every session is searched when the payload has no `context`, even with
  `REX_BLOCK` set to a block of the other session: the CLI does not add it. With
  `"context": {"block_id": "<block of the other session>"}` in the payload, the same
  query for `check-1.3-claude` was `not_found` (no `reason`). The person's server
  gave the same results (one, two in one session, none).
- The label match ignores case: `CHECK-1.2-RESOLVE-ONE` resolved
  `check-1.2-resolve-one`.
- A label shaped like an attempt id, `linear:CHECK-12:proposal:1`, resolved; the
  query `linear:CHECK-12:proposal:2` was `not_found`.
- `not_found` carries no `target` and no `candidates`; `ambiguous` carries
  `candidates` and no `target`. Exit code 0 in all three cases.

## `rex block inspect <block>`

Text output (head; the method and event tables follow):

```text
block: block:01a246d8-25e9-7392-8f99-7c1164e5acb2
session: session:01a223d7-8197-74d2-ab6b-ec178321fd5b
label: check-1.1-baseline
creator: com.superlogical.terminal
flavor: com.superlogical.terminal.shell
host: <host-id>
placement: placed
owner: -
window: window:01a246d8-2616-7991-88be-4755380c6c7b
methods: 20
events: 15
```

With `--json`: `{"session_id": ..., "block": {"block_id", "label", "creator_name",
"flavor", "host_id", "placement", "window_id"}, "api": {"methods": {...},
"events": {...}}}`. The terminal methods include `process`, `program_status`,
`program_resume_records`, `format`, `write`; its events include `child_exited`,
`process_changed`, `program_status_changed`, `program_status_removed`,
`program_resume_changed`.

## `rex capture -b <block> --trim`

Plain text of the screen and the scrollback, exit 0. Trailing blank lines are cut;
blank lines inside the screen are kept (full-screen agents leave many). The screens
above are cut from such captures.
