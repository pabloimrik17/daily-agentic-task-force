# Proposal

Task: linear:DOT-200

## Why

Preparing the workspace runs `wt -C <repository> switch <branch> --no-cd --format=json` and accepts only the actions `created` and `existing`. Worktrunk picks between `existing` and `already_at` from the process's working directory, not from `-C`, so a loop or task loop started from inside the worktree that already holds the task's branch gets `already_at` and every iteration ends `not evaluable: launch: wt switch: unexpected action "already_at"`. Reproduced on 2026-12-03 with wt 0.77.0 and autonomous 2.10.0; until this is fixed, a task loop has to be started from outside its task's worktree.

## What Changes

- Workspace preparation reads worktrunk's `already_at` answer as a reused worktree, exactly like `existing`: the reported path is the workspace, nothing was created, and the path must still exist.
- `created` and `existing` behave as before. Any other action, and output with no action, still fails the launch naming `wt switch`.
- A unit test covers the `already_at` output.
- The plugin README says the worktree is reused whatever directory the run starts from, the task's own worktree included.

No breaking change: no flag, configuration key, exit code, record field or file format changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `stage-sessions`: workspace preparation reuses the branch's worktree whatever directory the run is started from, and still rejects a workspace-tool answer it does not recognise.

## Impact

- Code: `plugins/autonomous/src/workspace/worktrunk.ts` (`parseSwitch` and its comment), with a test in `worktrunk.test.ts`. No caller of the workspace manager changes.
- Docs: `plugins/autonomous/README.md`, the `WorkspaceManager` paragraph.
- Out of scope: running `wt` from a different working directory, any other `wt` command (`wt remove` on release), and the version of `wt` the README names as verified.
