# Task 1.3: a Rex server restart with a `claude` tab and a wrapper tab

Checked on 2026-12-05 with Rex 1.0.1 (API revision 31) and Claude Code 2.1.337. The
person's Rex server was not restarted. The check ran on a second, isolated Rex
server, which was restarted once and then shut down.

## The isolated server

`rex server run` takes `--listen`, `--state-dir` and `--config`, and session restore
works from `servers/<id>/snapshot` below the state directory, the same for any
server (Rex docs, "Session Restore", "Where State Is Kept"). Started from a shell
without the `REX_` variables, in the foreground:

```sh
env -u REX_SERVER -u REX_BLOCK -u REX_SESSION -u REX_CLIENT \
  rex --autostart=false server run \
    --listen unix://<scratchpad>/rex-iso/rex.sock \
    --state-dir <scratchpad>/rex-iso/state \
    --config <scratchpad>/rex-iso/init.lua \
    --max-sessions 4 --max-blocks 16
```

- `init.lua` was empty, so the built-in resume rules applied, as on the person's
  server (whose `init.lua` sets no resume rule; `rex config check` lists the
  built-in `claude` rule).
- Every command for it ran as
  `REX_SERVER=unix://<socket> rex --autostart=false -S unix://<socket> ...`, after
  checking that `whoami --json` on that socket answered with the isolated server's
  PID and not the person's.
- `whoami --json`: its own `instance_id`, `log_path: null`, Tailscale `disabled`.
- Restart: SIGTERM to the PID of the process started above (`rex server run` saves
  its sessions on SIGTERM), then the same command again. `rex server stop` was never
  used, because without `-S` it stops the server `REX_SERVER` names.

## Tabs before the restart

One session, `check 1.3 isolated`, created by `session.create` with the first tab
(payload in `status.md`). Both agent tabs ran in a worktree under
`~/WebstormProjects`, with `exit: { "on_completion": false }` and no `interactive`:

| Tab | Block id | `command` |
| --- | --- | --- |
| `check 1.3 claude` | `block:01a246e1-d013-725d-96db-609ffee58600` | `["claude","--settings","{\"enableAllProjectMcpServers\":true}","--model","haiku","Reply with the single word OK."]` |
| `check 1.3 wrapper` | `block:01a246e1-ed56-76dd-80da-8ef5fdb23f59` | `["<scratchpad>/rex-iso/claude-wrapper","--settings","{\"enableAllProjectMcpServers\":true}","--model","haiku","Reply with the single word OK."]` |

`claude-wrapper` is a two-line script:

```sh
#!/bin/sh
exec claude "$@"
```

A third tab, `check 1.3 dup tab` (`block:01a246e2-7ff4-735b-bd7c-803961e4d7e6`), ran
`["sh","-c","exec sleep 900"]`, and a second session `check 1.3 other` held one such
tab; both served the `target.resolve` check of `status.md`.

Both agents answered `OK`. Records before the restart:

`check 1.3 claude`:

```json
{"last_exit":null,"child":{"pid":58642,"user_id":501,"user":"<user>","name":"2.1.337","path":"~/.local/share/claude/versions/2.1.337","invoked_path":"~/.local/bin/claude","argv0":"claude","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2"},"foreground":{"pid":58642,"user_id":501,"user":"<user>","name":"2.1.337","path":"~/.local/share/claude/versions/2.1.337","invoked_path":"~/.local/bin/claude","argv0":"claude","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2"},"home":"~"}
{"records":[{"state":"done","app":"claude-code","effective_app":"claude-code","updated_at":"2026-12-05T16:45:54.281803+01:00","owner":{"pid":58642,"name":"2.1.337"}}]}
{"records":[{"owner":{"pid":58642,"name":"2.1.337"},"program":"claude","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2","reported_at":"2026-12-05T15:45:37Z","chosen":true,"trusted":true,"rule":"claude","command":["claude","--resume","4eb2c3b6-9006-4e94-ade2-9e8725fa1eb0","--settings","{\"enableAllProjectMcpServers\":true}","--model","haiku"]}]}
```

`check 1.3 wrapper`: the wrapper execs `claude`, so the terminal's process is Claude
Code itself (`argv0` `claude`, no `ancestors`), and its resume record names plain
`claude`, trusted:

```json
{"last_exit":null,"child":{"pid":59148,"user_id":501,"user":"<user>","name":"2.1.337","path":"~/.local/share/claude/versions/2.1.337","invoked_path":"~/.local/bin/claude","argv0":"claude","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2"},"foreground":{"pid":59148,"user_id":501,"user":"<user>","name":"2.1.337","path":"~/.local/share/claude/versions/2.1.337","invoked_path":"~/.local/bin/claude","argv0":"claude","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2"},"home":"~"}
{"records":[{"state":"done","app":"claude-code","effective_app":"claude-code","updated_at":"2026-12-05T16:46:21.465007+01:00","owner":{"pid":59148,"name":"2.1.337"}}]}
{"records":[{"owner":{"pid":59148,"name":"2.1.337"},"program":"claude","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2","reported_at":"2026-12-05T15:45:56Z","chosen":true,"trusted":true,"rule":"claude","command":["claude","--resume","af8a04c8-5d82-4b31-8168-3e4214999011","--settings","{\"enableAllProjectMcpServers\":true}","--model","haiku"]}]}
```

## The restart

Server log (redacted), from the second start:

