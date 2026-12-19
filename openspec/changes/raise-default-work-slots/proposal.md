# Proposal

Task: linear:DOT-266

## Why

The loop's limit of work slots (`runner.parallel`) ships as 2, so a loop with no override moves at most two tasks at a time through the stages between grill-me and ready-to-merge. That is slower than the machine and the quota can handle, and today the only way to get more is a per-user override in the configuration file or with `--parallel`.

## What Changes

- The shipped default of `runner.parallel` rises from 2 to 3. A configuration with no `runner.parallel` resolves the work slot limit to 3, with source `default`, in `capacity`'s report.
- `--parallel <n>` and a `runner.parallel` set in the file still replace the default, as before.
- Everything that states the default says 3: `plugins/autonomous/config.defaults.json`, `plugins/autonomous/config.example.json`, the plugin README (the `runner.parallel` row of the defaults table and the example configuration block), the "Shipped defaults" scenario of `slot-limits`, the "Runner settings" requirement of `label-contract`, and the tests that assert the shipped default.
- The grill slot limit (1) and the merge slot limit (2) do not change. Spec scenarios, README examples and test fixtures that use 2 work slots as an example value stay as they are.

No breaking change: no flag, configuration key or exit code changes, and a `runner.parallel` someone already set keeps working. Going back is one line: `"runner": {"parallel": 2}` in the file, or `--parallel 2`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `slot-limits`: the "Shipped defaults" scenario of the "Slot limits" requirement says 3 work slots.
- `label-contract`: the "Runner settings" requirement and its "Shipped defaults" scenario say the shipped work slot limit is 3.

## Impact

- Configuration: `plugins/autonomous/config.defaults.json`, `plugins/autonomous/config.example.json`.
- Tests: `plugins/autonomous/src/runner-settings.test.ts` (the shipped-default case and the file-equal-to-default case) and `plugins/autonomous/src/config.test.ts` (the defaults-file and default-fill assertions).
- Docs: `plugins/autonomous/README.md`.
- No code path changes: the resolution order (flag, file, default) in `src/runner-settings.ts` and the validation in `src/config.ts` read the default from `config.defaults.json`.
- The quota gate does not read the slot limits and does not change. With 3 work slots quota runs out sooner and the session limit comes sooner; the gate still stops new launches at that limit.
- Machine load: the shipped total of slots rises from 5 to 6 (1 grill, 3 work, 2 merge). Load-aware launching is DOT-248's, and this change does not wait for it.
- Release: a `feat(autonomous)` minor release through release-please.
