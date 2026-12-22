# Design

## Context

The motivation is in proposal.md, and the confirmed definition is Linear DOT-140. What exists today:

- **Prerequisites.** `implementStage.prerequisites` is `checkAll(CHECKS)` (`stages/implement/stage.ts`). The checks run in order and stop at the first failure, and each `Check` returns a `StageContext`, which is a flat `Record<string, string>`. `launch` runs the prerequisites (`attempts/launch.ts`) and hands `ready.context` to the prompt. The selection step also runs them, through `select/prerequisites.ts`. `StageEnv` is built in `attempts/stage-env.ts` from `io` and the config.
- **The prompt.** `implementPrompt` is a pure function of the context. `orchestrationSection({ each, ends })` in `stages/openspec-stage.ts` is shared by implement, verify, code-review, QA, external-review and wrap-up. It says "Every teammate is a Claude agent you start from this session."
- **OpenUsage.** `readOpenUsage` (`quota-gate/openusage.ts`) always runs `openusage claude`, and `parseLimits` validates `openusage.limits.v2`. The resource parser already accepts `remaining`, `utilization` and an array `expiresAt`, but keeps only `used`, `limit` and the other fields the gate reads. `openusage codex` prints the same schema: a `codex@<id>` provider with `plan` (for example `Business Premium`) and a `weekly` resource in percent (`used`, `limit`, `remaining`).
- **Codex's local files** live under `$CODEX_HOME`, by default `~/.codex`.
    - `models_cache.json` holds `models[]`. Each model has a `slug`, a `visibility` (`list` or `hide`) and `supported_reasoning_levels[]`, each level carrying an `effort`.
    - `auth.json` holds either `OPENAI_API_KEY` or `tokens.id_token`, a JWT. Its payload carries the plan at the claim `https://api.openai.com/auth`, key `chatgpt_plan_type` (for example `free`, `plus`, `pro` or a business plan id).
- **Claude Code's model catalogue cache** lives under `~/.claude/cache/model-catalog/`. It holds `<id>-cc.json` files, each beside a `.badges.json` sidecar, and `published-*.json` files. A `*-cc.json` file is `{ version, fetchedAt, staleAt, catalog: { config: { models[] } } }`. Each model has an `id`, a `section` (`main` or `overflow`) and `runtime.family` and `runtime.effort_levels`. This cache is undocumented.
- **Session advice** (`sessions/advice.ts`) holds the accepted Claude aliases `ADVICE_MODELS` and efforts `ADVICE_EFFORTS`.
- **Codex's sandbox.** `codex exec -s workspace-write` cannot write to `.git` and has no network unless configured otherwise, so a Codex teammate cannot commit even by accident. `-o, --output-last-message <FILE>` writes the final message to a file.

## Goals / Non-Goals

**Goals:**

- Whether Codex is offered is decided by code at launch, recorded in the attempt's context, and never blocks or fails the stage.
- The prompt stays a pure function of the context, so the prompt file keeps exactly what the agent received.
- The other stages' prompts are unchanged, byte for byte.

**Non-Goals:**

- Running or briefing Codex from code. The orchestrator starts Codex teammates itself, as the prompt describes.
- Checking that `codex login` succeeds. A paid plan read from OpenUsage or the auth file is enough. A failed `codex exec` falls back to Claude at run time.
- Filtering Claude models by `min_claude_code_version`. That would need a `claude --version` call on every launch.

## Decisions

### D1. The detection is the last check, and always passes

A new check, `codexTeammates`, is appended after `changeCheck` in `CHECKS`. Every other prerequisite must hold before it runs, so a launch that waits for something else reads neither OpenUsage nor any Codex file. It always returns `ok` with two context keys:

- `teammates`: a JSON string holding `{ codex: { offered, reason }, catalogue: { claude: Row[], codex: Row[] } }`, where a `Row` is `{ model, efforts[] }`;
- `teammatesReason`: the reason, kept in plain text beside `teammates`, for the prerequisites and tests to read. It is not persisted in the attempt record, and the rendered prompt shows whether Codex is offered (its lines and rows) but not the reason.

The prompt parses the `teammates` key. A missing or invalid key, as in an attempt prepared before this change, renders the prompt as before, with Claude teammates only.

*Alternative:* a separate step outside the prerequisites. Rejected, because the definition puts detection in the stage's prerequisites, and the context is the one channel the prompt reads.

### D2. Order of the checks inside the detection

The checks run in this order, and the first that fails is the reason:

1. The mode: `off` means not offered, and nothing is read.
2. `codex` on `PATH`: each directory of `PATH` is checked for an executable file, in code. No process is run.
3. The plan and the quota from OpenUsage (D3), or the plan from the auth file (D4).
4. The model cache (D6).

The Claude rows of the catalogue (D7) are read whatever the outcome, because the table is shown either way.

### D3. OpenUsage reading generalised to a provider

`readOpenUsage(exec, provider)` takes the provider name. The quota gate passes `"claude"`, and its behaviour does not change. The resource parser keeps `remaining` as well, an additive field the gate ignores.

