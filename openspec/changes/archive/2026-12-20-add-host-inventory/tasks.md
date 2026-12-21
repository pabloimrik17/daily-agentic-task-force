# Tasks

## 1. Before any code

- [x] 1.1 Rebase on `main`. If pull request #207 has merged, check that this change's wording matches its glossary terms (Host, Host inventory, Dispatch) and ADR 0018; copy every MODIFIED block of this change again from the main specs as they then stand. Verify with `openspec validate add-host-inventory --strict`, and `bun run test`, `bun run typecheck` and `bun run lint:fallow` passing before any code change.

- [x] 1.2 Repeat the design's Rex spike against one real host, with the person: `rex -S <label>` creating the windowless session and a detached block, the command's output and exit code written to files and copied back with `rex -S <label> cp`, the files removed, and the Rex app on that host checked for any visible block or session. Record the result in design.md D1 (no host label or machine detail) and adjust D1 if a step does not hold.

## 2. Configuration

- [x] 2.1 Add the `hosts` block to `config.ts` (a top-level array, only `label`, non-empty, unique ignoring case, a user list replacing the default whole) and `"hosts": []` to `config.defaults.json` (design D8). Verify with `config.test.ts`: one test per scenario of the label-contract requirements "Hosts setting", "Invalid hosts setting" and the MODIFIED "Optional configuration blocks with shipped defaults" (`Hosts block omitted`), and `config-readme-order.test.ts` passing once 6.1 is done.

## 3. The host contract

- [x] 3.1 Add `hosts/contract.ts` (the `HostContract` interface: `run`, `copyTo`, `copyFrom`, each with a limit) and `hosts/rex.ts`, its Rex implementation: a temporary windowless session created for each call, a detached shell block whose output and exit code go to files, `rex wait --for` only to block, `rex cp` back, removal of the files with a second detached block, and removal of the session with `rex kill`, Rex connection failures reported as unreachable (design D1). Verify with `rex.test.ts` on a fake exec that records every `rex` argv: one test per scenario of the host-contract requirements, including that no argv places a block in a window (`rex run`, `split`, `window new`, `session.move_block` never appear), that the session is killed after a time limit and after a failure, that `-s <session>` is passed to `wait`, and that a block gone before `wait` still returns the exit code from its file.

## 4. The host status mode

- [x] 4.1 Add `--host-status` to `args.ts` and `run.ts`: one JSON object `autonomous.host-status.v1` with version, login, scope and quota, built from `readLogin`, `readMachineScope` and the quota gate's selection and decision; no run lock, no tracker, no state write; exit 0 once printed (design D2). Verify with a `host-status.test.ts` on fakes: one test per scenario of "The host status mode" and "The host status mode changes nothing", and a strict parser of the answer, shared with the inventory, that rejects any other schema.

## 5. The inventory

- [x] 5.1 Add the target version rule (design D3) as a pure function of the update check and the running version. Verify with one test per scenario of "The target version", plus `skipped`, `failed` and `off` checks whose `installed` is null.
- [x] 5.2 Make the plugin install of `update/install.ts` run on a host: an `Exec` bound to the host contract and the marketplace manifest read through a port that `copyFrom` serves (design D4). Verify that `update/install.test.ts` and `check.test.ts` pass unchanged, and with one test per scenario of "Bringing a host to the target version" and "The inventory prepares no host" on a fake host contract.
- [x] 5.3 Add `hosts/inventory.ts`: one probe per host run in parallel, each with a 5-minute deadline and per-call limits, the checks in the spec's order giving one reason each, hosts out for an unknown status schema kept out for the process, no install from a loop that does not run from an installed copy, and `AUTONOMOUS_HOST_RUNNER` replacing the install step and the status runner (design D4, D5, D6). Verify with `inventory.test.ts` on a fake host contract with controlled delays and a fake clock: three hosts of 2, 3 and 40 seconds end at 40 ("Hosts are probed in parallel"), a hanging host ends at the deadline, and one test per scenario of "Listed hosts", "The reasons a host is left out", "A host in the inventory", "How long a host stays out", "A loop that does not run from an installed copy" and "Host runner from a checkout, for tests".

## 6. The loop

- [x] 6.1 Make the inventory in `loop/loop.ts` after the start line and before the first iteration, and after each update check between iterations, only when `hosts` is not empty; keep it in the loop's memory; abort it on a stop and record nothing then (design D7). Verify with loop tests on fakes: one test per scenario of "When the inventory is made", "The inventory lives in the loop's memory", "A stop during the inventory" and the MODIFIED "Update check between iterations" and "Start line", and a test that with `"hosts": []` the loop runs no host contract call and its notices are unchanged.
- [x] 6.2 Render the inventory lines in `loop/notices.ts` with the `⌂` symbol, at the start in their own record and after an update check in the iteration's record, to the notices, standard output and log. Verify with `notices.test.ts`: one test per scenario of "Inventory lines", "When the inventory lines are recorded" and the MODIFIED "Notice symbols", and no escape character in any line.

## 7. Documentation and QA

- [x] 7.1 Update the README: the `hosts` block, what a listed host needs (Rex reachable, the plugin from the same marketplace, `bun`, `chezmoi`, OpenUsage, a Claude login), the inventory and when it runs, the target version, `AUTONOMOUS_HOST_RUNNER` for testing a branch, the reasons and how long a host stays out, the inventory lines, and `--host-status`; and `config.example.json` with one host. Verify with `bun run lint:markdownlint`, `bun run lint:oxfmt`, `config-readme-order.test.ts` and a read against the specs.
- [x] 7.2 QA with the one other machine reachable through Rex, with the person, who checks out this branch on it: list it under both of its Rex labels, to see two probes run at once (two distinct hosts in parallel are covered by the tests), start the loop from this branch's checkout with `AUTONOMOUS_HOST_RUNNER` set to that path, and check the start inventory's lines; take the host offline and check `unreachable`; remove the checkout from the host and check `version unreadable`; with the variable unset, check that a host on the released plugin is left out with `version unreadable` and that a loop from a checkout installs nothing; check in the Rex app on the host that no window gained a block and that no `⌂ autonomous` session is left in its session list after a call. Record the evidence under `openspec/changes/add-host-inventory/evidence/` with placeholder host labels and no machine detail.

## 8. Integration

- [x] 8.1 Run the full toolchain (`bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:oxfmt`, `bun run lint:markdownlint`, `bun run lint:marketplace`) and `openspec validate add-host-inventory --strict`. Verify that all pass.

## Workflow follow-up

- DOT-271 reads the inventory to dispatch sessions; DOT-272 adds the Beads sync.
- Archive the change with `openspec archive add-host-inventory`.
