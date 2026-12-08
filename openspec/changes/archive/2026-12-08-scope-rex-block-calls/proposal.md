# Proposal

## Why

The Rex adapter targets a terminal by its block id alone. Every Rex pane sets `REX_BLOCK` (and may set `REX_SESSION`), and with either in the environment Rex looks for the block only in the caller's own Rex session. A loop started from a Rex pane therefore cannot reach a terminal in any other Rex session, yet the adapter places each attempt in the Rex session named after its repository, which is usually another one. Rex then answers `block target "<id>" not found`, the same text it gives for a closed block. Seen on 2026-12-08 with autonomous 3.1.0 and rex 1.0.1 (API revision 31), tracked as beads:agentic-task-j2fm:

- **Launch fails.** `create` opens the tab, and the `block inspect` that confirms it fails at once. The attempt stays `created`, every later reconcile's `start` fails the same way, and the loop launches nothing.
- **A live agent reads as gone.** `observe` maps "not found" to `gone`, so reconcile retains an attempt whose agent is still working, or finalises it and leaves its tab open.
- **A tab is reported closed but stays open.** `remove` counts "not found" as success, so finalise and discard leave the tab behind.

## What Changes

- Every block-scoped `rex` call the adapter makes (`block inspect`, `block call`, `capture`, `block close`) passes the block's own id as its session scope, `-s <block-id>`. Rex documents that a full block id is accepted wherever a session goes, so the call reaches the block in whichever Rex session holds it.
- One helper builds the arguments of every block-scoped call, so a block call added later cannot leave the scope out.
- The not-found check is unchanged: under `-s`, a closed block still reports `block target "<id>" not found` (followed by `: session scope: no open block has ID …`), which the existing pattern matches.
- Calls that target no block (`rex ls`, and `rex api call` for `session.create`, `session.new_window` and `target.resolve`) are unchanged, and so is the environment the adapter gives `rex`.
- Once released, starting the loop with `env -u REX_BLOCK -u REX_SESSION` is no longer needed.

Not in this change: removing `REX_BLOCK` or `REX_SESSION` from the environment of `rex` calls; the reconcile stall when a `created` attempt's start keeps failing (agentic-task-m3lm); cleaning up attempts the bug already left behind; the Agent of Empires adapter.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `stage-sessions`: the requirement "A managed session in Rex" states that the runner reaches the session's terminal whichever Rex session holds it and whichever Rex pane the runner was started from, with scenarios for launch, observation and removal across Rex sessions.

## Impact

- Code: `plugins/autonomous/src/sessions/rex.ts` and its tests (`rex.test.ts`, and the `rex-*.test.ts` files beside it where they assert block-scoped arguments). `plugins/autonomous/src/exec.ts` is not modified.
- Dependencies: none. Verified against rex 1.0.1 (API revision 31).
- Release: `fix(autonomous)`, a patch version.
- Users: a loop started from a Rex pane launches, follows and removes attempts in the project's Rex session without the `env -u` workaround.