The detection runs `openusage codex` with the existing `CLI_TIMEOUT_MS` exec, through a new `io.openusage` binding. A provider key that is `codex` or starts with `codex@` is a Codex account.

- **Several Codex accounts.** Codex is offered when at least one account has a paid plan and enough weekly quota. The CLI's logged-in account cannot be matched to an OpenUsage account without reading the email, which the detection avoids.
- **Stale account.** A `stale: true` account is used as is. The quota rule is a soft guard, and the runtime fallback (D8) covers a quota that ran out since.
- **Share left.** The share left is `remaining` when present, else `limit - used` in any unit, as a percentage of `limit`. A `percent` window with no `limit` has a limit of 100.
- **No weekly window, or one that gives no share.** Codex is not withheld for quota.

The fallback to the auth file is taken when any of these hold:

- `openusage` is missing or fails;
- its output does not parse;
- it lists no Codex account.

### D4. The plan from the auth file, read without keeping any token

A function reads `auth.json` and returns only `{ plan: string } | { error: string }`. When `tokens.id_token` is present, it base64url-decodes the JWT's middle segment and reads `["https://api.openai.com/auth"].chatgpt_plan_type`. It does not check the signature, because the plan is a hint and not an authorisation.

The function never returns, logs or throws any other value of the file. Errors name the failing step ("auth file missing", "no ID token", "plan claim missing") and never a value. A file that holds only `OPENAI_API_KEY` has no plan, so Codex is not offered. API billing is not a subscription, and the definition requires a paid plan.

A test feeds a fixture whose token fields hold a marker string, and asserts the marker is absent from the result, the context, the rendered prompt and the reasons.

### D5. "Paid" is any plan other than free

A plan is paid when it is a non-empty string other than `free`, compared ignoring case and surrounding space. OpenUsage reports human names (`Business Premium`) and the auth file reports ids (`self_serve_business_prolite`). An allowlist would break on each new plan name.

### D6. Codex rows from `models_cache.json`

The rows are the models with `visibility === "list"`, in file order. Each row's efforts are the `effort` of each entry of `supported_reasoning_levels`. A model with no efforts is skipped.

Codex is not offered when any of these hold:

- the file is missing or is not valid JSON;
- the file's `models` is not an array;
- no listed model remains.

`$CODEX_HOME` is honoured for both Codex files, and `~/.codex` is the default.

### D7. Claude rows from the catalogue cache, best-effort

The detection lists `~/.claude/cache/model-catalog/`, keeps the files whose name ends in `-cc.json` (no `.badges.json` and no `published-`), and picks the one with the greatest numeric `fetchedAt`. Its rows are the models with `section === "main"`, each with `runtime.family` as the model name (the alias a teammate accepts) and `runtime.effort_levels` as its efforts. Rows sharing a family are merged, and a model with no effort levels is skipped.

Any of these falls back to `ADVICE_MODELS` × `ADVICE_EFFORTS`:

- the folder is missing;
- no matching file is found;
- the JSON or its shape is wrong;
- no row remains.

The reads are local and synchronous-sized, so they do not noticeably slow the launch. The aliases (`opus`, `sonnet`, `haiku`, `fable`) are what the Agent tool's `model` accepts, so full ids are not listed.

### D8. Prompt text

`orchestrationSection` gains an optional third field, `teammates`. When it is absent, the section is byte-identical to today's, and a test asserts this for every other stage.

`implementPrompt` always passes the catalogue.

- **Codex not offered.** The section keeps "Every teammate is a Claude agent you start from this session" and adds the table with the Claude rows only.
- **Codex offered.** The section says a teammate is either a Claude agent or a headless Codex process, and adds the table with both harnesses. It also adds these lines, written as intent:
    - run a Codex teammate with `codex exec`, giving its model, its reasoning effort and a `workspace-write` sandbox, and check the exact flags against `codex exec --help`;
    - the teammate writes its report to a file the brief names, and the orchestrator reads it when the process exits, with the exit code and stderr telling whether it failed;
    - a Codex teammate has no network and is limited to the workspace, so work that needs network stays with the orchestrator;
    - it never commits;
    - after a quota or rate-limit failure, stop using Codex for the rest of the session and give the block to a Claude teammate.

The commits section is unchanged: "Only you commit, never a teammate" already covers Codex teammates.

### D9. Configuration

A new optional block is added: `"teammates": { "codex": { "mode": "auto", "minWeeklyRemainingPercent": 20 } }`. It fills key by key, as `review.external` does (ADR 0003). Unknown keys, a mode other than `auto` or `off`, and a share outside 0 to 100 are rejected.

`StageEnv` gains `teammates?: { config, io }`. It is optional, like `externalReview`, so stages and tests that do not read it stay unchanged. When it is absent, the detection records "not offered: detection not configured".

## Risks / Trade-offs

