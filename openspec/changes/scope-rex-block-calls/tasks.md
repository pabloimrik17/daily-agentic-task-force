# Tasks

## 1. Scope every block call

- [ ] 1.1 In `plugins/autonomous/src/sessions/rex.test.ts`, change the expected arguments of `create`, `start`, `observe`, `capture` and `remove` to carry `-s <id>` (design D2), and set the not-found fixture to the text Rex prints under `-s`: `Error: block target "<id>" not found: session scope: no open block has ID "<id>"`; `bun run test` for the plugin fails only on the scoped arguments
- [ ] 1.2 Add to `plugins/autonomous/src/sessions/rex.ts` the one helper that builds every block-scoped argument list, and route `inspect`, `blockCall`, `capture` and `remove` through it; keep `NOT_FOUND`, the error labels (design D4) and the calls that target no block unchanged; the tests of 1.1 pass
- [ ] 1.3 Add a test that every block-scoped call made by `create`, `start`, `observe`, `capture` and `remove` carries `-s` followed by the id it targets, and that `rex ls` and the `rex api call` commands carry no `-s`; it passes
- [ ] 1.4 Update the `rex-*.test.ts` files beside it wherever they assert a block-scoped argument list; `bun run test` passes, and `git diff --stat` shows no change to `plugins/autonomous/src/exec.ts`
- [ ] 1.5 `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run typecheck` and `bun run lint:fallow` pass

## 2. Manual check across Rex sessions

- [ ] 2.1 From a Rex pane of one Rex session, with `REX_BLOCK` set, drive `rexManager` against a scratch directory placed in another Rex session: `create`, `start`, `observe` (`open`), `capture`, `remove` (the tab closes), then `observe` (`gone`) and `remove` again (counted as removed); record the commands, the Rex version and the results in `evidence/cross-session.md`, with no "block target not found" before the removal
- [ ] 2.2 Summarise 2.1 in the pull request's description, and note there that the `env -u REX_BLOCK -u REX_SESSION` workaround is no longer needed
