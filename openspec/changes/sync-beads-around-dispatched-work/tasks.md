# Tasks

## 1. Before any code

- [x] 1.1 Check that `agentic-task-5k9t5` has merged into `main`; if not, stop and tell the person. Then merge `main`, copy every MODIFIED block again from the main specs, and match design D6 to D8 and the glossary's **Beads push** with what that change built. Verify with `openspec validate sync-beads-around-dispatched-work --strict`, and `bun run test` and `bun run typecheck` passing before any code change.

## 2. The push sequence

- [x] 2.1 Lift the sequence out of `triage-push.ts` into a module beside `beads-sync.ts`, with an optional deadline, and give `remotes` and `push` an optional time limit (design D4). Verify with the tests of the triage push and of the primitives unchanged, one test per scenario of "A push rejected as behind", and fake-clock tests that no call starts or runs past the deadline.

## 3. What a host has to push

- [x] 3.1 Add the record `beads-unpushed.json` with its token (design D3). Verify with one test per scenario of "The record of what a host has to push", and that neither record touches the other.
- [x] 3.2 Wrap the Beads tracker so that a write to a task with a dispatched attempt sets the record first (design D2). Verify with a test per write method, the last two scenarios of "One push after a command that wrote on a host", and a test that a launch's first `taken` is seen as dispatched.
- [x] 3.3 Push at the end of the commands run on the host, after their report, and tell it in one line on the error output (design D5). Verify in `run.test.ts` with a test for each of persist, transition, answers, return, close, discard and a person's pipeline run, counting one push each and checking that the report is printed before it and is unchanged, and one test per scenario of "Commands run on the host push before they end".
- [x] 3.4 Document in the README's Beads section what a host pushes and when, the line that tells it, and the record. In `commands/run.md`, say that the line is relayed with the output and that a command stopped after its report is not run again. Verify with `bun run lint:markdownlint`, `bun run lint:oxfmt` and a read against the specs.

## 4. The exchange

- [x] 4.1 Move both schemas to `v2`, with the `push` operation, `beads` in the `status` answer, the unpushed flag in the `launch`, `discard` and `transition` answers, and the `beads-pull` wait (design D9). Verify with round-trip tests per operation, the existing tests of an unread schema, and the modified scenarios of "The host request mode".
- [x] 4.2 Carry out `push` on the host, without the run lock, within 280 s. Verify with one test per scenario of "The push request".
- [x] 4.3 Pull in `status`, under the run lock and within 45 s, and before the `launch` of a Beads task (design D6). Verify with one test per scenario of "A host pulls in the status call", "A host pulls before it launches a Beads task" and the new one of "The status answer".
- [x] 4.4 Send `push` after the answers that ask for it: chained to each `status` call, after a `launch`, and after a person's `--discard` and `--transition` (design D1). Verify on a fake host contract with one test per scenario of "The machine that asked requests the push", "Which runs call hosts" and "Slow push", and a fake clock that shows two hosts pushing in parallel before the pull.
- [x] 4.5 Update the README's table of requests and limits, and what a host needs (`bd`, the same remote, credentials to push). Verify as in 3.4.

## 5. Dispatching Beads tasks

- [x] 5.1 Push the loop's machine before a Beads launch elsewhere, push again in each iteration after a failure, and remember until the next inventory a task that the host reads differently (design D7). Verify with one test per scenario of "The loop's machine pushes before a Beads launch elsewhere" and "A Beads task the host reads differently".
- [x] 5.2 Replace the check that keeps Beads tasks on the loop's machine (design D8). Verify with the table test of `eligible.ts` and one test per Beads scenario of the two modified requirements of `host-dispatch`.
- [x] 5.3 Report a failed push in each iteration and record its two notices, for a host and for the loop's machine (design D10). Verify with one test per scenario of "A failed push is told and repeated" and per new scenario of `autonomous-loop`.
- [x] 5.4 Update the README's Dispatch section, which says that Beads tasks stay on the loop's machine, and the lines in the Notices section. Verify as in 3.4.

## 6. Integration

- [ ] 6.1 Add a test with two real `bd` databases and a local directory as their remote, skipped when `bd` is not installed: a task labelled on one side is launched on the other, finalised there and read back with its new stage and without `taken`. Verify that it passes, and that with no host listed the `bd dolt` calls are the ones made before this change ("No hosts, no change").
- [ ] 6.2 In the QA stage, not in the implementation (the person's decision of 2027-01-02): QA on two real hosts that share a Beads remote, with the person, both running this branch through `AUTONOMOUS_HOST_RUNNER`: a Beads task just created on the loop's machine is dispatched, its stage ends on the host, and the next one is launched there; a push made to fail and then to work; a push rejected as behind; `--discard` and `--transition` from the loop's machine. Record the evidence under the change's `evidence/`, the time of each push included, with placeholder host labels and no machine detail.
- [ ] 6.3 Run the full toolchain (`bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:oxfmt`, `bun run lint:markdownlint`, `bun run lint:marketplace`) and `openspec validate sync-beads-around-dispatched-work --strict`. Verify that all pass.

## Workflow follow-up

- Archive the change with `openspec archive sync-beads-around-dispatched-work`.
