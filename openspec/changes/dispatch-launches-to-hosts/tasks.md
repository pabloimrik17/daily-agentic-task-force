# Tasks

## 1. Before any code

- [x] 1.1 Merge `main` once #218 has merged. Depending on what else has (#207, #222), match the glossary and ADR 0018, copy every MODIFIED block again from the main specs, and reconcile "Scopes with hosts listed" with #218's requirements and the step order with #222's (design Risks). Verify with `openspec validate dispatch-launches-to-hosts --strict`, and `bun run test`, `bun run typecheck` and `bun run lint:fallow` passing before any code change.
- [x] 1.2 Spike on one real host, with the person, through the host contract: `wt`, `gh`, `git`, `rex`, `openspec`, `claude` and the enabled trackers' tools resolve and are logged in; a session that `rexSessions` creates there lands in a visible window of the project's group and survives the end of the temporary session; a command killed at its time limit leaves no live process; the `sh` line of design D4 finds the runner. Verify by recording each result in design.md, with no host label or machine detail, and adjusting D3, D4 and D8 where one does not hold.

## 2. The exchange

- [x] 2.1 Add `hosts/request.ts`: the two schemas, the five operations and strict parsers, with an unread schema told apart from a malformed one (design D3). Verify with round-trip tests per operation and one test per scenario of "A schema the other side does not read".
- [ ] 2.2 Add `--host-request` to `args.ts` and `run.ts`, taking the JSON or a path to it, with the run lock for `status`, `launch` and `discard`. Verify with one test per scenario of "The host request mode" and "The host's run lock".
- [ ] 2.3 Add the loop's side, `hosts/ask.ts`: one contract call per request with its limit, the runner path from the inventory or found on the host (design D4), and `copyTo` for a large request. Verify on a fake host contract with one test per scenario of "Time limits of host requests", and tests of the path lookup and the large request.
- [ ] 2.4 Give the contract's command block the interactive environment, and keep an answer whose cleanup block is already closed (Deviations). Verify in `hosts/rex.test.ts`.

## 3. The host's side

- [x] 3.1 Keep the launch identifier and the loop machine's name in `dispatch.json` beside the record, written before it, and leave dispatched attempts out of the host's slots (design D5). Verify with one test per scenario of "A launch request is carried out once" and the dispatched scenarios of "What occupies a slot", and a test that the record parser of the released version reads the record.
- [ ] 3.2 Carry out `launch`: the existing launch step for a given unit that is neither named nor bound by slots, its result mapped to `launched`, `waits`, `busy` or `failed`, the scope checked again, and `⌂` in the title (design D8, D11). Verify with one test per scenario of "Launch on another host", "What a host answers to a launch" and the new scenario of "Session title and group", and "Scope changed on the host".
- [ ] 3.3 Carry out `status`: reconcile the named launches with `--apply`, read scope, quota and repositories, and judge the host's waiting tasks with the checks of `select` (design D1, D2). Verify with one test per scenario of "The status answer" and "The status call reconciles on the host", and one that a held run lock answers `unknown` for an identifier with no attempt.
- [ ] 3.4 Carry out `discard`, `transition` (with its answer) and `compare` with the existing modules. Verify with a test per operation that the host's report comes back whole and that a `compare` calls `claude` once with the given model and effort.

## 4. Pointers and following

- [ ] 4.1 Add `dispatch/pointers.ts`: atomic writes, a strict reader, the task's host, and the open pointers (design D5). Verify with one test per scenario of "The loop's pointer to a dispatched attempt" and "The task's host", and an unreadable pointer making `reconcile` `not-evaluable`.
- [ ] 4.2 Start the `status` calls with the iteration and merge their answers in `reconcile` and `capacity`, by host and attempt id (design D1, D6). Verify with a fake clock that calls of 4 and 40 seconds end at 40, and with one test per scenario of "One status call per host in an iteration", "Which runs call hosts", "Dispatched attempts in reconcile", "A host that does not answer keeps its attempts", "A launch whose answer is lost" and the modified "Capacity report" and "Which attempts reconcile takes".
- [ ] 4.3 Pass the hosts' answers through `quota-gate`. Verify with one test per scenario of "The quota of the hosts in an iteration", and `quota-gate`'s existing tests unchanged.

