# Tasks

## 1. Checks against the real tools

- [ ] 1.1 In a new worktree under `workspace.root` with a `.mcp.json`, start `claude` in a Rex tab with the candidate trust arguments and no permission bypass; record in `evidence/trust.md` whether it asks to trust the folder or the MCP servers. If it asks and no argument avoids it, stop and ask the person before group 3
- [ ] 1.2 Make Codex wait for an answer in a Rex tab and record in `evidence/status.md` the `program_status` it reports; do the same for Claude Code waiting on a permission and on a question
- [ ] 1.3 Restart the Rex server with one `claude` tab and one tab started through a wrapper binary; record in `evidence/restart.md` the block ids before and after, and what `process` and `program_status` answer for each

## 2. Contract, registry and the AoE adapter

- [ ] 2.1 Change `sessions/manager.ts` as design D3 (`placement`, `find`, `SessionSpec.project` and `attempt`, `create` returning `group`) and add `SessionManagerName`; `bun run typecheck` lists only the call sites still to move
- [x] 2.2 Move `shellQuote` and the name comparison to neutral modules and update `loop/restart.ts` and both importers; their existing tests pass unchanged
- [ ] 2.3 Move `sessions/aoe.ts` to the new contract (`placement` from `aoe group list`, `find` by path and title) and update `aoe.test.ts`; the tests cover an existing group, no matching group (the humanised name), and a path match with another title
- [ ] 2.4 Add `sessions/registry.ts` with the resolver that builds each manager at most once, with tests for both names and for the single construction

## 3. The Rex adapter

- [ ] 3.1 Implement `placement` and `create` in `sessions/rex.ts` (existing session, missing session, idempotency key, block and window labels, no focus, kept open, trust arguments from 1.1), with tests on the exact argument lists and on a creation output without ids
- [ ] 3.2 Implement `observe` with the state mapping of the spec "Observed session state in Rex", with one test per scenario, including several records, no record, a foreground shell and a block not found
- [ ] 3.3 Implement `start`, `find`, `capture` and `remove`, with tests for a label found once, twice and never, the last-lines cut, and a removal of a block already gone
- [ ] 3.4 Register the adapter and run it once by hand against the local Rex: create, observe, capture, remove in a scratch directory; record the commands and their output in `evidence/adapter.md`

## 4. Configuration and flag

- [x] 4.1 Add `sessions.manager` to `config.ts`, `config.defaults.json` (`rex`) and `config.example.json`; tests cover the default being listed as defaulted, `aoe`, and an unknown value rejected with its path
- [x] 4.2 Add `--session-manager` to `args.ts` and `USAGE`, valid only with the run, `--task`, `--loop` and `--restart-loop`; tests cover each accepted combination, an unknown value, and the flag with `--discard`, `--stop-loop` and `--update-check`
- [x] 4.3 Carry the flag in `loop/loop-args.ts` so it is recorded and survives a restart, and is replaced by a restart that gives it; tests cover the three scenarios of the loop and task-loop deltas

## 5. Attempts use the resolver

- [ ] 5.1 `attempts/record.ts` and `state.ts` accept `rex` and `aoe`; a test reads an existing record with `aoe` unchanged and rejects another name
- [ ] 5.2 `launch.ts` takes the selected manager, writes its name in the pending record, uses `placement` for the dry run and `create`'s group for the record, and maps an unreachable manager to `not-evaluable`; tests cover both managers, the dry run with a session to create, and Rex not installed with nothing written
- [ ] 5.3 `reconcile.ts` and `discard.ts` resolve the manager from each record; tests cover attempts of both managers in one run, one manager down, recovery through `find` for each manager, and a discard with the other manager selected
- [ ] 5.4 `run.ts` and `runner.ts` build the resolver and pass the effective name; the step data and the text report carry `manager` as design D7, with report tests updated

## 6. Documentation

- [ ] 6.1 README: requirements (`rex` verified version, `aoe` only when kept), the settings table (`sessions.manager`, `sessions.profile` as AoE only), the session manager section (Rex mapping, state table, placement, trust, the recommended `rex skill setup` hook), the flag in every usage block, and the note for users with open AoE attempts; `bun run lint:markdownlint` passes
- [ ] 6.2 Command prompts under `commands/` mention `--session-manager` where they list the flags of the run and the loop; each prompt's argument hint matches `USAGE`
- [ ] 6.3 ADR `0014`: Rex is the default session manager and an attempt stays with the manager that launched it, with the alternatives of design D1 to D3; `GLOSSARY.md` links it from **Session manager**

## 7. Integration

- [ ] 7.1 Run `bun run typecheck`, `bun run test`, `bun run lint:eslint`, `bun run lint:oxfmt`, `bun run lint:knip` and `bun run lint:fallow`; all pass
- [ ] 7.2 With the test stage, launch one attempt in Rex and one with `--session-manager aoe` in a sandbox state directory, reconcile both in one run and discard both; record the reports in `evidence/end-to-end.md`
- [ ] 7.3 `openspec validate rex-session-manager --strict` passes

## Workflow follow-up

- Follow-up task DOT-213: revisit merging `create` and `start` in the session manager contract, and the `created` attempt state with it.
- Archive the change after the project's review requirements are satisfied.
