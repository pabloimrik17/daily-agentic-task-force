# Cross-session check of the scoped Rex block calls

Date: 2026-12-08. Rex 1.0.1, API revision 31.

## Setting

- The check ran in a pane of the Rex session "Daily agentic task force" (launching session).
- The target was the existing Rex session "Monolab", a different session.
- `REX_BLOCK` was set in the environment and was not changed.
- `rexManager` was built with `execCommand("rex")`, an agent whose tool is `claude` and
  whose binary is a fake agent (prints a ready line, then sleeps), and the real clock.
  The workspace was a scratch directory; the driver was a scratch driver script run with bun.

## Steps and results

Attempt label `scope-check:manual:2`, title "scope check", block id shortened to `block:01a25526-8126`.

| Step                    | Result                                                      |
| ----------------------- | ----------------------------------------------------------- |
| `placement("monolab")`  | ok, `Monolab`                                               |
| `create(spec)`          | ok, block in group `Monolab`                                |
| `start(id)`             | ok                                                          |
| `observe(id)`           | ok, state `open`, busy                                      |
| `capture(id, 20)`       | ok, `scope-check agent ready`                               |
| `remove(id)`            | ok, the tab closed                                          |
| `observe(id)`           | ok, state `gone`                                            |
| `remove(id)` again      | ok (counted as removed)                                     |
| `target.resolve` after  | `not_found` for the attempt label; `rex ls` shows no change |

## Baseline with the raw CLI, block still open

- `rex --autostart=false block inspect <id>` (no `-s`): exit 3,
  `Error: block target "<id>" not found`.
- `rex --autostart=false block inspect -s <id> <id>`: exit 0, printed the block, its session
  (the target session), its label and flavor.

## Notes on the runs

- A first run used the label `scope-check:manual:1` and a fake agent that was a bare bash script.
  Every step succeeded, but `observe` read `exited` because the foreground process was `bash`,
  not named after the binary. That was the fake agent, not the scoping; the fake agent then
  replaced itself with `exec -a fake-agent sleep 600`.
- A second run reused label `:1`; `idempotency_key` returned the already closed block, so
  `create` failed on `block inspect -s` with
  `block target "<id>" not found: session scope: no open block has ID "<id>"`. This is the
  creation key working as designed. The final run used label `:2`.

## Conclusion

No "block target not found" before the removal; `block close -s` closed a live tab in another
session while `REX_BLOCK` was set.
