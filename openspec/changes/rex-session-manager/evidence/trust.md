# Task 1.1: workspace trust of Claude Code started by Rex

Checked on 2026-12-05 with Rex 1.0.1 (API revision 31) and Claude Code 2.1.337, on
the person's Rex server, in the Rex session `Daily agentic task force`, one tab per
run, every tab opened with `focus: false` and closed after its run.

## Setup

- Each run used a new worktree made for it, `git worktree add --detach <path> HEAD`,
  with one untracked `.mcp.json` holding a harmless stdio server:

  ```json
  {
    "mcpServers": {
      "rex-trust-check": { "type": "stdio", "command": "cat", "args": [] }
    }
  }
  ```

- Every tab was opened the way design D4 describes: `rex api call session.new_window`
  with one terminal block, `command` as an argument list, `cwd` = the worktree,
  `exit: { "on_completion": false }`, `focus: false`, an `idempotency_key`. Example
  (the baseline):

  ```json
  {
    "session_id": "session:<uuid>",
    "window_label": "check 1.1 baseline",
    "focus": false,
    "idempotency_key": "check-1.1-baseline",
    "layout": {
      "block": {
        "flavor": "com.superlogical.terminal.shell",
        "label": "check-1.1-baseline",
        "options": {
          "command": ["claude", "--model", "haiku", "Reply with the single word OK."],
          "cwd": "~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-1",
          "exit": { "on_completion": false }
        }
      }
    }
  }
  ```

  (`cwd` is written here with `~`; the call carried the absolute path.)

- `--model haiku` and a one-word prompt kept each run cheap; the stages pass their own
  model flags instead. No run carried a permission bypass.
- The screen was read with `rex capture -b <block> --trim`, the state with
  `rex block call -b <block> program_status`.
- No dialog was answered: answering it would make Claude Code write the person's
  `~/.claude.json`. Each waiting tab was closed with `rex block close`.

## What Claude Code already trusts here (read-only inspection)

- `~/.claude.json` marks `~/WebstormProjects` (the default `workspace.root`) as
  trusted (`hasTrustDialogAccepted: true`), and also the file-system root. The home
  directory and the system temporary directory have entries with `false`.
- Neither `~/.claude/settings.json` nor `~/.claude/settings.local.json` sets
  `enableAllProjectMcpServers` or `enabledMcpjsonServers`.

## Runs

| Run | Worktree | Trust arguments | Asked to trust the folder | Asked about the MCP server | Agent started on its prompt |
| --- | --- | --- | --- | --- | --- |
| baseline | `~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-1` | none | no | **yes** | **no**, waits on the MCP question |
| A | `~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2` | `--settings '{"enableAllProjectMcpServers":true}'` | no | no | yes, answered `OK` |
| control | `<scratchpad>/rex-trust-check-3`, outside `~/WebstormProjects` | `--settings '{"enableAllProjectMcpServers":true}'` | no | no | yes, answered `OK` |

Exact commands (the `command` array of each block):

- baseline: `["claude", "--model", "haiku", "Reply with the single word OK."]`
- A and control: `["claude", "--settings", "{\"enableAllProjectMcpServers\":true}", "--model", "haiku", "Reply with the single word OK."]`

### Baseline screen (complete capture, 18 s after the start)

```text
────────────────────────────────────────────────────────────────────────────────
  New MCP server found in this project: rex-trust-check

  MCP servers may execute code or access system resources. All tool calls
  require approval. Learn more in the MCP documentation.

    Use this MCP server
    Use this and all future MCP servers in this project
  ❯ Continue without using this MCP server

  Enter to confirm · Esc to reject
```

While Claude Code waited on that question, it reported **no status**:
`program_status` and `program_resume_records` both returned `{"records":[]}` at 8 s
and again at 18 s. The `process` call showed Claude Code in the foreground
(`"name":"2.1.337"`, `"last_exit":null`).

### Candidate A screen (end of the capture)

```text
❯ Reply with the single word OK.

∷ UserPromptSubmit hook failed
  /bin/sh: node: command not found

⏺ OK

∷ Ran 4 stop hooks
  ⎿  Stop hook failed
     /bin/sh: node: command not found

✻ Sautéed for 1s · done 16:36
```

`program_status` afterwards:

```json
{"records":[{"state":"done","app":"claude-code","effective_app":"claude-code","updated_at":"2026-12-05T16:36:05.706693+01:00","owner":{"pid":92130,"name":"2.1.337"}}]}
```

The resume record keeps the argument, and Rex trusts it (so it does not stop a
resume after a restart; see `restart.md`):

```json
{"records":[{"owner":{"pid":92130,"name":"2.1.337"},"program":"claude","cwd":"~/WebstormProjects/daily-agentic-task-force-worktrees/rex-trust-check-2","reported_at":"2026-12-05T15:36:02Z","chosen":true,"trusted":true,"rule":"claude","command":["claude","--resume","5aff3eb0-5771-458a-af27-212acf2d0fc7","--settings","{\"enableAllProjectMcpServers\":true}","--model","haiku"]}]}
```

The control run showed the same screen: the welcome banner, then the prompt, then `OK`.
Its status went `idle` (at start-up, before the prompt was submitted), then
`working`, then `done`.

## A new worktree under a trusted parent

Claude Code did not ask to trust the folder in any run, although each worktree path
was new. It treats a new worktree under an already trusted parent as trusted.

The folder question could not be reached at all on this machine. The file-system root
is trusted in `~/.claude.json`, and the control under the system temporary directory
was not asked either, although that directory has its own entry with `false`. Claude Code accepts the path when some
ancestor is trusted. So whether an argument skips the folder question for a
`workspace.root` that is not trusted was not testable without changing
`~/.claude.json`. `claude --help` (2.1.337) offers no argument for folder trust; only
`-p`/`--print` skips the dialog, and that is not an interactive session.

## Side finding: the shell's PATH in a terminal block

With `command` and the block option `interactive` left out, the shell does not read
`~/.zshrc`. On this machine `node` is put on PATH only there (nvm), so each of the
person's own Claude Code hooks that runs `node` failed (`/bin/sh: node: command not
found`) on SessionStart, UserPromptSubmit and Stop. Rex's own hook still ran: the
status and resume records arrived. With `"interactive": true` in the block options
(used in `status.md`), no hook failed. Which one the adapter uses is not decided by
design D4.

## Clean-up

Tabs closed with `rex block close <block>`, each of them its tab's only block, so
the tab closed too. The three worktrees were removed with
`git worktree remove --force <path>`; `git worktree list` shows none of them.
Claude Code itself adds an entry for each new path in `~/.claude.json`; those entries
were left as they are.

## Verdict

The argument goes in front of the stage's arguments. It suffices only on condition:
`workspace.root` or one of its ancestors must already be trusted by Claude Code, as
it is here. The folder question never appeared, so no argument for it was needed,
and none could be tested.

ARGUMENTS SUFFICE: ["--settings", "{\"enableAllProjectMcpServers\":true}"]