## 5. Dispatch

- [ ] 5.1 Add `dispatch/eligible.ts` as one pure function (design D7, D10, D12). Verify with a table test of scope, inventory, quota, the task's host, repository and Beads, covering every scenario of "Hosts that can take a task".
- [ ] 5.2 Use it in `select`: the exclusions `its host is out` and `no host`, the accepted scopes and their order, the repository exclusion, the host's answers in place of the local checks, and no local prerequisites for a task that leaves this machine. Verify with one test per scenario of the two exclusions, "Scopes with hosts listed", "Checks of a task on its host", "Dispatched attempts exclude their task", "Runs that do not dispatch" and the new scenarios of the modified `work-selection` requirements.
- [ ] 5.3 Add the `dispatch` step, only with hosts listed, with its report and JSON, and the remote launch in `launch` (design D5). Verify with one test per scenario of "The dispatch order", "The dispatch step", "An iteration", "Ordered steps stop at the first non-advance", "The launch step" and "Launch on another host", and a crash test that stops after each action of D5 and shows one session at most.
- [ ] 5.4 Keep the hosts' failures in the loop's memory (design D8). Verify with one test per scenario of "A launch that waits on a host", "A launch that fails puts the host out" and the modified "How long a host stays out" and "Listed hosts".
- [ ] 5.5 Run the comparison on a host without local quota (design D9). Verify with one test per scenario of "Comparison without local quota".
- [ ] 5.6 Name the host in the summary, step and detail lines, and tell once that a host stopped or began to answer. Verify in `notices.test.ts` with one test per new scenario of the modified "Step lines in the notices", "Facts on the step lines", "Iteration summary line" and "Detail lines", and a run of the loop's existing notice tests unchanged with no hosts listed.

## 6. From the loop's machine

- [ ] 6.1 Send `--discard` to the attempt's host. Verify with one test per scenario of "Discarding a dispatched attempt" and the new scenarios of "Discard mode" and "Discard by task id".
- [ ] 6.2 Send `--transition` and the answer to its question to the task's host, and name the host in the error of the modes that take an attempt id. Verify with one test per scenario of "Transition of a task on another host" and "Stage commands of an attempt on another host".

## 7. Documentation

- [ ] 7.1 Update the README (dispatch, one loop per group of machines, what a host needs to launch, the right active `gh` account included, the limits, what puts a host out, the lines, `--discard` and `--transition`, `--host-request`), its text that nothing dispatches yet, and `commands/loop.md` and `commands/run.md` where they list lines and flags. Verify with `bun run lint:markdownlint`, `bun run lint:oxfmt`, `config-readme-order.test.ts` and a read against the specs.

## 8. Integration

- [ ] 8.1 QA on two real hosts, with the person, both running this branch through `AUTONOMOUS_HOST_RUNNER`: a stage launched on the other host and finalised from there; its next stage on the same host; the loop's machine out of quota; the other host unreachable with an open attempt, then back; `--discard` and `--transition` from the loop's machine; no visible block left by the calls. Record the evidence under the change's `evidence/` with placeholder host labels and no machine detail.
- [ ] 8.2 Run the full toolchain (`bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:oxfmt`, `bun run lint:markdownlint`, `bun run lint:marketplace`) and `openspec validate dispatch-launches-to-hosts --strict`. Verify that all pass.

## Workflow follow-up

- The GitHub account a session works with, on a machine with several, is a follow-up task.
- DOT-272 lifts the rule that keeps Beads tasks on the loop's machine.
- Archive the change with `openspec archive dispatch-launches-to-hosts`.