```text
INFO  restored saved sessions component=persist sessions=2 skipped_sessions=0 skipped_blocks=0 kept_blocks=0 from_build=1.0.1 clean_shutdown=true
INFO  starting restored blocks component=persist blocks=4 workers=8
INFO  terminal: not replaying creation options on restore dropped=[command]   (four times)
INFO  terminal: resuming saved program program=claude rule=claude shell=zsh shell_kind=zsh job=true   (twice)
INFO  started restored blocks component=persist blocks=4 skipped_blocks=0 fresh_blocks=0 duration=109.579152ms
INFO  program resume record set program=claude pid=65670
INFO  program resume record set program=claude pid=65671
```

## After the restart

`rex ls --json` and `rex window ls --json` listed the same two sessions, the same
four windows with their labels, and the same block ids with their labels, compared
with `diff`: identical.

`check 1.3 claude` (same block id): Claude Code back in the foreground, in the same
conversation (the screen shows the earlier `OK` and the resume record has the same
session id). The terminal now runs a login shell; the resumed program is a job of
that shell:

```json
{"last_exit":null,"child":{"pid":63946,"user_id":0,"user":"root","name":"login","path":"/usr/bin/login"},"foreground":{"pid":65671,"user_id":501,"user":"<user>","name":"2.1.337","path":"~/.local/share/claude/versions/2.1.337","invoked_path":"~/.local/bin/claude","argv0":"~/.local/bin/claude","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2"},"ancestors":[{"pid":63964,"user_id":501,"user":"<user>","name":"zsh","path":"/bin/zsh","invoked_path":"/bin/zsh","argv0":"-zsh","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2"},{"pid":63946,"user_id":0,"user":"root","name":"login","path":"/usr/bin/login"}],"home":"~"}
{"records":[{"state":"idle","app":"claude-code","effective_app":"claude-code","updated_at":"2026-12-05T16:47:14.186696+01:00","owner":{"pid":65671,"name":"2.1.337"}}]}
{"records":[{"owner":{"pid":65671,"name":"2.1.337"},"program":"claude","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2","reported_at":"2026-12-05T15:47:17Z","chosen":true,"trusted":true,"rule":"claude","command":["claude","--resume","4eb2c3b6-9006-4e94-ade2-9e8725fa1eb0","--settings","{\"enableAllProjectMcpServers\":true}","--model","haiku"]}]}
```

`check 1.3 wrapper` (same block id): also resumed, in its own conversation, but as
plain `claude --resume`, not through the wrapper:

```json
{"last_exit":null,"child":{"pid":63947,"user_id":0,"user":"root","name":"login","path":"/usr/bin/login"},"foreground":{"pid":65670,"user_id":501,"user":"<user>","name":"2.1.337","path":"~/.local/share/claude/versions/2.1.337","invoked_path":"~/.local/bin/claude","argv0":"~/.local/bin/claude","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2"},"ancestors":[{"pid":63965,"user_id":501,"user":"<user>","name":"zsh","path":"/bin/zsh","invoked_path":"/bin/zsh","argv0":"-zsh","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2"},{"pid":63947,"user_id":0,"user":"root","name":"login","path":"/usr/bin/login"}],"home":"~"}
{"records":[{"state":"idle","app":"claude-code","effective_app":"claude-code","updated_at":"2026-12-05T16:47:14.128078+01:00","owner":{"pid":65670,"name":"2.1.337"}}]}
{"records":[{"owner":{"pid":65670,"name":"2.1.337"},"program":"claude","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2","reported_at":"2026-12-05T15:47:16Z","chosen":true,"trusted":true,"rule":"claude","command":["claude","--resume","af8a04c8-5d82-4b31-8168-3e4214999011","--settings","{\"enableAllProjectMcpServers\":true}","--model","haiku"]}]}
```

`check 1.3 dup tab` (same block id), not an agent: back as a plain login shell at its
prompt, in the home directory:

```json
{"last_exit":null,"child":{"pid":63944,"user_id":0,"user":"root","name":"login","path":"/usr/bin/login"},"foreground":{"pid":63963,"user_id":501,"user":"<user>","name":"zsh","path":"/bin/zsh","invoked_path":"/bin/zsh","argv0":"-zsh","cwd":"~"},"ancestors":[{"pid":63944,"user_id":0,"user":"root","name":"login","path":"/usr/bin/login"}],"home":"~"}
{"records":[]}
{"records":[]}
```

## What this means for the adapter

- Block ids survive a restart, so `observe` by id keeps working.
- After a restore, `child` is `/usr/bin/login` and the agent is only `foreground`;
  "the foreground program is the agent's" must read `foreground`, not `child`.
- The exit policy and the original `command` are not replayed (`dropped=[command]`):
  when a resumed agent exits, the terminal is left at a shell prompt with
  `last_exit: null`, so only the foreground check marks it `exited`.
- A resumed agent first reports `idle`.
- An agent started through a wrapper that `exec`s `claude` does resume, but without
  the wrapper. The design's risk "an agent started through `sessions.binary` does not
  resume" does not hold for such a wrapper. A wrapper that runs `claude` as a child
  instead of `exec` was not tried; per Rex's docs, a program under a parent that is
  not a shell is not resumed.
- The foreground after resume is `~/.local/bin/claude`, named `2.1.337`, not the
  wrapper. Matching on the configured binary alone would fail. The `owner` of the
  status records (same pid as `foreground`) matches.

## Limits of this check

The restart was a clean shutdown (`clean_shutdown=true`) of a server started with
`rex server run` from a terminal. The person's server is started by the Mac app; a
crash or a forced kill was not tried. The isolated server's terminals inherited the
environment of the shell that started it, not the app's.

## Clean-up

The isolated server was stopped with SIGTERM to its PID (log: "Rex server stopped").
Its socket, state directory, wrapper and scripts were deleted. Its start lock in the
person's Rex state directory was removed too: `servers/<sha256 of its endpoint>/`,
holding an empty `start.lock`, created when it started. The person's server
kept its PID and `instance_id` throughout.
