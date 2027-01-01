# Tasks

Paths are relative to `plugins/autonomous/`.

## 1. Observe a silent agent in Rex

- [x] 1.1 In `src/sessions/rex.test.ts`, add failing tests with recorded Rex answers (design "Context" and D4): no status with `✳` is open and not busy; `◐` and `◑` are busy; another title, an empty one, a missing owner, an owner with another pid, an owner with the same pid and another name, a failed `title` call and a malformed answer are all busy and unknown, and the observation succeeds; `needsHuman` is false in every case
- [x] 1.2 In the same file, add failing tests that `title` is called exactly once for a silent Claude Code with the block-scoped arguments of the other calls, and never for an agent that reported a status, an exited agent, a plain shell or a silent Codex; and that a terminal closed before the `title` call is observed as `gone`
- [x] 1.3 Add the optional field of a silent agent to `Observed` in `src/sessions/manager.ts` and the title reading to `src/sessions/rex.ts` (design D2, D4, D5); the tests of 1.1 and 1.2 pass, and `src/sessions/aoe.test.ts` and `src/sessions/rex-observe-restore-race.test.ts` pass unmodified
- [x] 1.4 Update `README.md`: the requirement on `rex`, "The state in Rex" (the table, the three readings of the title, when it counts, silent Codex) and "Trust of the workspace" (busy because no title of the agent is there); no sentence still says that every agent without a status is busy, and `bun run lint:markdownlint` and `bun run lint:oxfmt` pass

## 2. Finalise or report the attempt

- [ ] 2.1 In `src/attempts/reconcile.test.ts`, add failing tests for each row of the table in design D2, with and without `--apply`: `not-working` with both proofs is finalised and absent from `needsHuman`; `not-working` without a marker, and with a marker whose tracker check fails, stays `started`, is not retained, has no capture, and is in `needsHuman` with its reason in `detail`; `unknown` with both proofs is `completing`, busy and in `needsHuman` with its reason; `unknown` without them, and a working agent with both, are as today
- [ ] 2.2 In the same file, add failing tests for design D6: neither a task that cannot be read nor a stage with no implementation puts a `not-working` agent's attempt in `needsHuman`
- [ ] 2.3 Derive the flag and the reason in `src/attempts/reconcile.ts` after the decision (design D2, D3), leaving `decide()` and the saved observation unchanged; the tests of 2.1 and 2.2 pass
- [ ] 2.4 Show the reason under `needs a person` in `src/attempts/reconcile-render.ts` (design D3), with tests that an entry with a reason reads `<id>: <reason>` and that one of a `blocked` agent is still the id alone
- [ ] 2.5 Add a test to `src/hosts/answer-status.test.ts` or `src/hosts/request-round-trip.test.ts` that a host's `status` answer for a `not-working` agent without a marker carries `needsHuman` and the reason and is accepted by the reader; `git diff --stat` shows no change to `src/hosts/request-status.ts` or `src/attempts/state.ts`
- [ ] 2.6 Update `README.md`: "Finalisation", the text report and its `needs a person` list, and the description of `detail` and `needsHuman` in the data; `bun run lint:markdownlint` and `bun run lint:oxfmt` pass

## 3. Integration checks

- [ ] 3.1 Against a real Rex, drive `observe` on a scratch terminal whose foreground program, accepted as the agent through its configured binary, reports no status and sets its own title to `✳ x`, `◐ x` and `x` in turn: not busy, busy, busy; then with the title set by the shell before the program starts: busy. Close the terminal, and record the Rex version and the results, with no machine detail, in `evidence/silent-title.md` of this change
- [ ] 3.2 `bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:oxfmt`, `bun run lint:knip`, `bun run lint:fallow` and `openspec validate observe-silent-agents --strict` pass
