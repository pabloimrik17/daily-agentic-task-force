# Design

## Context

See proposal.md for the motivation. What shapes the approach:

- `plugins/autonomous/src/sessions/rex.ts` makes four kinds of block-scoped calls, each building its own argument list: `inspect` (`block inspect <id>`, used by `create` and `start`), `blockCall` (`block call -b <id> <method>`, used by `observe` and the wait in `start`), `capture` (`capture -b <id> --trim`) and `remove` (`block close <id>`). `argv` adds the global flags (`--autostart=false --color never`) in front of every call.
- `NOT_FOUND` (`/block target "[^"]*" not found/`) decides `gone` in `observe` and success in `remove`. `plugins/autonomous/src/attempts/reconcile.ts` (`decide`, `removeUnlessGone`) trusts both, which is why a false "not found" is silent.
- `rexSessions` builds the manager with `execCommand("rex")`, which passes the runner's environment through unchanged.
- Facts from the grill (rex 1.0.1, API revision 31), recorded in the task's stage summary:
    - With `REX_BLOCK` or `REX_SESSION` set, `block inspect`, `block call -b` and `capture -b` fail with `block target "<id>" not found` on a live block in another Rex session. `REX_SESSION` alone is enough.
    - `-s <block-id>` makes `block inspect`, `block call` and `capture` reach a block in every open session with `REX_BLOCK` set. `block close` accepts `-s`; it was only tried on a closed id.
    - On a closed id, every call with `-s` exits 3 with `Error: block target "<id>" not found: session scope: no open block has ID "<id>"`.
    - `rex ls` and `rex api call target.resolve` are not affected by the environment.

## Goals / Non-Goals

**Goals:**

- Every block-scoped call reaches its block in any Rex session, whatever `REX_BLOCK` and `REX_SESSION` hold.
- A block-scoped call added later cannot be written without the scope.
- No change to how a closed block is told apart from other failures.

**Non-Goals:**

- Changing the environment of `rex` calls or `plugins/autonomous/src/exec.ts`.
- The reconcile stall of a `created` attempt whose start keeps failing (agentic-task-m3lm).
- Cleaning up attempts or tabs the bug left behind.
- The Agent of Empires adapter.

## Decisions

### D1. Scope each block call with `-s <block-id>` (human)

Each block-scoped call passes `-s` with the id of the block it targets. Rex documents that a full block id is accepted wherever a session goes and resolves it to the session that holds the block, so the scope follows the block, including a tab the person moved to another session.

Alternative: remove `REX_BLOCK` and `REX_SESSION` from the environment of every `rex` call. Rejected: it relies on resolution across sessions that is observed but not documented, and it needs an environment option in the exec helper that every CLI adapter shares.

### D2. One helper builds every block-scoped argument list (human)

A single function in `rex.ts` takes the subcommand words, the block id and the rest of the arguments, and returns the full argument list: the global flags, the subcommand words, `-s <id>`, then the rest. `inspect`, `blockCall`, `capture` and `remove` all build their arguments through it and through nothing else. The resulting calls:

| Operation | Arguments after the global flags |
| --- | --- |
| `inspect` | `block inspect -s <id> <id>` |
| `blockCall` | `block call -s <id> -b <id> <method>` |
| `capture` | `capture -s <id> -b <id> --trim` |
| `remove` | `block close -s <id> <id>` |

The block stays named by `-b` or the positional id as today; `-s` only sets the scope. `-s, --session SESSION` is an option of each of the four subcommands in rex 1.0.1 (their `--help`), not a global flag, so it goes after the subcommand words. The grill verified `block inspect`, `block call` and `capture` with `-s` against live blocks in other sessions, and `block close -s` only on a closed id; the manual check closes a live tab.

Alternative: add `-s` at each call site. Rejected: the next block call could forget it, and the failure only shows from a pane of another session.

### D3. Keep `NOT_FOUND` as it is

The pattern matches the text Rex prints under `-s` for a closed block, so `observe` still reads `gone` and `remove` still counts a closed block as removed. The tests of both use that exact text as their fixture.

### D4. Error labels keep naming the command and the block (agent, assumption)

The label each error starts with (`rex block inspect <id>`, `rex block call -b <id> <method>`, `rex capture -b <id> --trim`, `rex block close <id>`) stays as it is and does not repeat the `-s` scope. The definition is silent on the labels; they already name the command and the block, which is what a reader needs, and leaving them keeps the error texts the reports and tests already show.

## Assumptions

Made without a human, as the task is AFK:

- **Error labels unchanged (D4).** The definition does not say whether the label should show `-s`.
- **`block close -s` on a live block.** Assumed to close it, as `-s` resolves the other three calls; not tried in the grill because closing a live block is destructive. Confirmed by the manual check (task 2.1, `evidence/cross-session.md`): it closed a live tab in another session.
- **Spec delta.** The behaviour is written into the existing requirement "A managed session in Rex" of `stage-sessions` as one sentence and four scenarios, not as a new requirement, because it is a property of every Rex managed session.
- **Manual check evidence.** Recorded in `evidence/cross-session.md` of this change and summarised in the pull request.
- **Manual check setup (implementation).** The check drove `rexManager` with a fake agent binary (a script that renames its process and sleeps), not a real Claude Code session, and used the existing Rex session "Monolab" as the other session. Reusing an attempt label returns the already closed block through Rex's idempotency key; that is expected, and the final run used a fresh label.
- **Commit types (implementation).** The evidence and pull-request-summary commits are `docs(autonomous)`, so only the `fix(autonomous)` commit drives the patch release.

## Risks / Trade-offs

- [`-s` with a block id behaves differently in a later Rex release] → the manual check pins the verified version (1.0.1, API revision 31) in the evidence, and the argument tests make any change of form deliberate.
- [`block close -s` on a live block was not tried in the grill] → the manual check closes a live tab in another session.
- [Tests use a fake exec and cannot see Rex's scoping] → they assert the exact arguments; the manual check covers the real behaviour.

## Migration Plan

None for data. After the patch release, a loop started from a Rex pane no longer needs `env -u REX_BLOCK -u REX_SESSION`; the README mentions no such workaround, so nothing there changes. Rollback is reverting the commit.
