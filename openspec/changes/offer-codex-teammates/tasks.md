# Tasks

## 1. Configuration: the `teammates.codex` block (design D9)

- [ ] 1.1 Add `"teammates": { "codex": { "mode": "auto", "minWeeklyRemainingPercent": 20 } }` to `plugins/autonomous/config.defaults.json`, and parse it in `config.ts`, filling key by key as `review.external` does. The parser rejects an unknown key, a mode other than `auto`/`off`, and a share outside 0–100, each with its path.
    - Tests in `config.test.ts`: the block omitted (both keys defaulted), `mode: "off"` alone, `mode: "always"` rejected, share `101` rejected, and an unknown key rejected.
    - Verify: `bun run test` for `config.test.ts`.
- [ ] 1.2 Add the block to `config.example.json`, add the `teammates.codex.*` rows to the README's table of shipped defaults in the order `config-readme-order.test.ts` checks, and add `teammates` to the list of optional blocks. Verify: `config-readme-order.test.ts` passes.

## 2. OpenUsage for a named provider (design D3)

- [ ] 2.1 Make `readOpenUsage` take the provider name, have the quota gate pass `"claude"`, and keep `remaining` in the parsed resource.
    - Tests: the existing quota-gate tests unchanged, and a new test that a `codex` read runs `openusage codex` and keeps `remaining`.
    - Verify: `bun run test` for `quota-gate/`.

## 3. Detection (design D1 to D7)

- [ ] 3.1 Add the plan reader for the auth file under `stages/implement/` (D4). It honours `$CODEX_HOME`, decodes only the ID token's payload, and returns only the plan or a value-free error.
    - Tests: a paid plan, `free`, an API-key-only file, a missing file, a malformed token, and a missing claim.
    - Add the marker test: a fixture whose token fields hold a marker string, with the marker absent from every result and error.
    - Verify: `bun run test` for the new test file.
- [ ] 3.2 Add the Codex model-cache reader (D6) and the Claude catalogue reader with its fallback (D7). Use synthetic fixtures only, with no real account names or file ids.
    - Codex tests: listed against hidden models, a model with no efforts, a missing or invalid cache, and an empty list.
    - Claude tests: the newest `*-cc.json` chosen, `badges` and `published` files ignored, `main` models merged by family, and the fallback to `ADVICE_MODELS` × `ADVICE_EFFORTS` for a missing folder or a wrong shape.
    - Verify: `bun run test` for the new tests.
- [ ] 3.3 Add the detection (D2, D3, D5) that combines mode, `PATH`, OpenUsage or the auth-file fallback, the quota rule and the model cache into `{ offered, reason, catalogue }`. Test with fake exec and fake files:
    - offered (`Business Premium`, 98% left);
    - mode `off`, with nothing read;
    - binary missing;
    - plan `FREE`;
    - no OpenUsage Codex account, falling back to an auth-file paid plan with no quota rule;
    - OpenUsage failing, then the fallback;
    - 15% left, withheld;
    - exactly 20% left, offered;
    - no weekly resource, offered;
    - two accounts, one paid with quota, offered;
    - model cache unreadable.

    Each reason is distinct. Verify: `bun run test` for the detection tests.
- [ ] 3.4 Append the detection to the implement stage's `CHECKS` as a check that always passes and writes the `teammates` context key (D1). Add `teammates?: { config, io }` to `StageEnv`, built in `attempts/stage-env.ts`, and an `io.openusage` binding with `CLI_TIMEOUT_MS`.
    - Tests in `implement.test.ts`: the prerequisites hold when Codex is missing and the context records the reason; an earlier failing prerequisite (no pull request) reads neither OpenUsage nor any Codex file; and `sessions.tool = codex` still fails first.
    - Verify: `bun run test` for `implement.test.ts` and `bun run typecheck`.

## 4. The implementation prompt (design D8)

- [ ] 4.1 Give `orchestrationSection` an optional `teammates` field.
    - Without it, the section is byte-identical to today's. Add a test over the verify, code-review, QA, external-review and wrap-up prompts.
    - With it, the section renders the catalogue table and, when Codex is offered, the Codex lines of D8.
    - Verify: `bun run test` for `openspec-stage.test.ts` and the stage prompt tests.
- [ ] 4.2 Make `implementPrompt` parse the `teammates` context key, falling back to Claude-only text when the key is missing or invalid, and pass it to the orchestration section. Tests in `implement.test.ts`:
    - offered: the Codex rows with their efforts, `codex exec`, `workspace-write`, the report file, no network, never commits, and the Claude fallback on quota;
    - not offered: no Codex text, and the Claude rows still listed;
    - the Claude fallback rows when the cache is unreadable;
    - no teammate count and no brief or report format;
    - no advice on which model suits which block;
    - a context without the key renders as before.

    Verify: `bun run test` for `implement.test.ts`.

## 5. Documentation

- [ ] 5.1 Update the README's "The implementation stage" section: when Codex teammates are offered (mode, `PATH`, paid plan, quota share, model cache), where the plan comes from (OpenUsage, then the auth file, with no token kept), the model catalogue, the report file and the sandbox rules, and the fallback to Claude. Verify: `bun run lint:markdownlint` passes.
- [ ] 5.2 Update the glossary's **Teammate** entry in `plugins/autonomous/GLOSSARY.md`: a teammate is a Claude agent started within the session or, in the implementation stage, a headless Codex process. Verify: `bun run lint:markdownlint` passes.

## 6. Whole-repository checks

- [ ] 6.1 Run every repository check: `bun run lint:oxfmt`, `lint:eslint`, `lint:markdownlint`, `lint:knip`, `lint:fallow`, `lint:marketplace`, `typecheck` and `test`. Verify: all exit 0.
