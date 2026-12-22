# Tasks

## 1. Accepted scopes and the exclusion

- [x] 1.1 Add `acceptedScopes(machineScope)` (tier order) beside the scope reader, with a unit test for both machines (`bun run test`).
- [x] 1.2 Add the `scope-not-accepted` exclusion ("scope not accepted on this machine"), applied after every other exclusion of the candidate list and not stuck, in a run, an iteration and for a supplied task; tests cover a `work` task alone and most advanced on a `personal` machine, precedence of other exclusions and no free slot.

## 2. Tier before stage and no exception

- [x] 2.1 Split by scope tier before the stage split in each round of `elect`; tests: `work` `grill-me` beats `personal` `implement`, fallback to `personal` with no exception marker, fallback after the `work` choice failed its prerequisites.
- [x] 2.2 Remove the single-candidate exception, the LLM `exception` field (schema, prompt, answer type, validation) and the selected unit's `exception`; update `compare`, `validate` and their tests, including an answer that carries `exception` being rejected.
- [x] 2.3 Give set-aside entries a `reason` (`lower-scope-tier`, `less-advanced-stage`) in the data; test both and the tier-first case.

## 3. Report, data and loop

- [x] 3.1 Render the exclusion (one line per task), the set-aside reasons and the chosen task's scope only; drop the exception line; update `render` tests and the `--json` data test.
- [x] 3.2 Add `· <n> scope not accepted` and `· <n> lower scope tier` to the summary line, absent at 0, with no `⚠` notice; test both counts, absence at 0 and no notice.
- [x] 3.3 Make stuck notices and the `need you` count follow `acceptedScopes`; tests for a `work` machine with `work` and `personal` stuck tasks and a `personal` machine ignoring a `work` one.

## 4. Documents

- [x] 4.1 Update `plugins/autonomous/README.md` (selection steps, report, summary line, stuck notices, LLM schema) and check `plugins/autonomous/GLOSSARY.md` still agrees; `bun run lint:markdownlint` passes.
- [x] 4.2 Run `bun run lint:oxfmt`, `lint:eslint`, `lint:knip`, `lint:fallow`, `typecheck`, `test` and `openspec validate select-by-accepted-scopes`; all pass.
