# Tasks

## 1. Baseline

- [x] 1.1 Verify the starting point: `bun run test` and `bun run typecheck` pass in `plugins/autonomous` before any code change.

## 2. Trust the workspace on `aoe add`

- [x] 2.1 Add `--trust-hooks` to `createArgs` in `plugins/autonomous/src/sessions/aoe.ts`, after `--tool` and `--cmd-override`, before `--extra-args` (design D1). Update the argument vectors in `src/sessions/aoe.test.ts` (including the profile case) and keep the assertions that `--yolo` and `--launch` are absent. Verify with `bunx vitest run plugins/autonomous/src/sessions/aoe.test.ts`.
- [x] 2.2 README: where `plugins/autonomous/README.md` describes how a session is created, say that `aoe add` trusts the workspace's hooks and project MCP servers, and that the session still runs without the permission bypass. Verify with `bun run lint:markdownlint`.

## 3. End of input on stdin

- [x] 3.1 In `execCommand` (`plugins/autonomous/src/exec.ts`), end the child's stdin whenever the call sends no input, for every CLI (design D2). Add a test to `src/exec.test.ts`: `sh -c 'read line; echo "read exited $?"'` with no input and a 5 s timeout returns `{ ok: true }` with `read exited 1`, not a timeout. Keep the existing stdin tests green. Verify with `bunx vitest run plugins/autonomous/src/exec.test.ts`.
- [x] 3.2 Confirm aoe's behaviour by hand, in a scratch git repository with a `.mcp.json` that aoe has never trusted, using a throwaway aoe profile: `aoe add` with stdin closed and no `--trust-hooks` returns within seconds and exits 0, with the session created untrusted and aoe's `Skipped` message; with `--trust-hooks` it exits 0, prints the ID line and trusts the repository. Remove the scratch sessions and the profile afterwards, and record the result in the stage summary.

## 4. Checks

- [x] 4.1 `bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:oxfmt`, `bun run lint:knip`, `bun run lint:fallow` and `bun run lint:marketplace` pass, and `openspec validate trust-repos-on-aoe-add --strict` passes.
