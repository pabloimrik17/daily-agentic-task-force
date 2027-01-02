# Tasks

## 1. Before any code

- [ ] 1.1 Merge `origin/main` into the branch. For each of #253, #200, #185 and #183 that has landed, copy this change's MODIFIED blocks again from the main specs and adjust the design where the code moved. Verify with `openspec validate release-blocked-attempt-slots --strict`, `bun run test` and `bun run typecheck`, all passing before any code change.

## 2. The block of an attempt

- [ ] 2.1 Read the outcome `blocked` in `attempts/result.ts` as a declared block with its reason and digest, never as a valid or an absent marker (design D1). Verify with unit tests for an empty reason, another attempt's id, a malformed file and a replaced marker, and one per scenario of "Declaring a block" that needs only the marker.
- [ ] 2.2 Add `working` to `Observed` in both session managers (design D4). Verify in `rex.test.ts` and `aoe.test.ts` that `working` and `running` give true, and that no status, `starting`, `creating`, `idle` and `waiting` give false with `busy` unchanged.
- [ ] 2.3 Keep `block.json` beside the record: strict reader, atomic writer, bound by `pendingAt` (design D2). Verify with one test per scenario of "A block is kept apart from the record", one of them reading `record.json` with the strict list of keys of the released version.
- [ ] 2.4 Write `nextBlock()` as a pure function (design D3). Verify with a table test of every row, and one test per scenario of "Resumed attempts" and "A resumed attempt that blocks again".
- [ ] 2.5 Use it in `reconcile`: the block in the attempt's data, its action, the retained reason that names it, the dry run and the stage with no implementation. Verify with one test per scenario of "Blocked attempts", the remaining ones of "Declaring a block" and the new one of "Completion needs two proofs".
- [ ] 2.6 List blocked attempts and mark resumed ones in the text and JSON reports, and add the README's part on blocked and resumed attempts. Verify with the new scenario of "Attempt report".
- [ ] 2.7 Cover discarding with tests only. Verify with the scenario of "Discarding a blocked attempt", by attempt and by task, and with a transition, a persist and a publish that run in a blocked attempt.

## 3. Slots and the blocked limit

- [ ] 3.1 Add `runner.blockedLimit` to `config.ts`, `runner-settings.ts`, `config.defaults.json`, `config.example.json` and the README's settings. Verify with the new scenarios of "Runner settings" and `config-readme-order.test.ts`.
- [ ] 3.2 Add `attempts/slot.ts` and use it in `capacity`, with what `reconcile` carries of the attempts it leaves to a task loop (design D5). Verify with one test per scenario of "What occupies a slot" and "The slot of a resumed attempt", and a dry run whose attempt would be retained.
- [ ] 3.3 Make `capacity` wait at the blocked limit and report the waiting attempts (design D6). Verify with one test per scenario of "The blocked limit", "Waiting attempts in the capacity report" and the new ones of "Only the loop is bound", and an iteration that finalises one attempt and then waits.
- [ ] 3.4 Update the README's part on slots and `capacity`, with an upgrade note on retained attempts, and `commands/run.md`. Verify by reading it against the `slot-limits` delta.

## 4. Selection, launch and the loop's notices

- [ ] 4.1 Make a blocked attempt's task stuck with the block's reason, and make `launch` wait first for a supplied task's blocked attempt. Verify with the new scenarios of "Stuck tasks" and "Supplied task".
- [ ] 4.2 Tell each block once (design D7). Verify with one test per scenario of "A block is told once" and the new one of "Detail lines", with a run outside the loop that reads the block first and with a restarted loop.
- [ ] 4.3 Add the blocked count, and leave blocked attempts out of the stuck notices and of `need you`. Verify with one test per scenario of "Blocked count in the summary line", "A task stuck for a blocked attempt gets no stuck notice", and the new ones of "Stuck count in the summary line" and "What the summary line says happened".
- [ ] 4.4 End a task loop whose attempt is blocked. Verify with the new scenarios of "A task loop ends when its task cannot advance", "A task loop keeps waiting" and "The stop line of a task loop that ends", and that a run given the same task reports the same attempt and reason.
- [ ] 4.5 Update the README's parts on the loop's lines and on task loops, and `commands/loop.md` where it lists lines. Verify by reading them against the deltas.

## 5. Other hosts

- [ ] 5.1 Send `AUTONOMOUS_READS_BLOCKS=1` with a `status` request, and answer the block only when it is set (design D8). Verify with one test per scenario of "Blocks in the status answer", and with the four version mixes, where the earlier side is the strict list of keys of the released version.
- [ ] 5.2 Keep the last answered block in `dispatched-blocks/` and use it in `reconcile`, `capacity`, `select` and the notices. Verify with one test per scenario of "The block of a dispatched attempt" and the new ones of "Dispatched attempts in reconcile", "A host that does not answer keeps its attempts", "Dispatched attempts exclude their task" and "The slot of a dispatched attempt".
- [ ] 5.3 Correct the lines of a silent host and of an attempt its host cannot settle, and the dispatch order. Verify with the new scenarios of "Detail lines about a host" and "The dispatch order".
- [ ] 5.4 Update the README's part on other hosts. Verify by reading it against the `dispatched-attempts` and `host-requests` deltas.

## 6. The stage prompts

- [ ] 6.1 Render the `blocked` marker and its rules in the marker section of every prompt that has a blocked path, the `HITL` proposal included (design D9). Verify with the new scenarios of "What the prompt file carries", and that the JSON shown in the prompt is read by 2.1 as a declared block.
- [ ] 6.2 Change the last step of `blockedSection()` and of both transitions refused twice. Verify with the changed scenarios of the seven stage specs, for `AFK` and for the `HITL` stages that have the section.
- [ ] 6.3 Change the failed return and the refused `AFK` transition of `proposal`. Verify with the scenarios of "A failed return ends blocked" and "A refused AFK proposal transition ends blocked".
- [ ] 6.4 Add one test over every stage's prompt, `AFK` and `HITL`, that finds each sentence ending with no marker and allows only the unchanged rows of D9's table. Verify that it fails when 6.2 is reverted.
- [ ] 6.5 Update the README's part of each stage that says a blocked attempt leaves no marker or is retained. Verify that no such sentence is left, with a search for `no result marker` and `retained`.

## 7. Integration

- [ ] 7.1 Run a loop against a fake session manager, tracker and clock through one whole cycle: a block, the slot taken by another launch, the resume above the limit, a new block, a pass and the finalisation. Verify the notices and the capacity report of each iteration against the specs, in one test.
- [ ] 7.2 Run the full toolchain (`bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:knip`, `bun run lint:fallow`, `bun run lint:oxfmt`, `bun run lint:markdownlint`, `bun run lint:marketplace`) and `openspec validate release-blocked-attempt-slots --strict`. Verify that all pass.

## Workflow follow-up

- Archive the change with `openspec archive release-blocked-attempt-slots`.
- File a task for the stage summary and the logbook entry of an attempt that passes after a block (design Risks), and one for a `ready-to-merge` session whose transition is refused with nobody there (assumption 7).
