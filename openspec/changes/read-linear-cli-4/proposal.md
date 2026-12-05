## Why

`linear-cli` 3.0 is a rewrite, and brew now installs 4.0.0. It breaks every Linear read of the autonomous plugin: each `--json` list is a plain array instead of `{nodes, pageInfo}`, the nested lists (`labels`, `children`, `inverseRelations`) are arrays too, and `--limit 0` is rejected in favour of `--limit all`. With 4.0.0 installed, `label-triage`, `select`, the task context and the comment reads all fail on the shape. Task: agentic-task-u1j6. It blocks the brew cycle that upgrades `linear` on both hosts (agentic-task-3x6d.7).

## What Changes

- **BREAKING: the plugin reads `linear-cli` 4.0.0 output only.** No `--limit` spelling works on both versions (2.6.0 rejects `all`, 4.0.0 rejects `0`), and the plugin has one user, so 2.6.0 is dropped with no transition. A host must have `linear` 4.0.0 or later before it takes this plugin release.
- **Lists are arrays.** The readers of `linear issue query`, `linear label list` and `linear issue comment list` read an array at the root. The readers of `labels`, `children` and `inverseRelations` read arrays.
- **`linear issue query` passes `--limit all`.**
- **The children limit goes.** `linear issue view` 4.0.0 reads every page of children, so 250 children or more are a complete read.
- **The one-page guard on comments goes.** `linear issue comment list` 4.0.0 reads every page and prints no `pageInfo`.
- **The blocker limit stays.** `linear issue query` 4.0.0 still asks for one page of 100 inverse relations per issue, so 100 of them is still an incomplete read.
- Unchanged: the `linear api` calls, `issue update`, `issue comment add` and `label create`. `issue view --json` 4.0.0 still prints `state` without `type`, so the `linear api` query for the state type stays.
- Committed as `fix(autonomous)!`: a major release of the autonomous plugin.

**Non-goals:**

- Reading both 2.6.0 and 4.0.0.
- The 4.0 exit codes and the batched `issue view` (agentic-task-ezz1).
- The plugin declaring or checking its own `linear` version (agentic-task-pqz8).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `work-selection`: "Linear reads that reach the limit" keeps the limit of 100 blocker relations, names `linear-cli` v4.0.0 and drops the limit of 250 children.

## Impact

- `plugins/autonomous/src/label-triage/trackers/linear.ts`: `parseTasks`, `parseComments`, `parseLabels`, `labelNames`, `readAuthoredComments`, the `issue query` argv.
- `plugins/autonomous/src/select/readers/linear.ts`: `parseListing`, the blockers and children readers, the `issue query` argv.
- `plugins/autonomous/src/context/linear.ts`: comments only.
- Fixtures and tests of the three, and the Linear listing in `plugins/autonomous/src/merge/wait.test.ts`.
- `plugins/autonomous/README.md`: the requirement on `linear`, the `select` step, persist mode, the label bootstrap.
- `openspec/specs/work-selection/spec.md`, on archive.
- Hosts: `linear` 4.0.0 or later, installed before the plugin is updated; the loop stopped in between.