- [Claude Code's catalogue cache changes shape] → It is read best-effort, with a static fallback, and a test covers the fallback.
- [The selection step also runs the prerequisites, so `openusage codex` may run once per implement candidate per iteration] → It is reached only when every other check holds, it is a local read of OpenUsage's last fetch, and it is bounded by `CLI_TIMEOUT_MS`.
- [The OpenUsage account is not the account Codex is logged in with] → Codex is offered on any paid account with quota. The runtime fallback to Claude covers a mismatch.
- [JWT decoding touches a token] → Only the payload segment is decoded in memory, only the plan string leaves the function, and a marker test guards it.

## Migration Plan

None. The block is optional and defaults to `auto`. An attempt whose context has no `teammates` key renders as before. Setting `teammates.codex.mode` to `off` rolls the behaviour back.

## Assumptions

This is an AFK proposal, so these were decided without a human:

- **A1.** A paid plan is any plan other than `free`, ignoring case (D5).
- **A2.** The auth-file fallback is taken when OpenUsage is missing, fails, prints unparseable output, or lists no Codex account (D3).
- **A3.** With several OpenUsage Codex accounts, Codex is offered when any one is paid and has enough weekly quota. A stale account is used as is, and a missing weekly window does not withhold Codex (D3).
- **A4.** A share left exactly at the configured value does not withhold Codex: the rule is "less than".
- **A5.** An auth file with only an API key has no plan, so Codex is not offered (D4).
- **A6.** `$CODEX_HOME` is honoured, with `~/.codex` as the default (D6).
- **A7.** Claude rows use the most recently fetched `*-cc.json`, only its `main` models, named by family. `min_claude_code_version` is not checked (D7).
- **A8.** The model catalogue table is shown in every implementation prompt, with Claude rows only when Codex is not offered, because the acceptance criteria list Claude models in either case.
- **A9.** The config block is `teammates.codex`, with `mode` and `minWeeklyRemainingPercent`. The definition fixed the values but not the key names.

## Implementation assumptions

The implementation stage (AFK) decided these without a human:

- **I1.** `readOpenUsage(exec, provider)` defaults `provider` to `"claude"`, so existing callers stay unchanged; the quota gate still passes `"claude"` explicitly.
- **I2. Deviation from task 3.4:** there is no bare `io.openusage` binding. The run's dependencies gain an optional `openusage` exec, bound to the existing OpenUsage exec with `CLI_TIMEOUT_MS`, and the run's `io` gains an optional `teammates` (`TeammatesIo`: openusage, env, readFile, listDirectory, isExecutable), built from that exec and the run's environment. `StageEnv.teammates` is set only when `io.teammates` is. Reason: the other io fixtures stay unchanged, and no test can reach the real `PATH` or `~/.codex`. Launch and selection both get it through the stage env.
- **I3.** The check is `codexTeammatesCheck`, and the context keys are `teammates` (the JSON of D1) and `teammatesReason` (plain text).
- **I4.** An OpenUsage Codex account that reports no plan counts as no paid plan; the auth file is then not tried, because OpenUsage did list a Codex account (A2).
- **I5.** A weekly window that gives no share does not withhold Codex, like a missing window (A3): a `limit` of 0 or less, no `limit` in a unit other than percent, or neither `remaining` nor `used`. Corrected after QA by a human decision: before, a window in another unit without `remaining`, and a percent window without `limit`, did not withhold Codex either.
- **I6.** With several accounts all under the share, the reason shows the best share rounded down to 0.1; the comparison uses the unrounded value, so exactly the configured share passes (A4).
- **I7.** Anything thrown inside the detection gives "not offered: detection failed" with the Claude rows; the check still passes (D1).
- **I8.** `catalogue.codex` is empty when Codex is not offered.
- **I9.** No reason carries the plan name or any error text from OpenUsage, the file system or JSON; the auth-file reasons name only the failing step (D4).
- **I10.** An empty `$CODEX_HOME` counts as unset. The Claude catalogue uses only the newest `*-cc.json` that parses with a numeric `fetchedAt`; if its shape is wrong, the fallback is used and no older file is tried. Rows merged by family keep first-seen order (D7).
- **I11.** The loose JSON helpers the two readers share live in one module under `stages/implement/`.
- **I12.** In the orchestration section, the Codex lines follow the three existing bullets, and the catalogue table follows them, introduced by "A teammate accepts these models and efforts:". Model names are in code spans and efforts are comma-separated.
- **I13.** The prompt validates the `teammates` key strictly (unknown or mistyped fields, a row without efforts, no catalogue); any invalid value renders the prompt as an attempt without the key does (D1).
- **I14. Deviation from task 2.1:** one existing quota-gate assertion changed. The `parse.test.ts` test of the document OpenUsage 0.8.0 printed compares the parsed resources exactly, and that fixture already carries `remaining`, so keeping `remaining` (D3) adds it to the expected value. No other quota-gate test changed.
- **I15. Deviation in the 4.2 tests:** with Codex offered, the "no brief or report format" assertion uses a narrower pattern (`brief format`, `report template` and the like), because the required line "writes its report to a file its brief names" mentions a brief. The cases without Codex keep the broader pattern.
- **I16. Deviation from D1 (found in verification):** the reason is not persisted in the attempt record. The record has no context field, and the definition and the spec ask only for the outcome in the attempt's context; persisting the reason would widen the record's schema beyond this change. D1 now says so.
