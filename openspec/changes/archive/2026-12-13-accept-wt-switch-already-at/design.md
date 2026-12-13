# Design

## Context

See proposal.md, "Why". The current state that shapes the approach:

- `worktrunkManager.prepare` (`plugins/autonomous/src/workspace/worktrunk.ts`) probes the branch with `git rev-parse`, runs `wt -C <repository> switch [--create] <branch> --no-cd --format=json`, and parses its one JSON object with `parseSwitch`, which returns `{ path, created }` for `created` and `existing` and an error `wt switch: unexpected action …` for anything else. `prepare` then checks that the path is a directory.
- The `wt` process inherits the runner's working directory; `-C` only selects the repository. With wt 0.77.0, from inside the branch's worktree it prints `"action":"already_at"` with the same `path` as `existing` (reproduced on 2026-12-03, task description).
- `--create` is passed only when the branch does not exist, and a branch that does not exist has no worktree to be at, so `already_at` arrives only on the reuse path.

## Goals / Non-Goals

**Goals:**

- A loop or task loop launches the same way from any working directory.
- `parseSwitch` stays strict: only known actions pass.

**Non-Goals:**

- Changing the working directory `wt` runs in.
- Handling other `wt` actions this version has not seen.

## Decisions

### D1. Read `already_at` as `existing`

`parseSwitch` accepts `already_at` beside `created` and `existing`, and maps it to `created: false`. The path check that follows is unchanged, so a reported path that does not exist still fails.

Alternative: give the `wt` `Exec` the repository as its working directory (`execCommand` takes a `cwd` option), so it answers `existing` from any loop. It still answers `already_at` when the repository's main checkout is the one holding the branch, it depends on how worktrunk compares directories today, and it leaves the parser rejecting an answer `wt` gives on a successful switch. The definition asks for the parse fix.

### D2. Keep unknown actions an error

The accepted actions stay an explicit list. Accepting anything with a path would let a future `wt` action that means something else (for example a failed or partial switch) launch a session in a wrong place.

## Assumptions

Recorded because this proposal was prepared without a person (AFK).

- **A1.** The rule is a new ADDED requirement of `stage-sessions` ("Workspace preparation from any directory") instead of new text in "Workspace preparation", whose description would then pass the 500-character limit that `openspec validate --strict` enforces on main specs.
- **A2.** The README's `WorkspaceManager` paragraph gets one sentence saying the worktree is reused from any directory, though the definition names only code and a test, so the README does not keep implying that the loop must start elsewhere.
- **A3.** `already_at` carries the same `path` as `existing`, as the task's reproduction shows; no other field of the output is read.

## Risks / Trade-offs

- [A later `wt` renames or adds actions] → Unchanged by design (D2): the launch fails naming the action, as today, and the README names the verified `wt` version.

## Migration Plan

None. Rolling back is reverting the release; a run started inside the task's worktree then fails again, as in 3.4.1.
