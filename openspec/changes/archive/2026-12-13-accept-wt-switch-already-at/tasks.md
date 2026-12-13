# Tasks

## 1. Accept `already_at`

- [x] 1.1 In `plugins/autonomous/src/workspace/worktrunk.ts`, make `parseSwitch` accept the action `already_at` with `created: false` (design D1), keep every other action an error (D2), and update its comment to list the three actions and why `already_at` happens. Verify with a new `worktrunk.test.ts` case: `{"action":"already_at","branch":…,"path":<existing dir>}` gives `{ ok: true, value: { path, created: false } }` and calls `wt` without `--create`; the existing `created`, `existing`, missing-path and unknown-action (`moved`) cases pass unchanged.
- [x] 1.2 In `plugins/autonomous/README.md`, add to the `WorkspaceManager` paragraph that the worktree is reused whatever directory the run starts from, the task's own worktree included (assumption A2). Verify with `bun run lint:markdownlint` and `bunx oxfmt --check --no-error-on-unmatched-pattern plugins/autonomous/README.md`.

## 2. Integration

- [x] 2.1 Run the repository checks and verify each passes: `bun run lint:oxfmt`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run typecheck`, `bun run test`, and `openspec validate accept-wt-switch-already-at --strict`.

## Workflow follow-up

- Archive the change once the pull request's reviews are settled, and check that the archived `stage-sessions` spec holds "Workspace preparation from any directory" next to "Workspace preparation".
