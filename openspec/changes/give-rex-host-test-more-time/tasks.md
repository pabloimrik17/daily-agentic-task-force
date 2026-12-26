# Tasks

## 1. Longer limits

- [x] 1.1 Give the rex test "finds `claude` in ~/.local/bin and `bun` in ~/.bun/bin first, with a bare PATH" `{ timeout: 30_000 }`, with a comment that says why. Verify: with a temporary `sleep 6` in the fake scripts the test passes, without the option it fails on the timeout, and the sleep is removed afterwards
- [x] 1.2 Give the beads sync test "asks the configured database, not one an inherited BEADS_DIR names" the same limit. Verify: `bunx vitest run plugins/autonomous/src/label-triage/trackers/beads-sync.test.ts` passes
- [x] 1.3 Give the `describe` block of `scripts/oxfmt-config.test.ts` the same limit. Verify: `bunx vitest run scripts/oxfmt-config.test.ts` passes

- [x] 1.4 Search the test files again for scripts they write and execute (shebang lines, executable modes), and give any new one the same limit. Verify: each match has the limit or a stated reason not to need it

## 2. Checks

- [x] 2.1 Run `bun run test`, `bun run typecheck`, `bun run lint:eslint` and `bun run lint:oxfmt`. Verify: all pass
- [x] 2.2 Check the diff against the base branch. Verify: no Vitest configuration and nothing under `.husky/` changed
